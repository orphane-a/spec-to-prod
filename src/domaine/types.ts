import { z } from 'zod';
import type { Priorite } from './tri';

export const COLONNES = ['backlog', 'conception', 'dev', 'test', 'deploiement', 'done'] as const;
export type Colonne = (typeof COLONNES)[number];

/** Une fonctionnalité passe par la conception. Un bug part directement en dev. */
export const NATURES = ['fonctionnalite', 'bug'] as const;
export type Nature = (typeof NATURES)[number];

/** Qui a signalé le ticket : l'utilisatrice, ou l'agent de test exploratoire d'une session de dev. */
export const ORIGINES = ['utilisatrice', 'agent'] as const;
export type Origine = (typeof ORIGINES)[number];

export const ACTEURS = ['utilisatrice', 'systeme'] as const;
export type Acteur = (typeof ACTEURS)[number];

export const TYPES_RUN = ['spec', 'design', 'dev', 'preprod', 'deploiement'] as const;
export type TypeRun = (typeof TYPES_RUN)[number];

export const etatControleSchema = z.enum(['en_attente', 'en_cours', 'vert', 'rouge']);
export type EtatControle = z.infer<typeof etatControleSchema>;

export const controlesDevSchema = z.object({
  unitaires: etatControleSchema,
  non_regression: etatControleSchema,
  exploratoire: etatControleSchema,
});
export type ControlesDev = z.infer<typeof controlesDevSchema>;

export const etapesDeploiementSchema = z.object({
  fusion: etatControleSchema,
  envoi: etatControleSchema,
  verification: etatControleSchema,
});
export type EtapesDeploiement = z.infer<typeof etapesDeploiementSchema>;

export const scenarioSaisieSchema = z.object({
  objectif: z.string().trim().min(1),
  etapes: z.string().trim().min(1),
  resultatAttendu: z.string().trim().min(1),
});
export type ScenarioSaisie = z.infer<typeof scenarioSaisieSchema>;

/** Résultat d'un scénario pendant la recette, saisi seulement en colonne En test. */
export const RESULTATS_SCENARIO = ['a_tester', 'reussi', 'echoue'] as const;
export type ResultatScenario = (typeof RESULTATS_SCENARIO)[number];

export const OBSERVATION_MAX = 1000;
export const NOTE_QA_MAX = 5000;

export interface Scenario extends ScenarioSaisie {
  id: number;
  resultat: ResultatScenario;
  /** Observation facultative de l'utilisatrice, vide par défaut. */
  observation: string;
}

/** Scénario recopié tel quel dans une note QA : il ne bouge plus ensuite. */
export type ScenarioFige = Omit<Scenario, 'id'>;

export const DECISIONS_QA = ['renvoi_dev', 'mise_en_prod'] as const;
export type DecisionQa = (typeof DECISIONS_QA)[number];

/** Trace d'une recette. Une note enregistrée ne se modifie ni ne se supprime. */
export interface NoteQa {
  id: number;
  date: string;
  /** Version testée en préprod. Null pour un ticket arrivé en test avant son enregistrement. */
  version: string | null;
  note: string;
  scenarios: ScenarioFige[];
  decision: DecisionQa;
}

export type SaisieNoteQa = Omit<NoteQa, 'id'>;

/**
 * Place d'un ticket dans la préprod d'un projet à livraisons groupées.
 * attente : doit entrer dans le prochain assemblage ; incluse : dans la version en ligne ;
 * hors : retiré par l'utilisatrice ou écarté pour conflit. Null hors préprod ou projet non basculé.
 */
export const ETATS_PREPROD = ['attente', 'incluse', 'hors'] as const;
export type EtatPreprod = (typeof ETATS_PREPROD)[number];

export const SUJETS_COMMENTAIRE = ['general', 'spec', 'design', 'tests'] as const;
export type SujetCommentaire = (typeof SUJETS_COMMENTAIRE)[number];

