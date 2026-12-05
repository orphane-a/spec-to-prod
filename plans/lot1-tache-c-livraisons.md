# Plan de la tâche C : plusieurs tickets en préprod et livraison groupée

Lot 1, spec du 4 décembre 2026. Plan écrit le 5 décembre 2026, avant le code, sur la branche `feat/livraisons`.
Anne a demandé de finir le lot sans validation intermédiaire : ce plan sert de référence et de trace.

## 1. Principe : une bascule projet par projet

Un réglage par projet, `livraisons_groupees`, désactivé par défaut.

* Projet non basculé : rien ne change. Une préprod par projet, un ticket à la fois (`occupantPreprod`), « Déployer en prod » sur la carte, pipeline actuel.
* Projet basculé : plusieurs tickets en préprod, assemblage `livraison/preprod`, panneau « Préprod », « Livrer en prod ».

Pourquoi : les pipelines des quatre projets doivent changer en même temps que le tableau. La bascule par projet permet de commencer par un pilote, sans casser les trois autres, et de revenir en arrière en remettant le réglage à zéro.
`occupantPreprod` est donc gardé pour les projets non basculés et ignoré pour les projets basculés. Il disparaîtra quand les quatre projets auront basculé (écart assumé par rapport à C1.1).

`pipeline.mjs` reste compatible avec les anciens pipelines : les commandes `signaler` et `attendre` ne changent pas, deux commandes s'ajoutent (`assembler`, `livrer`).

## 2. Modèle de données (migration 011)

