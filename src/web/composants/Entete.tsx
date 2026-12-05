import type { Projet, Quota } from '../api';
import { IconeBug, IconePlus, Logo } from './Icones';

interface Props {
  projets: Projet[];
  filtre: number | null;
  choisirFiltre: (projetId: number | null) => void;
  quota: Quota | null;
  ajouter: () => void;
  signalerBug: () => void;
  ouvrirPreprod: (projetId: number) => void;
}

export function Entete({ projets, filtre, choisirFiltre, quota, ajouter, signalerBug, ouvrirPreprod }: Props) {
  // Projets qui livrent par paquet : le filtré seul, sinon tous.
  const groupes = projets.filter((p) => p.livraisonsGroupees && (filtre === null || p.id === filtre));
  return (
    <header className="entete">
      <div className="marque">
        <Logo />
        <h1>Spec to prod</h1>
      </div>
      <div role="group" aria-label="Filtrer par projet" className="filtres">
        <button type="button" className="filtre" aria-pressed={filtre === null} onClick={() => choisirFiltre(null)}>
          Tous les projets
        </button>
        {projets.map((p) => (
          <button key={p.id} type="button" className="filtre" aria-pressed={filtre === p.id} onClick={() => choisirFiltre(p.id)}>
            {p.nom}
          </button>
        ))}
      </div>
      <div className="entete-droite">
        <JaugeQuota quota={quota} />
        {groupes.map((p) => (
          <button key={p.id} type="button" className="bouton bouton-contour" onClick={() => ouvrirPreprod(p.id)}>
            {groupes.length > 1 || filtre === null ? `Préprod ${p.nom}` : 'Préprod'}
          </button>
        ))}
        <button type="button" className="bouton bouton-encre" onClick={ajouter}>
          <IconePlus />
          Ajouter un ticket
        </button>
        <button type="button" className="bouton bouton-bug" onClick={signalerBug}>
          <IconeBug />
          Signaler un bug
        </button>
      </div>
    </header>
  );
}

function JaugeQuota({ quota }: { quota: Quota | null }) {
  const pourcentage = quota?.pourcentageSemaine ?? 0;
  const libelle = quota === null ? 'Quota Claude de la semaine : inconnu' : quota.epuise ? 'Quota Claude de la semaine : épuisé' : `Quota Claude de la semaine : ${pourcentage} % utilisé`;
  return (
    <div className="jauge">
      <span className="jauge-libelle">{libelle}</span>
      <div role="img" aria-label={`${quota?.epuise ? 100 : pourcentage} pour cent du quota hebdomadaire utilisé`} className={`rail${quota?.epuise ? ' epuise' : ''}`}>
        <div style={{ width: `${quota?.epuise ? 100 : pourcentage}%` }} />
      </div>
    </div>
  );
}
