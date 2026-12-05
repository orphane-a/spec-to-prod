# 🚀 PRD Spec to prod : kanban de pilotage du backlog à la production

17 novembre 2026 · Statut : brouillon v1 📝

## 🎯 Résumé

Spec to prod est un kanban qui pilote chaque projet Claude depuis le backlog jusqu'à la mise en production. L'utilisatrice garde la main sur les décisions clés (lancer la conception, lancer le développement, lancer la prod) et l'IA prend en charge les étapes lourdes : rédaction de la spec, développement dans Claude Code, tests, déploiement. 🤖

## 🧩 Problème

Aujourd'hui, passer d'une idée à une version en production oblige à enchaîner à la main des outils séparés : rédaction de spec, Claude Code, GitHub, tests, déploiement. Il n'existe pas de vue d'ensemble de l'avancement ni de garde fous homogènes d'un projet à l'autre.

Conséquences si rien ne change : des idées qui stagnent dans le backlog, des tests oubliés ou incomplets, des mises en prod sans scénarios de validation clairs, et une perte de contexte entre chaque étape.

⚠️ Ce constat vient du besoin exprimé, pas encore de données mesurées. La première version doit permettre de mesurer le temps réel passé entre chaque étape.

## 🏁 Objectifs

- 👀 **Une vue unique** : voir en un coup d'œil l'étape de chaque ticket, du backlog à Done.
- 🖱️ **Peu d'actions manuelles** : trois décisions humaines par ticket (lancer la conception, lancer le dev, lancer la prod), plus la saisie du backlog et les tests humains.
- 🛡️ **Qualité garantie avant test humain** : aucun ticket n'arrive en colonne En test sans tests unitaires et de non régression au vert, test exploratoire passé et préprod déployée.
- 🧾 **Traçabilité** : chaque ticket conserve sa spec, sa branche, ses résultats de tests, ses scénarios et son historique de déploiement.
- 🔒 **Prod protégée** : aucun déploiement en production sans validation humaine explicite.

## 🚫 Non objectifs

- 👥 Pas de multi utilisateur ni de gestion de droits en v1, car l'usage est personnel et cela alourdirait l'architecture sans gain immédiat.
- 🔗 Pas de synchronisation avec Jira, Linear ou GitHub Issues, car le backlog est alimenté à la main par choix.
- ✨ Pas de création de tickets par l'IA, pour garder la maîtrise des priorités.
- 💻 Pas d'éditeur de code dans l'interface : le code vit dans Claude Code et GitHub.
- 🚦 Pas de stratégies de déploiement avancées (blue green, canary) : un déploiement simple suffit pour des projets de cette taille.

## 🗺️ Parcours d'un ticket

| Transition | Déclencheur | Ce qui se passe | Résultat attendu |
|---|---|---|---|
| 📥 Backlog → 🧠 En conception | Action utilisateur | Lancement de la feature write spec sur le ticket | PRD généré et rattaché au ticket |
| 🧠 En conception → 🛠️ En dev | Action utilisateur (validation de la spec) | Envoi à Claude Code, création d'une branche GitHub dédiée, développement, tests unitaires et de non régression, agent de test exploratoire, boucle jusqu'à obtenir un code propre, déploiement sur la préprod | Code propre, tests au vert, préprod déployée |
| 🛠️ En dev → 🧪 En test | Automatique | Passage dès que l'étape précédente est terminée et que tout est testé en préprod, puis écriture dans le ticket des scénarios de test à réaliser par l'humain | Scénarios de test présents dans le ticket |
| 🧪 En test → 🚀 Déploiement en prod | Action utilisateur | Envoi de la branche en prod et déploiement | Déploiement lancé |
| 🚀 Déploiement en prod → ✅ Done | Automatique | Passage dès que le déploiement est terminé | Déploiement confirmé, ticket clos |

### 🔐 Règles transverses

- Les trois passages manuels sont les seuls points de contrôle humain, avec les tests de la colonne En test.
- Un ticket ne saute jamais de colonne : chaque passage respecte le déclencheur du tableau.
- Une étape qui échoue ou qui boucle trop longtemps laisse le ticket dans sa colonne avec un badge Bloqué et la raison visible. Rien n'avance tout seul dans ce cas.
- La boucle de développement a un nombre maximum d'itérations. Au delà, le ticket passe en Bloqué et l'utilisatrice est prévenue.

## 👤 User stories

**Utilisatrice propriétaire du kanban**

- 📝 En tant qu'utilisatrice, je veux ajouter un ticket au backlog avec un titre et une description libre afin de capturer une idée sans friction.
- 🧠 En tant qu'utilisatrice, je veux lancer la rédaction de la spec depuis un ticket afin de transformer une idée vague en PRD exploitable.
- 👀 En tant qu'utilisatrice, je veux relire la spec avant de lancer le dev afin de ne pas faire coder quelque chose de mal cadré.
- 🛠️ En tant qu'utilisatrice, je veux lancer le développement en un clic afin de déléguer l'implémentation à Claude Code.
- 📡 En tant qu'utilisatrice, je veux suivre l'avancement du développement (branche, itérations, résultats de tests) afin de savoir où en est le ticket sans ouvrir plusieurs outils.
- 🧪 En tant qu'utilisatrice, je veux recevoir des scénarios de test clairs dans le ticket afin de valider rapidement en préprod.
- 🚀 En tant qu'utilisatrice, je veux déclencher la mise en prod après mes tests afin de garder la décision finale.
- ✅ En tant qu'utilisatrice, je veux que le ticket passe seul en Done à la fin du déploiement afin de ne pas faire de mise à jour manuelle.

