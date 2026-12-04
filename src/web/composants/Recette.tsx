import { useEffect, useState } from 'react';
import { compterResultats, libelleVersion, renvoiJustifie } from '../../domaine/recette';
import { NOTE_QA_MAX, OBSERVATION_MAX, RESULTATS_SCENARIO, type NoteQa, type ResultatScenario, type Scenario, type ScenarioFige, type Ticket } from '../../domaine/types';
import { api } from '../api';
import { formaterHorodatage } from '../format';
import { resumeRecette } from './Carte';

const LIBELLES_RESULTAT: Record<ResultatScenario, string> = { a_tester: 'À tester', reussi: 'Réussi', echoue: 'Échoué' };
const LIBELLES_DECISION: Record<NoteQa['decision'], string> = { renvoi_dev: 'Renvoyé en dev', mise_en_prod: 'Mise en prod' };

interface Props {
  ticket: Ticket;
  remplacer: (ticket: Ticket) => void;
  commenter: () => void;
  /** Ouvre la confirmation du renvoi en dev. */
  demanderRenvoi: () => void;
}

/**
 * Onglet Scénarios : la recette en cours (résultats, observations, note libre) puis l'historique des notes QA.
 * Les saisies ne sont possibles qu'en colonne En test ; l'historique reste lisible partout.
 */
export function Recette({ ticket, remplacer, commenter, demanderRenvoi }: Props) {
  const enTest = ticket.colonne === 'test';
  const [erreur, setErreur] = useState<string | null>(null);

  return (
    <>
      <div className="entete-bloc">
        {ticket.urlPreprod && ticket.scenarios.length > 0 ? (
          <p style={{ margin: 0 }}>
            À tester sur{' '}
            <a href={ticket.urlPreprod} target="_blank" rel="noreferrer noopener">
              la préprod
            </a>
            , {libelleVersion(ticket.versionPreprod)}.
          </p>
        ) : (
          <span />
        )}
        <div className="boutons-bloc">
          <button type="button" className="bouton bouton-contour" onClick={commenter}>
            Commenter
          </button>
        </div>
      </div>
      {erreur && (
        <p className="message-erreur" role="alert">
          {erreur}
        </p>
      )}

      {ticket.scenarios.length === 0 ? (
        <p className="texte">{ticket.colonne === 'dev' && ticket.notesQa.length > 0 ? 'Claude reprend le ticket. Les nouveaux scénarios arriveront avec la prochaine préprod.' : 'Les scénarios de test arrivent quand le ticket passe en test.'}</p>
      ) : (
        <>
          <p className="texte" style={{ marginTop: 0 }}>
            {resumeRecette(compterResultats(ticket.scenarios))}
          </p>
          <ul className="liste-scenarios">
            {ticket.scenarios.map((s) => (
              <LigneScenario key={`${s.id}-${ticket.versionPreprod ?? ''}`} ticket={ticket} scenario={s} modifiable={enTest} remplacer={remplacer} signalerErreur={setErreur} />
            ))}
          </ul>
        </>
      )}

      {enTest && <NoteLibre ticket={ticket} remplacer={remplacer} signalerErreur={setErreur} demanderRenvoi={demanderRenvoi} />}

      <Historique notes={ticket.notesQa} />
    </>
  );
}

function LigneScenario({
  ticket,
  scenario,
  modifiable,
  remplacer,
  signalerErreur,
}: {
  ticket: Ticket;
  scenario: Scenario;
  modifiable: boolean;
  remplacer: (t: Ticket) => void;
  signalerErreur: (m: string | null) => void;
}) {
  // Valeurs affichées tout de suite, en attendant la réponse du serveur.
  const [resultat, setResultat] = useState<ResultatScenario>(scenario.resultat);
  const [observation, setObservation] = useState(scenario.observation);
  useEffect(() => setResultat(scenario.resultat), [scenario.resultat]);
  useEffect(() => setObservation(scenario.observation), [scenario.observation]);

  async function enregistrer(r: ResultatScenario, o: string) {
    signalerErreur(null);
    try {
      remplacer(await api.noterScenario(ticket.id, scenario.id, r, o));
    } catch (e) {
      setResultat(scenario.resultat);
      signalerErreur(e instanceof Error ? e.message : 'Enregistrement impossible.');
    }
  }

  const nom = `resultat-${scenario.id}`;
  return (
    <li className={`scenario resultat-${resultat}`}>
      <p className="scenario-objectif">{scenario.objectif}</p>
      <dl>
        <dt>Étapes</dt>
        <dd>{scenario.etapes}</dd>
        <dt>Attendu</dt>
        <dd>{scenario.resultatAttendu}</dd>
      </dl>
      {modifiable ? (
        <>
          <fieldset className="choix-resultat">
            <legend className="visuellement-cache">Résultat de « {scenario.objectif} »</legend>
            {RESULTATS_SCENARIO.map((r) => (
              <label key={r} className={`pastille-resultat${resultat === r ? ' choisie' : ''} ${r}`}>
                <input
                  type="radio"
                  name={nom}
                  value={r}
                  checked={resultat === r}
                  onChange={() => {
                    setResultat(r);
                    void enregistrer(r, observation);
                  }}
                />
                {LIBELLES_RESULTAT[r]}
              </label>
            ))}
          </fieldset>
          <label className="champ-observation">
            <span className="texte-petit">Observation, facultative</span>
            <textarea
              rows={2}
              maxLength={OBSERVATION_MAX}
              value={observation}
              onChange={(e) => setObservation(e.target.value)}
              onBlur={() => observation.trim() !== scenario.observation && void enregistrer(resultat, observation)}
            />
          </label>
        </>
      ) : (
        <ResultatFige resultat={scenario.resultat} observation={scenario.observation} />
      )}
    </li>
  );
}