* `projets.livraisons_groupees INTEGER NOT NULL DEFAULT 0`, `projets.assemblage_demande INTEGER NOT NULL DEFAULT 0` (une demande arrivée pendant un assemblage ou une mise en prod).
* `tickets.etat_preprod` : `NULL`, `attente` (doit entrer dans le prochain assemblage), `incluse` (dans la version en ligne), `hors` (retiré par Anne ou écarté). `tickets.preprod_depuis` : date d'arrivée dans la préprod, pour l'ordre d'assemblage. `tickets.version_recette` : version de préprod sur laquelle Anne a noté son dernier résultat.
* `livraisons` : id, projet, numéro (par projet, attribué au clic « Livrer en prod »), statut, version (commit assemblé), base (commit de la branche principale au moment de l'assemblage), URL de préprod, notes de version, dates.
  Statuts : `assemblage` → `preprod` ou `echec_assemblage` ; `preprod` → `remplacee` ou `prod` ; `prod` → `livree` ou `echec_prod` ; `echec_prod` → `prod` (Relancer).
* `livraison_tickets` : livraison, ticket, ordre, inclus ou écarté, motif, branche (figée au moment de l'assemblage).
* `runs` reconstruite : `ticket_id` devient facultatif, `livraison_id` s'ajoute. Un run de préprod ou de prod d'un projet basculé appartient à une livraison.

Migration testée sur une base remplie (tickets dans toutes les colonnes, runs ouverts et clos).

## 3. Domaine pur

`src/domaine/livraison.ts`, testé comme la machine à états :

* `membresPreprod(tickets)` : tickets du projet en `attente` ou `incluse`, dans l'ordre d'arrivée.
* `transitionLivraison(livraison, evenement)` : statuts de la livraison, refus explicites.
* `verifierLivraison(...)` : au moins un ticket, aucun assemblage en cours ni demandé, la préprod en ligne contient exactement la liste à jour, aucun scénario échoué, aucun ticket inclus bloqué. Renvoie les raisons de refus en français.
* `avertissementsLivraison(...)` : scénarios non testés, recette faite sur une version antérieure. Ils n'interdisent rien.
* `notesDeVersion(tickets)` : « #12 Titre », fonctionnalités puis bugs.
* `prochainNumero(livraisons)`.

Machine à états des tickets (toujours seule source de vérité des transitions d'un ticket) :

* `Ticket.livraisonsGroupees` est lu sur le projet et transmis à la machine.
* `DEV_TERMINE` et `RELANCER` (vers la préprod) en projet basculé : le ticket reste En dev, `runEnCours = preprod`, `etat_preprod = attente`. Pas de contrôle `preprodOccupeePar`.
* `PREPROD_DEPLOYEE` (dev vers test) : inchangé, envoyé par le service pour chaque ticket inclus en `attente` dans une livraison mise en ligne ; passe `etat_preprod` à `incluse`.
* Nouveaux événements, sans changement de colonne :
  * `PREPROD_MISE_A_JOUR` (système, depuis test) : nouvelle version de préprod qui contient le ticket. Les résultats de recette sont gardés.
  * `PREPROD_ECARTE` (système, depuis test) : la version en ligne ne contient plus le ticket (conflit) ; il passe `hors`.
  * `RETIRER_PREPROD` (Anne, depuis test, ticket inclus ou en attente) : passe `hors`.
  * `REMETTRE_PREPROD` (Anne, depuis test, ticket `hors`) : repasse en `attente`.
* Un ticket En dev écarté pour conflit reçoit `ECHEC` avec `conflit: true` : il reste En dev, Bloqué, avec le ticket et les fichiers en cause. Relancer remet la branche à jour par le dev (comportement existant).
* `DEPLOYER_PROD` en projet basculé n'est accepté qu'avec le numéro de livraison, que seul le service ajoute : la route `deployer-prod`, le bouton et le glisser déposer sont refusés avec « Ce projet livre en prod par paquet : ouvrez le panneau Préprod et utilisez Livrer en prod. ».
* `RENVOYER_EN_DEV` remet `etat_preprod` à `NULL`.

## 4. Service

`ServiceLivraisons`, à côté de `ServiceTickets` :

* Après chaque action ou webhook sur un ticket d'un projet basculé, le service compare la liste des membres de la préprod avant et après. Si elle change (arrivée, retrait, remise, renvoi en dev, suppression), il demande un assemblage.
* `demanderAssemblage(projet)` : si un assemblage ou une mise en prod tourne, il note la demande (une seule). Sinon il crée une livraison `assemblage` avec la liste figée, ouvre un run rattaché à la livraison et lance le pipeline. À la fin de l'assemblage ou de la mise en prod, une demande notée part aussitôt avec la liste du moment.
* Webhook de préprod `PREPROD_ASSEMBLEE` : version, base, URL, tickets inclus, tickets écartés avec motif et fichiers. Les tickets passent par la machine à états (`PREPROD_DEPLOYEE`, `PREPROD_MISE_A_JOUR`, `ECHEC` conflit, `PREPROD_ECARTE`). L'ancienne livraison en ligne passe `remplacee`.
* `ECHEC` de l'assemblage : la livraison passe `echec_assemblage` ; les tickets En dev en attente sont bloqués avec le motif ; la préprod en ligne ne change pas, la livraison est donc impossible jusqu'au prochain assemblage réussi.
* `livrer(projet, confirmation)` : vérifie les conditions, attribue le numéro, écrit les notes de version, applique `DEPLOYER_PROD` à chaque ticket (note QA de mise en prod comprise), lance un seul pipeline prod.
* Webhooks de prod : `ETAPE_DEPLOIEMENT` et `DEPLOIEMENT_TERMINE` sont appliqués à chaque ticket de la livraison. `ECHEC` bloque tous les tickets en Déploiement en prod. `relancerLivraison` relance un seul pipeline ; le pipeline ne refusionne pas un commit déjà présent dans la branche principale.
* La surveillance des silences s'applique aussi aux runs de livraison.

## 5. Pipelines

Entrées du `workflow_dispatch` (projets basculés) : `environnement`, `tickets` (JSON `[{"id":12,"branche":"claude/12-..."}]`), `livraison` (identifiant de l'assemblage, ou numéro de livraison en prod), `version` (commit attendu en prod, vide en préprod), `base`, `run_id`, `webhook`.

* `node pipeline.mjs assembler` : valide chaque branche (`^claude/[a-z0-9][a-z0-9-]*$`), part de la branche principale, fusionne les branches dans l'ordre, écarte une branche en conflit (fichiers en cause), écrit la liste des inclus et des écartés. Le pipeline lance ensuite tests et build sur la version assemblée, pousse `livraison/preprod`, publie la préprod, attend la version, signale `PREPROD_ASSEMBLEE`.
* `node pipeline.mjs livrer` : si la branche principale contient déjà le commit, rien à fusionner (relance) ; si elle a bougé depuis `base`, refus avec le motif « La branche principale a bougé depuis l'assemblage » ; sinon avance rapide sur le commit exact testé, tag `livraison-<numéro>`, poussée. Le pipeline publie ensuite la prod, vérifie la version et signale.
* Testées avec de vrais dépôts git temporaires dans Vitest.
* `spec-to-prod.yml` des quatre projets : les deux modes cohabitent. Sans l'entrée `tickets`, le pipeline fait exactement ce qu'il fait aujourd'hui. Pull requests ouvertes, jamais fusionnées par moi. Pour `optivie`, sur la branche de la pull request #21.

Garde fous : jamais de mise en prod sans le clic de confirmation ; refus côté serveur si `confirmation` manque ; vérification de la base côté pipeline.

## 6. Interface

* Bouton « Préprod » par projet basculé dans l'en tête : panneau avec la version en ligne, l'URL, les tickets inclus (numéro, titre, réussis, échoués, à tester), les tickets en attente et hors préprod, l'état de l'assemblage, les raisons qui empêchent de livrer, « Livrer en prod », l'historique des livraisons (numéro, date, version, notes, statut) et « Relancer la livraison » après un échec.
* Confirmation de livraison : liste des tickets et version ; avertissements sur les scénarios non testés et les recettes faites sur une version antérieure.
* Carte En test d'un projet basculé : « Voir la livraison » à la place de « Déployer en prod », « Retirer de la préprod » ou mention « Hors préprod » avec « Remettre en préprod », mention « Préprod modifiée depuis votre recette ».
* Clavier et téléphone : boutons ordinaires, fenêtre modale existante, pas de geste obligatoire.

## 7. Mode simulé

Le faux pipeline assemble les tickets demandés, écarte une fois un ticket dont la description contient `#simu:conflit`, et fait échouer une fois l'assemblage avec `#simu:echec-preprod` ou la prod avec `#simu:echec-deploiement`.

## 8. Tests

* Domaine : livraison, nouveaux événements dans la matrice des transitions (autorisées et refusées).
* API : trois tickets ensemble En test ; retrait et reconstruction ; conflit qui écarte un seul ticket ; livraison refusée sans confirmation ou avec un échec ; version livrée égale au commit testé ; échec puis Relancer.
* Pipeline : `assembler` et `livrer` sur de vrais dépôts git.
* Migration 011 sur une base remplie.
* E2e : deux tickets en préprod, une livraison, deux tickets en Done.

## 9. Bascule du projet pilote (à faire par Anne, pas par moi)

Pilote proposé : **Briauthé**, s'il n'a aucun ticket En test ni en déploiement au moment de basculer. Sinon Auspex.

1. Sauvegarder la base du tableau (voir ci dessous).
2. Relire puis fusionner la pull request du pipeline du projet pilote.
3. Vérifier sur le tableau qu'aucun ticket du projet n'est En test, en Déploiement en prod, ni En dev en cours de préprod.
4. Activer le réglage : `UPDATE projets SET livraisons_groupees = 1 WHERE nom = 'Briauthé';` (commande complète plus bas).
5. Faire passer deux petits tickets jusqu'en test, vérifier le panneau Préprod, faire une recette, livrer.

Retour arrière :

1. Attendre qu'aucune livraison du projet ne soit en cours de mise en prod.
2. Retirer ou livrer les tickets en préprod.
3. `UPDATE projets SET livraisons_groupees = 0 WHERE nom = 'Briauthé';`
4. Le pipeline garde l'ancien mode : rien à annuler côté GitHub. La branche `livraison/preprod` peut rester.

## 10. Sauvegarde de la base SQLite

Avant la mise en ligne de la migration 011 (je la fais aussi moi même) :

```
ssh ovh
C=$(sudo docker ps --format '{{.Names}}' | grep '^kanban-mj85uhlekgz0wlckeah0has1' | head -1)
sudo docker exec "$C" node -e "new (require('node:sqlite').DatabaseSync)('/app/donnees/spec-to-prod.db').exec(\"VACUUM INTO '/app/donnees/sauvegarde-$(date +%Y%m%d-%H%M).db'\")"
```

Restauration : arrêter l'application dans Coolify, remplacer `spec-to-prod.db` par la sauvegarde (et supprimer les fichiers `-wal` et `-shm`), redémarrer.
