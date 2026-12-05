import { describe, expect, it } from 'vitest';
import {
  avertissements,
  brancheABouge,
  brancheValide,
  MOTIF_PREPROD_RECONSTRUITE,
  membresPreprod,
  memeVersion,
  notesDeVersion,
  prochainNumero,
  raisonsDeRefus,
  recetteSurAncienneVersion,
  ticketsAAssembler,
  transitionLivraison,
  type EvenementLivraison,
  type Livraison,
  type StatutLivraison,
  STATUTS_LIVRAISON,
} from '../../src/domaine/livraison';
import { transition, MESSAGE_LIVRAISON_GROUPEE, MESSAGE_RELANCE_LIVRAISON } from '../../src/domaine/machine-etats';
import { CTX, MAINTENANT, SCENARIOS, SCENARIOS_AVEC_ECHEC, SCENARIOS_ENREGISTRES, TOUT_VERT, ticket } from './fixtures';

const livraison = (partiel: Partial<Livraison> = {}): Livraison => ({
  id: 1,
  projetId: 1,
  numero: null,
  statut: 'assemblage',
  version: null,
  base: null,
  urlPreprod: null,
  notes: null,
  motifEchec: null,
  etapes: null,
  creeLe: MAINTENANT,
  misAJourLe: MAINTENANT,
  livreeLe: null,
  tickets: [
    { ticketId: 12, ordre: 1, titre: 'Fiche', nature: 'fonctionnalite', branche: 'claude/12-fiche', inclus: null, motif: null },
    { ticketId: 13, ordre: 2, titre: 'Page blanche', nature: 'bug', branche: 'claude/13-page', inclus: null, motif: null },
  ],
  ...partiel,
});

const assemblee: EvenementLivraison = {
  type: 'PREPROD_ASSEMBLEE',
  urlPreprod: 'https://preprod.exemple.fr',
  version: 'abc1234def',
  base: 'fff0000aaa',
  inclus: [12],
  ecartes: [{ ticket: 13, motif: 'Conflit avec le ticket 12.', fichiers: ['src/app.ts'] }],
};

const EVENEMENTS: Record<EvenementLivraison['type'], EvenementLivraison> = {
  PREPROD_ASSEMBLEE: assemblee,
  REMPLACER: { type: 'REMPLACER' },
  LIVRER: { type: 'LIVRER', numero: 1, notes: 'Fonctionnalités' },
  ETAPE_DEPLOIEMENT: { type: 'ETAPE_DEPLOIEMENT', etapes: { fusion: 'vert', envoi: 'en_cours', verification: 'en_attente' } },
  DEPLOIEMENT_TERMINE: { type: 'DEPLOIEMENT_TERMINE', version: 'abc1234' },
  ECHEC: { type: 'ECHEC', motif: 'Le serveur ne répond pas.' },
  RELANCER: { type: 'RELANCER' },
  REASSEMBLER: { type: 'REASSEMBLER' },
};

const PERMIS: Record<EvenementLivraison['type'], StatutLivraison[]> = {
  PREPROD_ASSEMBLEE: ['assemblage'],
  REMPLACER: ['preprod'],
  LIVRER: ['preprod'],
  ETAPE_DEPLOIEMENT: ['prod'],
  DEPLOIEMENT_TERMINE: ['prod'],
  ECHEC: ['assemblage', 'prod'],
  RELANCER: ['echec_prod'],
  REASSEMBLER: ['echec_prod'],
};

