import { expect, test, type Locator, type Page } from '@playwright/test';

export const MOT_DE_PASSE = 'mot-de-passe-des-tests-e2e';

// Chaque parcours commence connecté : le cookie de session est partagé avec la page.
test.beforeEach(async ({ page }, info) => {
  if (info.title.startsWith('connexion')) return;
  const r = await page.request.post('/api/connexion', { data: { motDePasse: MOT_DE_PASSE } });
  expect(r.status()).toBe(204);
});

test('connexion : le tableau demande le mot de passe et refuse un mauvais', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Ajouter un ticket' })).toHaveCount(0);
  await page.getByLabel('Mot de passe').fill('mauvais mot de passe');
  await page.getByRole('button', { name: 'Se connecter' }).click();
  await expect(page.getByText('Mot de passe incorrect.')).toBeVisible();
  await page.getByLabel('Mot de passe').fill(MOT_DE_PASSE);
  await page.getByRole('button', { name: 'Se connecter' }).click();
  await expect(page.getByRole('button', { name: 'Ajouter un ticket' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('button', { name: 'Ajouter un ticket' })).toBeVisible();
});

const colonne = (page: Page, nom: string) => page.getByRole('region', { name: nom, exact: true });

/** Choisit le résultat d'un scénario dans la fiche ouverte. */
async function resultat(fiche: Locator, objectif: string, choix: 'À tester' | 'Réussi' | 'Échoué') {
  const groupe = fiche.getByRole('group', { name: `Résultat de « ${objectif} »` });
  await groupe.getByRole('radio', { name: choix }).check();
  await expect(groupe.getByRole('radio', { name: choix })).toBeChecked();
}

async function ajouterTicket(page: Page, titre: string, description: string, projet = 'Optivie') {
  await page.getByRole('button', { name: 'Ajouter un ticket' }).click();
  const fenetre = page.getByRole('dialog', { name: 'Ajouter un ticket au backlog' });
  await fenetre.getByLabel('Titre').fill(titre);
  await fenetre.getByLabel('Description').fill(description);
  await fenetre.getByLabel('Projet').selectOption({ label: projet });
  await fenetre.getByRole('button', { name: 'Ajouter au backlog' }).click();
  await expect(fenetre).toBeHidden();
  return colonne(page, 'Backlog').getByRole('article', { name: titre });
}

test('un ticket va du backlog à Done avec trois décisions et une confirmation', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Spec to prod', level: 1 })).toBeVisible();
  await expect(colonne(page, 'En test').getByText('Aucun ticket à tester pour l’instant.')).toBeVisible();

  const titre = 'Rappels aux bénévoles par email';
  const carte = await ajouterTicket(page, titre, 'Un rappel la veille de chaque Lipapote.');
  await expect(carte).toBeVisible();
  await expect(carte.getByRole('button', { name: 'Déployer en prod' })).toHaveCount(0);

  await carte.getByRole('button', { name: 'Lancer la conception' }).click();
  const enConception = colonne(page, 'En conception').getByRole('article', { name: titre });
  await expect(enConception.getByText('Claude conçoit la maquette')).toBeVisible();
  await expect(enConception.getByRole('button', { name: 'Lancer le dev' })).toBeDisabled();
  await expect(enConception.getByText('Spec et maquette prêtes')).toBeVisible();

  await enConception.getByRole('button', { name: 'Voir le design' }).click();
  const fiche = page.getByRole('dialog', { name: titre });
  await expect(fiche.getByRole('heading', { name: 'Écrans' })).toBeVisible();
  await expect(fiche.frameLocator('iframe[title="Maquette du ticket"]').getByRole('heading', { name: titre })).toBeVisible();
  await expect(fiche.getByRole('link', { name: 'Ouvrir la maquette en plein écran' })).toHaveAttribute('href', /^\/api\/tickets\/\d+\/maquette/);
  await expect(fiche.getByRole('link', { name: 'Voir le fichier source' })).toHaveAttribute('href', /^https:\/\/maquette\.exemple\.test\//);
  await fiche.getByRole('tab', { name: 'Spec' }).click();
  await expect(fiche.getByRole('heading', { name: 'Exigences indispensables' })).toBeVisible();
  await fiche.getByRole('button', { name: 'Fermer' }).click();

  await enConception.getByRole('button', { name: 'Lancer le dev' }).click();
  const enDev = colonne(page, 'En dev').getByRole('article', { name: titre });
  await expect(enDev.getByText(/Branche claude\/\d+-rappels-aux-benevoles-par-email/)).toBeVisible();

  const enTest = colonne(page, 'En test').getByRole('article', { name: titre });
  await expect(enTest.getByText('Préprod à jour')).toBeVisible({ timeout: 15_000 });
  await expect(enTest.getByText('0 réussi, 0 échoué, 3 à tester.')).toBeVisible();

  await enTest.getByRole('button', { name: 'Ouvrir les scénarios' }).click();
  await resultat(fiche, 'Cas nominal', 'Réussi');
  await fiche.getByRole('button', { name: 'Fermer' }).click();
  await expect(enTest.getByText('1 réussi, 0 échoué, 2 à tester.')).toBeVisible();

  await enTest.getByRole('button', { name: 'Déployer en prod' }).click();
  const confirmation = page.getByRole('dialog', { name: 'Déployer en prod ?' });
  await confirmation.getByRole('button', { name: 'Annuler' }).click();
  await expect(enTest).toBeVisible();

  await enTest.getByRole('button', { name: 'Déployer en prod' }).click();
  await confirmation.getByRole('button', { name: 'Oui, déployer en prod' }).click();

  const done = colonne(page, 'Done').getByRole('article', { name: titre });
  await expect(done.getByText(/Optivie, en ligne le \d+ \S+/)).toBeVisible({ timeout: 15_000 });

  await done.getByRole('button', { name: titre }).click();
  await fiche.getByRole('tab', { name: 'Journal' }).click();
  await expect(fiche.getByText('Passage de Déploiement en prod à Done.')).toBeVisible();
});

test('quota atteint : bandeau, ticket bloqué, reprise seulement par Relancer', async ({ page }) => {
  await page.goto('/');
  const titre = 'Export des bénévoles en CSV';
  const carte = await ajouterTicket(page, titre, 'Export pour la trésorière #simu:quota');
  await carte.getByRole('button', { name: 'Lancer la conception' }).click();

  const bloquee = colonne(page, 'En conception').getByRole('article', { name: `${titre}, bloqué` });
  await expect(bloquee.getByText('Bloqué : Quota Claude atteint.')).toBeVisible();
  await expect(page.getByText('Quota Claude épuisé.')).toBeVisible();
  await expect(page.getByText('Quota Claude de la semaine : épuisé')).toBeVisible();

  await page.waitForTimeout(1000);
  await expect(bloquee).toBeVisible();

  await bloquee.getByRole('button', { name: 'Relancer' }).click();
  await expect(colonne(page, 'En conception').getByRole('article', { name: titre }).getByText('Spec prête')).toBeVisible();
  await expect(page.getByText('Quota Claude épuisé.')).toBeHidden();
});

test('glisser une carte déclenche les décisions manuelles, et seulement elles', async ({ page }) => {
  await page.goto('/');
  const titre = 'Carte à glisser';
  const carte = await ajouterTicket(page, titre, 'Pour le glisser-déposer');

  // Saut de colonne : le message s'affiche au survol, la carte reste en place.
  await carte.hover();
  await page.mouse.down();
  await colonne(page, 'En dev').hover();
  await colonne(page, 'En dev').hover({ position: { x: 40, y: 400 } });
  await expect(colonne(page, 'En dev').getByRole('status')).toHaveText('Un ticket ne saute pas de colonne : il avance une étape à la fois.');
  await page.mouse.up();
  await expect(colonne(page, 'Backlog').getByRole('article', { name: titre })).toBeVisible();
  await expect(colonne(page, 'En dev').getByRole('status')).toHaveCount(0);

  // Backlog vers En conception : la conception démarre.
  await carte.dragTo(colonne(page, 'En conception'));
  const enConception = colonne(page, 'En conception').getByRole('article', { name: titre });
  await expect(enConception.getByText('Spec et maquette prêtes')).toBeVisible();

  // En conception vers En dev : le dev démarre.
  await enConception.dragTo(colonne(page, 'En dev'));
  const enTest = colonne(page, 'En test').getByRole('article', { name: titre });
  await expect(enTest.getByText('Préprod à jour')).toBeVisible({ timeout: 15_000 });

  // En test vers Déploiement en prod : la confirmation est obligatoire.
  await enTest.dragTo(colonne(page, 'Déploiement en prod'));
  const confirmation = page.getByRole('dialog', { name: 'Déployer en prod ?' });
  await expect(confirmation).toBeVisible();
  await confirmation.getByRole('button', { name: 'Annuler' }).click();
  await expect(enTest).toBeVisible();
});

test('un ticket se supprime hors du backlog quand aucun run ne tourne', async ({ page }) => {
  await page.goto('/');
  const titre = 'Ticket à abandonner';
  await ajouterTicket(page, titre, 'Plus utile');
  await colonne(page, 'Backlog').getByRole('article', { name: titre }).dragTo(colonne(page, 'En conception'));
  const enConception = colonne(page, 'En conception').getByRole('article', { name: titre });

  // Pendant la rédaction de la spec, ni modifier ni supprimer.
  await enConception.getByRole('button', { name: titre }).click();
  const fiche = page.getByRole('dialog', { name: titre });
  await expect(fiche.getByRole('button', { name: 'Supprimer' })).toHaveCount(0);
  await expect(fiche.getByRole('button', { name: 'Modifier' })).toHaveCount(0);

  // Une fois spec et maquette prêtes, la suppression redevient possible, la modification non.
  await expect(fiche.getByRole('button', { name: 'Supprimer' })).toBeVisible({ timeout: 15_000 });
  await expect(fiche.getByRole('button', { name: 'Modifier' })).toHaveCount(0);
  await fiche.getByRole('button', { name: 'Supprimer' }).click();
  const confirmation = page.getByRole('dialog', { name: 'Supprimer ce ticket ?' });
  await expect(confirmation.getByText('La branche GitHub et ce qui est déjà en ligne ne seront pas touchés.')).toBeVisible();
  await confirmation.getByRole('button', { name: 'Supprimer' }).click();
  await expect(page.getByRole('article', { name: titre })).toHaveCount(0);
});

test('le backlog se modifie et se supprime', async ({ page }) => {
  await page.goto('/');
  const carte = await ajouterTicket(page, 'Idée à jeter', 'Brouillon');
  await carte.getByRole('button', { name: 'Idée à jeter' }).click();
  const fiche = page.getByRole('dialog', { name: 'Idée à jeter' });
  await fiche.getByRole('button', { name: 'Supprimer' }).click();
  await page.getByRole('dialog', { name: 'Supprimer ce ticket ?' }).getByRole('button', { name: 'Supprimer' }).click();
  await expect(page.getByRole('article', { name: 'Idée à jeter' })).toHaveCount(0);
});

test('la spec et le design se corrigent à la main depuis la fiche, sans changer de colonne', async ({ page }) => {
  await page.goto('/');
  const titre = 'Correction à la main du design';
  const carte = await ajouterTicket(page, titre, 'Retravailler la maquette ailleurs, puis corriger la fiche.');
  await carte.getByRole('button', { name: 'Lancer la conception' }).click();
  const enConception = colonne(page, 'En conception').getByRole('article', { name: titre });
  await expect(enConception.getByText('Spec et maquette prêtes')).toBeVisible({ timeout: 15_000 });

  await enConception.getByRole('button', { name: 'Voir le design' }).click();
  const fiche = page.getByRole('dialog', { name: titre });
  await expect(fiche.getByText('Version 1')).toBeVisible();

  // Un lien en http est refusé par le serveur : le message s'affiche et le texte saisi reste là.
  await fiche.getByRole('button', { name: 'Modifier' }).click();
  const resume = fiche.getByLabel('Résumé du design en markdown');
  await expect(resume).not.toHaveValue('');
  await resume.fill('# Écrans retravaillés\n\nLa maquette a été reprise sur Claude Design.');
  await fiche.getByLabel('Lien de la maquette').fill('http://maquette.exemple.test/refusee.html');
  await fiche.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(fiche.getByRole('alert')).toHaveText('Le lien de la maquette doit être une adresse https valide.');
  await expect(resume).toHaveValue(/La maquette a été reprise/);

  const nouveauLien = 'https://claude.ai/design/maquette-retravaillee';
  await fiche.getByLabel('Lien de la maquette').fill(nouveauLien);
  await fiche.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(fiche.getByText('Version 2')).toBeVisible();
  await expect(fiche.getByRole('heading', { name: 'Écrans retravaillés' })).toBeVisible();
  await expect(fiche.getByRole('link', { name: 'Ouvrir la maquette' })).toHaveAttribute('href', nouveauLien);

  // Annuler ne change rien, Échap annule l'édition sans fermer la fiche.
  await fiche.getByRole('button', { name: 'Modifier' }).click();
  await fiche.getByLabel('Résumé du design en markdown').fill('Brouillon abandonné');
  await page.keyboard.press('Escape');
  await expect(fiche).toBeVisible();
  await expect(fiche.getByLabel('Résumé du design en markdown')).toHaveCount(0);
  await expect(fiche.getByText('Version 2')).toBeVisible();
  await expect(fiche.getByText('Brouillon abandonné')).toHaveCount(0);

  // La spec se corrige de la même façon.
  await fiche.getByRole('tab', { name: 'Spec' }).click();
  await expect(fiche.getByText('Version 1')).toBeVisible();
  await fiche.getByRole('button', { name: 'Modifier' }).click();
  await fiche.getByLabel('Spec en markdown').fill('# Spec revue à la main\n\nUne exigence de plus.');
  await fiche.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(fiche.getByText('Version 2')).toBeVisible();
  await expect(fiche.getByRole('heading', { name: 'Spec revue à la main' })).toBeVisible();

  // Le journal garde la trace des deux corrections.
  await fiche.getByRole('tab', { name: 'Journal' }).click();
  await expect(fiche.getByText('Design modifié à la main (version 2).')).toBeVisible();
  await expect(fiche.getByText('Spec modifiée à la main (version 2).')).toBeVisible();

  // Le ticket n'a pas changé de colonne.
  await fiche.getByRole('button', { name: 'Fermer' }).click();
  await expect(colonne(page, 'En conception').getByRole('article', { name: titre })).toBeVisible();
});

test('un commentaire sur la spec attend le prochain run, puis il est transmis à Claude', async ({ page }) => {
  await page.goto('/');
  const titre = 'Commentaires sur la spec';
  const carte = await ajouterTicket(page, titre, 'Un retour avant la rédaction de la spec.');

  await carte.getByRole('button', { name: titre }).click();
  const fiche = page.getByRole('dialog', { name: titre });
  await fiche.getByRole('tab', { name: /^Commentaires/ }).click();
  await expect(fiche.getByText('Aucun commentaire pour l’instant.')).toBeVisible();

  // Le bouton reste inactif tant que le champ est vide.
  await expect(fiche.getByRole('button', { name: 'Envoyer' })).toBeDisabled();
  await fiche.getByLabel('Sujet').selectOption({ label: 'Spec' });
  await fiche.getByLabel('Ton commentaire').fill('Prévoir le cas des bénévoles sans email.');
  await fiche.getByLabel('Ton commentaire').press('Control+Enter');
  await expect(fiche.getByText('Prévoir le cas des bénévoles sans email.')).toBeVisible();
  await expect(fiche.getByText('En attente du prochain run')).toBeVisible();
  await expect(fiche.getByLabel('Ton commentaire')).toHaveValue('');
  await fiche.getByRole('button', { name: 'Fermer' }).click();

  await carte.getByRole('button', { name: 'Lancer la conception' }).click();
  const enConception = colonne(page, 'En conception').getByRole('article', { name: titre });
  await enConception.getByRole('button', { name: titre }).click();
  await fiche.getByRole('tab', { name: /^Commentaires/ }).click();
  await expect(fiche.getByText(/^Transmis à Claude le/)).toBeVisible();
  await expect(fiche.getByRole('button', { name: 'Supprimer' })).toHaveCount(0);

  await fiche.getByRole('tab', { name: 'Journal' }).click();
  await expect(fiche.getByText('1 commentaire transmis à Claude.')).toBeVisible();
});

test('en conception, un commentaire sur le design relance aussitôt le design', async ({ page }) => {
  await page.goto('/');
  const titre = 'Relance du design par un commentaire';
  const carte = await ajouterTicket(page, titre, 'Un retour sur la maquette.');
  await carte.getByRole('button', { name: 'Lancer la conception' }).click();
  const enConception = colonne(page, 'En conception').getByRole('article', { name: titre });
  await expect(enConception.getByText('Spec et maquette prêtes')).toBeVisible({ timeout: 15_000 });

  await enConception.getByRole('button', { name: 'Voir le design' }).click();
  const fiche = page.getByRole('dialog', { name: titre });
  await expect(fiche.getByText('Version 1')).toBeVisible();
  await fiche.getByRole('button', { name: 'Commenter' }).click();
  await expect(fiche.getByLabel('Sujet')).toHaveValue('design');
  await fiche.getByLabel('Ton commentaire').fill('Le bouton principal doit être plus visible.');
  await fiche.getByRole('button', { name: 'Envoyer' }).click();
  await expect(fiche.getByText(/^Transmis à Claude le/)).toBeVisible();

  // Le mode simulé livre une nouvelle maquette : le design passe en version 2.
  await fiche.getByRole('tab', { name: 'Design' }).click();
  await expect(fiche.getByText('Version 2')).toBeVisible({ timeout: 15_000 });
  await fiche.getByRole('tab', { name: 'Journal' }).click();
  await expect(fiche.getByText('Claude retravaille le design avec vos commentaires.')).toBeVisible();
});

const colonneBugs = (page: Page, nom: string) => page.getByRole('region', { name: `Bugs, ${nom}`, exact: true });

test('un bug signalé va du backlog à Done sans conception', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Bugs', level: 2 })).toBeVisible();
  await expect(colonneBugs(page, 'En conception').getByText('Pas de spec pour un bug : la carte passe directement en dev.')).toBeVisible();

  await page.getByRole('button', { name: 'Signaler un bug' }).click();
  const fenetre = page.getByRole('dialog', { name: 'Signaler un bug' });
  const titre = 'Le bouton Envoyer reste grisé';
  await fenetre.getByLabel('Titre').fill(titre);
  await fenetre.getByLabel('Description').fill('Après le remplissage du formulaire d’inscription, le bouton reste grisé.');
  // Un autre projet que les parcours précédents, dont la préprod reste occupée par un ticket en test.
  await fenetre.getByLabel('Projet').selectOption({ label: 'Interface JDR' });
  await fenetre.getByRole('button', { name: 'Ajouter aux bugs' }).click();
  await expect(fenetre).toBeHidden();

  const carte = colonneBugs(page, 'Backlog').getByRole('article', { name: titre });
  await expect(carte.getByText('Signalé par vous')).toBeVisible();
  await expect(colonne(page, 'Backlog').getByRole('article', { name: titre })).toHaveCount(0);
  await expect(carte.getByRole('button', { name: 'Lancer la conception' })).toHaveCount(0);

  await carte.getByRole('button', { name: 'Lancer la correction' }).click();
  const enDev = colonneBugs(page, 'En dev').getByRole('article', { name: titre });
  await expect(enDev.getByText(/Branche claude\/\d+-le-bouton-envoyer-reste-grise/)).toBeVisible();

  const enTest = colonneBugs(page, 'En test').getByRole('article', { name: titre });
  await expect(enTest.getByText('0 réussi, 0 échoué, 2 à tester.')).toBeVisible({ timeout: 15_000 });

  await enTest.getByRole('button', { name: 'Ouvrir les scénarios' }).click();
  const fiche = page.getByRole('dialog', { name: titre });
  await expect(fiche.getByRole('tab', { name: 'Spec' })).toHaveCount(0);
  await expect(fiche.getByRole('group', { name: 'Résultat de « Rejouer le bug »' })).toBeVisible();
  await fiche.getByRole('button', { name: 'Fermer' }).click();

  await enTest.getByRole('button', { name: 'Déployer en prod' }).click();
  await page.getByRole('dialog', { name: 'Déployer en prod ?' }).getByRole('button', { name: 'Oui, déployer en prod' }).click();
  await expect(colonneBugs(page, 'Done').getByRole('article', { name: titre }).getByText(/corrigé le/)).toBeVisible({ timeout: 15_000 });
});

