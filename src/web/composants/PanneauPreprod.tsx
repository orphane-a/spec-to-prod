import { useCallback, useEffect, useState } from 'react';
import { brancheABouge, LIBELLES_STATUT_LIVRAISON, MOTIF_PREPROD_RECONSTRUITE, type Livraison } from '../../domaine/livraison';
import { compterResultats } from '../../domaine/recette';
import type { Ticket } from '../../domaine/types';
import { api, type EtatPreprod } from '../api';
import { formaterHorodatage } from '../format';
import { EVENEMENT_PREPROD } from '../useTableau';
import { Etapes, resumeRecette } from './Carte';
import { Fenetre } from './Fenetre';
import { IconeAlerte, IconeRotation } from './Icones';

interface Props {
  projetId: number;
  projet: string;
  tickets: Ticket[];
  fermer: () => void;
  ouvrirTicket: (id: number) => void;
  demanderLivraison: (etat: EtatPreprod) => void;
  remettre: (ticket: Ticket) => Promise<void>;
}

/** Charge l'état de la préprod d'un projet et le garde à jour : flux du serveur et tickets du tableau. */
export function useEtatPreprod(projetId: number, tickets: Ticket[]) {
  const [etat, setEtat] = useState<EtatPreprod | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);

  const charger = useCallback(async () => {
    try {
      setEtat(await api.preprod(projetId));
      setErreur(null);
    } catch (e) {
      setErreur(e instanceof Error ? e.message : 'Chargement impossible.');
    }
  }, [projetId]);

  // Un ticket du projet qui change (recette, blocage) change aussi les conditions de livraison.
  const signature = tickets
    .filter((t) => t.projetId === projetId)
    .map((t) => `${t.id}:${t.modifieLe}`)
    .join(',');

  useEffect(() => {
    void charger();
  }, [charger, signature]);

  useEffect(() => {
    const suivre = (e: Event) => {
      if ((e as CustomEvent<number>).detail === projetId) void charger();
    };
    window.addEventListener(EVENEMENT_PREPROD, suivre);
    return () => window.removeEventListener(EVENEMENT_PREPROD, suivre);
  }, [charger, projetId]);

  return { etat, erreur, setEtat };
}

const version = (l: Livraison | null) => (l?.version ? l.version.slice(0, 7) : null);

