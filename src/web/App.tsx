import { useEffect, useState } from 'react';
import { afficheDansTableau, DEFINITIONS_COLONNES } from '../domaine/colonnes';
import { resultatDepot, type ActionDepot } from '../domaine/glisser-deposer';
import type { Nature, Ticket } from '../domaine/types';
import { api, type Action, type EtatPreprod } from './api';
import { compterResultats } from '../domaine/recette';
import { MESSAGE_AUTRE_GROUPE, memeGroupe, trier, voisinDansGroupe, type Position } from '../domaine/tri';
import { Carte, resumeRecette, type OngletFiche } from './composants/Carte';
import { Colonne } from './composants/Colonne';
import { Confirmation } from './composants/Confirmation';
import { Entete } from './composants/Entete';
import { FicheTicket } from './composants/FicheTicket';
import { FormulaireTicket } from './composants/FormulaireTicket';
import { PanneauPreprod } from './composants/PanneauPreprod';
import { IconeAlerte, IconeBug } from './composants/Icones';
import { Fenetre as FenetreModale } from './composants/Fenetre';
import { formaterHeure } from './format';
import { adresseAvecTicket, ticketDansAdresse } from './lien';
import { useTableau } from './useTableau';

type Fenetre =
  | { type: 'aucune' }
  | { type: 'ajout'; nature: Nature }
  | { type: 'modification'; id: number }
  | { type: 'fiche'; id: number; onglet: OngletFiche }
  | { type: 'deploiement'; id: number }
  | { type: 'renvoi'; id: number; depuisFiche: boolean }
  | { type: 'suppression'; id: number }
  | { type: 'preprod'; projetId: number }
  | { type: 'livraison'; etat: EtatPreprod };

/** Ticket dont la fiche, ou une fenêtre ouverte depuis elle, occupe l'écran : c'est lui que l'adresse désigne. */
function ticketDeLaFenetre(f: Fenetre): number | null {
  if (f.type === 'fiche' || f.type === 'modification' || f.type === 'suppression') return f.id;
  if (f.type === 'renvoi' && f.depuisFiche) return f.id;
  return null;
}

/** Fenêtre demandée par l'adresse : la fiche du ticket `?ticket=<id>`, sinon aucune. */
function fenetreDeLAdresse(): Fenetre {
  const id = ticketDansAdresse(window.location.search);
  return id === null ? { type: 'aucune' } : { type: 'fiche', id, onglet: 'description' };
}

