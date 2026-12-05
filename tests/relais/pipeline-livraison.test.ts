import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BRANCHE_PREPROD, assembler, brancheValide, lireTickets, livrer } from '../../taches-cloud/pipeline.mjs';
import { brancheValide as brancheValideDomaine } from '../../src/domaine/livraison';

// git est lent sous Windows : chaque cas lance une trentaine de commandes.
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

/** Vrais dépôts git : un dépôt distant nu, un poste de dev qui pousse les branches, et le clone du pipeline. */
let dossier: string;
let distant: string;
let poste: string;
let ci: string;
const silencieux = () => {};

function git(cwd: string, ...args: string[]): string {
  return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}
function configurer(cwd: string) {
  git(cwd, 'config', 'user.name', 'Test');
  git(cwd, 'config', 'user.email', 'test@exemple.fr');
  git(cwd, 'config', 'commit.gpgsign', 'false');
  git(cwd, 'config', 'core.autocrlf', 'false');
}
function commit(fichier: string, contenu: string, message = `Écrit ${fichier}`) {
  writeFileSync(join(poste, fichier), contenu);
  git(poste, 'add', fichier);
  git(poste, 'commit', '--quiet', '-m', message);
}
/** Branche de ticket partant de main, avec un fichier écrit, poussée sur le distant. */
function brancheTicket(branche: string, fichier: string, contenu: string) {
  git(poste, 'checkout', '--quiet', '-B', branche, 'main');
  commit(fichier, contenu);
  git(poste, 'push', '--quiet', '--force', 'origin', branche);
  git(poste, 'checkout', '--quiet', 'main');
}
const fichierDansCi = (fichier: string) => readFileSync(join(ci, fichier), 'utf8');
const distantSur = (ref: string) => git(distant, 'rev-parse', ref);

beforeEach(() => {
  dossier = mkdtempSync(join(tmpdir(), 'spec-to-prod-pipeline-'));
  distant = join(dossier, 'distant.git');
  poste = join(dossier, 'poste');
  ci = join(dossier, 'ci');
  execFileSync('git', ['init', '--quiet', '--bare', '--initial-branch=main', distant]);
  execFileSync('git', ['clone', '--quiet', distant, poste], { stdio: 'ignore' });
  configurer(poste);
  git(poste, 'checkout', '--quiet', '-B', 'main');
  commit('app.txt', 'ligne 1\nligne 2\nligne 3\n', 'Départ');
  git(poste, 'push', '--quiet', 'origin', 'main');
  execFileSync('git', ['clone', '--quiet', '-c', 'core.autocrlf=false', distant, ci], { stdio: 'ignore' });
  configurer(ci);
});
afterEach(() => rmSync(dossier, { recursive: true, force: true }));

describe('pipeline : assembler la préprod d’un projet', () => {
  it('fusionne les branches dans l’ordre donné, depuis la branche principale', () => {
    brancheTicket('claude/12-a', 'a.txt', 'A');
    brancheTicket('feature/OPT-013', 'b.txt', 'B');
    const r = assembler({ tickets: [{ id: 12, branche: 'claude/12-a' }, { id: 13, branche: 'feature/OPT-013' }], principale: 'main', cwd: ci, journal: silencieux });
    expect(r).toMatchObject({ base: distantSur('main'), inclus: [12, 13], ecartes: [] });
    expect(git(ci, 'rev-parse', 'HEAD')).toBe(r.version);
    expect(git(ci, 'branch', '--show-current')).toBe(BRANCHE_PREPROD);
    expect(fichierDansCi('a.txt') + fichierDansCi('b.txt')).toBe('AB');
    expect(git(ci, 'log', '--format=%s', '-2')).toBe('Assemble #13 (feature/OPT-013)\nAssemble #12 (claude/12-a)');
  });

  it('écarte la seule branche en conflit avec un ticket assemblé avant elle, avec les fichiers et le ticket en cause', () => {
    brancheTicket('claude/12-a', 'app.txt', 'ligne 1\nA\nligne 3\n');
    brancheTicket('claude/13-b', 'app.txt', 'ligne 1\nB\nligne 3\n');
    brancheTicket('claude/14-c', 'c.txt', 'C');
    const r = assembler({
      tickets: [
        { id: 12, branche: 'claude/12-a' },
        { id: 13, branche: 'claude/13-b' },
        { id: 14, branche: 'claude/14-c' },
      ],
      principale: 'main',
      cwd: ci,
      journal: silencieux,
    });
    expect(r.inclus).toEqual([12, 14]);
    expect(r.ecartes).toEqual([{ ticket: 13, motif: expect.stringContaining('Conflit avec #12 (fichiers : app.txt)'), fichiers: ['app.txt'] }]);
    expect(fichierDansCi('app.txt')).toBe('ligne 1\nA\nligne 3\n');
    expect(git(ci, 'status', '--porcelain')).toBe('');
  });

  it('dit quand le conflit vient de la branche principale, et écarte une branche absente', () => {
    brancheTicket('claude/12-a', 'app.txt', 'ligne 1\nA\nligne 3\n');
    commit('app.txt', 'ligne 1\nMAIN\nligne 3\n');
    git(poste, 'push', '--quiet', 'origin', 'main');
    const r = assembler({
      tickets: [
        { id: 12, branche: 'claude/12-a' },
        { id: 15, branche: 'claude/15-absente' },
      ],
      principale: 'main',
      cwd: ci,
      journal: silencieux,
    });
    expect(r.inclus).toEqual([]);
    expect(r.ecartes[0]!.motif).toContain('Conflit avec la branche principale');
    expect(r.ecartes[1]).toMatchObject({ ticket: 15, motif: 'La branche claude/15-absente est introuvable sur le dépôt.' });
    expect(r.version).toBe(distantSur('main'));
  });

  it('reconstruit depuis zéro : un ticket retiré disparaît de la préprod', () => {
    brancheTicket('claude/12-a', 'a.txt', 'A');
    brancheTicket('claude/13-b', 'b.txt', 'B');
    assembler({ tickets: [{ id: 12, branche: 'claude/12-a' }, { id: 13, branche: 'claude/13-b' }], principale: 'main', cwd: ci, journal: silencieux });
    assembler({ tickets: [{ id: 13, branche: 'claude/13-b' }], principale: 'main', cwd: ci, journal: silencieux });
    expect(() => fichierDansCi('a.txt')).toThrow();
    expect(fichierDansCi('b.txt')).toBe('B');
  });

  it('valide chaque branche et chaque numéro avant de toucher au dépôt', () => {
    expect(lireTickets('[{"id":12,"branche":"feature/OPT-012"}]')).toEqual([{ id: 12, branche: 'feature/OPT-012' }]);
    expect(() => lireTickets('[{"id":12,"branche":"main"}]')).toThrow('Branche refusée');
    expect(() => lireTickets('[{"id":12,"branche":"--upload-pack=x"}]')).toThrow('Branche refusée');
    expect(() => lireTickets('[{"id":"12","branche":"claude/12"}]')).toThrow('Ticket refusé');
    expect(() => lireTickets('[{"id":12,"branche":"a"},{"id":12,"branche":"b"}]')).toThrow('Ticket refusé');
    expect(() => lireTickets('pas du json')).toThrow('liste JSON');
    expect(() => assembler({ tickets: [], principale: '$(id)', cwd: ci, journal: silencieux })).toThrow('Branche principale refusée');
  });

  it('applique le même contrôle des noms de branche que le kanban', () => {
    for (const nom of ['claude/12-a', 'feature/OPT-037', 'main', 'a..b', 'x.lock', '-x', 'a b', 'livraison/preprod']) {
      expect(brancheValide(nom)).toBe(brancheValideDomaine(nom));
    }
  });
});