describe('statuts d’une livraison', () => {
  for (const [type, evenement] of Object.entries(EVENEMENTS) as [EvenementLivraison['type'], EvenementLivraison][]) {
    for (const statut of STATUTS_LIVRAISON) {
      const attendu = PERMIS[type].includes(statut);
      it(`${type} depuis ${statut} : ${attendu ? 'autorisé' : 'refusé'}`, () => {
        const avant = livraison({ statut, version: 'abc1234def', tickets: livraison().tickets.map((t) => ({ ...t, inclus: true })) });
        expect(transitionLivraison(avant, evenement, MAINTENANT).ok).toBe(attendu);
      });
    }
  }

  it('l’assemblage enregistre version, base, inclus et écartés avec les fichiers en cause', () => {
    const r = transitionLivraison(livraison(), assemblee, MAINTENANT);
    expect(r.ok && r.livraison).toMatchObject({ statut: 'preprod', version: 'abc1234def', base: 'fff0000aaa' });
    expect(r.ok && r.livraison.tickets.map((t) => [t.ticketId, t.inclus, t.motif])).toEqual([
      [12, true, null],
      [13, false, 'Conflit avec le ticket 12. Fichiers en cause : src/app.ts.'],
    ]);
  });

  it('refuse un compte rendu qui oublie, répète ou invente un ticket', () => {
    for (const [inclus, ecartes] of [
      [[12], []],
      [[12, 12, 13], []],
      [[12, 13, 99], []],
      [[12, 13], [{ ticket: 13, motif: 'x' }]],
    ] as const) {
      expect(transitionLivraison(livraison(), { ...assemblee, inclus: [...inclus], ecartes: [...ecartes] }, MAINTENANT).ok).toBe(false);
    }
  });

  it('la prod doit afficher exactement le commit testé en préprod', () => {
    const enProd = livraison({ statut: 'prod', version: 'abc1234def' });
    expect(transitionLivraison(enProd, { type: 'DEPLOIEMENT_TERMINE', version: 'abc1234' }, MAINTENANT)).toMatchObject({ ok: true, livraison: { statut: 'livree' } });
    const r = transitionLivraison(enProd, { type: 'DEPLOIEMENT_TERMINE', version: '9999999' }, MAINTENANT);
    expect(r).toMatchObject({ ok: false });
  });

  it('un échec d’assemblage et un échec de prod ne mènent pas au même statut', () => {
    expect(transitionLivraison(livraison(), EVENEMENTS.ECHEC, MAINTENANT)).toMatchObject({ livraison: { statut: 'echec_assemblage' } });
    expect(transitionLivraison(livraison({ statut: 'prod' }), EVENEMENTS.ECHEC, MAINTENANT)).toMatchObject({ livraison: { statut: 'echec_prod', motifEchec: 'Le serveur ne répond pas.' } });
  });
});

