import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { EvenementPipelineLivraison } from '../../src/domaine/livraison';
import { signer } from '../../src/serveur/relais/signature';
import { SCENARIOS, SECRET_TEST, TOUT_VERT, agir, creerAppTest, creerTicket, type AppTest } from './outils';

const PROJET = 3;
let app: AppTest;

beforeEach(() => {
  app = creerAppTest();
  app.base.prepare('UPDATE projets SET livraisons_groupees = 1 WHERE id = ?').run(PROJET);
});
afterEach(async () => {
  await app.serveur.close();
});

/** Un bug du projet basculé dont le dev se termine : il rejoint la préprod. */
async function devTermine(titre: string, description = 'La page reste blanche.'): Promise<number> {
  const { id } = await creerTicket(app, { titre, nature: 'bug', description });
  await agir(app, id, 'lancer-correction');
  await app.service.recevoir(app.claude.dernierRun().id, { type: 'DEV_TERMINE', controles: TOUT_VERT, scenarios: SCENARIOS });
  return id;
}

let commit = 0;
/** Le pipeline répond à la dernière demande d'assemblage : tout inclus, sauf les écartés donnés. */
async function assembler(ecartes: number[] = [], base = app.deploiement.principale) {
  const { run, livraison } = app.deploiement.derniereLivraison();
  expect(run.type).toBe('preprod');
  const version = `abc${String(++commit).padStart(4, '0')}ff`;
  const ids = livraison.tickets.map((t) => t.ticketId);
  await app.livraisons.recevoir(run.id, {
    type: 'PREPROD_ASSEMBLEE',
    urlPreprod: 'https://preprod.optivie.orphane.fr',
    version,
    base,
    inclus: ids.filter((i) => !ecartes.includes(i)),
    ecartes: ecartes.map((ticket) => ({ ticket, motif: 'Conflit avec un ticket assemblé avant lui.', fichiers: ['src/app.ts'] })),
  });
  return { version, livraison };
}

const lire = (id: number) => app.service.lire(id);
const noter = (id: number, ordre: number, resultat: string) => app.serveur.inject({ method: 'PATCH', url: `/api/tickets/${id}/scenarios/${ordre}`, payload: { resultat } });
const livrer = (payload: object) => app.serveur.inject({ method: 'POST', url: `/api/projets/${PROJET}/livrer`, payload });
const etat = async () => (await app.serveur.inject(`/api/projets/${PROJET}/preprod`)).json();

