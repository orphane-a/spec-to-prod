import { z } from 'zod';
import { avertissements, brancheValide, membresPreprod, memeVersion, notesDeVersion, prochainNumero, raisonsDeRefus, transitionLivraison, type EvenementLivraison, type EvenementPipelineLivraison, type Livraison, brancheABouge, ticketsAAssembler } from '../domaine/livraison';
import type { Evenement, Ticket } from '../domaine/types';
import type { Depots, Projet } from './base/depots';
import type { Diffuseur } from './diffuseur';
import { ErreurMetier, introuvable } from './erreurs';
import type { ExecuteurPipeline } from './relais/executeur';
import type { CrochetLivraisons, Horloge, ServiceTickets } from './service-tickets';

/** Panneau Préprod d'un projet basculé. */
export interface EtatPreprod {
  projetId: number;
  enLigne: Livraison | null;
  /** Assemblage ou mise en prod en cours, ou mise en prod en échec qui attend Relancer. */
  enCours: Livraison | null;
  assemblageDemande: boolean;
  /** Tickets de la préprod, dans l'ordre d'assemblage. */
  membres: number[];
  /** Tickets En test retirés ou écartés. */
  hors: number[];
  raisons: string[];
  avertissements: string[];
  historique: Livraison[];
}

const confirmationSchema = z.object({ confirmation: z.boolean().default(false) });

/** Statuts pendant lesquels un nouvel assemblage attend. */
const OCCUPE = ['assemblage', 'prod', 'echec_prod'] as const;

/**
 * Livraisons groupées (tâche C) : un seul assemblage à la fois par projet, une demande de plus au maximum,
 * et une livraison envoie en prod exactement la version testée. Chaque ticket passe par la machine à états.
 */
export class ServiceLivraisons implements CrochetLivraisons {
  constructor(
    private readonly depots: Depots,
    private readonly tickets: ServiceTickets,
    private readonly executeur: ExecuteurPipeline,
    private readonly diffuseur: Diffuseur,
    private readonly horloge: Horloge,
  ) {}

  async membresChanges(projetId: number): Promise<void> {
    await this.demanderAssemblage(projetId);
  }

  /** Assemble la préprod maintenant, ou note la demande si un assemblage ou une mise en prod tourne. */
  async demanderAssemblage(projetId: number): Promise<void> {
    const projet = this.projet(projetId);
    if (!projet.livraisonsGroupees) return;
    if (this.depots.livraisons.enCours(projetId, OCCUPE)) {
      this.depots.projets.noterAssemblageDemande(projetId, true);
      this.publier(projetId);
      return;
    }
    this.depots.projets.noterAssemblageDemande(projetId, false);
    // Une branche au nom refusé ferait échouer tout l'assemblage : son ticket est écarté d'avance.
    for (const ticket of membresPreprod(this.depots.tickets.lister(), projetId)) {
      if (ticket.branche !== null && brancheValide(ticket.branche)) continue;
      const evenement = evenementPourTicket(ticket, false, `La branche « ${ticket.branche ?? 'aucune'} » ne peut pas être assemblée : nom refusé par le pipeline.`, null);
      if (evenement) await this.appliquerSansEchouer(ticket.id, evenement);
    }
    const membres = membresPreprod(this.depots.tickets.lister(), projetId);
    // Préprod vide et rien en ligne : rien à reconstruire.
    if (membres.length === 0 && !this.depots.livraisons.enLigne(projetId)) {
      this.publier(projetId);
      return;
    }
    const maintenant = this.horloge();
    const livraison = this.depots.livraisons.creer(
      projetId,
      membres.map((t, i) => ({ ticketId: t.id, ordre: i + 1, titre: t.titre, nature: t.nature, branche: t.branche ?? '' })),
      maintenant,
    );
    this.publier(projetId);
    await this.lancer(livraison, projet, 'preprod');
  }

