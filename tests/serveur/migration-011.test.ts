import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { migrer } from '../../src/serveur/base/connexion';
import { creerDepots } from '../../src/serveur/base/depots';

const CONTROLES = '{"unitaires":"vert","non_regression":"vert","exploratoire":"vert"}';
const ETAPES = '{"fusion":"en_attente","envoi":"en_attente","verification":"en_attente"}';

/** Base à la version 10, remplie : un ticket en test avec scénario, note QA, run et journal, un bug trouvé dessus, un ticket supprimé. */
function baseVersion10(): DatabaseSync {
  const base = new DatabaseSync(':memory:');
  base.exec('PRAGMA foreign_keys = ON;');
  migrer(base, 10);
  const ticket = base.prepare(
    `INSERT INTO tickets (titre, projet_id, colonne, iteration_max, controles_dev, etapes_deploiement, url_preprod, version_preprod, priorite, rang, trouve_sur, cree_le, modifie_le)
     VALUES (?, (SELECT MIN(id) FROM projets), ?, 5, '${CONTROLES}', '${ETAPES}', ?, ?, ?, ?, ?, '2026-11-01T08:00:00.000Z', '2026-11-02T08:00:00.000Z')`,
  );
  ticket.run('En test', 'test', 'https://preprod.exemple.fr', 'abc1234', 'haute', 1, null);
  ticket.run('Bug trouvé', 'backlog', null, null, null, 2, 1);
  ticket.run('Supprimé', 'backlog', null, null, null, 3, null);
  base.prepare('DELETE FROM tickets WHERE id = 3').run();
  base.prepare("INSERT INTO scenarios (ticket_id, ordre, objectif, etapes, resultat_attendu, resultat) VALUES (1, 1, 'Cas', 'Ouvrir', 'Ça marche', 'reussi')").run();
  base.prepare("INSERT INTO notes_qa (ticket_id, date, version, note, scenarios, decision) VALUES (1, 'd', 'abc', 'Lent.', '[]', 'renvoi_dev')").run();
  base.prepare("INSERT INTO runs (id, ticket_id, type, statut, debut, derniere_nouvelle) VALUES ('r1', 1, 'preprod', 'termine', 'd', 'd')").run();
  base.prepare("INSERT INTO journal (ticket_id, date, type, detail) VALUES (1, 'd', 'creation', 'Créé.')").run();
  return base;
}

describe('migration 011 : livraisons groupées', () => {
  it('garde tickets, scénarios, notes, runs et journal, sans basculer aucun projet', () => {
    const base = baseVersion10();
    migrer(base);
    expect((base.prepare('PRAGMA user_version').get() as { user_version: number }).user_version).toBe(11);
    expect(base.prepare('PRAGMA foreign_key_check').all()).toEqual([]);

    const depots = creerDepots(base, 5);
    const enTest = depots.tickets.lire(1)!;
    expect(enTest).toMatchObject({
      colonne: 'test',
      priorite: 'haute',
      urlPreprod: 'https://preprod.exemple.fr',
      versionPreprod: 'abc1234',
      etatPreprod: null,
      livraisonsGroupees: false,
      notesQa: [{ note: 'Lent.' }],
    });
    expect(enTest.scenarios[0]!.resultat).toBe('reussi');
    expect(depots.tickets.lire(2)!.trouveSur).toBe(1);
    expect(depots.runs.lire('r1')).toMatchObject({ ticketId: 1, livraisonId: null, type: 'preprod' });
    expect(depots.projets.lister().every((p) => !p.livraisonsGroupees && !p.assemblageDemande)).toBe(true);
    expect(base.prepare('SELECT COUNT(*) AS n FROM journal').get()).toEqual({ n: 1 });
  });

  it('accepte enfin la cause de blocage conflit et ne réattribue pas un numéro supprimé', () => {
    const base = baseVersion10();
    migrer(base);
    base.prepare("UPDATE tickets SET bloque_motif = 'Conflit.', bloque_cause = 'conflit', bloque_le = 'd' WHERE id = 1").run();
    const { id } = creerDepots(base, 5).tickets.creer({ titre: 'Nouveau', description: '', projetId: null, nature: 'fonctionnalite' }, '2026-12-01T08:00:00.000Z');
    expect(id).toBe(4);
  });

  it('un run appartient à un ticket ou à une livraison, jamais aux deux ni à aucun', () => {
    const base = baseVersion10();
    migrer(base);
    expect(() => base.prepare("INSERT INTO runs (id, type, statut, debut, derniere_nouvelle) VALUES ('r2', 'preprod', 'en_cours', 'd', 'd')").run()).toThrow();
  });
});
