import { randomUUID } from 'node:crypto';
import { CONTROLES_INITIAUX, ETAPES_INITIALES } from '../../domaine/colonnes';
import type {
  CauseBlocage,
  Colonne,
  Commentaire,
  DecisionQa,
  EntreeJournal,
  EtatPreprod,
  EvenementJournal,
  Nature,
  NoteQa,
  Origine,
  ResultatScenario,
  SaisieNoteQa,
  ScenarioFige,
  SujetCommentaire,
  Ticket,
  TypeRun,
} from '../../domaine/types';
import type { Priorite } from '../../domaine/tri';
import type { Livraison, StatutLivraison, TicketDeLivraison } from '../../domaine/livraison';
import type { TicketImporte } from '../import/kanban-artefact';
import { enTransaction, type Base } from './connexion';

type Ligne = Record<string, string | number | null>;

export interface Projet {
  id: number;
  nom: string;
  depot: string | null;
  urlPreprod: string | null;
  urlProd: string | null;
  /** Branche par défaut du dépôt : les pipelines y sont lancés et la prod y fusionne. */
  branchePrincipale: string;
  /** Plusieurs tickets en préprod et livraison groupée (tâche C), activé projet par projet. */
  livraisonsGroupees: boolean;
  /** Un assemblage est demandé et attend la fin de celui en cours ou de la mise en prod. */
  assemblageDemande: boolean;
}

export interface Quota {
  pourcentageSemaine: number;
  epuise: boolean;
  repriseEstimee: string | null;
  misAJourLe: string;
}

export type StatutRun = 'en_cours' | 'termine' | 'echoue' | 'abandonne';

export interface Run {
  id: string;
  /** Run d'un ticket (Claude, ou pipeline d'un projet non basculé). Null pour un run de livraison. */
  ticketId: number | null;
  /** Run de préprod ou de prod d'un projet à livraisons groupées. */
  livraisonId: number | null;
  type: TypeRun;
  statut: StatutRun;
  urlSession: string | null;
  debut: string;
  /** Date du dernier signe de vie : lancement ou webhook reçu. */
  derniereNouvelle: string;
  fin: string | null;
}

export interface SaisieTicket {
  titre: string;
  description: string;
  projetId: number | null;
  nature: Nature;
  /** Facultative. Absente en modification : la priorité se change à part, dans toutes les colonnes. */
  priorite?: Priorite | null;
}

/** Provenance d'un ticket créé : fixée à la création, jamais modifiée ensuite. */
export interface Provenance {
  origine: Origine;
  trouveSur: number | null;
}

const texte = (v: unknown) => (v === null || v === undefined ? null : String(v));

function versCommentaire(c: Ligne): Commentaire {
  return {
    id: Number(c.id),
    sujet: c.sujet as SujetCommentaire,
    texte: String(c.texte),
    creeLe: String(c.cree_le),
    prisEnCompteLe: texte(c.pris_en_compte_le),
  };
}

function versNoteQa(n: Ligne): NoteQa {
  return {
    id: Number(n.id),
    date: String(n.date),
    version: texte(n.version),
    note: String(n.note),
    scenarios: JSON.parse(String(n.scenarios)) as ScenarioFige[],
    decision: n.decision as DecisionQa,
  };
}

