import { CONTROLES_INITIAUX, ETAPES_INITIALES } from '../../src/domaine/colonnes';
import type { ControlesDev, Evenement, Ticket, TypeEvenement } from '../../src/domaine/types';

export const MAINTENANT = '2026-11-17T10:00:00.000Z';
export const CTX = { maintenant: MAINTENANT };

export const TOUT_VERT: ControlesDev = { unitaires: 'vert', non_regression: 'vert', exploratoire: 'vert' };

export function ticket(partiel: Partial<Ticket> = {}): Ticket {
  return {
    id: 12,
    titre: 'Fiche personnage',
    description: 'Une fiche par joueur.',
    projetId: 1,
    nature: 'fonctionnalite',
    origine: 'utilisatrice',
    trouveSur: null,
    colonne: 'backlog',
    priorite: null,
    rang: 1,
    blocage: null,
    runEnCours: null,
    spec: null,
    specVersion: 0,
    design: null,
    urlMaquette: null,
    designVersion: 0,
    branche: null,
    iteration: 0,
    iterationMax: 5,
    controles: { ...CONTROLES_INITIAUX },
    etapesDeploiement: { ...ETAPES_INITIALES },
    scenarios: [],
    commentaires: [],
    urlPreprod: null,
    versionPreprod: null,
    livraisonsGroupees: false,
    etatPreprod: null,
    preprodDepuis: null,
    versionRecette: null,
    brouillonQa: '',
    notesQa: [],
    versionDeployee: null,
    deployeLe: null,
    creeLe: '2026-11-01T08:00:00.000Z',
    modifieLe: '2026-11-01T08:00:00.000Z',
    ...partiel,
  };
}

export const SCENARIOS = [
  { objectif: 'Cas nominal', etapes: 'Ouvrir la fiche', resultatAttendu: 'La fiche s’affiche' },
  { objectif: 'Cas d’erreur', etapes: 'Saisir un nom vide', resultatAttendu: 'Un message d’erreur apparaît' },
];

/** Scénarios tels que le ticket les garde après DEV_TERMINE. */
export const SCENARIOS_ENREGISTRES = SCENARIOS.map((s, i) => ({ ...s, id: i + 1, resultat: 'a_tester' as const, observation: '' }));

/** Scénarios d'une recette avec un échec : le renvoi en dev est alors permis. */
export const SCENARIOS_AVEC_ECHEC = [
  { ...SCENARIOS_ENREGISTRES[0]!, resultat: 'reussi' as const },
  { ...SCENARIOS_ENREGISTRES[1]!, resultat: 'echoue' as const, observation: 'Aucun message, la page reste blanche.' },
];

export const URL_MAQUETTE = 'https://github.com/orphane-a/optivie/blob/claude/12-fiche-personnage/maquettes/ticket-12.html';

/** Un événement valide de chaque type, avec une charge utile correcte. */
export const EVENEMENTS: Record<TypeEvenement, Evenement> = {
  LANCER_CONCEPTION: { type: 'LANCER_CONCEPTION' },
  SPEC_PRETE: { type: 'SPEC_PRETE', spec: '# Spec\n\nExigences.' },
  LANCER_DESIGN: { type: 'LANCER_DESIGN' },
  DESIGN_PRET: { type: 'DESIGN_PRET', resume: '# Design\n\nÉcrans.', urlMaquette: URL_MAQUETTE },
  LANCER_DEV: { type: 'LANCER_DEV' },
  LANCER_CORRECTION: { type: 'LANCER_CORRECTION' },
  ITERATION_TERMINEE: { type: 'ITERATION_TERMINEE', iteration: 1, controles: { unitaires: 'vert', non_regression: 'en_cours', exploratoire: 'en_attente' } },
  DEV_TERMINE: { type: 'DEV_TERMINE', controles: TOUT_VERT, scenarios: SCENARIOS },
  PREPROD_DEPLOYEE: { type: 'PREPROD_DEPLOYEE', urlPreprod: 'https://preprod.exemple.fr', version: 'a1b2c3d' },
  DEPLOYER_PROD: { type: 'DEPLOYER_PROD', confirmation: true },
  RENVOYER_EN_DEV: { type: 'RENVOYER_EN_DEV', confirmation: true },
  PREPROD_MISE_A_JOUR: { type: 'PREPROD_MISE_A_JOUR', urlPreprod: 'https://preprod.exemple.fr', version: 'b2c3d4e' },
  PREPROD_ECARTE: { type: 'PREPROD_ECARTE', motif: 'Conflit avec le ticket 7 sur src/app.ts.' },
  RETIRER_PREPROD: { type: 'RETIRER_PREPROD' },
  REMETTRE_PREPROD: { type: 'REMETTRE_PREPROD' },
  ETAPE_DEPLOIEMENT: { type: 'ETAPE_DEPLOIEMENT', etapes: { fusion: 'vert', envoi: 'en_cours', verification: 'en_attente' } },
  DEPLOIEMENT_TERMINE: { type: 'DEPLOIEMENT_TERMINE', version: 'v1.4.0' },
  ECHEC: { type: 'ECHEC', motif: 'Le run a échoué.' },
  QUOTA_ATTEINT: { type: 'QUOTA_ATTEINT', repriseEstimee: '2026-11-17T15:00:00.000Z' },
  RELANCER: { type: 'RELANCER' },
  RETRAVAILLER_SPEC: { type: 'RETRAVAILLER_SPEC' },
  RETRAVAILLER_DESIGN: { type: 'RETRAVAILLER_DESIGN' },
};

