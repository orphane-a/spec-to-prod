import { describe, expect, it } from 'vitest';
import { compterResultats, figerScenarios, renvoiJustifie, retourRecette, saisieResultatSchema } from '../../src/domaine/recette';
import type { NoteQa } from '../../src/domaine/types';
import { MAINTENANT, SCENARIOS_AVEC_ECHEC, SCENARIOS_ENREGISTRES, ticket } from './fixtures';

const note = (decision: NoteQa['decision'], id = 1): NoteQa => ({
  id,
  date: MAINTENANT,
  version: 'a1b2c3d',
  note: 'Trop lent.',
  decision,
  scenarios: figerScenarios(SCENARIOS_AVEC_ECHEC),
});

describe('recette', () => {
  it('compte réussis, échoués et à tester', () => {
    expect(compterResultats([...SCENARIOS_AVEC_ECHEC, SCENARIOS_ENREGISTRES[0]!])).toEqual({ reussis: 1, echoues: 1, aTester: 1 });
  });

  it('un renvoi demande un échec ou une note', () => {
    expect(renvoiJustifie({ scenarios: SCENARIOS_ENREGISTRES, brouillonQa: ' ' })).toBe(false);
    expect(renvoiJustifie({ scenarios: SCENARIOS_ENREGISTRES, brouillonQa: 'À revoir' })).toBe(true);
    expect(renvoiJustifie({ scenarios: SCENARIOS_AVEC_ECHEC, brouillonQa: '' })).toBe(true);
  });

  it('valide le résultat et limite l’observation à 1 000 caractères', () => {
    expect(saisieResultatSchema.parse({ resultat: 'echoue' })).toEqual({ resultat: 'echoue', observation: '' });
    expect(saisieResultatSchema.safeParse({ resultat: 'fait' }).success).toBe(false);
    expect(saisieResultatSchema.safeParse({ resultat: 'reussi', observation: 'x'.repeat(1001) }).success).toBe(false);
  });

  describe('retour de recette transmis au dev', () => {
    it('reprend la dernière note de renvoi, avec seulement les scénarios échoués', () => {
      expect(retourRecette(ticket({ colonne: 'dev', notesQa: [note('renvoi_dev')] }))).toEqual({
        versionTestee: 'a1b2c3d',
        note: 'Trop lent.',
        echecs: [
          {
            objectif: 'Cas d’erreur',
            etapes: 'Saisir un nom vide',
            resultatAttendu: 'Un message d’erreur apparaît',
            observation: 'Aucun message, la page reste blanche.',
          },
        ],
      });
    });

    it('disparaît une fois le ticket revenu en test, et sans renvoi', () => {
      expect(retourRecette(ticket({ colonne: 'test', notesQa: [note('renvoi_dev')] }))).toBe(null);
      expect(retourRecette(ticket({ colonne: 'dev', notesQa: [] }))).toBe(null);
      expect(retourRecette(ticket({ colonne: 'dev', notesQa: [note('renvoi_dev'), note('mise_en_prod', 2)] }))).toBe(null);
    });
  });
});