function versTicket(l: Ligne, scenarios: Ligne[], commentaires: Ligne[], notesQa: Ligne[]): Ticket {
  return {
    id: Number(l.id),
    titre: String(l.titre),
    description: String(l.description),
    projetId: l.projet_id === null ? null : Number(l.projet_id),
    nature: l.nature as Nature,
    origine: l.origine as Origine,
    trouveSur: l.trouve_sur === null ? null : Number(l.trouve_sur),
    colonne: l.colonne as Colonne,
    priorite: (l.priorite as Priorite | null) ?? null,
    rang: Number(l.rang),
    blocage: l.bloque_motif
      ? {
          motif: String(l.bloque_motif),
          cause: l.bloque_cause as CauseBlocage,
          le: String(l.bloque_le),
          repriseEstimee: texte(l.reprise_estimee),
        }
      : null,
    runEnCours: (l.run_en_cours as TypeRun | null) ?? null,
    spec: texte(l.spec_markdown),
    specVersion: Number(l.spec_version),
    design: texte(l.design_markdown),
    urlMaquette: texte(l.url_maquette),
    designVersion: Number(l.design_version),
    branche: texte(l.branche),
    iteration: Number(l.iteration),
    iterationMax: Number(l.iteration_max),
    controles: JSON.parse(String(l.controles_dev)),
    etapesDeploiement: JSON.parse(String(l.etapes_deploiement)),
    scenarios: scenarios.map((s) => ({
      id: Number(s.ordre),
      objectif: String(s.objectif),
      etapes: String(s.etapes),
      resultatAttendu: String(s.resultat_attendu),
      resultat: s.resultat as ResultatScenario,
      observation: String(s.observation),
    })),
    commentaires: commentaires.map(versCommentaire),
    urlPreprod: texte(l.url_preprod),
    versionPreprod: texte(l.version_preprod),
    livraisonsGroupees: Number(l.livraisons_groupees ?? 0) === 1,
    etatPreprod: (l.etat_preprod as EtatPreprod | null) ?? null,
    preprodDepuis: texte(l.preprod_depuis),
    versionRecette: texte(l.version_recette),
    brouillonQa: String(l.brouillon_qa ?? ''),
    notesQa: notesQa.map(versNoteQa),
    versionDeployee: texte(l.version_deployee),
    deployeLe: texte(l.deploye_le),
    creeLe: String(l.cree_le),
    modifieLe: String(l.modifie_le),
  };
}

/** Le réglage de livraison du projet accompagne chaque ticket : la machine à états en a besoin. */
const SELECT_TICKETS = 'SELECT t.*, COALESCE(p.livraisons_groupees, 0) AS livraisons_groupees FROM tickets t LEFT JOIN projets p ON p.id = t.projet_id';

export class DepotTickets {
  constructor(
    private readonly base: Base,
    private readonly iterationMax: number,
  ) {}

  lister(): Ticket[] {
    const lignes = this.base.prepare(`${SELECT_TICKETS} ORDER BY t.modifie_le DESC, t.id DESC`).all() as Ligne[];
    const scenarios = this.base.prepare('SELECT * FROM scenarios ORDER BY ticket_id, ordre').all() as Ligne[];
    const commentaires = this.base.prepare('SELECT * FROM commentaires ORDER BY ticket_id, id').all() as Ligne[];
    const notesQa = this.base.prepare('SELECT * FROM notes_qa ORDER BY ticket_id, id').all() as Ligne[];
    return lignes.map((l) =>
      versTicket(
        l,
        scenarios.filter((s) => s.ticket_id === l.id),
        commentaires.filter((c) => c.ticket_id === l.id),
        notesQa.filter((n) => n.ticket_id === l.id),
      ),
    );
  }

  lire(id: number): Ticket | null {
    const ligne = this.base.prepare(`${SELECT_TICKETS} WHERE t.id = ?`).get(id) as Ligne | undefined;
    if (!ligne) return null;
    const scenarios = this.base.prepare('SELECT * FROM scenarios WHERE ticket_id = ? ORDER BY ordre').all(id) as Ligne[];
    const commentaires = this.base.prepare('SELECT * FROM commentaires WHERE ticket_id = ? ORDER BY id').all(id) as Ligne[];
    const notesQa = this.base.prepare('SELECT * FROM notes_qa WHERE ticket_id = ? ORDER BY id').all(id) as Ligne[];
    return versTicket(ligne, scenarios, commentaires, notesQa);
  }

