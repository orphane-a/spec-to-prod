import { describe, expect, it } from 'vitest';
import { adresseAvecTicket, lienTicket, ticketDansAdresse } from '../../src/web/lien';

describe('lien direct vers un ticket', () => {
  it('lit le numéro du ticket dans l’adresse', () => {
    expect(ticketDansAdresse('?ticket=12')).toBe(12);
    expect(ticketDansAdresse('?a=1&ticket=7')).toBe(7);
  });

  it('ignore un numéro absent ou mal formé', () => {
    for (const r of ['', '?ticket=', '?ticket=abc', '?ticket=0', '?ticket=-3', '?ticket=1.5', '?ticket=12x', '?ticket=99999999999']) {
      expect(ticketDansAdresse(r)).toBe(null);
    }
  });

  it('ajoute, remplace et retire le ticket en gardant le reste de l’adresse', () => {
    expect(adresseAvecTicket('/', 12)).toBe('/?ticket=12');
    expect(adresseAvecTicket('/?a=1#haut', 12)).toBe('/?a=1&ticket=12#haut');
    expect(adresseAvecTicket('/?ticket=3', 12)).toBe('/?ticket=12');
    expect(adresseAvecTicket('/?a=1&ticket=3', null)).toBe('/?a=1');
    expect(adresseAvecTicket('/?ticket=3', null)).toBe('/');
  });

  it('construit le lien complet à partager', () => {
    expect(lienTicket('https://kanban.orphane.fr', '/?ticket=4', 12)).toBe('https://kanban.orphane.fr/?ticket=12');
  });
});