**Cas limites**

- 🚨 En tant qu'utilisatrice, je veux être alertée quand une étape échoue ou boucle trop longtemps afin d'intervenir au bon moment.
- ↩️ En tant qu'utilisatrice, je veux renvoyer un ticket en dev quand mes tests humains échouent afin de relancer un cycle de correction sans repartir de zéro.
- 📭 En tant qu'utilisatrice, je veux un message clair quand une colonne est vide afin de savoir que ce n'est pas un bug.

## ✅ Exigences

### 🔴 P0 : indispensables

**P0.1 Tableau et backlog manuel** 📋

- [ ] Le tableau affiche six colonnes : Backlog, En conception, En dev, En test, Déploiement en prod, Done.
- [ ] Je peux créer et modifier un ticket du backlog (titre, description, projet concerné), et supprimer un ticket de n'importe quelle colonne quand aucun run ne tourne.
- [ ] Seul le backlog accepte la création manuelle de tickets.
- [ ] Aucun ticket ne peut être déplacé par glisser déposer vers une colonne qui ne respecte pas le parcours.

**P0.2 Backlog vers En conception** 🧠

- [ ] Étant donné un ticket du backlog, quand je clique sur Lancer la conception, alors le ticket passe en En conception et la feature write spec démarre.
- [ ] La spec générée est rattachée au ticket et consultable depuis la carte.
- [ ] Si la génération échoue, le ticket reste en Backlog ou En conception avec une erreur visible, sans perte de la description d'origine.

**P0.3 En conception vers En dev** 🛠️

- [ ] Le bouton Lancer le dev n'est actif que si une spec est rattachée au ticket.
- [ ] Au clic, une branche GitHub dédiée au ticket est créée avec un nom prévisible (identifiant du ticket et titre court).
- [ ] Claude Code reçoit la spec et développe sur cette branche, jamais sur la branche principale.
- [ ] La boucle enchaîne : tests unitaires, tests de non régression, agent de test exploratoire, corrections, puis nouvelle passe.
- [ ] La boucle s'arrête quand tous les tests sont verts et que l'agent exploratoire ne remonte plus d'anomalie bloquante.
- [ ] Le code est alors déployé sur la préprod.
- [ ] Le nombre d'itérations est limité. Au delà, le ticket passe en Bloqué avec un résumé des échecs.

**P0.4 En dev vers En test** 🧪

- [ ] Le passage en En test est automatique, uniquement si la préprod est déployée et tous les tests sont au vert.
- [ ] Des scénarios de test humains sont écrits dans le ticket : objectif, étapes, résultat attendu, lien de la préprod.
- [ ] Les scénarios couvrent le cas nominal, au moins un cas d'erreur et les critères d'acceptation de la spec.
- [ ] Le ticket n'arrive jamais en En test sans scénarios.

**P0.5 En test vers Déploiement en prod** 🚀

- [ ] Le bouton Déployer en prod est présent uniquement en colonne En test et demande une confirmation explicite.
- [ ] Au clic, la branche est envoyée en prod et le déploiement démarre.
- [ ] Si le déploiement échoue, le ticket reste en Déploiement en prod avec le statut Bloqué et l'erreur affichée. Il ne passe jamais en Done.

**P0.6 Déploiement en prod vers Done** ✅

- [ ] Le ticket passe automatiquement en Done quand le déploiement est confirmé terminé.
- [ ] La date et la version déployée sont enregistrées dans le ticket.

**P0.7 Journal du ticket** 🧾

- [ ] Chaque transition, action utilisateur, itération de la boucle et résultat de test est horodaté dans l'historique du ticket.

**P0.8 Gestion du quota épuisé** ⏳

- [ ] Quand le quota Claude (fenêtre de 5 heures ou limite hebdomadaire) est atteint, le ticket concerné passe en statut Bloqué avec le motif « Quota Claude atteint » et l'heure de reprise estimée.
- [ ] Aucun achat de tokens API n'est déclenché : la clé ANTHROPIC_API_KEY n'est jamais définie dans l'environnement d'exécution.
- [ ] L'indicateur de quota de la semaine reste visible en haut du tableau.
- [ ] En v1, un ticket bloqué pour cause de quota reprend uniquement sur action de l'utilisatrice, une fois le quota rétabli. Il ne repart jamais tout seul.
- [ ] Les crédits d'usage payants restent désactivés par défaut : les activer est un choix de l'utilisatrice, fait hors de l'application.

### 🟠 P1 : souhaitables

- 🔔 Notifications (push ou email) quand un ticket est Bloqué, arrive en En test ou passe en Done.
- ↩️ Retour arrière : renvoyer un ticket de En test vers En dev avec le retour de mes tests humains. Livré le 4 décembre 2026 (lot 1, tâche A).
- 🔗 Liens directs vers la pull request, les logs de tests et la préprod depuis la carte.
- ✏️ Édition de la spec après génération, avec historique des versions.
- 🗂️ Filtre par projet.
- ⏪ Procédure de rollback guidée en cas de souci après la prod.