describe('relance après un mouvement de la branche principale', () => {
  const enEchec = (partiel: Partial<Livraison> = {}) =>
    livraison({
      numero: 4,
      statut: 'echec_prod',
      version: 'abc1234def',
      base: 'fff0000aaa',
      urlPreprod: 'https://preprod.exemple.fr',
      motifEchec: 'Le pipeline prod a échoué. La branche main a bougé depuis l’assemblage (elle est sur 9998887) : rien n’est fusionné.',
      tickets: [
        { ticketId: 12, ordre: 1, titre: 'Fiche', nature: 'fonctionnalite', branche: 'claude/12-fiche', inclus: true, motif: null },
        { ticketId: 13, ordre: 2, titre: 'Page blanche', nature: 'bug', branche: 'claude/13-page', inclus: false, motif: 'Conflit.' },
        { ticketId: 14, ordre: 3, titre: 'Menu', nature: 'bug', branche: 'claude/14-menu', inclus: true, motif: null },
      ],
      ...partiel,
    });

  const reassemblee = () => {
    const r = transitionLivraison(enEchec(), { type: 'REASSEMBLER' }, MAINTENANT);
    if (!r.ok) throw new Error(r.message);
    return r.livraison;
  };

  it('reconnaît le motif d’une branche principale qui a bougé', () => {
    expect(brancheABouge(enEchec().motifEchec)).toBe(true);
    expect(brancheABouge('La branche principale a bougé depuis l’assemblage (simulation).')).toBe(true);
    expect(brancheABouge('Le serveur ne répond pas.')).toBe(false);
    expect(brancheABouge(null)).toBe(false);
  });

  it('réassembler garde le numéro, la version et la base, et ne réassemble que les tickets livrés', () => {
    expect(reassemblee()).toMatchObject({ statut: 'assemblage', numero: 4, version: 'abc1234def', base: 'fff0000aaa', motifEchec: null, etapes: null });
    expect(ticketsAAssembler(enEchec()).map((t) => t.ticketId)).toEqual([12, 14]);
    expect(ticketsAAssembler(livraison()).map((t) => t.ticketId)).toEqual([12, 13]);
  });

  it('la préprod reconstruite attend un nouveau clic : la livraison reste en échec, avec la nouvelle version', () => {
    const r = transitionLivraison(reassemblee(), { ...assemblee, version: '1112223334', base: '9998887776', inclus: [12, 14], ecartes: [] }, MAINTENANT);
    expect(r.ok && r.livraison).toMatchObject({ statut: 'echec_prod', numero: 4, version: '1112223334', base: '9998887776' });
    expect(r.ok && r.livraison.motifEchec).toBe(
      `${MOTIF_PREPROD_RECONSTRUITE} Nouvelle version 1112223 : vérifiez la préprod, puis relancez la livraison pour l’envoyer en prod.`,
    );
    expect(r.ok && r.livraison.tickets.find((t) => t.ticketId === 13)).toMatchObject({ inclus: false, motif: 'Conflit.' });
    expect(r.ok && brancheABouge(r.livraison.motifEchec)).toBe(false);
  });

  it('un ticket livré écarté par la reconstruction garde l’ancienne version et la livraison en échec', () => {
    const r = transitionLivraison(
      reassemblee(),
      { ...assemblee, version: '1112223334', base: '9998887776', inclus: [12], ecartes: [{ ticket: 14, motif: 'Conflit avec la branche principale.', fichiers: ['src/menu.ts'] }] },
      MAINTENANT,
    );
    expect(r.ok && r.livraison).toMatchObject({ statut: 'echec_prod', version: 'abc1234def', base: 'fff0000aaa' });
    expect(r.ok && r.livraison.motifEchec).toContain('#14');
    expect(r.ok && r.livraison.motifEchec).toContain('src/menu.ts');
    expect(r.ok && r.livraison.tickets.find((t) => t.ticketId === 14)).toMatchObject({ inclus: true });
    // Le compte rendu porte sur les seuls tickets livrés.
    expect(transitionLivraison(reassemblee(), { ...assemblee, inclus: [12, 13, 14], ecartes: [] }, MAINTENANT).ok).toBe(false);
  });

  it('une reconstruction en échec laisse la livraison en échec de mise en prod', () => {
    const r = transitionLivraison(reassemblee(), { type: 'ECHEC', motif: 'Les tests échouent.' }, MAINTENANT);
    expect(r.ok && r.livraison).toMatchObject({ statut: 'echec_prod', version: 'abc1234def', base: 'fff0000aaa' });
    expect(r.ok && r.livraison.motifEchec).toContain('Les tests échouent.');
  });
});

describe('membres de la préprod', () => {
  it('garde les tickets du projet en attente ou inclus, dans leur ordre d’arrivée', () => {
    const tickets = [
      ticket({ id: 3, colonne: 'test', etatPreprod: 'incluse', preprodDepuis: '2026-12-02' }),
      ticket({ id: 1, colonne: 'dev', etatPreprod: 'attente', preprodDepuis: '2026-12-03' }),
      ticket({ id: 2, colonne: 'test', etatPreprod: 'hors', preprodDepuis: '2026-12-01' }),
      ticket({ id: 4, colonne: 'test', etatPreprod: 'incluse', preprodDepuis: '2026-12-01', projetId: 2 }),
      ticket({ id: 5, colonne: 'test', etatPreprod: 'incluse', preprodDepuis: '2026-12-01' }),
    ];
    expect(membresPreprod(tickets, 1).map((t) => t.id)).toEqual([5, 3, 1]);
  });
});