test('une recette en échec renvoie le ticket en dev, puis une nouvelle recette part sur la nouvelle préprod', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Signaler un bug' }).click();
  const fenetre = page.getByRole('dialog', { name: 'Signaler un bug' });
  const titre = 'Le total du panier est faux';
  await fenetre.getByLabel('Titre').fill(titre);
  await fenetre.getByLabel('Description').fill('Avec deux articles, le total affiche le prix d’un seul.');
  // Un projet dont la préprod est libre.
  await fenetre.getByLabel('Projet').selectOption({ label: 'Briauthé' });
  await fenetre.getByRole('button', { name: 'Ajouter aux bugs' }).click();
  await colonneBugs(page, 'Backlog').getByRole('article', { name: titre }).getByRole('button', { name: 'Lancer la correction' }).click();

  const enTest = colonneBugs(page, 'En test').getByRole('article', { name: titre });
  await expect(enTest.getByText('0 réussi, 0 échoué, 2 à tester.')).toBeVisible({ timeout: 15_000 });
  // Sans échec ni note, le renvoi n'est pas proposé sur la carte.
  await expect(enTest.getByRole('button', { name: 'Renvoyer en dev' })).toHaveCount(0);

  await enTest.getByRole('button', { name: 'Ouvrir les scénarios' }).click();
  const fiche = page.getByRole('dialog', { name: titre });
  await expect(fiche.getByRole('button', { name: 'Renvoyer en dev' })).toBeDisabled();
  await expect(fiche.getByText('Pour renvoyer en dev, marquez au moins un scénario échoué ou écrivez une note.')).toBeVisible();

  await resultat(fiche, 'Rejouer le bug', 'Échoué');
  const observation = fiche.getByRole('listitem').filter({ hasText: 'Rejouer le bug' }).getByLabel('Observation, facultative');
  await observation.fill('Le total reste à 12 euros pour deux articles.');
  const note = fiche.getByLabel('Ce que vous avez constaté en préprod', { exact: false });
  await note.fill('Même souci après avoir vidé le panier.');
  await note.blur();
  await expect(fiche.getByText('Brouillon enregistré.')).toBeVisible();

  // Le brouillon et l'observation survivent à la fermeture de la fiche.
  await fiche.getByRole('button', { name: 'Fermer' }).click();
  await expect(enTest.getByText('0 réussi, 1 échoué, 1 à tester.')).toBeVisible();
  await expect(enTest.getByRole('button', { name: 'Renvoyer en dev' })).toBeVisible();
  await enTest.getByRole('button', { name: 'Ouvrir les scénarios' }).click();
  await expect(observation).toHaveValue('Le total reste à 12 euros pour deux articles.');
  await expect(note).toHaveValue('Même souci après avoir vidé le panier.');

  await fiche.getByRole('button', { name: 'Renvoyer en dev' }).click();
  const confirmation = page.getByRole('dialog', { name: 'Renvoyer en dev ?' });
  await expect(confirmation.getByText('elle consomme du quota Claude', { exact: false })).toBeVisible();
  await confirmation.getByRole('button', { name: 'Oui, renvoyer en dev' }).click();

  // La fiche revient, le ticket est reparti en dev, la note QA est lisible.
  await expect(colonneBugs(page, 'En dev').getByRole('article', { name: titre })).toBeVisible();
  await expect(fiche.getByRole('heading', { name: 'Notes QA' })).toBeVisible();
  await expect(fiche.getByText('Même souci après avoir vidé le panier.')).toBeVisible();

  // Nouvelle préprod, nouveaux scénarios dont la vérification du point échoué, tous à tester.
  await expect(fiche.getByRole('group', { name: 'Résultat de « Vérifier : Rejouer le bug »' })).toBeVisible({ timeout: 15_000 });
  await expect(fiche.getByText('0 réussi, 0 échoué, 3 à tester.')).toBeVisible();
  await resultat(fiche, 'Vérifier : Rejouer le bug', 'Réussi');
  await expect(fiche.getByRole('heading', { name: 'Notes QA' })).toBeVisible();
  await fiche.getByRole('tab', { name: 'Journal' }).click();
  await expect(fiche.getByText('Passage de En test à En dev.')).toBeVisible();
  await expect(fiche.getByText(/1 scénario échoué : « Rejouer le bug », avec une note\./)).toBeVisible();
  await fiche.getByRole('button', { name: 'Fermer' }).click();

  // La mise en prod avertit des scénarios encore à tester, sans interdire.
  await enTest.getByRole('button', { name: 'Déployer en prod' }).click();
  const prod = page.getByRole('dialog', { name: 'Déployer en prod ?' });
  await expect(prod.getByText('il reste des scénarios échoués ou à tester', { exact: false })).toBeVisible();
  await prod.getByRole('button', { name: 'Oui, déployer en prod' }).click();
  await expect(colonneBugs(page, 'Done').getByRole('article', { name: titre })).toBeVisible({ timeout: 15_000 });
});