  /** Fin ou avancement d'un run de livraison, reçu par webhook signé. */
  async recevoir(runId: string, evenement: EvenementPipelineLivraison): Promise<{ ignore: boolean; raison?: string; statut?: string }> {
    const run = this.depots.runs.lire(runId);
    if (!run || run.livraisonId === null) throw introuvable('Run');
    if (run.statut !== 'en_cours') return { ignore: true, raison: 'Run déjà clos.' };
    const avant = this.depots.livraisons.lire(run.livraisonId)!;
    const attendu = run.type === 'preprod' ? 'assemblage' : 'prod';
    if (avant.statut !== attendu) {
      this.depots.runs.clore(run.id, 'abandonne', this.horloge());
      return { ignore: true, raison: 'Run périmé : la livraison a changé d’étape.' };
    }
    if (run.type === 'preprod' && (evenement.type === 'ETAPE_DEPLOIEMENT' || evenement.type === 'DEPLOIEMENT_TERMINE')) {
      throw new ErreurMetier(400, 'EVENEMENT_REFUSE', `Événement ${evenement.type} non accepté pendant un assemblage.`);
    }
    if (run.type === 'deploiement' && evenement.type === 'PREPROD_ASSEMBLEE') {
      throw new ErreurMetier(400, 'EVENEMENT_REFUSE', 'Événement PREPROD_ASSEMBLEE non accepté pendant une mise en prod.');
    }
    this.depots.runs.signalerNouvelle(run.id, this.horloge());

    let resultat = transitionLivraison(avant, versEvenementLivraison(evenement), this.horloge());
    // La prod n'affiche pas le commit testé : c'est un échec, jamais une réussite.
    if (!resultat.ok && evenement.type === 'DEPLOIEMENT_TERMINE') {
      resultat = transitionLivraison(avant, { type: 'ECHEC', motif: resultat.message }, this.horloge());
    }
    if (!resultat.ok) throw new ErreurMetier(409, 'CONDITION_NON_REMPLIE', resultat.message);
    const livraison = this.depots.livraisons.sauver(resultat.livraison);

    switch (livraison.statut) {
      case 'preprod':
        this.depots.runs.clore(run.id, 'termine', this.horloge());
        await this.preprodEnLigne(livraison);
        break;
      case 'echec_assemblage':
        this.depots.runs.clore(run.id, 'echoue', this.horloge());
        await this.assemblageEchoue(livraison);
        break;
      case 'prod':
        if (evenement.type === 'ETAPE_DEPLOIEMENT') await this.pourChaqueTicketLivre(livraison, { type: 'ETAPE_DEPLOIEMENT', etapes: evenement.etapes });
        break;
      case 'livree':
        this.depots.runs.clore(run.id, 'termine', this.horloge());
        await this.pourChaqueTicketLivre(livraison, { type: 'DEPLOIEMENT_TERMINE', version: (livraison.version ?? '').slice(0, 7) });
        break;
      case 'echec_prod':
        if (avant.statut === 'assemblage') {
          // Reconstruction d'une livraison refusée : ses tickets sont déjà bloqués en Déploiement en prod.
          this.depots.runs.clore(run.id, evenement.type === 'ECHEC' ? 'echoue' : 'termine', this.horloge());
          this.journaliserLivres(livraison, `Livraison ${livraison.numero} : ${livraison.motifEchec}`);
          break;
        }
        this.depots.runs.clore(run.id, 'echoue', this.horloge());
        await this.pourChaqueTicketLivre(livraison, { type: 'ECHEC', motif: `Livraison ${livraison.numero} : ${livraison.motifEchec}` });
        break;
    }
    this.publier(livraison.projetId);
    if (livraison.statut !== 'prod') await this.rejouerDemande(livraison.projetId);
    return { ignore: false, statut: livraison.statut };
  }

  async signalerSilence(runId: string, motif: string): Promise<boolean> {
    try {
      const r = await this.recevoir(runId, { type: 'ECHEC', motif });
      return !r.ignore;
    } catch {
      this.depots.runs.clore(runId, 'abandonne', this.horloge());
      return false;
    }
  }