describe('conditions de la livraison', () => {
  const inclus = (id: number, partiel = {}) => ticket({ id, colonne: 'test', livraisonsGroupees: true, etatPreprod: 'incluse', scenarios: SCENARIOS_ENREGISTRES, ...partiel });
  const enLigne = livraison({ statut: 'preprod', tickets: [12, 13].map((id, i) => ({ ticketId: id, ordre: i + 1, titre: '', nature: 'fonctionnalite' as const, branche: '', inclus: true, motif: null })) });
  const ctx = { enLigne, assemblageEnCours: false, assemblageDemande: false, prodEnCours: false };

  it('accepte une préprod à jour sans échec ni blocage', () => {
    expect(raisonsDeRefus({ ...ctx, membres: [inclus(12), inclus(13)] })).toEqual([]);
  });

  it('refuse sans ticket, pendant un assemblage, pendant une mise en prod, ou si la préprod n’est pas à jour', () => {
    expect(raisonsDeRefus({ ...ctx, membres: [] })).toContain('Aucun ticket dans la préprod.');
    expect(raisonsDeRefus({ ...ctx, membres: [inclus(12), inclus(13)], assemblageDemande: true }).join()).toMatch(/reconstruction/);
    expect(raisonsDeRefus({ ...ctx, membres: [inclus(12), inclus(13)], prodEnCours: true }).join()).toMatch(/déjà en cours/);
    expect(raisonsDeRefus({ ...ctx, membres: [inclus(12)] }).join()).toMatch(/ne correspond plus/);
    expect(raisonsDeRefus({ ...ctx, membres: [inclus(12), inclus(13, { etatPreprod: 'attente' })] }).join()).toMatch(/ne correspond plus/);
  });

  it('refuse un scénario échoué ou un ticket bloqué', () => {
    expect(raisonsDeRefus({ ...ctx, membres: [inclus(12, { scenarios: SCENARIOS_AVEC_ECHEC }), inclus(13)] })).toEqual([
      'Le ticket #12 a un scénario échoué : renvoyez le en dev ou retirez le de la préprod.',
    ]);
    const bloque = inclus(13, { blocage: { motif: 'x', cause: 'echec', le: MAINTENANT, repriseEstimee: null } });
    expect(raisonsDeRefus({ ...ctx, membres: [inclus(12), bloque] })).toContain('Le ticket #13 est bloqué.');
  });

  it('avertit des scénarios non testés et des recettes faites sur une version antérieure, sans interdire', () => {
    const ancien = inclus(12, { versionRecette: 'aaaaaaa', versionPreprod: 'bbbbbbb', scenarios: [{ ...SCENARIOS_ENREGISTRES[0]!, resultat: 'reussi' }] });
    expect(recetteSurAncienneVersion(ancien)).toBe(true);
    expect(avertissements([ancien, inclus(13)])).toEqual([
      '#12 Fiche personnage : recette faite sur la version aaaaaaa, la préprod est en version bbbbbbb.',
      '#13 Fiche personnage : 2 scénarios non testés.',
    ]);
  });
});

describe('notes et numéros', () => {
  it('liste les fonctionnalités puis les bugs', () => {
    expect(notesDeVersion([{ id: 13, titre: 'Page blanche', nature: 'bug' }, { id: 12, titre: 'Fiche', nature: 'fonctionnalite' }])).toBe(
      'Fonctionnalités\n- #12 Fiche\n\nBugs corrigés\n- #13 Page blanche',
    );
  });

  it('numérote par projet à partir de 1', () => {
    expect(prochainNumero([])).toBe(1);
    expect(prochainNumero([{ numero: null }, { numero: 4 }, { numero: 2 }])).toBe(5);
  });

  it('reconnaît une version courte', () => {
    expect(memeVersion('abc1234', 'abc1234def')).toBe(true);
    expect(memeVersion('abc12', 'abc1234')).toBe(false);
    expect(memeVersion(null, 'abc1234')).toBe(false);
  });
});