describe('plusieurs tickets en préprod', () => {
  it('trois tickets d’un même projet sont ensemble En test, assemblés dans leur ordre d’arrivée', async () => {
    const a = await devTermine('A');
    expect(lire(a)).toMatchObject({ colonne: 'dev', runEnCours: 'preprod', etatPreprod: 'attente' });
    expect(app.deploiement.livraisons).toHaveLength(1);

    // Pendant l'assemblage, les demandes s'accumulent en une seule.
    const b = await devTermine('B');
    const c = await devTermine('C');
    expect(app.deploiement.livraisons).toHaveLength(1);
    expect((await etat()).assemblageDemande).toBe(true);

    await assembler();
    expect(lire(a)).toMatchObject({ colonne: 'test', etatPreprod: 'incluse' });
    expect(app.deploiement.livraisons).toHaveLength(2);
    expect(app.deploiement.derniereLivraison().livraison.tickets.map((t) => t.ticketId)).toEqual([a, b, c]);

    const { version } = await assembler();
    for (const id of [a, b, c]) expect(lire(id)).toMatchObject({ colonne: 'test', etatPreprod: 'incluse', versionPreprod: version.slice(0, 7) });
    expect(app.deploiement.livraisons).toHaveLength(2);
    expect((await etat()).raisons).toEqual([]);
  });

  it('retirer un ticket reconstruit une préprod sans lui ; le remettre la reconstruit avec lui', async () => {
    const a = await devTermine('A');
    await assembler();
    const b = await devTermine('B');
    await assembler();

    const r = await agir(app, a, 'retirer-preprod');
    expect(r.json()).toMatchObject({ colonne: 'test', etatPreprod: 'hors' });
    expect(app.deploiement.derniereLivraison().livraison.tickets.map((t) => t.ticketId)).toEqual([b]);
    await assembler();
    expect((await etat()).hors).toEqual([a]);
    expect((await etat()).membres).toEqual([b]);

    await agir(app, a, 'remettre-preprod');
    expect(app.deploiement.derniereLivraison().livraison.tickets.map((t) => t.ticketId)).toEqual([b, a]);
    await assembler();
    expect(lire(a)).toMatchObject({ etatPreprod: 'incluse' });
  });

  it('un renvoi en dev ou une suppression reconstruit aussi la préprod', async () => {
    const a = await devTermine('A');
    await assembler();
    const b = await devTermine('B');
    await assembler();
    await noter(a, 1, 'echoue');
    await agir(app, a, 'renvoyer-en-dev', { confirmation: true });
    expect(app.deploiement.derniereLivraison().livraison.tickets.map((t) => t.ticketId)).toEqual([b]);
    await assembler();
    await app.serveur.inject({ method: 'DELETE', url: `/api/tickets/${b}` });
    expect(app.deploiement.derniereLivraison().livraison.tickets).toEqual([]);
  });

  it('un conflit écarte un seul ticket, bloqué en dev avec les fichiers en cause, sans bloquer les autres', async () => {
    const a = await devTermine('A');
    await assembler();
    const b = await devTermine('B');
    await assembler([b]);
    expect(lire(a)).toMatchObject({ colonne: 'test', etatPreprod: 'incluse', blocage: null });
    const bloque = lire(b);
    expect(bloque).toMatchObject({ colonne: 'dev', etatPreprod: null, blocage: { cause: 'conflit' } });
    expect(bloque.blocage!.motif).toContain('src/app.ts');
    expect((await etat()).raisons).toEqual([]);
  });

  it('une branche au nom refusé est écartée d’avance, sans faire échouer l’assemblage des autres', async () => {
    const a = await devTermine('A');
    const { id: b } = await creerTicket(app, { titre: 'B', nature: 'bug', description: 'x' });
    await agir(app, b, 'lancer-correction');
    app.base.prepare("UPDATE tickets SET branche = 'main' WHERE id = ?").run(b);
    await app.service.recevoir(app.claude.dernierRun().id, { type: 'DEV_TERMINE', controles: TOUT_VERT, scenarios: SCENARIOS });
    // L'assemblage de A tourne : la demande de B attend, puis B est écarté au moment d'assembler.
    await assembler();
    expect(lire(b)).toMatchObject({ colonne: 'dev', blocage: { cause: 'conflit' } });
    expect(lire(b).blocage!.motif).toContain('nom refusé');
    expect(app.deploiement.derniereLivraison().livraison.tickets.map((t) => t.ticketId)).toEqual([a]);
  });

  it('les résultats de recette sont gardés quand la préprod change, et la carte le signale', async () => {
    const a = await devTermine('A');
    await assembler();
    await noter(a, 1, 'reussi');
    await devTermine('B');
    await assembler();
    expect(lire(a).scenarios[0]!.resultat).toBe('reussi');
    expect(lire(a).versionRecette).not.toBe(lire(a).versionPreprod);
    expect((await etat()).avertissements.join()).toContain('recette faite sur la version');
  });

  it('un projet non basculé garde une seule préprod et son pipeline par ticket', async () => {
    app.base.prepare('UPDATE projets SET livraisons_groupees = 0 WHERE id = ?').run(PROJET);
    await devTermine('A');
    expect(app.deploiement.livraisons).toHaveLength(0);
    expect(app.deploiement.dernierRun().type).toBe('preprod');
  });
});