/**
 * Prépare le ticket le plus favorable possible à un événement, sauf la colonne qui est imposée.
 * La matrice ne teste donc que la colonne, l'acteur et le blocage.
 */
export function ticketFavorable(colonne: Ticket['colonne'], type: TypeEvenement, bloque: boolean): Ticket {
  const base: Partial<Ticket> = {
    colonne,
    spec: '# Spec',
    specVersion: 1,
    design: '# Design',
    urlMaquette: URL_MAQUETTE,
    designVersion: 1,
    branche: 'claude/12-fiche-personnage',
  };
  const sansDesign = { design: null, urlMaquette: null, designVersion: 0 };
  switch (type) {
    case 'LANCER_CORRECTION':
      // Un bug n'a ni spec ni design : sa description sert de reproduction.
      Object.assign(base, sansDesign, { nature: 'bug', spec: null, specVersion: 0, branche: null, runEnCours: null });
      break;
    case 'SPEC_PRETE':
      Object.assign(base, sansDesign, { runEnCours: 'spec', spec: null, specVersion: 0 });
      break;
    case 'LANCER_DESIGN':
      Object.assign(base, sansDesign, { runEnCours: null });
      break;
    case 'DESIGN_PRET':
      Object.assign(base, sansDesign, { runEnCours: 'design' });
      break;
    case 'ITERATION_TERMINEE':
    case 'DEV_TERMINE':
      base.runEnCours = 'dev';
      break;
    case 'PREPROD_DEPLOYEE':
      Object.assign(base, { runEnCours: 'preprod', controles: TOUT_VERT, scenarios: SCENARIOS_ENREGISTRES });
      break;
    case 'RENVOYER_EN_DEV':
      Object.assign(base, { runEnCours: null, scenarios: SCENARIOS_AVEC_ECHEC, versionPreprod: 'a1b2c3d' });
      break;
    // Livraisons groupées : seulement dans un projet basculé.
    case 'PREPROD_MISE_A_JOUR':
    case 'PREPROD_ECARTE':
    case 'RETIRER_PREPROD':
      Object.assign(base, { livraisonsGroupees: true, etatPreprod: 'incluse', versionPreprod: 'a1b2c3d' });
      break;
    case 'REMETTRE_PREPROD':
      Object.assign(base, { livraisonsGroupees: true, etatPreprod: 'hors', versionPreprod: 'a1b2c3d' });
      break;
    case 'ETAPE_DEPLOIEMENT':
    case 'DEPLOIEMENT_TERMINE':
      base.runEnCours = 'deploiement';
      break;
    case 'ECHEC':
    case 'QUOTA_ATTEINT':
      base.runEnCours = colonne === 'conception' ? 'spec' : colonne === 'deploiement' ? 'deploiement' : 'dev';
      break;
    default:
      base.runEnCours = null;
  }
  if (bloque) {
    base.runEnCours = null;
    base.blocage = { motif: 'Le run a échoué.', cause: 'echec', le: MAINTENANT, repriseEstimee: null };
  }
  return ticket(base);
}
