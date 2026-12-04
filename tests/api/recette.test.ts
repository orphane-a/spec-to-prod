import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { construireCharge } from '../../src/serveur/relais/reel';
import { SCENARIOS, TOUT_VERT, agir, creerAppTest, creerTicket, type AppTest } from './outils';

let app: AppTest;
beforeEach(() => {
  app = creerAppTest();
});
afterEach(async () => {
  await app.serveur.close();
});

/** Mène un bug jusqu'en test (sans conception), avec la version de préprod donnée. */
async function enTest(version = 'a1b2c3d'): Promise<number> {
  const { id } = await creerTicket(app, { nature: 'bug', description: 'La page reste blanche.' });
  await agir(app, id, 'lancer-correction');
  await app.service.recevoir(app.claude.dernierRun().id, { type: 'DEV_TERMINE', controles: TOUT_VERT, scenarios: SCENARIOS });
  await app.service.recevoir(app.deploiement.dernierRun().id, { type: 'PREPROD_DEPLOYEE', urlPreprod: 'https://preprod.exemple.fr', version });
  expect(app.service.lire(id).colonne).toBe('test');
  return id;
}

const noter = (id: number, ordre: number, payload: object) => app.serveur.inject({ method: 'PATCH', url: `/api/tickets/${id}/scenarios/${ordre}`, payload });
const brouillon = (id: number, note: string) => app.serveur.inject({ method: 'PUT', url: `/api/tickets/${id}/brouillon-qa`, payload: { note } });
const charge = (demande: Parameters<typeof construireCharge>[0]) => construireCharge(demande, 'https://kanban.exemple.fr');

describe('résultats des scénarios', () => {
  it('enregistre résultat et observation, et journalise seulement le changement de résultat', async () => {
    const id = await enTest();
    const r = await noter(id, 2, { resultat: 'echoue', observation: '  Aucun message.  ' });
    expect(r.json().scenarios[1]).toMatchObject({ resultat: 'echoue', observation: 'Aucun message.' });
    await noter(id, 2, { resultat: 'echoue', observation: 'Aucun message, page blanche.' });
    const journal = app.depots.tickets.journal(id).filter((e) => e.detail.startsWith('Scénario'));
    expect(journal.map((e) => e.detail)).toEqual(['Scénario « Cas d’erreur » : échoué.']);
    expect(app.service.lire(id).scenarios[1]!.observation).toBe('Aucun message, page blanche.');
  });

  it('refuse un résultat inconnu, une observation trop longue, l’ancien format et un scénario absent', async () => {
    const id = await enTest();
    expect((await noter(id, 1, { resultat: 'bof' })).statusCode).toBe(400);
    expect((await noter(id, 1, { resultat: 'reussi', observation: 'x'.repeat(1001) })).statusCode).toBe(400);
    expect((await noter(id, 1, { fait: true })).statusCode).toBe(400);
    expect((await noter(id, 9, { resultat: 'reussi' })).statusCode).toBe(404);
  });
});

describe('brouillon de la note QA', () => {
  it('se garde côté serveur en test, et se refuse ailleurs', async () => {
    const id = await enTest();
    expect((await brouillon(id, '  Lent sur téléphone.  ')).json().brouillonQa).toBe('Lent sur téléphone.');
    expect(app.service.lire(id).brouillonQa).toBe('Lent sur téléphone.');
    expect((await brouillon(id, 'x'.repeat(5001))).statusCode).toBe(400);
    const { id: autre } = await creerTicket(app);
    expect((await brouillon(autre, 'non')).statusCode).toBe(409);
  });
});

