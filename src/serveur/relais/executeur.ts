import type { Ticket } from '../../domaine/types';
import type { Projet, Run } from '../base/depots';
import type { Livraison } from '../../domaine/livraison';

export interface DemandeRun {
  run: Run;
  ticket: Ticket;
  /** Projet du ticket : il porte le dépôt GitHub et les URL de préprod et de prod. */
  projet: Projet | null;
}

export interface ReponseLancement {
  /** URL de la session Claude Code renvoyée par /fire, quand elle existe. */
  urlSession?: string;
}

/**
 * Lance un run hors du serveur. La fin du run revient toujours par un webhook signé,
 * jamais par la valeur de retour : le relais traite le simulé et le réel de la même façon.
 */
export interface Executeur {
  lancer(demande: DemandeRun): Promise<ReponseLancement>;
}

/** Assemblage de la préprod ou mise en prod d'une livraison (projet à livraisons groupées). */
export interface DemandeLivraison {
  run: Run;
  livraison: Livraison;
  projet: Projet;
  /** Tickets de la livraison tels qu'en base : le mode simulé y lit ses mots clés. */
  tickets: Ticket[];
}

/** Pipeline GitHub Actions d'un projet : un ticket seul, ou une livraison. */
export interface ExecuteurPipeline extends Executeur {
  lancerLivraison(demande: DemandeLivraison): Promise<ReponseLancement>;
  /** Commit actuel de la branche principale : la prod est refusée s'il a bougé depuis l'assemblage. */
  lireBranchePrincipale(projet: Projet): Promise<string>;
}

export interface Executeurs {
  /** Rédaction de spec et boucle de dev : consomme le quota Claude. */
  claude: Executeur;
  /** Pipeline GitHub Actions de préprod et de prod : ne consomme pas de quota. */
  deploiement: ExecuteurPipeline;
}

export class QuotaAtteintErreur extends Error {
  constructor(readonly repriseEstimee: string | null) {
    super('Quota Claude atteint');
  }
}