### 🟡 P2 : à anticiper dans l'architecture

- 👥 Plusieurs utilisateurs et plusieurs espaces de travail.
- 📥 Import d'issues GitHub dans le backlog.
- 📈 Tableau de bord de métriques (temps par colonne, taux de blocage).
- 🤝 Saisie des résultats des tests humains directement dans l'interface (réussi, échoué, commentaire). Livré le 4 décembre 2026 (lot 1, tâche A).
- 🌍 Plus de deux environnements (par exemple recette client).

## 📊 Métriques de succès

**Indicateurs avancés** (premières semaines) ⚡

| Indicateur | Cible de succès | Cible ambitieuse |
|---|---|---|
| Tickets menés de En conception à En test sans intervention technique manuelle | 70 % | 90 % |
| Itérations moyennes de la boucle de dev | 5 ou moins | 3 ou moins |
| Tickets Bloqués par étape | moins de 20 % | moins de 10 % |
| Scénarios de test écrits pour les tickets arrivés en En test | 100 % | 100 % |

**Indicateurs retardés** (1 à 3 mois) 🐢

| Indicateur | Cible de succès | Cible ambitieuse |
|---|---|---|
| Délai entre le lancement de la conception et la mise en prod | 50 % plus court que le processus manuel actuel (référence à mesurer) | 70 % plus court |
| Régressions détectées en prod après déploiement | 1 par mois maximum | 0 |
| Tickets passés en Done par mois | à définir après le premier mois de mesure | à définir |

Mesure : horodatages du journal de chaque ticket. Évaluation à 1 mois, puis à 3 mois après la mise en service.

## 🔌 Faisabilité technique avec l'abonnement Claude

Le projet est faisable sans aucun achat de tokens API : le pilotage de Claude Code passe par l'abonnement, grâce aux tâches planifiées cloud avec déclencheur API. Informations vérifiées le 17 novembre 2026.

**Principe** 🧭

- Chaque colonne lancée par l'utilisatrice appelle une tâche cloud : un appel HTTP avec un jeton propre à la tâche démarre une session Claude Code et renvoie l'URL de cette session.
- La session clone le dépôt, travaille sur une branche, lance les tests et l'agent exploratoire, puis signale sa fin.
- Les sessions consomment le quota d'abonnement, partagé avec les conversations Claude.
- La fonction est en préversion : son format peut changer.

**Architecture recommandée** 🏗️

| Étape | Mécanisme | Consomme du quota Claude |
|---|---|---|
| Backlog vers En conception | Write spec, en session ou en tâche déclenchée | Oui |
| En conception vers En dev | Tâche cloud déclenchée avec l'identifiant du ticket | Oui |
| En dev vers En test | La session écrit les scénarios dans le ticket et signale sa fin | Oui, dans le même run |
| En test vers Déploiement en prod | Pipeline GitHub Actions classique avec SSH | Non |
| Déploiement en prod vers Done | Le pipeline notifie le tableau | Non |

**Contraintes à traiter** ⚠️

- Il n'existe pas de retour d'état documenté : la session doit signaler sa fin elle même (webhook vers un petit relais sur le serveur, ou fichier de statut commité).
- Le jeton de déclenchement ne doit pas se trouver dans la page du tableau. Un relais sur le serveur le garde au secret.
- L'environnement cloud limite le réseau par défaut : il faut autoriser les domaines utiles à la préprod et stocker les secrets comme secrets réseau.
- Le texte transmis au déclenchement est traité comme une donnée non fiable : le prompt enregistré doit demander explicitement de le lire.
- Plafonds de déclenchement : 30 par heure et par tâche, 100 par heure sur le compte.
- Ne jamais définir ANTHROPIC_API_KEY dans l'environnement, sinon Claude Code facture l'API au lieu de l'abonnement.

**Coût : pas d'achat de tokens API, mais un quota à gérer** 💶

Un coût supplémentaire n'apparaît que si l'utilisatrice active elle même les crédits d'usage. Sinon, quand le quota est épuisé, les runs suivants sont rejetés jusqu'à la réinitialisation. L'application doit donc afficher le quota, bloquer proprement les tickets concernés (voir P0.8) et ne jamais contourner la limite. Les crédits API mensuels inclus avec Max ne servent pas à Claude Code.