describe('renvoi en dev', () => {
  it('refuse sans échec ni note, puis relance le dev sur la même branche avec une note QA', async () => {
    const id = await enTest();
    const branche = app.service.lire(id).branche;
    let r = await agir(app, id, 'renvoyer-en-dev', { confirmation: true });
    expect(r.statusCode).toBe(409);
    expect(r.json().message).toContain('au moins un scénario échoué');

    await noter(id, 1, { resultat: 'reussi' });
    await noter(id, 2, { resultat: 'echoue', observation: 'Page blanche.' });
    await brouillon(id, 'Le message manque aussi hors connexion.');
    expect((await agir(app, id, 'renvoyer-en-dev')).statusCode).toBe(409);

    r = await agir(app, id, 'renvoyer-en-dev', { confirmation: true });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toMatchObject({ colonne: 'dev', runEnCours: 'dev', branche, iteration: 0, scenarios: [], brouillonQa: '' });
    expect(r.json().notesQa).toEqual([expect.objectContaining({ version: 'a1b2c3d', decision: 'renvoi_dev', note: 'Le message manque aussi hors connexion.' })]);
    expect(r.json().notesQa[0].scenarios).toHaveLength(2);

    const journal = app.depots.tickets.journal(id).map((e) => e.detail);
    const i = journal.indexOf('Passage de En test à En dev.');
    expect(i).toBeGreaterThan(0);
    expect(journal[i + 1]).toContain('1 scénario échoué : « Cas d’erreur »');
  });

  it('transmet le retour de recette à Claude, y compris après un Relancer', async () => {
    const id = await enTest();
    await noter(id, 2, { resultat: 'echoue', observation: 'Page blanche.' });
    await agir(app, id, 'renvoyer-en-dev', { confirmation: true });
    const demande = app.claude.demandes.at(-1)!;
    expect(charge(demande).ticket.retourRecette).toEqual({
      versionTestee: 'a1b2c3d',
      note: '',
      echecs: [{ objectif: 'Cas d’erreur', etapes: SCENARIOS[1]!.etapes, resultatAttendu: SCENARIOS[1]!.resultatAttendu, observation: 'Page blanche.' }],
    });

    // Le dev échoue puis repart : le retour est toujours là.
    await app.service.recevoir(demande.run.id, { type: 'ECHEC', motif: 'Session coupée.' });
    await agir(app, id, 'relancer');
    const relance = app.claude.demandes.at(-1)!;
    expect(relance.run.id).not.toBe(demande.run.id);
    expect(charge(relance).ticket.retourRecette?.echecs).toHaveLength(1);
  });

  it('garde la note QA lisible après le retour en test et après la mise en prod', async () => {
    const id = await enTest('a1b2c3d');
    await noter(id, 2, { resultat: 'echoue' });
    await agir(app, id, 'renvoyer-en-dev', { confirmation: true });
    await app.service.recevoir(app.claude.dernierRun().id, { type: 'DEV_TERMINE', controles: TOUT_VERT, scenarios: SCENARIOS });
    await app.service.recevoir(app.deploiement.dernierRun().id, { type: 'PREPROD_DEPLOYEE', urlPreprod: 'https://preprod.exemple.fr', version: 'f00ba47' });

    let t = app.service.lire(id);
    expect(t).toMatchObject({ colonne: 'test', versionPreprod: 'f00ba47' });
    expect(t.scenarios.every((s) => s.resultat === 'a_tester')).toBe(true);
    expect(t.notesQa).toHaveLength(1);

    await agir(app, id, 'deployer-prod', { confirmation: true });
    t = app.service.lire(id);
    expect(t.notesQa.map((n) => [n.version, n.decision])).toEqual([
      ['a1b2c3d', 'renvoi_dev'],
      ['f00ba47', 'mise_en_prod'],
    ]);
  });

  it('refuse un retour de recette trop long pour la session de dev', async () => {
    const id = await enTest();
    const enorme = 'x'.repeat(1000);
    const scenarios = Array.from({ length: 50 }, (_, i) => ({ id: i + 1, objectif: `S${i}`, etapes: 'e', resultatAttendu: 'r', resultat: 'echoue' as const, observation: enorme }));
    app.depots.tickets.sauver({ ...app.service.lire(id), scenarios }, []);
    const r = await agir(app, id, 'renvoyer-en-dev', { confirmation: true });
    expect(r.statusCode).toBe(400);
    expect(r.json().message).toContain('trop long');
    expect(app.service.lire(id).colonne).toBe('test');
  });
});
