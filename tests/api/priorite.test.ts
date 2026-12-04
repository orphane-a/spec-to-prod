import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { trier } from '../../src/domaine/tri';
import type { Ticket } from '../../src/domaine/types';
import { agir, creerAppTest, creerTicket, type AppTest } from './outils';

let app: AppTest;
beforeEach(() => {
  app = creerAppTest();
});
afterEach(async () => {
  await app.serveur.close();
});

const priorite = (id: number, valeur: unknown) => app.serveur.inject({ method: 'PATCH', url: `/api/tickets/${id}/priorite`, payload: { priorite: valeur } });
const ranger = (id: number, cible: number, position: 'avant' | 'apres') =>
  app.serveur.inject({ method: 'PATCH', url: `/api/tickets/${id}/rang`, payload: { cible, position } });

/** Ordre affiché du backlog des fonctionnalités, après un rechargement complet. */
async function backlog(): Promise<number[]> {
  const tous = (await app.serveur.inject({ method: 'GET', url: '/api/tickets' })).json() as Ticket[];
  return trier(tous.filter((t) => t.colonne === 'backlog' && t.nature === 'fonctionnalite')).map((t) => t.id);
}

describe('priorité', () => {
  it('se choisit à la création, et un nouveau ticket arrive en bas de son groupe', async () => {
    const a = await creerTicket(app, { titre: 'A', priorite: 'haute' });
    const b = await creerTicket(app, { titre: 'B' });
    const c = await creerTicket(app, { titre: 'C', priorite: 'haute' });
    expect(a.priorite).toBe('haute');
    expect(b.priorite).toBeNull();
    expect(await backlog()).toEqual([a.id, c.id, b.id]);
  });

  it('refuse une priorité inconnue', async () => {
    const r = await app.serveur.inject({ method: 'POST', url: '/api/tickets', payload: { titre: 'X', priorite: 'urgente' } });
    expect(r.statusCode).toBe(400);
    const { id } = await creerTicket(app);
    expect((await priorite(id, 'urgente')).statusCode).toBe(400);
  });

  it('se change dans toutes les colonnes, sans transition ni run, avec une entrée de journal', async () => {
    const { id } = await creerTicket(app);
    await agir(app, id, 'lancer-conception');
    const runs = app.claude.demandes.length;
    const r = await priorite(id, 'moyenne');
    expect(r.statusCode).toBe(200);
    expect(r.json()).toMatchObject({ colonne: 'conception', priorite: 'moyenne', runEnCours: 'spec' });
    expect(app.claude.demandes).toHaveLength(runs);
    expect((await priorite(id, null)).json().priorite).toBeNull();
    const details = app.depots.tickets.journal(id).map((e) => e.detail);
    expect(details).toContain('Priorité changée : moyenne.');
    expect(details).toContain('Priorité retirée.');
  });

  it('envoie le ticket en bas de son nouveau groupe', async () => {
    const a = await creerTicket(app, { titre: 'A', priorite: 'basse' });
    const b = await creerTicket(app, { titre: 'B' });
    const c = await creerTicket(app, { titre: 'C', priorite: 'basse' });
    await priorite(b.id, 'basse');
    expect(await backlog()).toEqual([a.id, c.id, b.id]);
  });
});

describe('ordre du backlog', () => {
  it('place un ticket avant ou après un autre, et l’ordre survit au rechargement et à une modification', async () => {
    const [a, b, c] = [await creerTicket(app, { titre: 'A' }), await creerTicket(app, { titre: 'B' }), await creerTicket(app, { titre: 'C' })];
    const r = await ranger(c.id, a.id, 'avant');
    expect(r.statusCode).toBe(200);
    expect((r.json() as Ticket[]).map((t) => t.id)).toEqual([c.id, a.id, b.id]);
    expect(await backlog()).toEqual([c.id, a.id, b.id]);

    await ranger(c.id, b.id, 'apres');
    expect(await backlog()).toEqual([a.id, b.id, c.id]);

    await app.serveur.inject({ method: 'PATCH', url: `/api/tickets/${a.id}`, payload: { titre: 'A modifié', description: '', projetId: 3 } });
    expect(await backlog()).toEqual([a.id, b.id, c.id]);
  });

  it('refuse un dépôt dans un autre groupe de priorité avec une explication', async () => {
    const a = await creerTicket(app, { titre: 'A', priorite: 'haute' });
    const b = await creerTicket(app, { titre: 'B' });
    const r = await ranger(b.id, a.id, 'avant');
    expect(r.statusCode).toBe(409);
    expect(r.json().message).toBe('Changez d’abord la priorité.');
  });

  it('garde un ordre à part pour les bugs et ne range que le backlog', async () => {
    const f = await creerTicket(app, { titre: 'F' });
    const bug = await creerTicket(app, { titre: 'Bug', nature: 'bug' });
    expect((await ranger(bug.id, f.id, 'avant')).statusCode).toBe(409);
    const g = await creerTicket(app, { titre: 'G' });
    await agir(app, g.id, 'lancer-conception');
    expect((await ranger(g.id, f.id, 'avant')).statusCode).toBe(409);
    expect((await ranger(f.id, 999, 'avant')).statusCode).toBe(404);
    expect((await ranger(f.id, g.id, 'milieu' as 'avant')).statusCode).toBe(400);
  });

  it('ne change ni la colonne ni la date de modification', async () => {
    const a = await creerTicket(app, { titre: 'A' });
    const b = await creerTicket(app, { titre: 'B' });
    await ranger(b.id, a.id, 'avant');
    const relu = app.service.lire(a.id);
    expect(relu).toMatchObject({ colonne: 'backlog', modifieLe: a.modifieLe, runEnCours: null });
  });

  it('un changement de nature envoie le ticket en bas de l’autre ligne', async () => {
    const bug = await creerTicket(app, { titre: 'Bug', nature: 'bug' });
    const a = await creerTicket(app, { titre: 'A' });
    await ranger(a.id, a.id, 'avant');
    await app.serveur.inject({ method: 'PATCH', url: `/api/tickets/${bug.id}`, payload: { titre: 'Bug', description: '', projetId: 3, nature: 'fonctionnalite' } });
    expect(await backlog()).toEqual([a.id, bug.id]);
  });
});