describe('machine à états d’un projet à livraisons groupées', () => {
  const groupe = { livraisonsGroupees: true };

  it('un dev terminé rejoint la préprod sans lancer son propre pipeline, même si un autre ticket y est', () => {
    const avant = ticket({ ...groupe, colonne: 'dev', runEnCours: 'dev' });
    const r = transition(avant, { type: 'DEV_TERMINE', controles: TOUT_VERT, scenarios: SCENARIOS }, 'systeme', { ...CTX, preprodOccupeePar: 7 });
    expect(r.ok && r.ticket).toMatchObject({ colonne: 'dev', runEnCours: 'preprod', etatPreprod: 'attente', preprodDepuis: MAINTENANT, blocage: null });
    expect(r.ok && r.effets).toEqual([]);
  });

  it('passe en test incluse quand la préprod le contient', () => {
    const avant = ticket({ ...groupe, colonne: 'dev', runEnCours: 'preprod', etatPreprod: 'attente', scenarios: SCENARIOS_ENREGISTRES, controles: TOUT_VERT });
    const r = transition(avant, { type: 'PREPROD_DEPLOYEE', urlPreprod: 'https://preprod.exemple.fr', version: 'abc1234' }, 'systeme', CTX);
    expect(r.ok && r.ticket).toMatchObject({ colonne: 'test', etatPreprod: 'incluse', versionPreprod: 'abc1234' });
  });

  it('une nouvelle version garde les résultats de recette', () => {
    const avant = ticket({ ...groupe, colonne: 'test', etatPreprod: 'incluse', versionPreprod: 'aaaaaaa', versionRecette: 'aaaaaaa', scenarios: SCENARIOS_AVEC_ECHEC });
    const r = transition(avant, { type: 'PREPROD_MISE_A_JOUR', urlPreprod: 'https://preprod.exemple.fr', version: 'bbbbbbb' }, 'systeme', CTX);
    expect(r.ok && r.ticket).toMatchObject({ versionPreprod: 'bbbbbbb', versionRecette: 'aaaaaaa', scenarios: SCENARIOS_AVEC_ECHEC });
    expect(r.ok && recetteSurAncienneVersion(r.ticket)).toBe(true);
  });

  it('retirer puis remettre en préprod, sans changer de colonne', () => {
    const avant = ticket({ ...groupe, colonne: 'test', etatPreprod: 'incluse' });
    const retire = transition(avant, { type: 'RETIRER_PREPROD' }, 'utilisatrice', CTX);
    expect(retire.ok && retire.ticket).toMatchObject({ colonne: 'test', etatPreprod: 'hors' });
    const remis = retire.ok ? transition(retire.ticket, { type: 'REMETTRE_PREPROD' }, 'utilisatrice', CTX) : retire;
    expect(remis.ok && remis.ticket).toMatchObject({ colonne: 'test', etatPreprod: 'attente' });
    expect(transition(ticket({ colonne: 'test' }), { type: 'RETIRER_PREPROD' }, 'utilisatrice', CTX).ok).toBe(false);
  });

  it('la mise en prod d’un ticket seul est refusée : elle passe par la livraison', () => {
    const enTest = ticket({ ...groupe, colonne: 'test', etatPreprod: 'incluse' });
    expect(transition(enTest, { type: 'DEPLOYER_PROD', confirmation: true }, 'utilisatrice', CTX)).toMatchObject({ ok: false, message: MESSAGE_LIVRAISON_GROUPEE });
    const r = transition(enTest, { type: 'DEPLOYER_PROD', confirmation: true, livraison: 3 }, 'utilisatrice', CTX);
    expect(r.ok && r.ticket).toMatchObject({ colonne: 'deploiement', etatPreprod: null });
    expect(transition({ ...enTest, etatPreprod: 'hors' }, { type: 'DEPLOYER_PROD', confirmation: true, livraison: 3 }, 'utilisatrice', CTX).ok).toBe(false);
    expect(transition({ ...enTest, livraisonsGroupees: false }, { type: 'DEPLOYER_PROD', confirmation: true, livraison: 3 }, 'utilisatrice', CTX).ok).toBe(false);
    expect(transition(enTest, { type: 'DEPLOYER_PROD', confirmation: false, livraison: 3 }, 'utilisatrice', CTX).ok).toBe(false);
  });

  it('relancer la prod d’un ticket seul est refusé : on relance la livraison', () => {
    const bloque = ticket({ ...groupe, colonne: 'deploiement', blocage: { motif: 'x', cause: 'echec', le: MAINTENANT, repriseEstimee: null } });
    expect(transition(bloque, { type: 'RELANCER' }, 'utilisatrice', CTX)).toMatchObject({ ok: false, message: MESSAGE_RELANCE_LIVRAISON });
    expect(transition(bloque, { type: 'RELANCER', livraison: 2 }, 'utilisatrice', CTX)).toMatchObject({ ok: true, ticket: { runEnCours: 'deploiement' } });
  });

  it('un conflit bloque le ticket en dev et le sort de la préprod ; Relancer le confie au dev', () => {
    const attente = ticket({ ...groupe, colonne: 'dev', runEnCours: 'preprod', etatPreprod: 'attente', scenarios: SCENARIOS_ENREGISTRES, controles: TOUT_VERT });
    const r = transition(attente, { type: 'ECHEC', motif: 'Conflit.', conflit: true }, 'systeme', CTX);
    expect(r.ok && r.ticket).toMatchObject({ colonne: 'dev', etatPreprod: null, blocage: { cause: 'conflit' } });
    const relance = r.ok ? transition(r.ticket, { type: 'RELANCER' }, 'utilisatrice', CTX) : r;
    expect(relance.ok && relance.ticket).toMatchObject({ runEnCours: 'dev', etatPreprod: null });
  });

  it('après un échec d’assemblage, Relancer remet le ticket en attente de préprod', () => {
    const bloque = ticket({
      ...groupe,
      colonne: 'dev',
      scenarios: SCENARIOS_ENREGISTRES,
      controles: TOUT_VERT,
      blocage: { motif: 'Tests en échec.', cause: 'echec', le: MAINTENANT, repriseEstimee: null },
    });
    const r = transition(bloque, { type: 'RELANCER' }, 'utilisatrice', CTX);
    expect(r.ok && r.ticket).toMatchObject({ runEnCours: 'preprod', etatPreprod: 'attente', blocage: null });
    expect(r.ok && r.effets).toEqual([]);
  });

  it('le renvoi en dev sort le ticket de la préprod', () => {
    const avant = ticket({ ...groupe, colonne: 'test', etatPreprod: 'incluse', scenarios: SCENARIOS_AVEC_ECHEC, branche: 'claude/12-x' });
    const r = transition(avant, { type: 'RENVOYER_EN_DEV', confirmation: true }, 'utilisatrice', CTX);
    expect(r.ok && r.ticket).toMatchObject({ colonne: 'dev', etatPreprod: null });
  });
});

describe('noms de branche acceptés par les pipelines', () => {
  it.each(['claude/12-fiche-personnage', 'feature/OPT-037', 'claude/demo_v1.2'])('accepte %s', (nom) => expect(brancheValide(nom)).toBe(true));
  it.each(['main', 'master', 'preprod', 'livraison/preprod', '-x', 'a..b', 'a b', 'a/', 'a//b', 'x.lock', '$(id)', 'a;b', ''])('refuse %s', (nom) =>
    expect(brancheValide(nom)).toBe(false),
  );
});