test('le lien d’un ticket ouvre sa fiche, survit au rechargement et se ferme par le bouton retour', async ({ page, context }) => {
  await page.goto('/');
  const titre = 'Lien direct vers une fiche';
  const carte = await ajouterTicket(page, titre, 'Pour partager un ticket.');
  const numero = (await carte.locator('.numero-ticket').textContent())!;
  expect(numero).toMatch(/^#\d+$/);
  const id = numero.slice(1);

  // Ouvrir la fiche met le numéro dans l'adresse, et dans le titre de la fiche.
  await carte.getByRole('button', { name: titre }).click();
  const fiche = page.getByRole('dialog', { name: `#${id} ${titre}` });
  await expect(fiche).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`\\?ticket=${id}$`));

  // Recharger garde la fiche ouverte.
  await page.reload();
  await expect(fiche).toBeVisible();

  // Copier le lien.
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await fiche.getByRole('button', { name: 'Copier le lien' }).click();
  await expect(fiche.getByText('Lien copié.')).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toMatch(new RegExp(`/\\?ticket=${id}$`));

  // Fermer retire le numéro de l'adresse.
  await fiche.getByRole('button', { name: 'Fermer' }).click();
  await expect(fiche).toBeHidden();
  await expect(page).not.toHaveURL(/ticket=/);

  // Le bouton retour du navigateur ferme la fiche.
  await carte.getByRole('button', { name: titre }).click();
  await expect(fiche).toBeVisible();
  await page.goBack();
  await expect(fiche).toBeHidden();
  await expect(page).not.toHaveURL(/ticket=/);
  await expect(carte).toBeVisible();
});