Sources : [Trigger a routine through the API](https://platform.claude.com/docs/en/api/claude-code/routines-fire), [Scheduled tasks](https://code.claude.com/docs/en/routines), [Agent SDK avec votre forfait Claude](https://support.claude.com/en/articles/15036540-use-the-claude-agent-sdk-with-your-claude-plan), [Claude Code avec Pro ou Max](https://support.claude.com/en/articles/11145838-using-claude-code-with-your-pro-or-max-plan).

## ❓ Questions ouvertes

Chaque question porte un choix par défaut, retenu pour avancer tant que la réponse n'est pas tranchée. 17 novembre 2026.

**Bloquantes** 🛑

- 🏗️ **Technique** : où sont stockés les tickets et sous quelle forme est l'interface (page publiée avec base de données intégrée, application hébergée) ?
  Par défaut : application hébergée sur le VPS OVH, base SQLite dans un seul fichier, facile à sauvegarder pour une seule utilisatrice.
- 🔌 **Technique** : comment l'interface déclenche Claude Code et GitHub (piste retenue : tâche cloud à déclencheur API, voir la section Faisabilité) et avec quels droits ?
  Par défaut : une tâche cloud par étape (spec, dev), chacune avec son jeton /fire gardé côté serveur, et un jeton GitHub à droits fins limité aux dépôts concernés.
- 🌐 **Technique** : quelles sont les cibles de préprod et de prod pour chaque projet, et comment se fait le déploiement (par exemple SSH sur un serveur) ?
  Par défaut : chaque projet porte son dépôt, son URL de préprod et son URL de prod ; préprod sur un sous domaine preprod. du même VPS ; déploiement par GitHub Actions et SSH.
- 🧹 **Produit et technique** : que veut dire « code propre » concrètement (linter sans erreur, couverture minimale, revue par un agent) ?
  Par défaut : linter et typage sans erreur, tests unitaires et de non régression verts, couverture d'au moins 70 % des lignes, agent exploratoire sans anomalie bloquante.

**Non bloquantes** 🟢

- 🔁 Quel nombre maximum d'itérations avant de passer en Bloqué ? Par défaut : 5, réglable par la variable ITERATIONS_MAX.
- 🌿 La branche est elle fusionnée avant ou après le déploiement en prod ? Par défaut : avant, c'est la première étape du déploiement.
- 📦 Un ticket correspond il toujours à un seul dépôt GitHub ? Par défaut : oui, le dépôt est porté par le projet du ticket.
- 🗄️ Comment gérer les migrations de données lors du passage en prod ? Par défaut : le pipeline sauvegarde la base puis joue les migrations avant le redémarrage.
- 🔑 Où sont stockés les secrets nécessaires au déploiement ? Par défaut : secrets GitHub Actions pour SSH, fichier .env sur le VPS pour le reste, jamais dans le dépôt.

**Décisions prises pendant la phase 1** 🧭

- 📊 Source de la jauge de quota : aucune API ne donne le quota de l'abonnement. Par défaut : valeur transmise par les webhooks des sessions (fictive en mode simulé), et passage en épuisé dès qu'un lancement est refusé pour quota.
- 🔐 Accès au tableau sur internet : un mot de passe unique (MOT_DE_PASSE), un cookie de session signé valable 30 jours, blocage de 15 minutes après 5 essais ratés. Spec to prod ne sert qu'à son utilisatrice et à ses projets branchés sur son compte Claude.
- 🧠 Échec de rédaction de la spec : le ticket reste en En conception avec le badge Bloqué, sa description intacte.
- 🌿 Nom de branche : claude/identifiant-titre-court, par exemple claude/12-fiche-personnage.
- 🖱️ Glisser déposer : absent en v1. Seuls les boutons font avancer un ticket, ce qui rend tout saut de colonne impossible.
- 🔄 Relance d'un ticket bloqué : un bouton Relancer, toujours manuel ; en dev, la boucle repart avec un compteur d'itérations remis à zéro.
- ✅ Colonne Done : n'affiche que les tickets mis en ligne depuis 7 jours au plus (date de déploiement, à défaut dernière modification). Les plus anciens restent en base, simplement masqués du tableau.
- 🧪 Scénarios de test : au moins deux (cas nominal et cas d'erreur) pour passer en En test ; ils se cochent seulement pendant la phase de test. Depuis le 4 décembre 2026, ils portent un résultat (voir « Recette et renvoi en dev »).
- ↩️ Retour de En test vers En dev : reporté, il fait partie des exigences P1. Livré le 4 décembre 2026, voir « Recette et renvoi en dev ».
- 💾 SQLite passe par le module node:sqlite intégré à Node, car la politique de sécurité Windows bloque les modules natifs comme better-sqlite3.
- 📥 Reprise des anciens kanbans en artefact (Optivie, Elections 2027 devenu Demandez le programme) : les colonnes En test IA et En test Anne vont toutes deux dans En test, les cartes supprimées ne sont pas reprises, l'historique de chaque carte devient son journal. Le projet AMLF est retiré.
- 🗑️ Suppression d'un ticket : possible dans toutes les colonnes, Bloqué et Done compris, mais refusée tant qu'un run tourne (spec, design, dev, préprod ou déploiement), pour ne pas couper un déploiement ni recevoir un webhook pour un ticket disparu. La modification reste réservée au backlog. Supprimer un ticket efface son journal, ses scénarios et ses runs, mais ne touche ni à sa branche GitHub ni à ce qui est déjà en ligne. 18 novembre 2026.
- ✏️ Correction à la main de la spec et du design (18 novembre 2026) : permise en En conception et en En dev, tant qu'aucun run ne tourne, y compris quand le ticket est Bloqué. Ailleurs, ou avec un run en cours, le serveur répond 409 avec un message clair. Ce n'est pas une transition : la colonne ne change jamais, la machine à états n'est pas touchée, aucun run ne démarre et un ticket Bloqué le reste. Chaque correction ajoute 1 à la version de la spec ou du design et écrit une entrée de journal (« Spec modifiée à la main (version 3). »). Valeurs par défaut retenues :
  1. Les textes sont débarrassés des espaces au début et à la fin ; la spec et le résumé du design ne peuvent pas être vides.
  2. Le lien de la maquette doit être une adresse https valide, plus strict que le webhook DESIGN_PRET, qui accepte aussi http.
  3. Le design peut être écrit à la main même s'il n'existe pas encore (première version).
  4. Taille : la spec et le design réunis doivent rester sous 45 000 caractères environ, soit la limite du champ de la tâche cloud (65 536) moins une marge de 20 000 pour le reste de la demande. Au delà, le serveur refuse en 400 plutôt que de laisser le dev échouer au lancement.
  5. Pas de gestion de conflit entre deux éditions : la dernière enregistrée gagne, pour une seule utilisatrice.
  6. L'éditeur est un champ de texte simple, sans aperçu en direct. Changer d'onglet pendant une édition abandonne le brouillon, Échap l'annule sans fermer la fiche.
  7. L'API ne revient pas sur la règle de PATCH /api/tickets/:id : titre, description et projet restent modifiables seulement dans le backlog.

- 💬 Commentaires d'un ticket (18 novembre 2026) : un onglet Commentaires dans la fiche pour faire des retours sur la spec, le design ou les tests. Ce n'est pas une transition : commenter ne change jamais la colonne, ne lance aucun run et ne touche pas à la machine à états. Valeurs par défaut retenues :
  1. Chaque commentaire porte un sujet : général, spec, design ou tests. Le bouton Commenter des onglets Spec, Design et Scénarios ouvre les commentaires avec le bon sujet déjà choisi.
  2. On commente dans toutes les colonnes, pendant un run et quand le ticket est Bloqué. Le texte ne peut pas être vide et fait 5 000 caractères au plus.
  3. Les commentaires en attente partent avec le prochain run Claude qui les concerne : la spec reçoit les commentaires généraux et ceux sur la spec, le design les commentaires généraux et ceux sur le design, le dev les reçoit tous. Ils sont alors marqués « transmis à Claude » et le journal le note (« 2 commentaires transmis à Claude. »). Un commentaire n'est transmis qu'une fois.
  4. Seul un lancement accepté par la tâche cloud consomme les commentaires : si /fire échoue, ils restent en attente pour la relance.
  5. Relance automatique (22 novembre 2026, à la demande d'Anne : un commentaire restait en attente sans que rien ne reparte). En En conception, sans run en cours et sans blocage, un commentaire général ou sur la spec relance aussitôt la rédaction de la spec, et la nouvelle spec relance le design ; un commentaire sur le design relance seulement le design. Ce sont deux événements de la machine à états (RETRAVAILLER_SPEC et RETRAVAILLER_DESIGN), sans changement de colonne. Un commentaire écrit pendant un run attend la fin de ce run, puis relance l'étape. Chaque relance consomme du quota Claude. Ailleurs rien ne repart seul : un ticket Bloqué attend Relancer (règle du quota), le backlog attend Lancer la conception, et un retour sur les tests attend le dev ou le retour vers En dev (exigence P1).
  6. Un commentaire se supprime tant qu'il n'a pas été transmis. Il ne se modifie pas : on le supprime et on en écrit un autre.
  7. Les commentaires en attente comptent dans la limite de taille de la demande à la tâche cloud, avec la spec et le design. Au delà, le serveur refuse le commentaire en 400.
  8. Pour le dev, un commentaire qui contredit la spec l'emporte, et la session le signale dans son récapitulatif.
  9. Les prompts de taches-cloud décrivent le champ ticket.commentaires : ils sont à recopier dans les tâches cloud sur claude.ai pour que Claude en tienne compte.

- 🐞 Ligne Bugs (23 novembre 2026) : sous les fonctionnalités, une seconde ligne de six colonnes reçoit les bugs, comme dans la maquette. Un ticket porte une nature, fonctionnalité ou bug, et une origine, vous ou l'agent de test. Valeurs par défaut retenues :
  1. Un bug part du backlog directement en En dev par le bouton Lancer la correction, toujours manuel. C'est le seul passage qui saute une colonne, réservé aux bugs et couvert par les tests de la machine à états. Un bug ne peut jamais entrer en conception, et une fonctionnalité ne peut jamais utiliser la correction directe.
  2. Sans spec ni maquette, la description sert de reproduction : la correction est refusée tant qu'elle est vide. La session de dev crée la branche, écrit d'abord un test qui reproduit le bug, puis corrige.
  3. La suite ne change pas : même boucle de tests, même maximum d'itérations (5), au moins deux scénarios (rejouer le bug, vérifier le cas voisin), mise en prod seulement après votre confirmation.
  4. Pendant le dev d'un ticket, l'agent de test exploratoire signale les anomalies hors du périmètre par un webhook signé (/relais/webhooks/bug). Le bug arrive dans le backlog du même projet et ne démarre jamais seul. Un doublon (même titre, même ticket d'origine) est ignoré, et un ticket ne peut pas avoir plus de 10 bugs ouverts signalés ainsi.
  5. La fiche d'un bug n'a ni onglet Spec ni onglet Design. Le glisser déposer suit les mêmes règles, et une carte ne se dépose que dans sa propre ligne.

- 🔁 Recette et renvoi en dev (4 décembre 2026, lot 1, tâche A). Un ticket En test dont la recette échoue repart en dev par le bouton « Renvoyer en dev », sur la carte et dans la fiche. C'est un nouveau passage manuel, le seul retour en arrière, valable pour les fonctionnalités et les bugs. Valeurs par défaut retenues :
  1. Chaque scénario a un résultat (à tester, réussi, échoué) et une observation facultative de 1 000 caractères au plus. Ils se saisissent seulement en colonne En test. La migration 009 change un scénario coché en réussi, les autres en à tester ; l'import des anciens kanbans fait de même.
  2. Seul un changement de résultat va au journal ; une observation modifiée n'y va pas, pour ne pas le noyer.
  3. La note libre (5 000 caractères au plus) s'enregistre en brouillon côté serveur quand on quitte le champ, et avant d'ouvrir la confirmation du renvoi.
  4. La version de préprod est enregistrée sur le ticket à la réception de PREPROD_DEPLOYEE. Les tickets déjà En test au moment de la migration affichent « version inconnue ».
  5. Une note QA (date, version testée, note libre, copie figée des scénarios, décision) est enregistrée par la machine à états au renvoi en dev et à la mise en prod, dans la même transaction que le ticket. Elle ne se modifie pas et ne se supprime qu'avec son ticket. L'onglet Scénarios affiche l'historique, de la plus récente à la plus ancienne, dans toutes les colonnes.
  6. Le renvoi exige une confirmation, aucun run en cours, un ticket non bloqué, et au moins un scénario échoué ou une note libre. Il remet l'itération à 0 et les contrôles en attente, efface les scénarios du ticket après leur copie dans la note QA, et lance le dev sur la même branche (quota Claude consommé, la confirmation le dit).
  7. Sur la carte, le bouton « Renvoyer en dev » n'apparaît que quand le renvoi est possible ; dans la fiche, il reste visible mais grisé, avec l'explication.
  8. Le retour de recette part dans la charge du dev (ticket.retourRecette : version testée, note, scénarios échoués avec leur observation) tant que le ticket n'est pas revenu En test, donc aussi après un Relancer. Sa taille est vérifiée avant d'accepter le renvoi, avec la même marge que les corrections et les commentaires.
  9. La confirmation de mise en prod avertit s'il reste des scénarios échoués ou à tester, sans interdire.
  10. En attendant la tâche C, la règle « une seule préprod par projet » reste en place : la préprod est libérée pendant la correction.
  11. Le prompt taches-cloud/dev.md décrit la reprise : branche et pull request déjà présentes, un test qui reproduit chaque échec avant de le corriger, un scénario « Vérifier : <objectif> » par point échoué. Il est à recopier dans la tâche cloud sur claude.ai.

- 🔗 Numéro et lien direct d'un ticket (4 décembre 2026, lot 1, tâche B). Valeurs par défaut retenues :
  1. Le numéro affiché (#12) est l'identifiant du ticket en base, sur chaque carte (Bloquée et Done comprises) et dans le titre de la fiche.
  2. L'adresse porte ?ticket=<id> tant que la fiche est ouverte, et aussi pendant une fenêtre ouverte depuis elle (modification, suppression, renvoi en dev). Les onglets de la fiche ne changent pas l'adresse : un lien ouvre toujours l'onglet Description.
  3. Ouvrir une fiche ajoute une étape à l'historique du navigateur, la fermer la retire : le bouton retour ferme la fiche, le bouton suivant la rouvre.
  4. Le paramètre survit à l'écran de connexion. Un numéro mal formé est ignoré ; un numéro inconnu ou supprimé affiche « Ce ticket n'existe pas ou a été supprimé. ».
  5. Un ticket Done masqué du tableau (plus de 7 jours) reste accessible par son lien, car le serveur envoie tous les tickets et seul le tableau les masque.
  6. « Copier le lien » utilise le presse papiers du navigateur ; s'il est refusé, le lien s'affiche dans un champ prêt à copier.

- 🎯 Priorité et ordre du backlog (4 décembre 2026, lot 1, tâche D). Valeurs par défaut retenues :
  1. Un groupe, c'est une ligne (fonctionnalités ou bugs) et une priorité. Le glisser déposer et les boutons Monter et Descendre ne déplacent une carte qu'à l'intérieur de son groupe. Un dépôt sur une carte d'un autre groupe affiche « Changez d'abord la priorité. » et ne change rien.
  2. Une carte déposée sur la moitié haute d'une autre se place avant elle, sur la moitié basse après elle. Un dépôt dans le vide de la colonne ne change rien.
  3. Monter et Descendre n'apparaissent que si la carte a un voisin dans son groupe, parmi les cartes affichées (le filtre par projet compte). Le focus reste sur la carte déplacée.
  4. Changer la priorité envoie le ticket en bas de son nouveau groupe et écrit « Priorité changée : haute. » ou « Priorité retirée. » au journal. Changer l'ordre n'écrit rien au journal et ne change pas la date de modification.
  5. Un ticket dont on change la nature (fonctionnalité ou bug) passe en bas de son nouveau groupe. Les autres modifications ne changent pas sa place.
  6. Le formulaire de modification ne porte pas la priorité : elle se change depuis la fiche, dans toutes les colonnes. Le formulaire de création la propose, « Aucune » par défaut.
  7. La migration 010 donne aux tickets existants aucune priorité et un rang qui reprend l'ordre affiché jusqu'ici (dernière modification en haut).
  8. Couleurs de la priorité : rouge pour haute, ambre pour moyenne, blanc bordé pour basse, toujours avec le texte « Priorité haute », « Priorité moyenne » ou « Priorité basse ».

- 📦 Préprod partagée et livraisons groupées (5 décembre 2026, lot 1, tâche C, plan dans plans/lot1-tache-c-livraisons.md). Valeurs par défaut retenues :
  1. Bascule projet par projet, par le réglage livraisons_groupees du projet, désactivé partout après la migration 011. Un projet non basculé garde le fonctionnement d'avant : un ticket à la fois en préprod, Déployer en prod sur la carte. Retour arrière : remettre le réglage à zéro quand aucune livraison n'est en cours.
  2. Un assemblage à la fois par projet. Une demande reçue pendant un assemblage ou une mise en prod est notée une seule fois et rejouée à la fin. Une préprod vide sans version en ligne ne lance rien.
  3. Ordre d'assemblage : date d'arrivée du ticket dans la préprod. Un ticket remis en préprod passe en dernier.
  4. Un conflit pendant l'assemblage écarte la branche, pas les autres. Le motif nomme le ticket en cause (les tickets déjà assemblés qui touchent les mêmes fichiers) ou la branche principale, et liste les fichiers. Un ticket qui attendait sa première préprod reste En dev, Bloqué avec la cause conflit ; un ticket déjà En test passe hors préprod avec le motif au journal. Relancer relance le dev, qui remet la branche à jour.
  5. Une branche au nom refusé (espace, « .. », branche principale…) est écartée par le kanban avant l'assemblage, pour ne pas faire échouer celui des autres. Les noms acceptés couvrent claude/12-titre et feature/OPT-012.
  6. Un assemblage en échec (tests rouges, préprod injoignable) ne change pas la version en ligne. Les tickets qui l'attendaient sont bloqués (En dev) ou sortis de la préprod (En test).
  7. Les résultats de recette sont gardés quand la préprod change. La carte affiche « Préprod modifiée depuis votre recette » dès qu'un résultat a été noté sur une version antérieure, et la confirmation de livraison le rappelle.
  8. Conditions de Livrer en prod : au moins un ticket inclus, aucun assemblage en cours ni demandé, aucune mise en prod en cours, aucun scénario échoué, aucun ticket inclus bloqué. Les scénarios à tester et les recettes sur une version antérieure avertissent sans interdire.
  9. Numéro de livraison attribué au clic sur Livrer en prod, par projet, à partir de 1. Notes de version : « Fonctionnalités » puis « Bugs corrigés », une ligne « #id titre » par ticket, dans l'ordre d'assemblage. Titre, nature et branche sont recopiés dans la livraison : l'historique reste lisible si un ticket est supprimé.
  10. Au clic sur Livrer en prod, le kanban lit le dernier commit de la branche principale (droit Contents en lecture du jeton GitHub). S'il a bougé depuis l'assemblage, la livraison est refusée et la préprod est reconstruite. Si la lecture échoue, le kanban continue et le pipeline refait le contrôle avant de toucher à la branche principale.
  11. La mise en prod avance la branche principale jusqu'au commit testé (avance rapide, sans nouvelle fusion) et pose le tag livraison-numéro. Une relance après une fusion déjà faite ne refusionne rien.
  12. Échec de mise en prod : tous les tickets restent en Déploiement en prod, Bloqués avec « Livraison N : motif ». La carte bloquée propose Voir la livraison ; le seul Relancer est celui du panneau Préprod.
  13. Le glisser déposer vers Déploiement en prod est refusé avec « Ce projet livre en prod par paquet : ouvrez le panneau Préprod et utilisez Livrer en prod. ».
  14. Un bouton « Préprod » par projet basculé dans l'en tête (celui du projet filtré, ou un par projet sans filtre), et « Voir la livraison » sur les cartes En test et sur les cartes bloquées en déploiement.
  15. La migration 011 reconstruit aussi la table des tickets : la cause de blocage conflit, produite depuis le 22 novembre par un conflit en préprod, était refusée par la base. Les numéros de tickets supprimés ne sont pas réattribués.
  16. (5 décembre 2026, décision d'Anne) Si la branche principale bouge entre le clic sur Livrer en prod et le pipeline, Relancer la livraison reconstruit d'abord la préprod avec les seuls tickets livrés, sur la nouvelle branche principale. Les tickets restent en Déploiement en prod, bloqués. La nouvelle version s'affiche dans le panneau Préprod et ne part en prod qu'après « Livrer la nouvelle version » puis « Oui, livrer en prod ». Le kanban le reconnaît au motif du pipeline, ou en lisant la branche principale. Si la reconstruction écarte un ticket livré, l'ancienne version reste et la livraison reste en échec, avec le ticket et les fichiers en cause.
  17. (5 décembre 2026, confirmé) Les pipelines ne relancent pas les tests au moment de la prod : le commit livré est exactement celui assemblé, testé et recetté en préprod (on construit une fois, on déploie la même chose). Après la mise en prod, le pipeline vérifie seulement que la prod répond avec ce commit.

- ⚖️ Écarts avec la spec du lot 1, tâche C :
  1. C1 demande de supprimer occupantPreprod. Il est gardé pour les projets non basculés, ignoré pour les projets basculés, et disparaîtra quand les quatre projets auront basculé.
  2. Auspex n'affiche pas son commit en ligne : son pipeline vérifie que la préprod répond, sans contrôler la version. Un ticket peut donc passer En test un peu avant que la préprod Auspex ne le contienne. À corriger en ajoutant le commit à une route de santé d'Auspex.
  3. Optivie : le pipeline n'existe que dans la pull request 21 ; la version à deux modes est une pull request posée sur celle ci (orphane-a/optivie#22).

- ❓ Questions ouvertes de la tâche C :
  Aucune pour l'instant : la reprise quand la branche principale bouge (décision 16) et les tests au passage en prod (décision 17) sont tranchées.

**Décisions prises pour la connexion à Claude** 🔌

- 🎨 Étape design : elle fait partie de En conception. La spec prête lance seule le design, mais il est facultatif : Lancer le dev exige seulement la spec. Un ticket avec une spec mais sans design propose Lancer le design et Lancer le dev.
- 🖼️ Livrable du design : une maquette HTML autonome commitée sur la branche du ticket (maquettes/ticket-identifiant.html), plus un résumé markdown dans le ticket.
- 👀 Affichage de la maquette : Voir le design ouvre l'onglet Design, qui affiche la maquette elle même dans un cadre, au dessus du résumé, avec un lien plein écran et un lien vers le fichier source. Le serveur lit le fichier sur GitHub avec son jeton (droit Contents en lecture en plus de Actions) et le sert isolé : aucun accès au tableau ni au réseau. 18 novembre 2026.
- 🌿 La branche est donc fixée dès Lancer la conception, et non plus au lancement du dev.
- 🧩 Une tâche cloud par étape (spec, design, dev), chacune avec son URL /fire et son jeton dans le fichier .env du serveur. Les prompts sont versionnés dans taches-cloud.
- ⏳ Réponse 429 de /fire : le ticket passe en Bloqué avec « Quota Claude atteint » et l'heure de reprise tirée de Retry-After. L'endpoint ne distingue pas la limite de lancements du quota d'abonnement.
- 🔁 Aucune relance automatique d'un appel /fire : l'endpoint n'est pas idempotent, un nouvel essai lancerait une deuxième session.
- 🔕 Session silencieuse : sans signalement depuis 60 minutes (RUN_SILENCE_MAX_MIN), le ticket passe en Bloqué avec le lien de la session. Cela couvre un quota épuisé en cours de run, que rien d'autre ne signale.
- 🔐 Les sessions cloud signent leurs webhooks avec le secret partagé, stocké comme variable de l'environnement cloud (SPEC_TO_PROD_SECRET), via le script taches-cloud/signaler.mjs.

**Décisions prises pour la préprod et la prod** 🚀

- 🧪 Fin du dev : le ticket reste En dev et la préprod est déployée seule. Il passe En test seulement quand le pipeline confirme que la préprod affiche la bonne version, comme l'exige P0.4.
- 🔒 Une seule préprod par projet (projets non basculés en livraisons groupées, voir la tâche C du lot 1) : un deuxième ticket du même projet est bloqué avec « Préprod occupée par le ticket X » tant que le premier est en test ou en déploiement, c'est à dire jusqu'à ce que sa fusion soit dans la branche principale. La relance, manuelle, ne refait que la préprod. 22 novembre 2026 : la préprod était libérée dès le clic sur Déployer en prod, le ticket suivant était testé sans la fusion du précédent et sa mise en prod échouait sur un conflit.
- 🔀 Conflits avec la branche principale, 22 novembre 2026 : la tâche dev remet la branche du ticket à jour avec la branche principale au début et à la fin du dev, et résout les conflits. Le pipeline de préprod refait cette fusion et publie le résultat fusionné, pour que la préprod teste exactement ce qui partira en prod. S'il y a conflit, le ticket est bloqué En dev avec la cause conflit, et Relancer relance le dev (et non la seule préprod) pour résoudre le conflit. Un conflit au moment de la prod reste un échec ordinaire : le ticket ne revient jamais en arrière.
- ⚙️ Pipeline : chaque projet porte .github/workflows/spec-to-prod.yml, lancé par le kanban (workflow_dispatch) avec un jeton GitHub à droits fins limité au droit Actions. Le pipeline déploie avec ses propres secrets et prévient le kanban avec taches-cloud/pipeline.mjs.
- 🌿 Fusion avant la mise en prod : le pipeline fusionne la branche du ticket dans la branche principale, puis déploie et vérifie la version.
- 🟢 Optivie : la branche preprod devient une copie de la branche du ticket, Coolify déploie, /api/sante doit afficher le commit. Il faut activer SOURCE_COMMIT dans Coolify.
- 🗳️ Demandez le programme : deployer.sh publie et écrit public/version.txt, que le pipeline vérifie.
- 🏠 Hébergement de Spec to prod : application Coolify sur le VPS, sous domaine kanban.orphane.fr par défaut, base SQLite sur un volume.

## 🗓️ Planning et phasage

Aucune date butoir n'a été fournie. Je propose trois phases pour apprendre vite. 🧭

- 🥇 **Phase 1, MVP** : tableau, backlog manuel, write spec, lancement du dev sur un seul projet pilote avec déploiement en préprod.
- 🥈 **Phase 2, automatisation complète** : boucle de tests avec agent exploratoire, scénarios de test humains, déploiement en prod, passages automatiques vers En test et Done.
- 🥉 **Phase 3, confort** : notifications, retour arrière, métriques, plusieurs projets.

Dépendances : accès à GitHub, définition des environnements de préprod et de prod, réponse aux questions bloquantes ci dessus avant le début de la phase 1.