describe('livrer en prod', () => {
  async function deuxEnTest() {
    const a = await devTermine('A');
    await assembler();
    const b = await devTermine('B');
    const { version } = await assembler();
    return { a, b, version };
  }

  it('demande la confirmation, refuse un scénario échoué, puis livre exactement la version testée', async () => {
    const { a, b, version } = await deuxEnTest();
    expect((await livrer({})).statusCode).toBe(409);
    expect((await agir(app, a, 'deployer-prod', { confirmation: true })).json().message).toContain('Livrer en prod');

    await noter(b, 1, 'echoue');
    expect((await livrer({ confirmation: true })).json().message).toContain(`#${b}`);
    await noter(b, 1, 'reussi');

    const r = await livrer({ confirmation: true });
    expect(r.statusCode).toBe(200);
    const { run, livraison } = app.deploiement.derniereLivraison();
    expect(run.type).toBe('deploiement');
    expect(livraison).toMatchObject({ numero: 1, version, statut: 'prod' });
    expect(livraison.notes).toBe(`Bugs corrigés\n- #${a} A\n- #${b} B`);
    for (const id of [a, b]) expect(lire(id)).toMatchObject({ colonne: 'deploiement', runEnCours: 'deploiement' });
    expect(lire(a).notesQa.at(-1)).toMatchObject({ decision: 'mise_en_prod' });

    // La prod affiche le commit testé : les deux tickets passent ensemble en Done.
    await app.livraisons.recevoir(run.id, { type: 'DEPLOIEMENT_TERMINE', version: version.slice(0, 7) });
    for (const id of [a, b]) expect(lire(id)).toMatchObject({ colonne: 'done', versionDeployee: version.slice(0, 7) });
    expect((await etat()).historique[0]).toMatchObject({ numero: 1, statut: 'livree' });
  });

  it('une prod qui n’affiche pas le commit testé est un échec', async () => {
    const { a } = await deuxEnTest();
    await livrer({ confirmation: true });
    const { run } = app.deploiement.derniereLivraison();
    await app.livraisons.recevoir(run.id, { type: 'DEPLOIEMENT_TERMINE', version: '9999999' });
    expect(lire(a)).toMatchObject({ colonne: 'deploiement', blocage: { cause: 'echec' } });
  });

  it('un échec bloque toute la livraison, un seul Relancer la reprend', async () => {
    const { a, b } = await deuxEnTest();
    await livrer({ confirmation: true });
    const { run, livraison } = app.deploiement.derniereLivraison();
    await app.livraisons.recevoir(run.id, { type: 'ECHEC', motif: 'Le serveur ne répond pas.' });
    for (const id of [a, b]) expect(lire(id).blocage?.motif).toContain('Livraison 1');
    expect((await agir(app, a, 'relancer')).json().message).toContain('relancez la livraison');

    const r = await app.serveur.inject({ method: 'POST', url: `/api/livraisons/${livraison.id}/relancer` });
    expect(r.statusCode).toBe(200);
    for (const id of [a, b]) expect(lire(id)).toMatchObject({ blocage: null, runEnCours: 'deploiement' });
    expect(app.deploiement.derniereLivraison().run.type).toBe('deploiement');
    expect(app.deploiement.livraisons.filter((d) => d.run.type === 'deploiement')).toHaveLength(2);
  });

  it('refuse si la branche principale a bougé depuis l’assemblage, et reconstruit la préprod', async () => {
    const { a } = await deuxEnTest();
    app.deploiement.principale = 'fedcba9';
    const r = await livrer({ confirmation: true });
    expect(r.statusCode).toBe(409);
    expect(r.json().message).toContain('a bougé');
    expect(lire(a).colonne).toBe('test');
    expect(app.deploiement.derniereLivraison().run.type).toBe('preprod');
    await assembler([], 'fedcba9');
    expect((await livrer({ confirmation: true })).statusCode).toBe(200);
  });

  it('si la branche principale bouge pendant la mise en prod, Relancer reconstruit la préprod puis attend un nouveau clic', async () => {
    const { a, b, version } = await deuxEnTest();
    await livrer({ confirmation: true });
    const prod = app.deploiement.derniereLivraison();
    app.deploiement.principale = 'fedcba9';
    await app.livraisons.recevoir(prod.run.id, { type: 'ECHEC', motif: 'Le pipeline prod a échoué. La branche main a bougé depuis l’assemblage (elle est sur fedcba9) : rien n’est fusionné.' });

    // Relancer ne va pas en prod : il reconstruit la préprod avec les seuls tickets livrés.
    const r = await app.serveur.inject({ method: 'POST', url: `/api/livraisons/${prod.livraison.id}/relancer` });
    expect(r.statusCode).toBe(200);
    const reconstruction = app.deploiement.derniereLivraison();
    expect(reconstruction.run.type).toBe('preprod');
    expect(reconstruction.livraison).toMatchObject({ id: prod.livraison.id, numero: 1, statut: 'assemblage' });
    for (const id of [a, b]) expect(lire(id)).toMatchObject({ colonne: 'deploiement', blocage: { cause: 'echec' } });
    expect(r.json().enCours).toMatchObject({ statut: 'assemblage' });

    await app.livraisons.recevoir(reconstruction.run.id, {
      type: 'PREPROD_ASSEMBLEE',
      urlPreprod: 'https://preprod.optivie.orphane.fr',
      version: 'beef0001ff',
      base: 'fedcba9',
      inclus: [a, b],
      ecartes: [],
    });
    const apres = (await etat()).enCours;
    expect(apres).toMatchObject({ statut: 'echec_prod', version: 'beef0001ff', base: 'fedcba9' });
    expect(apres.motifEchec).toContain('Préprod reconstruite');
    for (const id of [a, b]) expect(lire(id)).toMatchObject({ colonne: 'deploiement', blocage: { cause: 'echec' } });
    expect(app.depots.tickets.journal(a).map((e) => e.detail).join('\n')).toContain('beef000');

    // Le nouveau clic envoie en prod la version reconstruite.
    const deuxieme = await app.serveur.inject({ method: 'POST', url: `/api/livraisons/${prod.livraison.id}/relancer` });
    expect(deuxieme.statusCode).toBe(200);
    const enProd = app.deploiement.derniereLivraison();
    expect(enProd.run.type).toBe('deploiement');
    expect(enProd.livraison).toMatchObject({ statut: 'prod', version: 'beef0001ff' });
    for (const id of [a, b]) expect(lire(id)).toMatchObject({ blocage: null, runEnCours: 'deploiement' });
    await app.livraisons.recevoir(enProd.run.id, { type: 'DEPLOIEMENT_TERMINE', version: 'beef000' });
    for (const id of [a, b]) expect(lire(id)).toMatchObject({ colonne: 'done', versionDeployee: 'beef000' });
    expect(version).not.toBe('beef0001ff');
  });

  it('Relancer reconstruit aussi quand le kanban voit la branche principale bouger, même sans le motif', async () => {
    await deuxEnTest();
    await livrer({ confirmation: true });
    const prod = app.deploiement.derniereLivraison();
    app.deploiement.principale = 'fedcba9';
    await app.livraisons.recevoir(prod.run.id, { type: 'ECHEC', motif: 'Le pipeline prod a échoué. Détail : https://github.com/x/y/actions/runs/1' });
    await app.serveur.inject({ method: 'POST', url: `/api/livraisons/${prod.livraison.id}/relancer` });
    expect(app.deploiement.derniereLivraison().run.type).toBe('preprod');
  });

  it('pendant une mise en prod, un nouvel assemblage attend sa fin', async () => {
    await deuxEnTest();
    await livrer({ confirmation: true });
    const prod = app.deploiement.derniereLivraison();
    await devTermine('C');
    expect(app.deploiement.derniereLivraison()).toBe(prod);
    await app.livraisons.recevoir(prod.run.id, { type: 'DEPLOIEMENT_TERMINE', version: prod.livraison.version! });
    expect(app.deploiement.derniereLivraison().run.type).toBe('preprod');
  });
});

describe('webhook signé du pipeline pour une livraison', () => {
  const poster = (corps: object) => {
    const brut = JSON.stringify(corps);
    return app.serveur.inject({
      method: 'POST',
      url: '/relais/webhooks/pipeline',
      headers: { 'content-type': 'application/json', 'x-signature': signer(brut, SECRET_TEST) },
      payload: brut,
    });
  };

  it('accepte le compte rendu d’assemblage et refuse un événement de ticket', async () => {
    const a = await devTermine('A');
    const { run } = app.deploiement.derniereLivraison();
    expect((await poster({ runId: run.id, evenement: { type: 'PREPROD_DEPLOYEE', urlPreprod: 'https://x.fr', version: 'abc1234' } })).statusCode).toBe(400);
    const evenement: EvenementPipelineLivraison = { type: 'PREPROD_ASSEMBLEE', urlPreprod: 'https://preprod.optivie.orphane.fr', version: 'abc1234', base: '0000000', inclus: [a], ecartes: [] };
    const r = await poster({ runId: run.id, evenement });
    expect(r.statusCode).toBe(200);
    expect(lire(a).colonne).toBe('test');
  });
});
