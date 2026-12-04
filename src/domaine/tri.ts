import type { Colonne, Nature } from './types';

/**
 * Priorité et ordre des cartes. Fonctions pures, testées sans base ni navigateur.
 * Changer la priorité ou le rang n'est pas une transition : la colonne ne bouge pas, aucun run ne part.
 */

export const PRIORITES = ['haute', 'moyenne', 'basse'] as const;
export type Priorite = (typeof PRIORITES)[number];

export const LIBELLES_PRIORITE: Record<Priorite, string> = { haute: 'Priorité haute', moyenne: 'Priorité moyenne', basse: 'Priorité basse' };

/** Libellé court du sélecteur, pour la fiche et le formulaire. */
export const CHOIX_PRIORITE: { valeur: Priorite | null; libelle: string }[] = [
  { valeur: null, libelle: 'Aucune' },
  { valeur: 'haute', libelle: 'Haute' },
  { valeur: 'moyenne', libelle: 'Moyenne' },
  { valeur: 'basse', libelle: 'Basse' },
];

export const MESSAGE_AUTRE_GROUPE = 'Changez d’abord la priorité.';

/** Ce dont le tri a besoin d'un ticket. */
export interface TicketTrie {
  id: number;
  nature: Nature;
  colonne: Colonne;
  priorite: Priorite | null;
  rang: number;
  modifieLe: string;
}

/** Haute, moyenne, basse, puis les tickets sans priorité. */
export function poidsPriorite(priorite: Priorite | null): number {
  return priorite === null ? PRIORITES.length : PRIORITES.indexOf(priorite);
}

/**
 * Ordre d'affichage dans une colonne. Le backlog suit la priorité puis le rang manuel ;
 * les autres colonnes suivent la priorité puis la dernière modification, la plus récente en haut.
 */
export function comparer(a: TicketTrie, b: TicketTrie): number {
  const ecart = poidsPriorite(a.priorite) - poidsPriorite(b.priorite);
  if (ecart !== 0) return ecart;
  if (a.colonne === 'backlog' && b.colonne === 'backlog') return a.rang - b.rang || a.id - b.id;
  if (a.modifieLe !== b.modifieLe) return a.modifieLe < b.modifieLe ? 1 : -1;
  return b.id - a.id;
}

export function trier<T extends TicketTrie>(tickets: readonly T[]): T[] {
  return [...tickets].sort(comparer);
}

/** Groupe de réordonnancement : backlog, même nature, même priorité. Fonctionnalités et bugs gardent chacun leur ordre. */
export function memeGroupe(a: TicketTrie, b: TicketTrie): boolean {
  return a.colonne === 'backlog' && b.colonne === 'backlog' && a.nature === b.nature && a.priorite === b.priorite;
}

export type Position = 'avant' | 'apres';

export type ResultatReordonner = { ok: true; ordre: number[] } | { ok: false; message: string };

/**
 * Place `id` avant ou après `cible` dans son groupe, parmi `tickets` (au moins tout le backlog) ;
 * le résultat donne les identifiants du groupe dans leur nouvel ordre, du premier au dernier.
 */
export function reordonner<T extends TicketTrie>(tickets: readonly T[], id: number, cible: number, position: Position): ResultatReordonner {
  const ticket = tickets.find((t) => t.id === id);
  const voisin = tickets.find((t) => t.id === cible);
  if (!ticket || !voisin) return { ok: false, message: 'Ticket introuvable.' };
  if (ticket.colonne !== 'backlog') return { ok: false, message: 'Seuls les tickets du backlog se réordonnent à la main.' };
  if (!memeGroupe(ticket, voisin)) {
    if (voisin.colonne === 'backlog' && voisin.nature !== ticket.nature) {
      return { ok: false, message: 'Fonctionnalités et bugs gardent chacun leur ordre.' };
    }
    return { ok: false, message: MESSAGE_AUTRE_GROUPE };
  }
  const ordreActuel = trier(tickets.filter((t) => memeGroupe(t, ticket))).map((t) => t.id);
  if (id === cible) return { ok: true, ordre: ordreActuel };
  const groupe = ordreActuel.filter((i) => i !== id);
  const index = groupe.indexOf(cible) + (position === 'apres' ? 1 : 0);
  groupe.splice(index, 0, id);
  return { ok: true, ordre: groupe };
}

/** Voisin à franchir pour Monter ou Descendre, parmi les cartes affichées dans le même groupe. null en bout de groupe. */
export function voisinDansGroupe<T extends TicketTrie>(visibles: readonly T[], id: number, sens: 'monter' | 'descendre'): T | null {
  const ticket = visibles.find((t) => t.id === id);
  if (!ticket || ticket.colonne !== 'backlog') return null;
  const groupe = trier(visibles.filter((t) => memeGroupe(t, ticket)));
  const index = groupe.findIndex((t) => t.id === id);
  return groupe[sens === 'monter' ? index - 1 : index + 1] ?? null;
}

/** Rang d'un ticket qui arrive dans un groupe : en bas, après tous les rangs existants. */
export function rangEnBas(tickets: readonly { rang: number }[]): number {
  return tickets.reduce((max, t) => Math.max(max, t.rang), 0) + 1;
}

export function detailJournalPriorite(priorite: Priorite | null): string {
  return priorite === null ? 'Priorité retirée.' : `Priorité changée : ${priorite}.`;
}