test('un numéro de ticket inconnu affiche un message clair', async ({ page }) => {
  await page.goto('/?ticket=987654');
  const fenetre = page.getByRole('dialog', { name: 'Ticket introuvable' });
  await expect(fenetre.getByText('Ce ticket n’existe pas ou a été supprimé.')).toBeVisible();
  await fenetre.getByRole('button', { name: 'Fermer' }).click();
  await expect(page).not.toHaveURL(/ticket=/);
});

test('connexion : le lien d’un ticket ouvre sa fiche après la connexion, aussi sur téléphone', async ({ page }) => {
  // Le ticket est créé par l'API, avec une session à part.
  const api = await page.context().request;
  await api.post('/api/connexion', { data: { motDePasse: MOT_DE_PASSE } });
  const ticket = await (await api.post('/api/tickets', { data: { titre: 'Ouvert depuis un lien', description: '' } })).json();
  await api.post('/api/deconnexion');

  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto(`/?ticket=${ticket.id}`);
  await page.getByLabel('Mot de passe').fill(MOT_DE_PASSE);
  await page.getByRole('button', { name: 'Se connecter' }).click();
  await expect(page.getByRole('dialog', { name: `#${ticket.id} Ouvert depuis un lien` })).toBeVisible();
});

/** Glisse une carte et la tient au dessus d'un point de la cible, par petits pas comme une vraie souris. */
async function glisserSur(page: Page, carte: Locator, cible: Locator, hauteur: (h: number) => number) {
  await carte.hover();
  await page.mouse.down();
  const boite = (await cible.boundingBox())!;
  await page.mouse.move(boite.x + 30, boite.y + hauteur(boite.height), { steps: 6 });
  await page.mouse.move(boite.x + 40, boite.y + hauteur(boite.height), { steps: 6 });
}