/** Retour de l'utilisatrice sur un ticket, transmis à Claude au prochain run concerné. */
export interface Commentaire {
  id: number;
  sujet: SujetCommentaire;
  texte: string;
  creeLe: string;
  /** Date de transmission à une session Claude. Null tant qu'il attend. */
  prisEnCompteLe: string | null;
}

/** conflit : la branche du ticket ne se fusionne plus dans la branche principale, le dev doit la remettre à jour. */
export type CauseBlocage = 'echec' | 'quota' | 'iterations' | 'conflit';

export interface Blocage {
  motif: string;
  cause: CauseBlocage;
  le: string;
  repriseEstimee: string | null;
}

export interface Ticket {
  id: number;
  titre: string;
  description: string;
  projetId: number | null;
  nature: Nature;
  origine: Origine;
  /** Ticket dont le test exploratoire a trouvé ce bug. Null pour un ticket signalé à la main. */
  trouveSur: number | null;
  colonne: Colonne;
  /** Priorité facultative : elle ordonne les cartes, ce n'est pas une transition. */
  priorite: Priorite | null;
  /** Rang manuel dans le backlog, à l'intérieur d'un groupe (nature et priorité). Plus petit en haut. */
  rang: number;
  blocage: Blocage | null;
  runEnCours: TypeRun | null;
  spec: string | null;
  specVersion: number;
  /** Résumé markdown du design : écrans, composants, états et textes. */
  design: string | null;
  /** Lien vers la maquette HTML commitée sur la branche du ticket. */
  urlMaquette: string | null;
  designVersion: number;
  branche: string | null;
  iteration: number;
  iterationMax: number;
  controles: ControlesDev;
  etapesDeploiement: EtapesDeploiement;
  scenarios: Scenario[];
  commentaires: Commentaire[];
  urlPreprod: string | null;
  /** Version publiée en préprod pour ce ticket, reçue avec PREPROD_DEPLOYEE. */
  versionPreprod: string | null;
  /** Le projet livre en prod par paquet (tâche C) : lu sur le projet, jamais enregistré sur le ticket. */
  livraisonsGroupees: boolean;
  etatPreprod: EtatPreprod | null;
  /** Arrivée dans la préprod du projet : fixe l'ordre d'assemblage. */
  preprodDepuis: string | null;
  /** Version de préprod sur laquelle le dernier résultat de recette a été noté. */
  versionRecette: string | null;
  /** Note libre de la recette en cours, gardée en brouillon tant que la décision n'est pas prise. */
  brouillonQa: string;
  /** Historique des recettes, de la plus ancienne à la plus récente. */
  notesQa: NoteQa[];
  versionDeployee: string | null;
  deployeLe: string | null;
  creeLe: string;
  modifieLe: string;
}