  /** Livre en prod tout ce qui est dans la préprod en ligne, après la confirmation d'Anne. */
  async livrer(projetId: number, corps: unknown): Promise<EtatPreprod> {
    const { confirmation } = confirmationSchema.parse(corps ?? {});
    if (!confirmation) throw new ErreurMetier(409, 'CONDITION_NON_REMPLIE', 'La mise en prod demande votre confirmation explicite.');
    const projet = this.projet(projetId);
    if (!projet.livraisonsGroupees) throw new ErreurMetier(409, 'CONDITION_NON_REMPLIE', 'Ce projet ne livre pas par paquet.');
    const etat = this.etat(projetId);
    if (etat.raisons.length > 0) throw new ErreurMetier(409, 'CONDITION_NON_REMPLIE', etat.raisons.join(' '));
    const enLigne = etat.enLigne!;

    // La prod reçoit le commit testé par avance rapide : la branche principale ne doit pas avoir bougé.
    let principale: string | null = null;
    try {
      principale = await this.executeur.lireBranchePrincipale(projet);
    } catch {
      // Lecture impossible (droits du jeton, réseau) : le pipeline refait ce contrôle avant de fusionner.
    }
    if (principale !== null && !memeVersion(principale, enLigne.base)) {
      this.depots.projets.noterAssemblageDemande(projetId, false);
      await this.reassembler(projet);
      throw new ErreurMetier(
        409,
        'BRANCHE_PRINCIPALE_MODIFIEE',
        'La branche principale a bougé depuis l’assemblage : la préprod est reconstruite. Vérifiez la nouvelle version, puis confirmez de nouveau.',
      );
    }

    const numero = prochainNumero(this.depots.livraisons.lister(projetId));
    const inclus = enLigne.tickets.filter((t) => t.inclus);
    const resultat = transitionLivraison(enLigne, { type: 'LIVRER', numero, notes: notesDeVersion(inclus.map((t) => ({ id: t.ticketId, titre: t.titre, nature: t.nature }))) }, this.horloge());
    if (!resultat.ok) throw new ErreurMetier(409, 'CONDITION_NON_REMPLIE', resultat.message);
    const livraison = this.depots.livraisons.sauver(resultat.livraison);
    for (const t of inclus) {
      await this.tickets.appliquerPourLivraison(t.ticketId, { type: 'DEPLOYER_PROD', confirmation: true, livraison: numero }, 'utilisatrice');
    }
    await this.lancer(livraison, projet, 'deploiement');
    return this.etat(projetId);
  }

  /**
   * Après un échec de mise en prod : une seule relance pour toute la livraison.
   * Si la branche principale a bougé depuis l'assemblage, la relance reconstruit d'abord la préprod
   * avec les tickets livrés ; la nouvelle version attend un nouveau Relancer avant la prod.
   */
  async relancer(livraisonId: number): Promise<EtatPreprod> {
    const avant = this.depots.livraisons.lire(livraisonId);
    if (!avant) throw introuvable('Livraison');
    if (avant.statut === 'echec_prod' && (await this.principaleABouge(avant))) return this.reconstruire(avant);
    const resultat = transitionLivraison(avant, { type: 'RELANCER' }, this.horloge());
    if (!resultat.ok) throw new ErreurMetier(409, 'CONDITION_NON_REMPLIE', 'Seule une livraison en échec de mise en prod se relance.');
    const livraison = this.depots.livraisons.sauver(resultat.livraison);
    for (const t of livraison.tickets.filter((x) => x.inclus)) {
      const ticket = this.depots.tickets.lire(t.ticketId);
      if (ticket?.colonne === 'deploiement' && ticket.blocage) {
        await this.tickets.appliquerPourLivraison(t.ticketId, { type: 'RELANCER', livraison: livraison.numero! }, 'utilisatrice');
      }
    }
    await this.lancer(livraison, this.projet(livraison.projetId), 'deploiement');
    return this.etat(livraison.projetId);
  }

  /** Le motif du pipeline le dit, ou le kanban le constate : la branche principale n'est plus sur la base ni sur la version. */
  private async principaleABouge(livraison: Livraison): Promise<boolean> {
    if (brancheABouge(livraison.motifEchec)) return true;
    try {
      const principale = await this.executeur.lireBranchePrincipale(this.projet(livraison.projetId));
      return !memeVersion(principale, livraison.base) && !memeVersion(principale, livraison.version);
    } catch {
      // Lecture impossible : la relance part en prod, et le pipeline refera le contrôle avant de fusionner.
      return false;
    }
  }