export function App() {
  const { tickets, projets, quota, chargement, erreur, connecte, remplacer, retirer } = useTableau();
  const [filtre, setFiltre] = useState<number | null>(null);
  // Une adresse `?ticket=<id>` ouvre directement la fiche, y compris après la connexion ou un rechargement.
  const [fenetre, setFenetre] = useState<Fenetre>(fenetreDeLAdresse);
  const [occupes, setOccupes] = useState<Set<number>>(new Set());
  const [erreurAction, setErreurAction] = useState<string | null>(null);
  const [glisseId, setGlisseId] = useState<number | null>(null);
  /** Colonne survolée pendant un glisser, dans sa ligne : `fonctionnalite:dev` ou `bug:dev`. */
  const [survol, setSurvol] = useState<string | null>(null);
  /** Carte du backlog survolée pendant un glisser, et la moitié visée : avant ou après elle. */
  const [rangSurvol, setRangSurvol] = useState<{ id: number; position: Position } | null>(null);

  const nomProjet = (id: number | null) => projets.find((p) => p.id === id)?.nom ?? null;
  const ticketPar = (id: number) => tickets.find((t) => t.id === id);
  const maintenant = new Date();
  const visibles = tickets.filter((t) => (filtre === null || t.projetId === filtre) && afficheDansTableau(t, maintenant));
  const fermer = () => setFenetre({ type: 'aucune' });

  // L'adresse suit la fiche ouverte : ouvrir ajoute une étape à l'historique, fermer la retire.
  useEffect(() => {
    const voulu = ticketDeLaFenetre(fenetre);
    const actuel = ticketDansAdresse(window.location.search);
    if (voulu === actuel) return;
    const adresse = adresseAvecTicket(window.location.pathname + window.location.search + window.location.hash, voulu);
    if (voulu !== null && actuel === null) window.history.pushState({ fiche: voulu }, '', adresse);
    else if (voulu === null && (window.history.state as { fiche?: number } | null)?.fiche === actuel) window.history.back();
    else window.history.replaceState(voulu === null ? null : { fiche: voulu }, '', adresse);
  }, [fenetre]);

  // Le bouton retour du navigateur ferme la fiche ; le bouton suivant la rouvre.
  useEffect(() => {
    const suivreAdresse = () => setFenetre(fenetreDeLAdresse());
    window.addEventListener('popstate', suivreAdresse);
    return () => window.removeEventListener('popstate', suivreAdresse);
  }, []);

  async function agir(ticket: Ticket, action: Action, corps?: unknown) {
    setOccupes((s) => new Set(s).add(ticket.id));
    setErreurAction(null);
    try {
      remplacer(await api.agir(ticket.id, action, corps));
    } catch (e) {
      setErreurAction(`${ticket.titre} : ${e instanceof Error ? e.message : 'action impossible.'}`);
    } finally {
      setOccupes((s) => {
        const copie = new Set(s);
        copie.delete(ticket.id);
        return copie;
      });
    }
  }

  const glisse = glisseId === null ? undefined : ticketPar(glisseId);

  function finGlisser() {
    setGlisseId(null);
    setSurvol(null);
    setRangSurvol(null);
  }

  /**
   * Change l'ordre du backlog : le serveur renvoie le groupe dans son nouvel ordre.
   * `focus` garde le clavier sur la carte déplacée, sur le bouton encore présent.
   */
  async function ordonner(ticket: Ticket, cible: Ticket, position: Position, focus?: 'monter' | 'descendre') {
    setErreurAction(null);
    try {
      for (const t of await api.ordonner(ticket.id, cible.id, position)) remplacer(t);
      if (focus) {
        requestAnimationFrame(() => {
          const autre = focus === 'monter' ? 'descendre' : 'monter';
          (document.getElementById(`${focus}-${ticket.id}`) ?? document.getElementById(`${autre}-${ticket.id}`))?.focus();
        });
      }
    } catch (e) {
      setErreurAction(`${ticket.titre} : ${e instanceof Error ? e.message : 'ordre impossible à changer.'}`);
    }
  }

  /** Verdict d'un dépôt de la carte glissée sur une carte du backlog de sa ligne. */
  function verdictRang(cible: Ticket): { ok: true } | { ok: false; message: string } | null {
    if (!glisse || glisse.colonne !== 'backlog' || cible.colonne !== 'backlog' || glisse.nature !== cible.nature) return null;
    return memeGroupe(glisse, cible) ? { ok: true } : { ok: false, message: MESSAGE_AUTRE_GROUPE };
  }

  /** Un dépôt accepté déclenche la même décision que le bouton de la carte. */
  function deposer(ticket: Ticket, action: ActionDepot) {
    finGlisser();
    if (action === 'LANCER_CONCEPTION') void agir(ticket, 'lancer-conception');
    else if (action === 'LANCER_DEV') void agir(ticket, 'lancer-dev');
    else if (action === 'LANCER_CORRECTION') void agir(ticket, 'lancer-correction');
    else setFenetre({ type: 'deploiement', id: ticket.id });
  }

  const voirLivraison = (ticket: Ticket) => ticket.projetId !== null && setFenetre({ type: 'preprod', projetId: ticket.projetId });

  const titreDe = (id: number | null) => (id === null ? null : (ticketPar(id)?.titre ?? null));
  const fonctionnalites = visibles.filter((t) => t.nature !== 'bug');
  const bugs = visibles.filter((t) => t.nature === 'bug');

  /** Les six colonnes d'une ligne. Une carte ne se dépose que dans sa propre ligne. */
  function colonnes(nature: Nature, contenus: Ticket[]) {
    const ligneBugs = nature === 'bug';
    return DEFINITIONS_COLONNES.map((definition, index) => {
      const contenu = trier(contenus.filter((t) => t.colonne === definition.id));
      const cle = `${nature}:${definition.id}`;
      const resultat = glisse && (glisse.nature === 'bug') === ligneBugs ? resultatDepot(glisse, definition.id) : null;
      return (
        <Colonne
          key={cle}
          definition={definition}
          premiere={index === 0}
          nombre={contenu.length}
          ligneBugs={ligneBugs}
          depot={{
            resultat,
            survolee: survol === cle,
            entrer: () => setSurvol(cle),
            sortir: () => setSurvol((s) => (s === cle ? null : s)),
            deposer: () => glisse && resultat?.type === 'action' && deposer(glisse, resultat.action),
          }}
        >
          {contenu.map((ticket) => {
            const avant = voisinDansGroupe(contenu, ticket.id, 'monter');
            const apres = voisinDansGroupe(contenu, ticket.id, 'descendre');
            const verdict = verdictRang(ticket);
            return (
              <Carte
                key={ticket.id}
                ticket={ticket}
                monter={avant ? () => void ordonner(ticket, avant, 'avant', 'monter') : undefined}
                descendre={apres ? () => void ordonner(ticket, apres, 'apres', 'descendre') : undefined}
                rangement={
                  ticket.colonne === 'backlog'
                    ? {
                        verdict,
                        survol: rangSurvol?.id === ticket.id ? rangSurvol.position : null,
                        survoler: (position) => {
                          if (rangSurvol?.id !== ticket.id || rangSurvol.position !== position) setRangSurvol({ id: ticket.id, position });
                        },
                        quitter: () => setRangSurvol((r) => (r?.id === ticket.id ? null : r)),
                        deposer: (position) => {
                          const g = glisse;
                          finGlisser();
                          if (g && g.id !== ticket.id) void ordonner(g, ticket, position);
                        },
                      }
                    : undefined
                }
                glissee={glisseId === ticket.id}
                commencerGlisser={() => setGlisseId(ticket.id)}
                finirGlisser={finGlisser}
                projet={nomProjet(ticket.projetId)}
                trouveSur={titreDe(ticket.trouveSur)}
                occupe={occupes.has(ticket.id)}
                ouvrir={(onglet) => setFenetre({ type: 'fiche', id: ticket.id, onglet: onglet ?? (ticket.blocage ? 'journal' : 'description') })}
                lancerConception={() => agir(ticket, 'lancer-conception')}
                lancerDesign={() => agir(ticket, 'lancer-design')}
                lancerDev={() => agir(ticket, 'lancer-dev')}
                lancerCorrection={() => agir(ticket, 'lancer-correction')}
                demanderDeploiement={() => setFenetre({ type: 'deploiement', id: ticket.id })}
                demanderRenvoi={() => setFenetre({ type: 'renvoi', id: ticket.id, depuisFiche: false })}
                relancer={() => agir(ticket, 'relancer')}
                voirLivraison={() => voirLivraison(ticket)}
                retirerPreprod={() => agir(ticket, 'retirer-preprod')}
                remettrePreprod={() => agir(ticket, 'remettre-preprod')}
              />
            );
          })}
        </Colonne>
      );
    });
  }

  const ficheOuverte = fenetre.type === 'fiche' ? ticketPar(fenetre.id) : undefined;
  const aModifier = fenetre.type === 'modification' ? ticketPar(fenetre.id) : undefined;
  const aDeployer = fenetre.type === 'deploiement' ? ticketPar(fenetre.id) : undefined;
  const aRenvoyer = fenetre.type === 'renvoi' ? ticketPar(fenetre.id) : undefined;
  const recetteADeployer = aDeployer ? compterResultats(aDeployer.scenarios) : null;
  const aSupprimer = fenetre.type === 'suppression' ? ticketPar(fenetre.id) : undefined;
  const aLivrer = fenetre.type === 'livraison' ? fenetre.etat : undefined;

  return (
    <div className="page">
      <Entete
        projets={projets}
        filtre={filtre}
        choisirFiltre={setFiltre}
        quota={quota}
        ajouter={() => setFenetre({ type: 'ajout', nature: 'fonctionnalite' })}
        signalerBug={() => setFenetre({ type: 'ajout', nature: 'bug' })}
        ouvrirPreprod={(projetId) => setFenetre({ type: 'preprod', projetId })}
      />

      {quota?.epuise && (
        <div className="bandeau" role="status">
          <IconeAlerte />
          <div>
            <p>Quota Claude épuisé.</p>
            <p className="secondaire">
              Les tickets concernés sont bloqués et ne repartent pas seuls.
              {quota.repriseEstimee ? ` Reprise estimée vers ${formaterHeure(quota.repriseEstimee)}.` : ''} Relancez les quand le quota est rétabli.
            </p>
          </div>
        </div>
      )}

      {erreur && (
        <p className="message-erreur" role="alert">
          {erreur}
        </p>
      )}
      {!connecte && !chargement && !erreur && (
        <p className="texte" role="status">
          Connexion au serveur perdue. Le tableau se met à jour dès son retour.
        </p>
      )}
      {erreurAction && (
        <p className="message-erreur" role="alert">
          {erreurAction}
        </p>
      )}

      <main className="defilement" aria-busy={chargement}>
        <section aria-labelledby="ligne-fonctionnalites" className="ligne">
          <div className="ligne-titre">
            <h2 id="ligne-fonctionnalites">Fonctionnalités</h2>
            <span className="texte">Chaque ticket passe par la conception et la spec</span>
          </div>
          <div className="tableau">{colonnes('fonctionnalite', fonctionnalites)}</div>
        </section>

        <section aria-labelledby="ligne-bugs" className="ligne ligne-bugs">
          <div className="bandeau-bugs">
            <IconeBug taille={26} />
            <h2 id="ligne-bugs">Bugs</h2>
            <span className="compteur compteur-bug" aria-label={`${bugs.length} ${bugs.length > 1 ? 'bugs' : 'bug'}`}>
              {bugs.length}
            </span>
            <p>Correction directe, sans phase de spec. Les bugs trouvés par l’agent de test exploratoire arrivent ici.</p>
          </div>
          <div className="tableau">{colonnes('bug', bugs)}</div>
        </section>
      </main>

      {fenetre.type === 'ajout' && (
        <FormulaireTicket
          projets={projets}
          projetParDefaut={filtre}
          nature={fenetre.nature}
          fermer={fermer}
          enregistrer={async (saisie) => {
            remplacer(await api.creer(saisie));
            fermer();
          }}
        />
      )}

      {aModifier && (
        <FormulaireTicket
          projets={projets}
          ticket={aModifier}
          projetParDefaut={filtre}
          fermer={() => setFenetre({ type: 'fiche', id: aModifier.id, onglet: 'description' })}
          enregistrer={async (saisie) => {
            remplacer(await api.modifier(aModifier.id, saisie));
            setFenetre({ type: 'fiche', id: aModifier.id, onglet: 'description' });
          }}
        />
      )}

      {fenetre.type === 'fiche' && !ficheOuverte && !chargement && !erreur && (
        <FenetreModale titre="Ticket introuvable" fermer={fermer}>
          <p style={{ margin: 0 }}>Ce ticket n’existe pas ou a été supprimé.</p>
        </FenetreModale>
      )}

      {ficheOuverte && fenetre.type === 'fiche' && (
        <FicheTicket
          key={ficheOuverte.id}
          ticket={ficheOuverte}
          projet={nomProjet(ficheOuverte.projetId)}
          ongletInitial={fenetre.onglet}
          fermer={fermer}
          modifier={() => setFenetre({ type: 'modification', id: ficheOuverte.id })}
          supprimer={() => setFenetre({ type: 'suppression', id: ficheOuverte.id })}
          remplacer={remplacer}
          demanderRenvoi={() => setFenetre({ type: 'renvoi', id: ficheOuverte.id, depuisFiche: true })}
        />
      )}

      {aRenvoyer && fenetre.type === 'renvoi' && (
        <Confirmation
          titre="Renvoyer en dev ?"
          libelleConfirmer="Oui, renvoyer en dev"
          fermer={() => (fenetre.depuisFiche ? setFenetre({ type: 'fiche', id: aRenvoyer.id, onglet: 'scenarios' }) : fermer())}
          confirmer={async () => {
            remplacer(await api.agir(aRenvoyer.id, 'renvoyer-en-dev', { confirmation: true }));
            setFenetre(fenetre.depuisFiche ? { type: 'fiche', id: aRenvoyer.id, onglet: 'scenarios' } : { type: 'aucune' });
          }}
        >
          <p style={{ marginTop: 0 }}>
            « {aRenvoyer.titre} » repart en dev sur la branche {aRenvoyer.branche ?? 'du ticket'}. Claude reçoit votre note de recette et les scénarios échoués.
          </p>
          <p>{resumeRecette(compterResultats(aRenvoyer.scenarios))} La note QA est enregistrée et ne pourra plus être modifiée.</p>
          <p style={{ marginBottom: 0 }}>Une nouvelle session de dev démarre : elle consomme du quota Claude.</p>
        </Confirmation>
      )}

      {aDeployer && (
        <Confirmation
          titre="Déployer en prod ?"
          libelleConfirmer="Oui, déployer en prod"
          fermer={fermer}
          confirmer={async () => {
            remplacer(await api.agir(aDeployer.id, 'deployer-prod', { confirmation: true }));
            fermer();
          }}
        >
          <p style={{ marginTop: 0 }}>
            La branche de « {aDeployer.titre} » sera fusionnée puis envoyée sur le serveur de production.
          </p>
          <p style={{ marginBottom: 0 }}>{resumeRecette(recetteADeployer!)} Une note QA de mise en prod est enregistrée.</p>
          {recetteADeployer!.echoues + recetteADeployer!.aTester > 0 && (
            <p className="message-erreur" role="status" style={{ marginBottom: 0 }}>
              Attention : il reste des scénarios échoués ou à tester. Vous pouvez tout de même déployer.
            </p>
          )}
        </Confirmation>
      )}

      {fenetre.type === 'preprod' && (
        <PanneauPreprod
          projetId={fenetre.projetId}
          projet={nomProjet(fenetre.projetId) ?? 'projet'}
          tickets={tickets}
          fermer={fermer}
          ouvrirTicket={(id) => setFenetre({ type: 'fiche', id, onglet: 'scenarios' })}
          demanderLivraison={(etat) => setFenetre({ type: 'livraison', etat })}
          remettre={(ticket) => agir(ticket, 'remettre-preprod')}
        />
      )}

      {aLivrer && (
        <Confirmation
          titre="Livrer en prod ?"
          libelleConfirmer="Oui, livrer en prod"
          fermer={() => setFenetre({ type: 'preprod', projetId: aLivrer.projetId })}
          confirmer={async () => {
            await api.livrer(aLivrer.projetId);
            setFenetre({ type: 'preprod', projetId: aLivrer.projetId });
          }}
        >
          <p style={{ marginTop: 0 }}>
            La version {aLivrer.enLigne?.version?.slice(0, 7)} de la préprod de {nomProjet(aLivrer.projetId)} part en prod telle qu’elle est en préprod, avec{' '}
            {aLivrer.membres.length > 1 ? `ces ${aLivrer.membres.length} tickets` : 'ce ticket'} :
          </p>
          <ul>
            {aLivrer.membres.map((id) => (
              <li key={id}>
                #{id} {titreDe(id)}
              </li>
            ))}
          </ul>
          {aLivrer.avertissements.length > 0 && (
            <div className="message-erreur" role="status">
              <p style={{ marginTop: 0 }}>Attention, vous pouvez tout de même livrer :</p>
              <ul style={{ marginBottom: 0 }}>
                {aLivrer.avertissements.map((a) => (
                  <li key={a}>{a}</li>
                ))}
              </ul>
            </div>
          )}
          <p style={{ marginBottom: 0 }}>Une note QA de mise en prod est enregistrée pour chaque ticket.</p>
        </Confirmation>
      )}

      {aSupprimer && (
        <Confirmation
          titre="Supprimer ce ticket ?"
          libelleConfirmer="Supprimer"
          variante="danger"
          fermer={() => setFenetre({ type: 'fiche', id: aSupprimer.id, onglet: 'description' })}
          confirmer={async () => {
            await api.supprimer(aSupprimer.id);
            retirer(aSupprimer.id);
            fermer();
          }}
        >
          <p style={{ margin: 0 }}>« {aSupprimer.titre} » et son journal seront supprimés définitivement.</p>
          {(aSupprimer.branche || aSupprimer.versionDeployee) && (
            <p style={{ marginBottom: 0 }}>La branche GitHub et ce qui est déjà en ligne ne seront pas touchés.</p>
          )}
        </Confirmation>
      )}
    </div>
  );
}
