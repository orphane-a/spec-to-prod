import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { migrer } from '../../src/serveur/base/connexion';
import { creerDepots } from '../../src/serveur/base/depots';

/** Base à la version 8, remplie comme la prod : un ticket en test avec des scénarios cochés ou non, un ticket en Done. */
function baseVersion8(): DatabaseSync {
  const base = new DatabaseSync(':memory:');
  base.exec('PRAGMA foreign_keys = ON;');
  migrer(base, 8);
  const ticket = base.prepare(
    `INSERT INTO tickets (titre, description, projet_id, colonne, iteration_max, controles_dev, etapes_deploiement, url_preprod, cree_le, modifie_le)
     VALUES (?, '', (SELECT MIN(id) FROM projets), ?, 5, '{"unitaires":"vert","non_regression":"vert","exploratoire":"vert"}',
       '{"fusion":"en_attente","envoi":"en_attente","verification":"en_attente"}', 'https://preprod.exemple.fr', '2026-11-20T10:00:00.000Z', '2026-11-20T10:00:00.000Z')`,
  );
  ticket.run('En recette', 'test');
  ticket.run('Déjà en ligne', 'done');
  const scenario = base.prepare('INSERT INTO scenarios (ticket_id, ordre, objectif, etapes, resultat_attendu, fait) VALUES (?, ?, ?, ?, ?, ?)');
  scenario.run(1, 1, 'Cas nominal', 'Ouvrir', 'Ça marche', 1);
  scenario.run(1, 2, 'Cas d’erreur', 'Vider', 'Un message', 0);
  scenario.run(2, 1, 'Cas nominal', 'Ouvrir', 'Ça marche', 1);
  base.prepare("INSERT INTO journal (ticket_id, date, type, detail) VALUES (1, '2026-11-20T10:00:00.000Z', 'deploiement', 'Préprod à jour, version abc1234.')").run();
  return base;
}

describe('migration 009 : recette', () => {
  it('convertit fait en réussi, le reste en à tester, sans perte de données', () => {
    const base = baseVersion8();
    migrer(base);
    expect((base.prepare('PRAGMA user_version').get() as { user_version: number }).user_version).toBeGreaterThanOrEqual(9);

    const depots = creerDepots(base, 5);
    const [enTest, done] = [depots.tickets.lire(1)!, depots.tickets.lire(2)!];
    expect(enTest.scenarios.map((s) => [s.objectif, s.resultat, s.observation])).toEqual([
      ['Cas nominal', 'reussi', ''],
      ['Cas d’erreur', 'a_tester', ''],
    ]);
    expect(done.scenarios[0]!.resultat).toBe('reussi');
    // La version n'était que dans le journal : elle reste inconnue sur le ticket.
    expect(enTest).toMatchObject({ colonne: 'test', versionPreprod: null, brouillonQa: '', notesQa: [], urlPreprod: 'https://preprod.exemple.fr' });
    expect(depots.tickets.journal(1)).toHaveLength(1);
    expect(base.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
  });

  it('supprime les notes QA avec leur ticket', () => {
    const base = baseVersion8();
    migrer(base);
    base.prepare("INSERT INTO notes_qa (ticket_id, date, version, note, scenarios, decision) VALUES (1, 'd', NULL, '', '[]', 'renvoi_dev')").run();
    base.prepare('DELETE FROM tickets WHERE id = 1').run();
    expect(base.prepare('SELECT COUNT(*) AS n FROM notes_qa').get()).toEqual({ n: 0 });
  });
});