  creer(saisie: SaisieTicket, maintenant: string, provenance: Provenance = { origine: 'utilisatrice', trouveSur: null }): Ticket {
    const { lastInsertRowid } = this.base
      .prepare(
        `INSERT INTO tickets (titre, description, projet_id, nature, priorite, rang, origine, trouve_sur, colonne, iteration_max, controles_dev, etapes_deploiement, cree_le, modifie_le)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'backlog', ?, ?, ?, ?, ?)`,
      )
      .run(
        saisie.titre,
        saisie.description,
        saisie.projetId,
        saisie.nature,
        saisie.priorite ?? null,
        this.rangEnBas(),
        provenance.origine,
        provenance.trouveSur,
        this.iterationMax,
        JSON.stringify(CONTROLES_INITIAUX),
        JSON.stringify(ETAPES_INITIALES),
        maintenant,
        maintenant,
      );
    return this.lire(Number(lastInsertRowid))!;
  }

  /** Reprend un ticket venu d'un ancien kanban, avec son état et son journal d'origine. */
  importer(projetId: number, t: TicketImporte): Ticket {
    return enTransaction(this.base, () => {
      const { lastInsertRowid } = this.base
        .prepare(
          `INSERT INTO tickets (titre, description, projet_id, colonne, rang, spec_markdown, spec_version, branche, iteration, iteration_max,
             controles_dev, etapes_deploiement, url_preprod, deploye_le, cree_le, modifie_le)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          t.titre,
          t.description,
          projetId,
          t.colonne,
          this.rangEnBas(),
          t.spec,
          t.spec ? 1 : 0,
          t.branche,
          t.iteration,
          Math.max(this.iterationMax, t.iteration),
          JSON.stringify(t.controles),
          JSON.stringify(t.etapesDeploiement),
          t.urlPreprod,
          t.deployeLe,
          t.creeLe,
          t.modifieLe,
        );
      const id = Number(lastInsertRowid);
      const scenario = this.base.prepare(
        'INSERT INTO scenarios (ticket_id, ordre, objectif, etapes, resultat_attendu, resultat) VALUES (?, ?, ?, ?, ?, ?)',
      );
      // Un ticket déjà en ligne a passé sa recette : ses scénarios sont réussis.
      t.scenarios.forEach((s, i) => scenario.run(id, i + 1, s.objectif, s.etapes, s.resultatAttendu, t.colonne === 'done' ? 'reussi' : 'a_tester'));
      const journal = this.base.prepare('INSERT INTO journal (ticket_id, date, type, detail) VALUES (?, ?, ?, ?)');
      for (const e of t.journal) journal.run(id, e.date, e.type, e.detail);
      return this.lire(id)!;
    });
  }

  existeDansProjet(projetId: number, titre: string): boolean {
    return this.base.prepare('SELECT 1 FROM tickets WHERE projet_id = ? AND titre = ?').get(projetId, titre) !== undefined;
  }

  /** Le rang ne bouge pas, sauf si la nature change : le ticket passe alors en bas de son nouveau groupe. */
  modifier(id: number, saisie: SaisieTicket, maintenant: string): Ticket | null {
    this.base
      .prepare('UPDATE tickets SET titre = ?, description = ?, projet_id = ?, rang = CASE WHEN nature = ? THEN rang ELSE ? END, nature = ?, modifie_le = ? WHERE id = ?')
      .run(saisie.titre, saisie.description, saisie.projetId, saisie.nature, this.rangEnBas(), saisie.nature, maintenant, id);
    return this.lire(id);
  }

  /** Rang qui place un ticket en bas de n'importe quel groupe du backlog. */
  private rangEnBas(): number {
    return Number((this.base.prepare('SELECT COALESCE(MAX(rang), 0) + 1 AS r FROM tickets').get() as Ligne).r);
  }

  /** Change la priorité sans toucher à la colonne : le ticket passe en bas de son nouveau groupe. */
  changerPriorite(id: number, priorite: Priorite | null, maintenant: string, journal: EntreeJournal): Ticket {
    return enTransaction(this.base, () => {
      this.base.prepare('UPDATE tickets SET priorite = ?, rang = ?, modifie_le = ? WHERE id = ?').run(priorite, this.rangEnBas(), maintenant, id);
      this.journaliserSansTransaction(id, [journal], maintenant);
      return this.lire(id)!;
    });
  }

  /**
   * Nouvel ordre d'un groupe du backlog : rangs 1, 2, 3 dans l'ordre donné.
   * Le rang ne compte qu'à l'intérieur d'un groupe, la priorité passe avant. Ni journal ni date de modification.
   */
  ordonner(ordre: readonly number[]): void {
    enTransaction(this.base, () => {
      const maj = this.base.prepare('UPDATE tickets SET rang = ? WHERE id = ?');
      ordre.forEach((id, i) => maj.run(i + 1, id));
    });
  }

  /** Autre ticket du projet qui occupe la préprod : en test, ou en cours de déploiement en préprod. */
  occupantPreprod(projetId: number, saufTicketId: number): number | null {
    const ligne = this.base
      .prepare(
        // Un ticket en déploiement garde la préprod : tant que sa fusion n'est pas dans main,
        // le suivant serait testé sans elle et entrerait en conflit au moment de la prod.
        `SELECT id FROM tickets WHERE projet_id = ? AND id != ? AND (colonne IN ('test', 'deploiement') OR run_en_cours = 'preprod')
         ORDER BY modifie_le LIMIT 1`,
      )
      .get(projetId, saufTicketId) as Ligne | undefined;
    return ligne ? Number(ligne.id) : null;
  }

  supprimer(id: number): void {
    this.base.prepare('DELETE FROM tickets WHERE id = ?').run(id);
  }

  /**
   * Enregistre l'état complet d'un ticket issu de la machine à états, avec son journal,
   * et la note QA que la transition a produite, dans la même transaction.
   */
  sauver(ticket: Ticket, journal: EntreeJournal[], noteQa?: SaisieNoteQa): void {
    enTransaction(this.base, () => {
      this.base
        .prepare(
          `UPDATE tickets SET colonne = ?, bloque_motif = ?, bloque_cause = ?, bloque_le = ?, reprise_estimee = ?,
             run_en_cours = ?, spec_markdown = ?, spec_version = ?, design_markdown = ?, url_maquette = ?, design_version = ?,
             branche = ?, iteration = ?, iteration_max = ?,
             controles_dev = ?, etapes_deploiement = ?, url_preprod = ?, version_preprod = ?, brouillon_qa = ?,
             etat_preprod = ?, preprod_depuis = ?,
             version_deployee = ?, deploye_le = ?, modifie_le = ?
           WHERE id = ?`,
        )
        .run(
          ticket.colonne,
          ticket.blocage?.motif ?? null,
          ticket.blocage?.cause ?? null,
          ticket.blocage?.le ?? null,
          ticket.blocage?.repriseEstimee ?? null,
          ticket.runEnCours,
          ticket.spec,
          ticket.specVersion,
          ticket.design,
          ticket.urlMaquette,
          ticket.designVersion,
          ticket.branche,
          ticket.iteration,
          ticket.iterationMax,
          JSON.stringify(ticket.controles),
          JSON.stringify(ticket.etapesDeploiement),
          ticket.urlPreprod,
          ticket.versionPreprod,
          ticket.brouillonQa,
          ticket.etatPreprod,
          ticket.preprodDepuis,
          ticket.versionDeployee,
          ticket.deployeLe,
          ticket.modifieLe,
          ticket.id,
        );
      this.base.prepare('DELETE FROM scenarios WHERE ticket_id = ?').run(ticket.id);
      const insertion = this.base.prepare(
        'INSERT INTO scenarios (ticket_id, ordre, objectif, etapes, resultat_attendu, resultat, observation) VALUES (?, ?, ?, ?, ?, ?, ?)',
      );
      for (const s of ticket.scenarios) {
        insertion.run(ticket.id, s.id, s.objectif, s.etapes, s.resultatAttendu, s.resultat, s.observation);
      }
      if (noteQa) {
        this.base
          .prepare('INSERT INTO notes_qa (ticket_id, date, version, note, scenarios, decision) VALUES (?, ?, ?, ?, ?, ?)')
          .run(ticket.id, noteQa.date, noteQa.version, noteQa.note, JSON.stringify(noteQa.scenarios), noteQa.decision);
      }
      this.journaliserSansTransaction(ticket.id, journal, ticket.modifieLe);
    });
  }

  /**
   * Correction à la main de la spec : seuls les champs de la spec changent, dans la même transaction que le journal.
   * Pas de `sauver` ici, qui réécrirait tout le ticket et pourrait écraser un webhook arrivé entre temps.
   */
  corrigerSpec(id: number, spec: string, version: number, maintenant: string, journal: EntreeJournal): Ticket {
    return enTransaction(this.base, () => {
      this.base.prepare('UPDATE tickets SET spec_markdown = ?, spec_version = ?, modifie_le = ? WHERE id = ?').run(spec, version, maintenant, id);
      this.journaliserSansTransaction(id, [journal], maintenant);
      return this.lire(id)!;
    });
  }

  /** Correction à la main du design : résumé, lien de la maquette et version, avec son entrée de journal. */
  corrigerDesign(id: number, design: string, urlMaquette: string, version: number, maintenant: string, journal: EntreeJournal): Ticket {
    return enTransaction(this.base, () => {
      this.base
        .prepare('UPDATE tickets SET design_markdown = ?, url_maquette = ?, design_version = ?, modifie_le = ? WHERE id = ?')
        .run(design, urlMaquette, version, maintenant, id);
      this.journaliserSansTransaction(id, [journal], maintenant);
      return this.lire(id)!;
    });
  }

  /** Ajoute un commentaire avec son entrée de journal. Le ticket est daté de cette activité. */
  ajouterCommentaire(ticketId: number, sujet: SujetCommentaire, contenu: string, maintenant: string, journal: EntreeJournal): Ticket {
    return enTransaction(this.base, () => {
      this.base
        .prepare('INSERT INTO commentaires (ticket_id, sujet, texte, cree_le) VALUES (?, ?, ?, ?)')
        .run(ticketId, sujet, contenu, maintenant);
      this.base.prepare('UPDATE tickets SET modifie_le = ? WHERE id = ?').run(maintenant, ticketId);
      this.journaliserSansTransaction(ticketId, [journal], maintenant);
      return this.lire(ticketId)!;
    });
  }

  /** Supprime un commentaire du ticket, avec son entrée de journal. */
  supprimerCommentaire(ticketId: number, commentaireId: number, maintenant: string, journal: EntreeJournal): Ticket {
    return enTransaction(this.base, () => {
      this.base.prepare('DELETE FROM commentaires WHERE id = ? AND ticket_id = ?').run(commentaireId, ticketId);
      this.base.prepare('UPDATE tickets SET modifie_le = ? WHERE id = ?').run(maintenant, ticketId);
      this.journaliserSansTransaction(ticketId, [journal], maintenant);
      return this.lire(ticketId)!;
    });
  }

  /** Note les commentaires comme transmis à une session Claude. Seuls ceux encore en attente changent. */
  marquerCommentairesTransmis(ticketId: number, ids: number[], maintenant: string, journal: EntreeJournal): void {
    enTransaction(this.base, () => {
      const marque = this.base.prepare('UPDATE commentaires SET pris_en_compte_le = ? WHERE id = ? AND ticket_id = ? AND pris_en_compte_le IS NULL');
      for (const id of ids) marque.run(maintenant, id, ticketId);
      this.journaliserSansTransaction(ticketId, [journal], maintenant);
    });
  }

  /** Résultat et observation d'un scénario, avec l'entrée de journal éventuelle. */
  noterScenario(ticketId: number, ordre: number, resultat: ResultatScenario, observation: string, maintenant: string, journal: EntreeJournal[]): boolean {
    return enTransaction(this.base, () => {
      const { changes } = this.base
        .prepare('UPDATE scenarios SET resultat = ?, observation = ? WHERE ticket_id = ? AND ordre = ?')
        .run(resultat, observation, ticketId, ordre);
      if (Number(changes) === 0) return false;
      // La recette est rattachée à la version testée : une préprod reconstruite ensuite se voit sur la carte.
      this.base.prepare('UPDATE tickets SET modifie_le = ?, version_recette = version_preprod WHERE id = ?').run(maintenant, ticketId);
      this.journaliserSansTransaction(ticketId, journal, maintenant);
      return true;
    });
  }

  /** Brouillon de la note QA : seul ce champ change, sans toucher au reste du ticket. */
  ecrireBrouillonQa(ticketId: number, note: string): void {
    this.base.prepare('UPDATE tickets SET brouillon_qa = ? WHERE id = ?').run(note, ticketId);
  }

  journaliser(ticketId: number, entrees: EntreeJournal[], date: string): void {
    enTransaction(this.base, () => this.journaliserSansTransaction(ticketId, entrees, date));
  }

  private journaliserSansTransaction(ticketId: number, entrees: EntreeJournal[], date: string): void {
    const insertion = this.base.prepare('INSERT INTO journal (ticket_id, date, type, detail) VALUES (?, ?, ?, ?)');
    for (const e of entrees) insertion.run(ticketId, date, e.type, e.detail);
  }

  journal(ticketId: number): EvenementJournal[] {
    const lignes = this.base.prepare('SELECT * FROM journal WHERE ticket_id = ? ORDER BY date, id').all(ticketId) as Ligne[];
    return lignes.map((l) => ({
      id: Number(l.id),
      ticketId: Number(l.ticket_id),
      date: String(l.date),
      type: l.type as EvenementJournal['type'],
      detail: String(l.detail),
    }));
  }
}

export class DepotRuns {
  constructor(private readonly base: Base) {}

  /** Crée un run de livraison et abandonne les runs encore ouverts de la même livraison. */
  ouvrirPourLivraison(livraisonId: number, type: 'preprod' | 'deploiement', maintenant: string): Run {
    const id = randomUUID();
    enTransaction(this.base, () => {
      this.base.prepare("UPDATE runs SET statut = 'abandonne', fin = ? WHERE livraison_id = ? AND statut = 'en_cours'").run(maintenant, livraisonId);
      this.base
        .prepare("INSERT INTO runs (id, livraison_id, type, statut, debut, derniere_nouvelle) VALUES (?, ?, ?, 'en_cours', ?, ?)")
        .run(id, livraisonId, type, maintenant, maintenant);
    });
    return this.lire(id)!;
  }

  /** Crée un run et abandonne les runs encore ouverts du ticket : seul le dernier compte. */
  ouvrir(ticketId: number, type: TypeRun, maintenant: string): Run {
    const id = randomUUID();
    enTransaction(this.base, () => {
      this.base
        .prepare("UPDATE runs SET statut = 'abandonne', fin = ? WHERE ticket_id = ? AND statut = 'en_cours'")
        .run(maintenant, ticketId);
      this.base
        .prepare("INSERT INTO runs (id, ticket_id, type, statut, debut, derniere_nouvelle) VALUES (?, ?, ?, 'en_cours', ?, ?)")
        .run(id, ticketId, type, maintenant, maintenant);
    });
    return this.lire(id)!;
  }

  /** Note un signe de vie du run (webhook reçu). */
  signalerNouvelle(id: string, maintenant: string): void {
    this.base.prepare("UPDATE runs SET derniere_nouvelle = ? WHERE id = ? AND statut = 'en_cours'").run(maintenant, id);
  }

  /** Runs encore ouverts dont la dernière nouvelle est antérieure à la date donnée. */
  silencieuxDepuis(limite: string): Run[] {
    const lignes = this.base
      .prepare("SELECT id FROM runs WHERE statut = 'en_cours' AND derniere_nouvelle < ? ORDER BY derniere_nouvelle")
      .all(limite) as Ligne[];
    return lignes.map((l) => this.lire(String(l.id))!);
  }

  lire(id: string): Run | null {
    const l = this.base.prepare('SELECT * FROM runs WHERE id = ?').get(id) as Ligne | undefined;
    if (!l) return null;
    return {
      id: String(l.id),
      ticketId: l.ticket_id === null ? null : Number(l.ticket_id),
      livraisonId: l.livraison_id === null ? null : Number(l.livraison_id),
      type: l.type as TypeRun,
      statut: l.statut as StatutRun,
      urlSession: texte(l.url_session),
      debut: String(l.debut),
      derniereNouvelle: String(l.derniere_nouvelle),
      fin: texte(l.fin),
    };
  }

  definirSession(id: string, url: string): void {
    this.base.prepare('UPDATE runs SET url_session = ? WHERE id = ?').run(url, id);
  }

  clore(id: string, statut: Exclude<StatutRun, 'en_cours'>, maintenant: string): void {
    this.base.prepare("UPDATE runs SET statut = ?, fin = ? WHERE id = ? AND statut = 'en_cours'").run(statut, maintenant, id);
  }
}

export class DepotProjets {
  constructor(private readonly base: Base) {}

  lister(): Projet[] {
    const lignes = this.base.prepare('SELECT * FROM projets ORDER BY nom').all() as Ligne[];
    return lignes.map((l) => ({
      id: Number(l.id),
      nom: String(l.nom),
      depot: texte(l.depot),
      urlPreprod: texte(l.url_preprod),
      urlProd: texte(l.url_prod),
      branchePrincipale: String(l.branche_principale),
      livraisonsGroupees: Number(l.livraisons_groupees) === 1,
      assemblageDemande: Number(l.assemblage_demande) === 1,
    }));
  }

  noterAssemblageDemande(id: number, demande: boolean): void {
    this.base.prepare('UPDATE projets SET assemblage_demande = ? WHERE id = ?').run(demande ? 1 : 0, id);
  }

  existe(id: number): boolean {
    return this.base.prepare('SELECT 1 FROM projets WHERE id = ?').get(id) !== undefined;
  }

  lire(id: number): Projet | null {
    return this.lister().find((p) => p.id === id) ?? null;
  }

  parNom(nom: string): Projet | null {
    return this.lister().find((p) => p.nom === nom) ?? null;
  }
}

export class DepotQuota {
  constructor(private readonly base: Base) {}

  lire(): Quota {
    const l = this.base.prepare('SELECT * FROM quota WHERE id = 1').get() as Ligne;
    return {
      pourcentageSemaine: Number(l.pourcentage_semaine),
      epuise: Number(l.epuise) === 1,
      repriseEstimee: texte(l.reprise_estimee),
      misAJourLe: String(l.mis_a_jour_le),
    };
  }

  ecrire(quota: Omit<Quota, 'misAJourLe'>, maintenant: string): Quota {
    this.base
      .prepare('UPDATE quota SET pourcentage_semaine = ?, epuise = ?, reprise_estimee = ?, mis_a_jour_le = ? WHERE id = 1')
      .run(Math.max(0, Math.min(100, Math.round(quota.pourcentageSemaine))), quota.epuise ? 1 : 0, quota.repriseEstimee, maintenant);
    return this.lire();
  }
}

/** Livraisons d'un projet basculé : assemblages de la préprod et paquets envoyés en prod. */
export class DepotLivraisons {
  constructor(private readonly base: Base) {}

  creer(projetId: number, tickets: Omit<TicketDeLivraison, 'inclus' | 'motif'>[], maintenant: string): Livraison {
    return enTransaction(this.base, () => {
      const { lastInsertRowid } = this.base
        .prepare("INSERT INTO livraisons (projet_id, statut, cree_le, mis_a_jour_le) VALUES (?, 'assemblage', ?, ?)")
        .run(projetId, maintenant, maintenant);
      const id = Number(lastInsertRowid);
      const insertion = this.base.prepare('INSERT INTO livraison_tickets (livraison_id, ticket_id, ordre, titre, nature, branche) VALUES (?, ?, ?, ?, ?, ?)');
      for (const t of tickets) insertion.run(id, t.ticketId, t.ordre, t.titre, t.nature, t.branche);
      return this.lire(id)!;
    });
  }

  lire(id: number): Livraison | null {
    const l = this.base.prepare('SELECT * FROM livraisons WHERE id = ?').get(id) as Ligne | undefined;
    if (!l) return null;
    const tickets = this.base.prepare('SELECT * FROM livraison_tickets WHERE livraison_id = ? ORDER BY ordre').all(id) as Ligne[];
    return versLivraison(l, tickets);
  }

  /** Livraisons du projet, la plus récente en premier. */
  lister(projetId: number): Livraison[] {
    const lignes = this.base.prepare('SELECT id FROM livraisons WHERE projet_id = ? ORDER BY id DESC').all(projetId) as Ligne[];
    return lignes.map((l) => this.lire(Number(l.id))!);
  }

  /** Version actuellement en ligne en préprod, ou null. */
  enLigne(projetId: number): Livraison | null {
    const l = this.base.prepare("SELECT id FROM livraisons WHERE projet_id = ? AND statut = 'preprod' ORDER BY id DESC LIMIT 1").get(projetId) as Ligne | undefined;
    return l ? this.lire(Number(l.id)) : null;
  }

  /** Assemblage ou mise en prod en cours (ou mise en prod en échec, qui attend Relancer). */
  enCours(projetId: number, statuts: readonly StatutLivraison[]): Livraison | null {
    const marques = statuts.map(() => '?').join(', ');
    const l = this.base
      .prepare(`SELECT id FROM livraisons WHERE projet_id = ? AND statut IN (${marques}) ORDER BY id DESC LIMIT 1`)
      .get(projetId, ...statuts) as Ligne | undefined;
    return l ? this.lire(Number(l.id)) : null;
  }

  sauver(l: Livraison): Livraison {
    enTransaction(this.base, () => {
      this.base
        .prepare(
          `UPDATE livraisons SET numero = ?, statut = ?, version = ?, base = ?, url_preprod = ?, notes = ?, motif_echec = ?, etapes = ?,
             mis_a_jour_le = ?, livree_le = ? WHERE id = ?`,
        )
        .run(l.numero, l.statut, l.version, l.base, l.urlPreprod, l.notes, l.motifEchec, l.etapes ? JSON.stringify(l.etapes) : null, l.misAJourLe, l.livreeLe, l.id);
      const maj = this.base.prepare('UPDATE livraison_tickets SET inclus = ?, motif = ? WHERE livraison_id = ? AND ticket_id = ?');
      for (const t of l.tickets) maj.run(t.inclus === null ? null : t.inclus ? 1 : 0, t.motif, l.id, t.ticketId);
    });
    return this.lire(l.id)!;
  }
}

function versLivraison(l: Ligne, tickets: Ligne[]): Livraison {
  return {
    id: Number(l.id),
    projetId: Number(l.projet_id),
    numero: l.numero === null ? null : Number(l.numero),
    statut: l.statut as StatutLivraison,
    version: texte(l.version),
    base: texte(l.base),
    urlPreprod: texte(l.url_preprod),
    notes: texte(l.notes),
    motifEchec: texte(l.motif_echec),
    etapes: l.etapes ? JSON.parse(String(l.etapes)) : null,
    creeLe: String(l.cree_le),
    misAJourLe: String(l.mis_a_jour_le),
    livreeLe: texte(l.livree_le),
    tickets: tickets.map((t) => ({
      ticketId: Number(t.ticket_id),
      ordre: Number(t.ordre),
      titre: String(t.titre),
      nature: t.nature as Nature,
      branche: String(t.branche),
      inclus: t.inclus === null ? null : Number(t.inclus) === 1,
      motif: texte(t.motif),
    })),
  };
}

export interface Depots {
  tickets: DepotTickets;
  livraisons: DepotLivraisons;
  runs: DepotRuns;
  projets: DepotProjets;
  quota: DepotQuota;
}

export function creerDepots(base: Base, iterationMax: number): Depots {
  return {
    tickets: new DepotTickets(base, iterationMax),
    livraisons: new DepotLivraisons(base),
    runs: new DepotRuns(base),
    projets: new DepotProjets(base),
    quota: new DepotQuota(base),
  };
}
