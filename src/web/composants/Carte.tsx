import type { DragEvent } from 'react';
import type { ControlesDev, EtapesDeploiement, EtatControle, Ticket } from '../../domaine/types';
import { actionsDisponibles } from '../../domaine/machine-etats';
import { compterResultats, type CompteRecette } from '../../domaine/recette';
import { recetteSurAncienneVersion } from '../../domaine/livraison';
import { LIBELLES_PRIORITE, type Position } from '../../domaine/tri';
import { formaterHeure, formaterJour, pluriel } from '../format';
import { IconeAlerte, IconeCercle, IconeCoche, IconeCroix, IconePersonne, IconeRotation } from './Icones';

export type OngletFiche = 'description' | 'spec' | 'design' | 'scenarios' | 'commentaires' | 'journal';

interface Props {
  ticket: Ticket;
  projet: string | null;
  occupe: boolean;
  ouvrir: (onglet?: OngletFiche) => void;
  lancerConception: () => void;
  lancerDesign: () => void;
  lancerDev: () => void;
  lancerCorrection: () => void;
  /** Titre du ticket dont le test exploratoire a trouvé ce bug, s'il est encore là. */
  trouveSur: string | null;
  demanderDeploiement: () => void;
  /** Ouvre la confirmation du renvoi en dev, après une recette en échec. */
  demanderRenvoi: () => void;
  relancer: () => void;
  /** Projet à livraisons groupées : ouvre le panneau Préprod du projet. */
  voirLivraison: () => void;
  retirerPreprod: () => void;
  remettrePreprod: () => void;
  glissee: boolean;
  commencerGlisser: () => void;
  finirGlisser: () => void;
  /** Boutons du backlog : absents quand la carte est déjà en haut ou en bas de son groupe. */
  monter?: () => void;
  descendre?: () => void;
  /** Dépôt d'une autre carte du backlog sur celle ci, pour changer l'ordre. */
  rangement?: Rangement;
}

/** Ce que la carte doit savoir quand une autre carte du backlog est glissée au dessus d'elle. */
export interface Rangement {
  /** null quand aucune carte de son backlog n'est glissée. */
  verdict: { ok: true } | { ok: false; message: string } | null;
  survol: Position | null;
  survoler: (position: Position) => void;
  quitter: () => void;
  deposer: (position: Position) => void;
}

/** Enveloppe glissable : un ticket terminé ou en cours d'action ne se déplace pas. */
export function Carte(props: Props) {
  const { ticket, occupe, glissee, rangement } = props;
  const deplacable = ticket.colonne !== 'done' && !occupe;
  const verdict = rangement?.verdict ?? null;

  // Moitié haute de la carte : avant elle ; moitié basse : après.
  const position = (e: DragEvent): Position => {
    const cadre = e.currentTarget.getBoundingClientRect();
    return e.clientY < cadre.top + cadre.height / 2 ? 'avant' : 'apres';
  };

  const classes = ['carte-deplacable'];
  if (deplacable) classes.push('actif');
  if (glissee) classes.push('glissee');
  if (verdict?.ok && rangement?.survol) classes.push(`rang-${rangement.survol}`);

  return (
    <div
      className={classes.join(' ')}
      draggable={deplacable}
      onDragStart={(e) => {
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', String(ticket.id));
        props.commencerGlisser();
      }}
      onDragEnd={props.finirGlisser}
      onDragOver={(e) => {
        if (!rangement || !verdict || glissee) return;
        e.preventDefault();
        e.stopPropagation();
        e.dataTransfer.dropEffect = verdict.ok ? 'move' : 'none';
        rangement.survoler(position(e));
      }}
      onDragLeave={(e) => {
        if (!rangement || e.currentTarget.contains(e.relatedTarget as Node | null)) return;
        rangement.quitter();
      }}
      onDrop={(e) => {
        if (!rangement || !verdict || glissee) return;
        e.preventDefault();
        e.stopPropagation();
        if (verdict.ok) rangement.deposer(position(e));
        else rangement.quitter();
      }}
    >
      {verdict && !verdict.ok && rangement?.survol && (
        <p className="depot-message" role="status">
          {verdict.message}
        </p>
      )}
      <ContenuCarte {...props} />
    </div>
  );
}