test('la priorité et l’ordre du backlog survivent au rechargement et à une modification', async ({ page }) => {
  await page.goto('/');
  const backlog = colonne(page, 'Backlog');
  // Projet à part, filtré : un backlog court, sans défilement pendant le glisser.
  const filtrer = () => page.getByRole('group', { name: 'Filtrer par projet' }).getByRole('button', { name: 'Briauthé' }).click();
  await filtrer();
  const [a, b, c] = ['Ordre A', 'Ordre B', 'Ordre C'];
  for (const titre of [a, b, c]) await ajouterTicket(page, titre, 'Pour ranger le backlog', 'Briauthé');

  /** Ordre de nos cartes dans le backlog, les tickets des autres parcours mis de côté. */
  const ordre = async () => (await backlog.getByRole('article').evaluateAll((l) => l.map((e) => e.getAttribute('aria-label')))).filter((t) => t?.startsWith('Ordre '));
  await expect.poll(ordre).toEqual([a, b, c]);

  // Monter : le focus reste sur la carte déplacée.
  await backlog.getByRole('button', { name: `Monter « ${c} »` }).click();
  await expect.poll(ordre).toEqual([a, c, b]);
  await expect(backlog.getByRole('button', { name: `Monter « ${c} »` })).toBeFocused();

  // Glisser A sur la moitié basse de B : A passe après B.
  await glisserSur(page, backlog.getByRole('article', { name: a }), backlog.getByRole('article', { name: b }), (h) => h - 10);
  await page.mouse.up();
  await expect.poll(ordre).toEqual([c, b, a]);

  await page.reload();
  await filtrer();
  await expect.poll(ordre).toEqual([c, b, a]);

  // Une modification ne change pas la place.
  await backlog.getByRole('button', { name: b, exact: true }).click();
  const fiche = page.getByRole('dialog', { name: `#${(await backlog.getByRole('article', { name: b }).locator('.numero-ticket').textContent())!.slice(1)} ${b}` });
  await fiche.getByRole('button', { name: 'Modifier' }).click();
  const modification = page.getByRole('dialog', { name: 'Modifier le ticket' });
  await modification.getByLabel('Description').fill('Description modifiée');
  await modification.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(modification).toBeHidden();
  await fiche.getByRole('button', { name: 'Fermer' }).click();
  await expect.poll(ordre).toEqual([c, b, a]);

  // Priorité haute depuis la fiche : C passe en tête du backlog, avec le texte sur sa carte.
  await backlog.getByRole('button', { name: c, exact: true }).click();
  const ficheC = page.getByRole('dialog').filter({ hasText: 'Copier le lien' });
  await ficheC.getByLabel('Priorité').selectOption({ label: 'Haute' });
  await expect(backlog.getByRole('article', { name: c }).getByText('Priorité haute')).toBeVisible();
  await ficheC.getByRole('button', { name: 'Fermer' }).click();
  await expect(backlog.getByRole('article').first()).toHaveAttribute('aria-label', c);

  // Un dépôt dans un autre groupe est refusé avec une explication.
  await glisserSur(page, backlog.getByRole('article', { name: a }), backlog.getByRole('article', { name: c }), () => 14);
  await expect(backlog.getByRole('status').filter({ hasText: 'Changez d’abord la priorité.' })).toBeVisible();
  await page.mouse.up();
  await expect.poll(ordre).toEqual([c, b, a]);

  // Priorité choisie dès la création : le ticket arrive en bas de son groupe.
  await page.getByRole('button', { name: 'Ajouter un ticket' }).click();
  const ajout = page.getByRole('dialog', { name: 'Ajouter un ticket au backlog' });
  await ajout.getByLabel('Titre').fill('Ordre D');
  await ajout.getByLabel('Projet').selectOption({ label: 'Briauthé' });
  await ajout.getByLabel('Priorité').selectOption({ label: 'Haute' });
  await ajout.getByRole('button', { name: 'Ajouter au backlog' }).click();
  await expect.poll(ordre).toEqual([c, 'Ordre D', b, a]);
});