  /** Reconstruit la préprod d'une livraison refusée. Les tickets restent en Déploiement en prod, bloqués. */
  private async reconstruire(avant: Livraison): Promise<EtatPreprod> {
    const resultat = transitionLivraison(avant, { type: 'REASSEMBLER' }, this.horloge());
    if (!resultat.ok) throw new ErreurMetier(409, 'CONDITION_NON_REMPLIE', resultat.message);
    const livraison = this.depots.livraisons.sauver(resultat.livraison);
    this.journaliserLivres(livraison, `Livraison ${livraison.numero} : la branche principale a bougé, la préprod est reconstruite avec les tickets livrés.`);
    this.publier(livraison.projetId);
    await this.lancer(livraison, this.projet(livraison.projetId), 'preprod');
    return this.etat(livraison.projetId);
  }

  private journaliserLivres(livraison: Livraison, detail: string): void {
    for (const t of ticketsAAssembler(livraison)) {
      if (this.depots.tickets.lire(t.ticketId)) this.depots.tickets.journaliser(t.ticketId, [{ type: 'deploiement', detail }], this.horloge());
    }
  }

  etat(projetId: number): EtatPreprod {
    const projet = this.projet(projetId);
    const tous = this.depots.tickets.lister();
    const membres = membresPreprod(tous, projetId);
    const enLigne = this.depots.livraisons.enLigne(projetId);
    const enCours = this.depots.livraisons.enCours(projetId, OCCUPE);
    const historique = this.depots.livraisons.lister(projetId).filter((l) => l.numero !== null);
    const raisons = raisonsDeRefus({
      membres,
      enLigne,
      assemblageEnCours: enCours?.statut === 'assemblage',
      assemblageDemande: projet.assemblageDemande,
      prodEnCours: enCours !== null && enCours.statut !== 'assemblage',
    });
    return {
      projetId,
      enLigne,
      enCours,
      assemblageDemande: projet.assemblageDemande,
      membres: membres.map((t) => t.id),
      hors: tous.filter((t) => t.projetId === projetId && t.colonne === 'test' && t.etatPreprod === 'hors').map((t) => t.id),
      raisons,
      avertissements: avertissements(membres),
      historique,
    };
  }

  private projet(projetId: number): Projet {
    const projet = this.depots.projets.lire(projetId);
    if (!projet) throw introuvable('Projet');
    return projet;
  }

  /** Nouvel assemblage même si la liste n'a pas changé (branche principale modifiée). */
  private async reassembler(projet: Projet): Promise<void> {
    await this.demanderAssemblage(projet.id);
  }

  private async rejouerDemande(projetId: number): Promise<void> {
    const projet = this.projet(projetId);
    if (projet.assemblageDemande && !this.depots.livraisons.enCours(projetId, OCCUPE)) await this.demanderAssemblage(projetId);
  }

  private async lancer(livraison: Livraison, projet: Projet, type: 'preprod' | 'deploiement'): Promise<void> {
    const run = this.depots.runs.ouvrirPourLivraison(livraison.id, type, this.horloge());
    const tickets = livraison.tickets.map((t) => this.depots.tickets.lire(t.ticketId)).filter((t): t is Ticket => t !== null);
    try {
      const reponse = await this.executeur.lancerLivraison({ run, livraison, projet, tickets });
      if (reponse.urlSession) this.depots.runs.definirSession(run.id, reponse.urlSession);
    } catch (erreur) {
      await this.recevoir(run.id, { type: 'ECHEC', motif: `Le lancement a échoué : ${erreur instanceof Error ? erreur.message : String(erreur)}` });
    }
  }