function ResultatFige({ resultat, observation }: Pick<ScenarioFige, 'resultat' | 'observation'>) {
  return (
    <p className="texte-petit" style={{ margin: 0 }}>
      <strong>{LIBELLES_RESULTAT[resultat]}</strong>
      {observation ? ` : ${observation}` : ''}
    </p>
  );
}

function NoteLibre({
  ticket,
  remplacer,
  signalerErreur,
  demanderRenvoi,
}: {
  ticket: Ticket;
  remplacer: (t: Ticket) => void;
  signalerErreur: (m: string | null) => void;
  demanderRenvoi: () => void;
}) {
  const [note, setNote] = useState(ticket.brouillonQa);
  const [etat, setEtat] = useState<'enregistre' | 'en_cours' | 'modifie'>('enregistre');
  useEffect(() => {
    setNote(ticket.brouillonQa);
    setEtat('enregistre');
  }, [ticket.brouillonQa]);

  async function enregistrer(): Promise<boolean> {
    if (note.trim() === ticket.brouillonQa) {
      setEtat('enregistre');
      return true;
    }
    setEtat('en_cours');
    signalerErreur(null);
    try {
      remplacer(await api.enregistrerBrouillonQa(ticket.id, note));
      setEtat('enregistre');
      return true;
    } catch (e) {
      setEtat('modifie');
      signalerErreur(e instanceof Error ? e.message : 'Enregistrement impossible.');
      return false;
    }
  }

  const possible = renvoiJustifie({ scenarios: ticket.scenarios, brouillonQa: note });
  return (
    <section className="note-recette" aria-labelledby="titre-note-recette">
      <h3 id="titre-note-recette">Note de recette</h3>
      <label htmlFor="note-recette" className="texte-petit">
        Ce que vous avez constaté en préprod. Gardée en brouillon jusqu’au renvoi en dev ou à la mise en prod.
      </label>
      <textarea
        id="note-recette"
        rows={4}
        maxLength={NOTE_QA_MAX}
        value={note}
        onChange={(e) => {
          setNote(e.target.value);
          setEtat('modifie');
        }}
        onBlur={() => void enregistrer()}
      />
      <p className="texte-petit" role="status" style={{ margin: 0 }}>
        {etat === 'en_cours' ? 'Enregistrement...' : etat === 'modifie' ? 'Modifications non enregistrées.' : note.trim() ? 'Brouillon enregistré.' : ''}
      </p>
      <div className="actions" style={{ justifyContent: 'flex-start' }}>
        <button
          type="button"
          className="bouton bouton-contour"
          disabled={!possible || Boolean(ticket.runEnCours)}
          aria-describedby={possible ? undefined : 'aide-renvoi'}
          onClick={async () => {
            if (await enregistrer()) demanderRenvoi();
          }}
        >
          Renvoyer en dev
        </button>
      </div>
      {!possible && (
        <p className="texte-petit" id="aide-renvoi" style={{ margin: 0 }}>
          Pour renvoyer en dev, marquez au moins un scénario échoué ou écrivez une note.
        </p>
      )}
    </section>
  );
}

function Historique({ notes }: { notes: NoteQa[] }) {
  if (notes.length === 0) return null;
  return (
    <section className="historique-qa" aria-labelledby="titre-historique-qa">
      <h3 id="titre-historique-qa">Notes QA</h3>
      <ol className="liste-notes-qa">
        {[...notes].reverse().map((n) => (
          <li key={n.id} className="note-qa">
            <p className="note-qa-entete">
              <strong>{LIBELLES_DECISION[n.decision]}</strong>, {libelleVersion(n.version)}, le <time dateTime={n.date}>{formaterHorodatage(n.date)}</time>
            </p>
            {n.note && <p style={{ margin: 0, whiteSpace: 'pre-wrap' }}>{n.note}</p>}
            <details>
              <summary>{resumeRecette(compterResultats(n.scenarios))}</summary>
              <ul className="liste-scenarios-figes">
                {n.scenarios.map((s, i) => (
                  <li key={i}>
                    <span>{s.objectif}</span> <ResultatFige resultat={s.resultat} observation={s.observation} />
                  </li>
                ))}
              </ul>
            </details>
          </li>
        ))}
      </ol>
    </section>
  );
}