/** Bascule un projet en livraisons groupées, directement dans la base du serveur de test. */
async function basculerProjet(nom: string) {
  const { DatabaseSync } = await import('node:sqlite');
  const base = new DatabaseSync('test-results/e2e.db');
  base.prepare('UPDATE projets SET livraisons_groupees = 1 WHERE nom = ?').run(nom);
  base.close();
}

async function signalerBug(page: Page, titre: string, projet: string, description = `${titre} : la page reste blanche.`) {
  await page.getByRole('button', { name: 'Signaler un bug' }).click();
  const fenetre = page.getByRole('dialog', { name: 'Signaler un bug' });
  await fenetre.getByLabel('Titre').fill(titre);
  await fenetre.getByLabel('Description').fill(description);
  await fenetre.getByLabel('Projet').selectOption({ label: projet });
  await fenetre.getByRole('button', { name: 'Ajouter aux bugs' }).click();
  await expect(fenetre).toBeHidden();
  await colonneBugs(page, 'Backlog').getByRole('article', { name: titre }).getByRole('button', { name: 'Lancer la correction' }).click();
}

test('livraison groupée : deux tickets ensemble en préprod, une livraison confirmée, deux tickets en Done', async ({ page }) => {
  const projet = 'Demandez le programme';
  await basculerProjet(projet);
  await page.goto('/');
  await page.getByRole('group', { name: 'Filtrer par projet' }).getByRole('button', { name: projet }).click();

  const titres = ['Le menu ne s’ouvre plus', 'La carte des candidats est vide'];
  for (const titre of titres) await signalerBug(page, titre, projet);

  for (const titre of titres) {
    const carte = colonneBugs(page, 'En test').getByRole('article', { name: titre });
    await expect(carte.getByText(/Dans la préprod \(\w{7}\)/)).toBeVisible({ timeout: 20_000 });
    await expect(carte.getByRole('button', { name: 'Déployer en prod' })).toHaveCount(0);
    await expect(carte.getByRole('button', { name: 'Retirer de la préprod' })).toBeVisible();
  }

  // Les deux tickets partagent la même version de préprod.
  const versions = await colonneBugs(page, 'En test').getByText(/Dans la préprod/).allTextContents();
  expect(new Set(versions).size).toBe(1);

  await colonneBugs(page, 'En test').getByRole('article', { name: titres[0] }).getByRole('button', { name: 'Voir la livraison' }).click();
  const panneau = page.getByRole('dialog', { name: `Préprod de ${projet}` });
  for (const titre of titres) await expect(panneau.getByRole('button', { name: new RegExp(titre) })).toBeVisible();
  await panneau.getByRole('button', { name: 'Livrer en prod' }).click();

  const confirmation = page.getByRole('dialog', { name: 'Livrer en prod ?' });
  for (const titre of titres) await expect(confirmation.getByRole('listitem').filter({ hasText: new RegExp(`^#\\d+ ${titre}$`) })).toBeVisible();
  // Scénarios jamais testés : un avertissement, pas une interdiction.
  await expect(confirmation.getByText('Attention, vous pouvez tout de même livrer :')).toBeVisible();
  await confirmation.getByRole('button', { name: 'Oui, livrer en prod' }).click();

  const preprod = page.getByRole('dialog', { name: `Préprod de ${projet}` });
  await expect(preprod.getByText(/Livraison 1, .* en ligne en prod/)).toBeVisible({ timeout: 20_000 });
  await preprod.getByRole('button', { name: 'Fermer' }).click();
  for (const titre of titres) {
    await expect(colonneBugs(page, 'Done').getByRole('article', { name: titre }).getByText(/corrigé le/)).toBeVisible();
  }
});