  /** La nouvelle version de la préprod est en ligne : chaque ticket passe par la machine à états. */
  private async preprodEnLigne(livraison: Livraison): Promise<void> {
    for (const ancienne of this.depots.livraisons.lister(livraison.projetId)) {
      if (ancienne.id !== livraison.id && ancienne.statut === 'preprod') {
        const r = transitionLivraison(ancienne, { type: 'REMPLACER' }, this.horloge());
        if (r.ok) this.depots.livraisons.sauver(r.livraison);
      }
    }
    for (const t of livraison.tickets) {
      const ticket = this.depots.tickets.lire(t.ticketId);
      if (!ticket) continue;
      const evenement = evenementPourTicket(ticket, t.inclus === true, t.motif, livraison);
      if (evenement) await this.appliquerSansEchouer(ticket.id, evenement);
    }
  }

  /** Assemblage en échec : la préprod en ligne ne change pas ; les tickets qui l'attendaient sont bloqués ou sortis. */
  private async assemblageEchoue(livraison: Livraison): Promise<void> {
    const motif = `La préprod n’a pas pu être reconstruite : ${livraison.motifEchec}`;
    for (const t of livraison.tickets) {
      const ticket = this.depots.tickets.lire(t.ticketId);
      if (!ticket || ticket.etatPreprod !== 'attente') continue;
      const evenement: Evenement = ticket.colonne === 'dev' ? { type: 'ECHEC', motif } : { type: 'PREPROD_ECARTE', motif };
      await this.appliquerSansEchouer(ticket.id, evenement);
    }
  }

  private async pourChaqueTicketLivre(livraison: Livraison, evenement: Evenement): Promise<void> {
    for (const t of livraison.tickets.filter((x) => x.inclus)) {
      const ticket = this.depots.tickets.lire(t.ticketId);
      if (ticket?.colonne !== 'deploiement' || ticket.runEnCours !== 'deploiement') continue;
      await this.appliquerSansEchouer(ticket.id, evenement);
    }
  }

  /** Un ticket qui a bougé entre temps (supprimé, renvoyé) ne doit pas bloquer les autres. */
  private async appliquerSansEchouer(id: number, evenement: Evenement): Promise<void> {
    try {
      await this.tickets.appliquerPourLivraison(id, evenement, 'systeme');
    } catch (erreur) {
      if (!(erreur instanceof ErreurMetier)) throw erreur;
      this.depots.tickets.journaliser(id, [{ type: 'deploiement', detail: `Livraison : ${erreur.message}` }], this.horloge());
    }
  }

  private publier(projetId: number): void {
    this.diffuseur.publier({ type: 'preprod', projetId });
  }
}

function versEvenementLivraison(e: EvenementPipelineLivraison): EvenementLivraison {
  if (e.type === 'ECHEC') return { type: 'ECHEC', motif: e.motif };
  return e;
}

/** Ce que la nouvelle version de la préprod change pour un ticket, selon où il en est. */
function evenementPourTicket(ticket: Ticket, inclus: boolean, motif: string | null, livraison: Livraison | null): Evenement | null {
  const enAttenteDev = ticket.colonne === 'dev' && ticket.runEnCours === 'preprod' && ticket.etatPreprod === 'attente';
  const enTest = ticket.colonne === 'test' && (ticket.etatPreprod === 'attente' || ticket.etatPreprod === 'incluse');
  if (inclus && livraison) {
    const url = livraison.urlPreprod!;
    const version = (livraison.version ?? '').slice(0, 7);
    if (enAttenteDev) return { type: 'PREPROD_DEPLOYEE', urlPreprod: url, version };
    if (enTest) return { type: 'PREPROD_MISE_A_JOUR', urlPreprod: url, version };
    return null;
  }
  const raison = motif ?? 'Conflit avec la branche principale ou un autre ticket.';
  const suite = /^Conflit avec #/.test(raison) ? 'Relancez le une fois l’autre ticket livré : Claude remettra sa branche à jour.' : 'Relancez le : Claude remettra sa branche à jour.';
  if (enAttenteDev) return { type: 'ECHEC', motif: `Écarté de la préprod : ${raison} ${suite}`, conflit: true };
  if (enTest) return { type: 'PREPROD_ECARTE', motif: raison };
  return null;
}