/** Projet et priorité : la priorité est toujours écrite, la couleur ne la porte jamais seule. */
function Etiquettes({ ticket, projet }: Props) {
  if (!projet && !ticket.priorite) return null;
  return (
    <span className="etiquettes">
      {projet && <span className="etiquette">{projet}</span>}
      {ticket.priorite && <span className={`etiquette priorite priorite-${ticket.priorite}`}>{LIBELLES_PRIORITE[ticket.priorite]}</span>}
    </span>
  );
}

/** Monter et Descendre : l'ordre du backlog au clavier et sur téléphone. */
function Ranger({ ticket, monter, descendre }: Props) {
  if (!monter && !descendre) return null;
  return (
    <div className="ranger">
      {monter && (
        <button type="button" id={`monter-${ticket.id}`} className="bouton bouton-contour" aria-label={`Monter « ${ticket.titre} »`} onClick={monter}>
          Monter
        </button>
      )}
      {descendre && (
        <button type="button" id={`descendre-${ticket.id}`} className="bouton bouton-contour" aria-label={`Descendre « ${ticket.titre} »`} onClick={descendre}>
          Descendre
        </button>
      )}
    </div>
  );
}

function ContenuCarte(props: Props) {
  const { ticket } = props;
  if (ticket.blocage) return <CarteBloquee {...props} />;
  if (ticket.colonne === 'done') return <CarteDone {...props} />;

  return (
    <article className="carte" aria-label={ticket.titre}>
      <Titre {...props} />
      <Etiquettes {...props} />
      <Corps {...props} />
      <Ranger {...props} />
    </article>
  );
}

/** Numéro du ticket, le même que dans son lien. */
function Numero({ id }: { id: number }) {
  return <span className="numero-ticket">#{id}</span>;
}

function Titre({ ticket, ouvrir }: Props) {
  return (
    <h3 className="carte-titre">
      <Numero id={ticket.id} />{' '}
      <button type="button" onClick={() => ouvrir()}>
        {ticket.titre}
      </button>
    </h3>
  );
}

