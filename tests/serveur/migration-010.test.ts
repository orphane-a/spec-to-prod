import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { trier } from '../../src/domaine/tri';
import { migrer } from '../../src/serveur/base/connexion';
import { creerDepots } from '../../src/serveur/base/depots';

/** Base à la version 9, remplie : trois tickets au backlog modifiés à des dates différentes, un ticket en dev avec scénario et note QA. */
function baseVersion9(): DatabaseSync {
  const base = new DatabaseSync(':memory:');
  base.exec('PRAGMA foreign_keys = ON;');
  migrer(base, 9);
  const ticket = base.prepare(
    `INSERT INTO tickets (titre, description, projet_id, nature, colonne, iteration_max, controles_dev, etapes_deploiement, cree_le, modifie_le)
     VALUES (?, '', (SELECT MIN(id) FROM projets), ?, ?, 5, '{"unitaires":"vert","non_regression":"vert","exploratoire":"vert"}',
       '{"fusion":"en_attente","envoi":"en_attente","verification":"en_attente"}', '2026-11-01T08:00:00.000Z', ?)`,
  );
  ticket.run('Ancien', 'fonctionnalite', 'backlog', '2026-11-02T08:00:00.000Z');
  ticket.run('Récent', 'fonctionnalite', 'backlog', '2026-11-20T08:00:00.000Z');
  ticket.run('Milieu', 'fonctionnalite', 'backlog', '2026-11-10T08:00:00.000Z');
  ticket.run('En dev', 'bug', 'dev', '2026-11-15T08:00:00.000Z');
  base.prepare("INSERT INTO scenarios (ticket_id, ordre, objectif, etapes, resultat_attendu, resultat) VALUES (4, 1, 'Cas', 'Ouvrir', 'Ça marche', 'echoue')").run();
  base.prepare("INSERT INTO notes_qa (ticket_id, date, version, note, scenarios, decision) VALUES (4, 'd', 'abc', 'Lent.', '[]', 'renvoi_dev')").run();
  return base;
}

describe('migration 010 : priorité et rang', () => {
  it('garde l’ordre affiché jusqu’ici, sans priorité, sans perte de données', () => {
    const base = baseVersion9();
    migrer(base);
    expect((base.prepare('PRAGMA user_version').get() as { user_version: number }).user_version).toBeGreaterThanOrEqual(10);

    const depots = creerDepots(base, 5);
    const tickets = depots.tickets.lister();
    expect(tickets.every((t) => t.priorite === null && t.rang > 0)).toBe(true);
    const backlog = trier(tickets.filter((t) => t.colonne === 'backlog')).map((t) => t.titre);
    expect(backlog).toEqual(['Récent', 'Milieu', 'Ancien']);

    const enDev = depots.tickets.lire(4)!;
    expect(enDev).toMatchObject({ colonne: 'dev', nature: 'bug', notesQa: [{ note: 'Lent.' }] });
    expect(enDev.scenarios[0]!.resultat).toBe('echoue');
    expect(base.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
  });

  it('refuse une priorité inconnue en base', () => {
    const base = baseVersion9();
    migrer(base);
    expect(() => base.prepare("UPDATE tickets SET priorite = 'urgente' WHERE id = 1").run()).toThrow();
  });
});
