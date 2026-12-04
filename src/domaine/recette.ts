import { z } from 'zod';
import { NOTE_QA_MAX, OBSERVATION_MAX, RESULTATS_SCENARIO, type NoteQa, type Scenario, type ScenarioFige, type Ticket } from './types';

/**
 * Règles de la recette : résultats des scénarios, note QA et retour transmis à Claude.
 * Fonctions pures, sans base ni horloge.
 */

export const saisieResultatSchema = z.object({
  resultat: z.enum(RESULTATS_SCENARIO, 'Choisissez à tester, réussi ou échoué.'),
  observation: z
    .string()
    .trim()
    .max(OBSERVATION_MAX, `L’observation fait ${OBSERVATION_MAX.toLocaleString('fr-FR')} caractères au plus.`)
    .default(''),
});
export type SaisieResultat = z.infer<typeof saisieResultatSchema>;

export const brouillonQaSchema = z.object({
  note: z.string().trim().max(NOTE_QA_MAX, `La note fait ${NOTE_QA_MAX.toLocaleString('fr-FR')} caractères au plus.`),
});

export interface CompteRecette {
  reussis: number;
  echoues: number;
  aTester: number;
}

export function compterResultats(scenarios: readonly Pick<Scenario, 'resultat'>[]): CompteRecette {
  return {
    reussis: scenarios.filter((s) => s.resultat === 'reussi').length,
    echoues: scenarios.filter((s) => s.resultat === 'echoue').length,
    aTester: scenarios.filter((s) => s.resultat === 'a_tester').length,
  };
}

/** Copie figée des scénarios pour la note QA. */
export function figerScenarios(scenarios: readonly Scenario[]): ScenarioFige[] {
  return scenarios.map(({ objectif, etapes, resultatAttendu, resultat, observation }) => ({ objectif, etapes, resultatAttendu, resultat, observation }));
}

/** Un renvoi en dev demande une raison : au moins un scénario échoué ou une note libre. */
export function renvoiJustifie(ticket: Pick<Ticket, 'scenarios' | 'brouillonQa'>): boolean {
  return ticket.scenarios.some((s) => s.resultat === 'echoue') || ticket.brouillonQa.trim() !== '';
}

export const libelleVersion = (version: string | null) => (version ? `version ${version}` : 'version inconnue');

/** Ligne du journal qui résume les échecs d'une recette renvoyée en dev. */
export function resumeRenvoi(version: string | null, scenarios: readonly ScenarioFige[], note: string): string {
  const echecs = scenarios.filter((s) => s.resultat === 'echoue');
  const debut = `Recette de la ${libelleVersion(version)} renvoyée en dev`;
  const liste = echecs.map((s) => `« ${s.objectif} »`).join(', ');
  const partEchecs = echecs.length === 0 ? 'aucun scénario échoué' : `${echecs.length} ${echecs.length > 1 ? 'scénarios échoués' : 'scénario échoué'} : ${liste}`;
  return `${debut}, ${partEchecs}${note.trim() ? ', avec une note' : ''}.`;
}

/** Retour de recette transmis à la session de dev, comme une donnée. */
export interface RetourRecette {
  versionTestee: string | null;
  note: string;
  echecs: { objectif: string; etapes: string; resultatAttendu: string; observation: string }[];
}

/**
 * Dernière note QA de renvoi, tant que le ticket n'est pas revenu en test.
 * Elle reste donc présente après une relance (quota, échec) du dev qu'elle a déclenché.
 */
export function retourRecette(ticket: Pick<Ticket, 'colonne' | 'notesQa'>): RetourRecette | null {
  if (ticket.colonne !== 'dev') return null;
  const derniere: NoteQa | undefined = ticket.notesQa.at(-1);
  if (!derniere || derniere.decision !== 'renvoi_dev') return null;
  return {
    versionTestee: derniere.version,
    note: derniere.note,
    echecs: derniere.scenarios
      .filter((s) => s.resultat === 'echoue')
      .map(({ objectif, etapes, resultatAttendu, observation }) => ({ objectif, etapes, resultatAttendu, observation })),
  };
}
