import { describe, expect, it } from 'vitest';
import { MESSAGE_AUTRE_GROUPE, rangEnBas, reordonner, trier, voisinDansGroupe, type TicketTrie } from '../../src/domaine/tri';

const t = (id: number, partiel: Partial<TicketTrie> = {}): TicketTrie => ({
  id,
  nature: 'fonctionnalite',
  colonne: 'backlog',
  priorite: null,
  rang: id,
  modifieLe: '2026-12-01T08:00:00.000Z',
  ...partiel,
});

const ids = (liste: TicketTrie[]) => liste.map((x) => x.id);

describe('tri des cartes', () => {
  it('trie le backlog par priorité, haute, moyenne, basse puis aucune, et ensuite par rang', () => {
    const liste = [t(1), t(2, { priorite: 'basse' }), t(3, { priorite: 'haute', rang: 9 }), t(4, { priorite: 'moyenne' }), t(5, { priorite: 'haute', rang: 2 })];
    expect(ids(trier(liste))).toEqual([5, 3, 4, 2, 1]);
  });

  it('départage deux rangs égaux par le numéro du ticket', () => {
    expect(ids(trier([t(8, { rang: 1 }), t(3, { rang: 1 })]))).toEqual([3, 8]);
  });

  it('trie les autres colonnes par priorité puis dernière modification, la plus récente en haut', () => {
    const dev = (id: number, p: TicketTrie['priorite'], le: string) => t(id, { colonne: 'dev', priorite: p, modifieLe: le, rang: 100 - id });
    const liste = [dev(1, null, '2026-12-03'), dev(2, null, '2026-12-01'), dev(3, 'basse', '2026-12-02'), dev(4, 'haute', '2026-11-01'), dev(5, 'basse', '2026-12-04')];
    expect(ids(trier(liste))).toEqual([4, 5, 3, 1, 2]);
  });

  it('ne modifie pas la liste reçue', () => {
    const liste = [t(2), t(1)];
    trier(liste);
    expect(ids(liste)).toEqual([2, 1]);
  });
});

describe('réordonner le backlog', () => {
  const backlog = [t(1), t(2), t(3), t(4, { priorite: 'haute' }), t(5, { nature: 'bug' }), t(6, { colonne: 'dev' })];

  it('place un ticket avant ou après un autre du même groupe', () => {
    expect(reordonner(backlog, 3, 1, 'avant')).toEqual({ ok: true, ordre: [3, 1, 2] });
    expect(reordonner(backlog, 1, 3, 'apres')).toEqual({ ok: true, ordre: [2, 3, 1] });
    expect(reordonner(backlog, 1, 2, 'apres')).toEqual({ ok: true, ordre: [2, 1, 3] });
    expect(reordonner(backlog, 2, 2, 'avant')).toEqual({ ok: true, ordre: [1, 2, 3] });
  });

  it('refuse un dépôt dans un autre groupe de priorité', () => {
    expect(reordonner(backlog, 1, 4, 'avant')).toEqual({ ok: false, message: MESSAGE_AUTRE_GROUPE });
    expect(MESSAGE_AUTRE_GROUPE).toBe('Changez d’abord la priorité.');
  });

  it('garde un ordre à part pour les fonctionnalités et pour les bugs', () => {
    expect(reordonner(backlog, 1, 5, 'avant')).toMatchObject({ ok: false });
  });

  it('ne réordonne que dans le backlog', () => {
    expect(reordonner(backlog, 6, 1, 'avant')).toMatchObject({ ok: false });
    expect(reordonner(backlog, 1, 6, 'avant')).toEqual({ ok: false, message: MESSAGE_AUTRE_GROUPE });
    expect(reordonner(backlog, 1, 99, 'avant')).toMatchObject({ ok: false });
  });
});

describe('Monter et Descendre', () => {
  const visibles = [t(1), t(2), t(3, { priorite: 'haute' }), t(4, { nature: 'bug' })];

  it('donne le voisin du même groupe, ou rien en bout de groupe', () => {
    expect(voisinDansGroupe(visibles, 2, 'monter')?.id).toBe(1);
    expect(voisinDansGroupe(visibles, 1, 'descendre')?.id).toBe(2);
    expect(voisinDansGroupe(visibles, 1, 'monter')).toBeNull();
    expect(voisinDansGroupe(visibles, 2, 'descendre')).toBeNull();
    expect(voisinDansGroupe(visibles, 3, 'descendre')).toBeNull();
    expect(voisinDansGroupe(visibles, 4, 'monter')).toBeNull();
  });
});

describe('rang d’un nouveau ticket', () => {
  it('arrive en bas, après le plus grand rang', () => {
    expect(rangEnBas([])).toBe(1);
    expect(rangEnBas([{ rang: 4 }, { rang: 9 }])).toBe(10);
  });
});
