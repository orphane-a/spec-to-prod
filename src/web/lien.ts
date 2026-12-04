/**
 * Lien direct vers la fiche d'un ticket : `?ticket=<id>` dans l'adresse du tableau.
 * Fonctions pures, testées sans navigateur.
 */

export const PARAMETRE_TICKET = 'ticket';

/** Numéro de ticket demandé par l'adresse, ou null s'il est absent ou mal formé. */
export function ticketDansAdresse(recherche: string): number | null {
  const valeur = new URLSearchParams(recherche).get(PARAMETRE_TICKET);
  if (valeur === null || !/^[1-9]\d{0,9}$/.test(valeur)) return null;
  return Number(valeur);
}

/** Adresse relative (chemin, recherche, ancre) avec ou sans le ticket, les autres paramètres gardés. */
export function adresseAvecTicket(adresse: string, id: number | null): string {
  const url = new URL(adresse, 'http://tableau.local');
  if (id === null) url.searchParams.delete(PARAMETRE_TICKET);
  else url.searchParams.set(PARAMETRE_TICKET, String(id));
  return `${url.pathname}${url.search}${url.hash}`;
}

/** Lien complet à partager, à partir de l'origine du tableau. */
export function lienTicket(origine: string, chemin: string, id: number): string {
  return new URL(adresseAvecTicket(chemin, id), origine).toString();
}