/** Événements acceptés par la machine à états. Les schémas servent aussi à valider les webhooks. */
export const evenementSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('LANCER_CONCEPTION') }),
  z.object({ type: z.literal('SPEC_PRETE'), spec: z.string() }),
  z.object({ type: z.literal('LANCER_DESIGN') }),
  z.object({ type: z.literal('DESIGN_PRET'), resume: z.string(), urlMaquette: z.string() }),
  z.object({ type: z.literal('LANCER_DEV') }),
  z.object({ type: z.literal('LANCER_CORRECTION') }),
  z.object({
    type: z.literal('ITERATION_TERMINEE'),
    iteration: z.number().int().positive(),
    controles: controlesDevSchema,
  }),
  z.object({
    type: z.literal('DEV_TERMINE'),
    controles: controlesDevSchema,
    scenarios: z.array(scenarioSaisieSchema),
  }),
  z.object({ type: z.literal('PREPROD_DEPLOYEE'), urlPreprod: z.string(), version: z.string() }),
  // livraison : numéro ajouté par le service quand le projet livre par paquet, jamais par l'interface.
  z.object({ type: z.literal('DEPLOYER_PROD'), confirmation: z.boolean(), livraison: z.number().int().positive().optional() }),
  // Livraisons groupées : la préprod du projet change sans changer la colonne du ticket.
  z.object({ type: z.literal('PREPROD_MISE_A_JOUR'), urlPreprod: z.string(), version: z.string() }),
  z.object({ type: z.literal('PREPROD_ECARTE'), motif: z.string() }),
  z.object({ type: z.literal('RETIRER_PREPROD') }),
  z.object({ type: z.literal('REMETTRE_PREPROD') }),
  // Retour de En test vers En dev après une recette en échec, toujours sur confirmation.
  z.object({ type: z.literal('RENVOYER_EN_DEV'), confirmation: z.boolean() }),
  z.object({ type: z.literal('ETAPE_DEPLOIEMENT'), etapes: etapesDeploiementSchema }),
  z.object({ type: z.literal('DEPLOIEMENT_TERMINE'), version: z.string() }),
  z.object({ type: z.literal('ECHEC'), motif: z.string(), conflit: z.boolean().optional() }),
  z.object({ type: z.literal('QUOTA_ATTEINT'), repriseEstimee: z.string().nullable() }),
  z.object({ type: z.literal('RELANCER'), livraison: z.number().int().positive().optional() }),
  // Relances déclenchées par un commentaire de l'utilisatrice, en conception.
  z.object({ type: z.literal('RETRAVAILLER_SPEC') }),
  z.object({ type: z.literal('RETRAVAILLER_DESIGN') }),
]);
export type Evenement = z.infer<typeof evenementSchema>;
export type TypeEvenement = Evenement['type'];

export const TYPES_EVENEMENT = [
  'LANCER_CONCEPTION',
  'SPEC_PRETE',
  'LANCER_DESIGN',
  'DESIGN_PRET',
  'LANCER_DEV',
  'LANCER_CORRECTION',
  'ITERATION_TERMINEE',
  'DEV_TERMINE',
  'PREPROD_DEPLOYEE',
  'DEPLOYER_PROD',
  'PREPROD_MISE_A_JOUR',
  'PREPROD_ECARTE',
  'RETIRER_PREPROD',
  'REMETTRE_PREPROD',
  'RENVOYER_EN_DEV',
  'ETAPE_DEPLOIEMENT',
  'DEPLOIEMENT_TERMINE',
  'ECHEC',
  'QUOTA_ATTEINT',
  'RELANCER',
  'RETRAVAILLER_SPEC',
  'RETRAVAILLER_DESIGN',
] as const satisfies readonly TypeEvenement[];

export type TypeJournal = 'transition' | 'action' | 'iteration' | 'test' | 'blocage' | 'deblocage' | 'deploiement' | 'spec' | 'design' | 'commentaire' | 'recette';

export interface EntreeJournal {
  type: TypeJournal;
  detail: string;
}

export interface EvenementJournal extends EntreeJournal {
  id: number;
  ticketId: number;
  date: string;
}

export type Effet = { type: 'DEMARRER_RUN'; run: TypeRun };

export type CodeRefus =
  | 'ACTEUR_INTERDIT'
  | 'TRANSITION_INTERDITE'
  | 'TICKET_BLOQUE'
  | 'TICKET_TERMINE'
  | 'CONDITION_NON_REMPLIE';

export type ResultatTransition =
  | { ok: true; ticket: Ticket; journal: EntreeJournal[]; effets: Effet[]; noteQa?: SaisieNoteQa }
  | { ok: false; code: CodeRefus; message: string };

export interface ContexteTransition {
  /** Date ISO de la transition, injectée pour garder la machine pure et testable. */
  maintenant: string;
  /**
   * Autre ticket du même projet qui occupe déjà la préprod (en test ou en cours de déploiement).
   * Un projet n'a qu'une préprod : un seul ticket à la fois.
   */
  preprodOccupeePar?: number | null;
}