function Corps(props: Props) {
  const { ticket, occupe } = props;
  const actions = actionsDisponibles(ticket);

  switch (ticket.colonne) {
    case 'backlog':
      if (ticket.nature === 'bug') return <BugEnAttente {...props} />;
      return (
        <>
          {ticket.description && <p className="texte">{premierePhrase(ticket.description)}</p>}
          <button type="button" className="bouton bouton-contour" disabled={occupe} onClick={props.lancerConception}>
            Lancer la conception
          </button>
        </>
      );

    case 'conception':
      if (ticket.runEnCours === 'spec' || !ticket.spec) {
        return (
          <>
            <p className="statut en-cours">
              <IconeRotation />
              Claude rédige la spec
            </p>
            <button type="button" className="bouton bouton-attente" disabled aria-describedby={`attente-${ticket.id}`}>
              Lancer le dev
            </button>
            <p className="texte-petit" id={`attente-${ticket.id}`}>
              Disponible quand la spec est prête.
            </p>
          </>
        );
      }
      if (ticket.runEnCours === 'design') {
        return (
          <>
            <p className="statut valide">
              <IconeCoche />
              Spec prête
            </p>
            <p className="statut en-cours">
              <IconeRotation />
              Claude conçoit la maquette
            </p>
            <button type="button" className="bouton bouton-contour" onClick={() => props.ouvrir('spec')}>
              Lire la spec
            </button>
            <button type="button" className="bouton bouton-attente" disabled aria-describedby={`attente-${ticket.id}`}>
              Lancer le dev
            </button>
            <p className="texte-petit" id={`attente-${ticket.id}`}>
              Disponible quand la maquette est prête.
            </p>
          </>
        );
      }
      if (!ticket.urlMaquette) {
        return (
          <>
            <p className="statut valide">
              <IconeCoche />
              Spec prête
            </p>
            <p className="texte">Pas de maquette pour ce ticket. Le design est facultatif.</p>
            <button type="button" className="bouton bouton-contour" onClick={() => props.ouvrir('spec')}>
              Lire la spec
            </button>
            <button type="button" className="bouton bouton-contour" disabled={occupe || !actions.includes('LANCER_DESIGN')} onClick={props.lancerDesign}>
              Lancer le design
            </button>
            <button type="button" className="bouton bouton-ambre" disabled={occupe || !actions.includes('LANCER_DEV')} onClick={props.lancerDev}>
              Lancer le dev
            </button>
          </>
        );
      }
      return (
        <>
          <p className="statut valide">
            <IconeCoche />
            Spec et maquette prêtes
          </p>
          <p className="texte">
            Spec version {ticket.specVersion}, design version {ticket.designVersion}, à relire avant le développement.
          </p>
          <button type="button" className="bouton bouton-contour" onClick={() => props.ouvrir('design')}>
            Voir le design
          </button>
          <button type="button" className="bouton bouton-ambre" disabled={occupe || !actions.includes('LANCER_DEV')} onClick={props.lancerDev}>
            Lancer le dev
          </button>
        </>
      );

    case 'dev':
      if (ticket.runEnCours === 'preprod') {
        return (
          <>
            {ticket.branche && <p className="branche">Branche {ticket.branche}</p>}
            <p className="statut valide">
              <IconeCoche />
              Dev terminé, tests au vert
            </p>
            <p className="statut en-cours">
              <IconeRotation />
              {ticket.livraisonsGroupees ? 'Rejoint la préprod du projet' : 'Déploiement en préprod'}
            </p>
            <p className="texte-petit">{pluriel(ticket.scenarios.length, 'scénario')} prêts pour vos tests.</p>
          </>
        );
      }
      return (
        <>
          {ticket.branche && <p className="branche">Branche {ticket.branche}</p>}
          <Iterations ticket={ticket} />
          <Controles controles={ticket.controles} bug={ticket.nature === 'bug'} />
        </>
      );

    case 'test': {
      const compte = compterResultats(ticket.scenarios);
      const total = ticket.scenarios.length;
      if (ticket.livraisonsGroupees) return <EnTestGroupe {...props} />;
      return (
        <>
          <p className="statut valide">
            <IconeCoche />
            Préprod à jour
          </p>
          <div className="progression">
            <span className="normal">{resumeRecette(compte)}</span>
            <Recette total={total} reussis={compte.reussis} echoues={compte.echoues} />
          </div>
          <button type="button" className="bouton bouton-contour" onClick={() => props.ouvrir('scenarios')}>
            Ouvrir les scénarios
          </button>
          {actions.includes('RENVOYER_EN_DEV') && (
            <button type="button" className="bouton bouton-contour" disabled={occupe} onClick={props.demanderRenvoi}>
              Renvoyer en dev
            </button>
          )}
          <button type="button" className="bouton bouton-ambre" disabled={occupe} onClick={props.demanderDeploiement}>
            Déployer en prod
          </button>
        </>
      );
    }

    case 'deploiement':
      return <Etapes etapes={ticket.etapesDeploiement} />;

    default:
      return null;
  }
}

/** Ticket En test d'un projet qui livre par paquet : sa place dans la préprod du projet. */
function EnTestGroupe(props: Props) {
  const { ticket, occupe } = props;
  const compte = compterResultats(ticket.scenarios);
  const actions = actionsDisponibles(ticket);
  const recetteAncienne = recetteSurAncienneVersion(ticket);
  return (
    <>
      {ticket.etatPreprod === 'hors' ? (
        <p className="statut origine">Hors préprod</p>
      ) : ticket.etatPreprod === 'attente' ? (
        <p className="statut en-cours">
          <IconeRotation />
          Préprod en cours de reconstruction
        </p>
      ) : (
        <p className="statut valide">
          <IconeCoche />
          Dans la préprod{ticket.versionPreprod ? ` (${ticket.versionPreprod})` : ''}
        </p>
      )}
      {recetteAncienne && (
        <p className="statut attention">
          <IconeAlerte />
          <span>Préprod modifiée depuis votre recette</span>
        </p>
      )}
      <div className="progression">
        <span className="normal">{resumeRecette(compte)}</span>
        <Recette total={ticket.scenarios.length} reussis={compte.reussis} echoues={compte.echoues} />
      </div>
      <button type="button" className="bouton bouton-contour" onClick={() => props.ouvrir('scenarios')}>
        Ouvrir les scénarios
      </button>
      {actions.includes('RENVOYER_EN_DEV') && (
        <button type="button" className="bouton bouton-contour" disabled={occupe} onClick={props.demanderRenvoi}>
          Renvoyer en dev
        </button>
      )}
      {actions.includes('RETIRER_PREPROD') && (
        <button type="button" className="bouton bouton-contour" disabled={occupe} onClick={props.retirerPreprod}>
          Retirer de la préprod
        </button>
      )}
      {actions.includes('REMETTRE_PREPROD') && (
        <button type="button" className="bouton bouton-contour" disabled={occupe} onClick={props.remettrePreprod}>
          Remettre en préprod
        </button>
      )}
      <button type="button" className="bouton bouton-ambre" onClick={props.voirLivraison}>
        Voir la livraison
      </button>
    </>
  );
}