test('livraison groupée : la branche principale bouge, Relancer reconstruit la préprod puis livre après un nouveau clic', async ({ page }) => {
  const projet = 'Interface JDR';
  await basculerProjet(projet);
  await page.goto('/');
  await page.getByRole('group', { name: 'Filtrer par projet' }).getByRole('button', { name: projet }).click();

  const titre = 'Le tableau des résultats se vide';
  await signalerBug(page, titre, projet, 'Le tableau se vide après un tri. #simu:branche-bouge');
  const carte = colonneBugs(page, 'En test').getByRole('article', { name: titre });
  await expect(carte.getByText(/Dans la préprod \(\w{7}\)/)).toBeVisible({ timeout: 20_000 });

  await carte.getByRole('button', { name: 'Voir la livraison' }).click();
  const panneau = page.getByRole('dialog', { name: `Préprod de ${projet}` });
  await panneau.getByRole('button', { name: 'Livrer en prod' }).click();
  await page.getByRole('dialog', { name: 'Livrer en prod ?' }).getByRole('button', { name: 'Oui, livrer en prod' }).click();

  // Le pipeline refuse : la branche principale a bougé.
  await expect(panneau.getByText(/a bougé depuis l.assemblage/)).toBeVisible({ timeout: 20_000 });
  await expect(panneau.getByText(/Relancer reconstruit d.abord la préprod/)).toBeVisible();
  await panneau.getByRole('button', { name: 'Relancer la livraison' }).click();

  // La préprod est reconstruite, puis attend un nouveau clic confirmé.
  await expect(panneau.getByRole('heading', { name: 'Livraison 1 : préprod reconstruite' })).toBeVisible({ timeout: 20_000 });
  await panneau.getByRole('button', { name: 'Livrer la nouvelle version' }).click();
  await panneau.getByRole('button', { name: 'Oui, livrer en prod' }).click();

  await expect(panneau.getByText(/Livraison 1, .* en ligne en prod/)).toBeVisible({ timeout: 20_000 });
  await panneau.getByRole('button', { name: 'Fermer' }).click();
  await expect(colonneBugs(page, 'Done').getByRole('article', { name: titre })).toBeVisible();
});