export function PanneauPreprod({ projetId, projet, tickets, fermer, ouvrirTicket, demanderLivraison, remettre }: Props) {
  const { etat, erreur, setEtat } = useEtatPreprod(projetId, tickets);
  const [erreurAction, setErreurAction] = useState<string | null>(null);
  const [envoi, setEnvoi] = useState(false);
  const ticket = (id: number) => tickets.find((t) => t.id === id);

  async function relancer(livraison: Livraison) {
    setEnvoi(true);
    setErreurAction(null);
    try {
      setEtat(await api.relancerLivraison(livraison.id));
    } catch (e) {
      setErreurAction(e instanceof Error ? e.message : 'Relance impossible.');
    } finally {
      setEnvoi(false);
    }
  }

  return (
    <Fenetre titre={`Préprod de ${projet}`} fermer={fermer} variante="panneau">
      {erreur && (
        <p className="message-erreur" role="alert">
          {erreur}
        </p>
      )}
      {!etat && !erreur && <p className="texte">Chargement de la préprod.</p>}
      {etat && (
        <>
          <section className="section preprod-etat" aria-labelledby="preprod-version">
            <h3 id="preprod-version">Version en ligne</h3>
            {etat.enLigne ? (
              <p className="texte">
                Version {version(etat.enLigne)}
                {etat.enLigne.urlPreprod && (
                  <>
                    {' sur '}
                    <a href={etat.enLigne.urlPreprod} target="_blank" rel="noreferrer">
                      {etat.enLigne.urlPreprod.replace(/^https?:\/\//, '')}
                    </a>
                  </>
                )}
                , assemblée le {formaterHorodatage(etat.enLigne.misAJourLe)}.
              </p>
            ) : (
              <p className="texte">Aucune version en ligne pour l’instant.</p>
            )}
            {etat.enCours?.statut === 'assemblage' && (
              <p className="statut en-cours">
                <IconeRotation />
                Préprod en cours de reconstruction
              </p>
            )}
            {etat.assemblageDemande && <p className="texte-petit">Une nouvelle reconstruction suivra, avec les derniers changements.</p>}
          </section>

          <section className="section" aria-labelledby="preprod-tickets">
            <h3 id="preprod-tickets">Tickets en préprod</h3>
            {etat.membres.length === 0 ? (
              <p className="texte">Aucun ticket en préprod.</p>
            ) : (
              <ul className="liste-preprod">
                {etat.membres.map((id) => {
                  const t = ticket(id);
                  if (!t) return null;
                  return (
                    <li key={id}>
                      <button type="button" className="lien" onClick={() => ouvrirTicket(id)}>
                        #{id} {t.titre}
                      </button>
                      <span className="texte-petit">
                        {t.colonne === 'dev' ? 'En attente de la préprod. ' : ''}
                        {resumeRecette(compterResultats(t.scenarios))}
                        {t.blocage ? ` Bloqué : ${t.blocage.motif}` : ''}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          {etat.hors.length > 0 && (
            <section className="section" aria-labelledby="preprod-hors">
              <h3 id="preprod-hors">Hors préprod</h3>
              <ul className="liste-preprod">
                {etat.hors.map((id) => {
                  const t = ticket(id);
                  if (!t) return null;
                  return (
                    <li key={id}>
                      <button type="button" className="lien" onClick={() => ouvrirTicket(id)}>
                        #{id} {t.titre}
                      </button>
                      <button type="button" className="bouton bouton-contour" onClick={() => void remettre(t)}>
                        Remettre en préprod
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}

          <EnCoursDeProd etat={etat} envoi={envoi} relancer={relancer} />

          {etat.enCours?.statut !== 'prod' && etat.enCours?.statut !== 'echec_prod' && (
            <section className="section" aria-labelledby="preprod-livrer">
              <h3 id="preprod-livrer">Livrer en prod</h3>
              {etat.raisons.length > 0 ? (
                <ul className="raisons" id="raisons-livraison">
                  {etat.raisons.map((r) => (
                    <li key={r}>{r}</li>
                  ))}
                </ul>
              ) : (
                <p className="texte">Tout ce qui est en préprod part ensemble, après votre confirmation.</p>
              )}
              <button
                type="button"
                className="bouton bouton-ambre"
                disabled={etat.raisons.length > 0}
                aria-describedby={etat.raisons.length > 0 ? 'raisons-livraison' : undefined}
                onClick={() => demanderLivraison(etat)}
              >
                Livrer en prod
              </button>
            </section>
          )}

          {erreurAction && (
            <p className="message-erreur" role="alert">
              {erreurAction}
            </p>
          )}

          <Historique historique={etat.historique} />
        </>
      )}
    </Fenetre>
  );
}

function EnCoursDeProd({ etat, envoi, relancer }: { etat: EtatPreprod; envoi: boolean; relancer: (l: Livraison) => void }) {
  const [confirmer, setConfirmer] = useState(false);
  const l = etat.enCours;
  if (!l || (l.statut !== 'prod' && l.statut !== 'echec_prod')) return null;
  const reconstruite = l.statut === 'echec_prod' && (l.motifEchec ?? '').startsWith(MOTIF_PREPROD_RECONSTRUITE);
  if (reconstruite) {
    return (
      <section className="section" aria-labelledby="preprod-prod">
        <h3 id="preprod-prod">Livraison {l.numero} : préprod reconstruite</h3>
        <p className="texte">
          La branche principale avait bougé. La préprod contient maintenant la version {version(l)}, avec les mêmes {l.tickets.filter((t) => t.inclus).length} ticket(s)
          {l.urlPreprod && (
            <>
              {' sur '}
              <a href={l.urlPreprod} target="_blank" rel="noreferrer">
                {l.urlPreprod.replace(/^https?:\/\//, '')}
              </a>
            </>
          )}
          . Vérifiez la, puis livrez la en prod.
        </p>
        {confirmer ? (
          <div className="actions">
            <p className="texte">Livrer la version {version(l)} en prod ?</p>
            <button type="button" className="bouton bouton-ambre" disabled={envoi} onClick={() => relancer(l)}>
              Oui, livrer en prod
            </button>
            <button type="button" className="bouton bouton-contour" onClick={() => setConfirmer(false)}>
              Annuler
            </button>
          </div>
        ) : (
          <button type="button" className="bouton bouton-ambre" disabled={envoi} onClick={() => setConfirmer(true)}>
            Livrer la nouvelle version
          </button>
        )}
      </section>
    );
  }
  return (
    <section className="section" aria-labelledby="preprod-prod">
      <h3 id="preprod-prod">
        Livraison {l.numero} : {LIBELLES_STATUT_LIVRAISON[l.statut].toLowerCase()}
      </h3>
      <p className="texte">
        Version {version(l)}, {l.tickets.filter((t) => t.inclus).length} ticket(s).
      </p>
      {l.etapes && <Etapes etapes={l.etapes} />}
      {l.statut === 'echec_prod' && (
        <>
          <p className="statut bloque">
            <IconeAlerte />
            <span>{l.motifEchec}</span>
          </p>
          <p className="texte-petit">
            {brancheABouge(l.motifEchec)
              ? 'Relancer reconstruit d’abord la préprod avec la nouvelle branche principale. Rien ne part en prod avant votre nouveau clic.'
              : 'Relancer reprend la mise en prod sans refusionner ce qui l’est déjà. Aucune relance n’est automatique.'}
          </p>
          <button type="button" className="bouton bouton-ambre" disabled={envoi} onClick={() => relancer(l)}>
            Relancer la livraison
          </button>
        </>
      )}
    </section>
  );
}

function Historique({ historique }: { historique: Livraison[] }) {
  if (historique.length === 0) return null;
  return (
    <section className="section" aria-labelledby="preprod-historique">
      <h3 id="preprod-historique">Livraisons</h3>
      <ol className="historique-livraisons" reversed>
        {historique.map((l) => (
          <li key={l.id}>
            <details>
              <summary>
                Livraison {l.numero}, {formaterHorodatage(l.livreeLe ?? l.misAJourLe)} : {LIBELLES_STATUT_LIVRAISON[l.statut].toLowerCase()}
                {l.version ? ` (${l.version.slice(0, 7)})` : ''}
              </summary>
              <pre className="notes-version">{l.notes}</pre>
            </details>
          </li>
        ))}
      </ol>
    </section>
  );
}