/** Bug du backlog : son origine, sa description et la correction directe, sans conception. */
function BugEnAttente(props: Props) {
  const { ticket, occupe } = props;
  const possible = actionsDisponibles(ticket).includes('LANCER_CORRECTION');
  return (
    <>
      {ticket.origine === 'agent' ? (
        <p className="statut en-cours">
          <IconeRotation taille={14} />
          Trouvé par l’agent de test
        </p>
      ) : (
        <p className="statut origine">
          <IconePersonne taille={14} />
          Signalé par vous
        </p>
      )}
      {ticket.description && <p className="texte">{premierePhrase(ticket.description)}</p>}
      {props.trouveSur && <p className="texte-petit">Remonté pendant le test exploratoire de « {props.trouveSur} ».</p>}
      <button
        type="button"
        className="bouton bouton-ambre"
        disabled={occupe || !possible}
        aria-describedby={possible ? undefined : `correction-${ticket.id}`}
        onClick={props.lancerCorrection}
      >
        Lancer la correction
      </button>
      {!possible && (
        <p className="texte-petit" id={`correction-${ticket.id}`}>
          Ajoutez une description pour que Claude puisse reproduire le bug.
        </p>
      )}
    </>
  );
}

function CarteBloquee(props: Props) {
  const { ticket } = props;
  const blocage = ticket.blocage!;
  return (
    <article className="carte bloquee" aria-label={`${ticket.titre}, bloqué`}>
      <Titre {...props} />
      <Etiquettes {...props} />
      <p className="statut bloque">
        <IconeAlerte />
        <span>Bloqué : {blocage.motif.replace(/\.$/, '')}.</span>
      </p>
      {blocage.cause === 'quota' && (
        <p className="texte">
          {blocage.repriseEstimee ? `Reprise estimée vers ${formaterHeure(blocage.repriseEstimee)}.` : 'Heure de reprise inconnue.'} Relancez quand le quota est rétabli.
        </p>
      )}
      {ticket.livraisonsGroupees && ticket.colonne === 'deploiement' ? (
        <button type="button" className="bouton bouton-ambre" onClick={props.voirLivraison}>
          Voir la livraison
        </button>
      ) : (
        <button type="button" className="bouton bouton-ambre" disabled={props.occupe} onClick={props.relancer}>
          Relancer
        </button>
      )}
      <button type="button" className="bouton bouton-contour" onClick={() => props.ouvrir('journal')}>
        Ouvrir le journal
      </button>
      <Ranger {...props} />
    </article>
  );
}

function CarteDone(props: Props) {
  const { ticket, projet, ouvrir } = props;
  return (
    <article className="carte compacte" aria-label={ticket.titre}>
      <h3 className="carte-titre">
        <Numero id={ticket.id} />{' '}
        <button type="button" onClick={() => ouvrir()}>
          {ticket.titre}
        </button>
      </h3>
      <p className="texte">
        {[projet, ticket.deployeLe ? `${ticket.nature === 'bug' ? 'corrigé' : 'en ligne'} le ${formaterJour(ticket.deployeLe)}` : ticket.nature === 'bug' ? 'corrigé' : 'en ligne']
          .filter(Boolean)
          .join(', ')}
        {ticket.versionDeployee ? ` (${ticket.versionDeployee})` : ''}
      </p>
      {ticket.priorite && <Etiquettes {...props} projet={null} />}
    </article>
  );
}

function Iterations({ ticket }: { ticket: Ticket }) {
  const actuelle = ticket.iteration === 0 && ticket.runEnCours === 'dev' ? 1 : ticket.iteration;
  const libelle = `Itération ${actuelle} sur ${ticket.iterationMax}`;
  return (
    <div className="progression">
      <span>{libelle}</span>
      <Segments total={ticket.iterationMax} pleins={actuelle} libelle={libelle} />
    </div>
  );
}