describe('pipeline : livrer le commit testé', () => {
  function assemblerDeux() {
    brancheTicket('claude/12-a', 'a.txt', 'A');
    brancheTicket('claude/13-b', 'b.txt', 'B');
    const r = assembler({ tickets: [{ id: 12, branche: 'claude/12-a' }, { id: 13, branche: 'claude/13-b' }], principale: 'main', cwd: ci, journal: silencieux });
    git(ci, 'push', '--quiet', '--force', 'origin', `HEAD:refs/heads/${BRANCHE_PREPROD}`);
    // Le clone de la prod part de zéro, comme un nouveau run GitHub Actions.
    const prod = join(dossier, 'prod');
    execFileSync('git', ['clone', '--quiet', distant, prod], { stdio: 'ignore' });
    configurer(prod);
    return { version: r.version, prod };
  }

  it('la branche principale avance exactement jusqu’au commit testé, avec le tag de la livraison', () => {
    const { version, prod } = assemblerDeux();
    const r = livrer({ version: version.slice(0, 7), numero: 3, principale: 'main', cwd: prod, journal: silencieux });
    expect(r).toEqual({ version, dejaFusionne: false, tag: 'livraison-3' });
    expect(distantSur('main')).toBe(version);
    expect(distantSur('livraison-3^{commit}')).toBe(version);
    expect(git(prod, 'rev-parse', 'HEAD')).toBe(version);
  });

  it('une relance après la fusion ne refusionne rien', () => {
    const { version, prod } = assemblerDeux();
    livrer({ version, numero: 3, principale: 'main', cwd: prod, journal: silencieux });
    const r = livrer({ version, numero: 3, principale: 'main', cwd: prod, journal: silencieux });
    expect(r.dejaFusionne).toBe(true);
    expect(distantSur('main')).toBe(version);
  });

  it('refuse si la branche principale a bougé depuis l’assemblage, sans rien fusionner', () => {
    const { version, prod } = assemblerDeux();
    commit('hors.txt', 'poussé à la main');
    git(poste, 'push', '--quiet', 'origin', 'main');
    const avant = distantSur('main');
    expect(() => livrer({ version, numero: 3, principale: 'main', cwd: prod, journal: silencieux })).toThrow('a bougé depuis l’assemblage');
    expect(distantSur('main')).toBe(avant);
    expect(() => distantSur('livraison-3')).toThrow();
  });

  it('refuse une version ou un numéro mal formés', () => {
    const { prod } = assemblerDeux();
    expect(() => livrer({ version: 'HEAD', numero: 3, principale: 'main', cwd: prod, journal: silencieux })).toThrow('Version refusée');
    expect(() => livrer({ version: 'abc1234', numero: '3; rm', principale: 'main', cwd: prod, journal: silencieux })).toThrow('Numéro de livraison refusé');
  });
});