/** Réussis, échoués et à tester, en toutes lettres : la couleur ne porte jamais seule l'information. */
export function resumeRecette({ reussis, echoues, aTester }: CompteRecette): string {
  const morceaux = [
    `${reussis} ${reussis > 1 ? 'réussis' : 'réussi'}`,
    `${echoues} ${echoues > 1 ? 'échoués' : 'échoué'}`,
    `${aTester} à tester`,
  ];
  return `${morceaux.join(', ')}.`;
}

function Recette({ total, reussis, echoues }: { total: number; reussis: number; echoues: number }) {
  return (
    <div role="img" aria-label={`${reussis} réussis, ${echoues} échoués sur ${total}`} className="segments recette">
      {Array.from({ length: total }, (_, i) => (
        <div key={i} className={i < reussis ? 'plein' : i < reussis + echoues ? 'echoue' : undefined} />
      ))}
    </div>
  );
}

function Segments({ total, pleins, libelle, valide = false }: { total: number; pleins: number; libelle: string; valide?: boolean }) {
  return (
    <div role="img" aria-label={libelle} className={`segments${valide ? ' valide' : ''}`}>
      {Array.from({ length: total }, (_, i) => (
        <div key={i} className={i < pleins ? 'plein' : undefined} />
      ))}
    </div>
  );
}

const LIBELLES_CONTROLES: Record<keyof ControlesDev, string> = {
  unitaires: 'Tests unitaires',
  non_regression: 'Non régression',
  exploratoire: 'Test exploratoire',
};

const SUFFIXES: Record<EtatControle, (pluriel: boolean) => string> = {
  vert: (p) => (p ? 'verts' : 'vert'),
  rouge: (p) => (p ? 'en échec' : 'en échec'),
  en_cours: () => 'en cours',
  en_attente: () => 'en attente',
};

function Controles({ controles, bug = false }: { controles: ControlesDev; bug?: boolean }) {
  return (
    <ul className="controles" aria-label="Contrôles">
      {(Object.keys(LIBELLES_CONTROLES) as (keyof ControlesDev)[]).map((cle) => {
        const etat = controles[cle];
        // Pour un bug, les tests unitaires commencent par le test qui reproduit le bug.
        const texte =
          bug && cle === 'unitaires'
            ? `Test qui reproduit le bug ${etat === 'vert' ? 'au vert' : SUFFIXES[etat](false)}`
            : `${LIBELLES_CONTROLES[cle]} ${SUFFIXES[etat](cle === 'unitaires')}`;
        return (
          <li key={cle} className={classeEtat(etat)}>
            <IconeEtat etat={etat} />
            {texte}
          </li>
        );
      })}
    </ul>
  );
}

const LIBELLES_ETAPES: Record<keyof EtapesDeploiement, string> = {
  fusion: 'Fusion de la branche',
  envoi: 'Envoi sur le serveur',
  verification: 'Vérification du site',
};

export function Etapes({ etapes }: { etapes: EtapesDeploiement }) {
  return (
    <ul className="controles" aria-label="Étapes du déploiement">
      {(Object.keys(LIBELLES_ETAPES) as (keyof EtapesDeploiement)[]).map((cle) => (
        <li key={cle} className={classeEtat(etapes[cle])}>
          <IconeEtat etat={etapes[cle]} />
          {LIBELLES_ETAPES[cle]}
          <span className="visuellement-cache"> : {SUFFIXES[etapes[cle]](false)}</span>
        </li>
      ))}
    </ul>
  );
}

const classeEtat = (etat: EtatControle) => (etat === 'en_attente' ? 'attente' : etat === 'rouge' ? 'rouge' : undefined);

function IconeEtat({ etat }: { etat: EtatControle }) {
  if (etat === 'vert') return <IconeCoche />;
  if (etat === 'en_cours') return <IconeRotation />;
  if (etat === 'rouge') return <IconeCroix />;
  return <IconeCercle />;
}

function premierePhrase(texte: string): string {
  const ligne = texte.split('\n')[0] ?? '';
  return ligne.length > 140 ? `${ligne.slice(0, 137)}...` : ligne;
}
