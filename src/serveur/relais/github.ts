import { ticketsAAssembler } from '../../domaine/livraison';
import type { Projet } from '../base/depots';
import type { DemandeLivraison, DemandeRun, ExecuteurPipeline, ReponseLancement } from './executeur';
import { SOURCES } from './webhooks';

/**
 * Préprod et prod : Spec to prod lance le pipeline GitHub Actions du projet
 * (.github/workflows/spec-to-prod.yml, déclencheur workflow_dispatch).
 * Le pipeline déploie avec ses propres secrets, puis signale sa fin au webhook signé.
 * Le serveur ne garde qu'un jeton GitHub à droits fins : lancement des pipelines et lecture du dépôt.
 */

export const FICHIER_PIPELINE = 'spec-to-prod.yml';
export const VERSION_API_GITHUB = '2022-11-28';

export interface OptionsExecuteurPipeline {
  jeton: string;
  /** Adresse publique du relais, joignable depuis GitHub Actions. */
  urlRelais: string;
  fetch?: typeof fetch;
  delaiMs?: number;
}

/** Entrées du workflow_dispatch d'un ticket seul (projet non basculé) : uniquement des chaînes, comme l'exige GitHub. */
export function entreesPipeline({ run, ticket }: DemandeRun, urlRelais: string): Record<string, string> {
  return {
    environnement: run.type === 'preprod' ? 'preprod' : 'prod',
    branche: ticket.branche!,
    ticket: String(ticket.id),
    run_id: run.id,
    webhook: new URL(SOURCES.pipeline.chemin, urlRelais).toString(),
  };
}

/**
 * Entrées d'une livraison groupée. En préprod : tous les tickets demandés, dans l'ordre d'assemblage
 * (seulement les tickets livrés quand une livraison refusée est reconstruite).
 * En prod : les tickets inclus, le numéro de livraison, le commit testé (version) et la base de l'assemblage.
 */
export function entreesLivraison({ run, livraison }: DemandeLivraison, urlRelais: string): Record<string, string> {
  const prod = run.type === 'deploiement';
  const tickets = (prod ? livraison.tickets.filter((t) => t.inclus) : ticketsAAssembler(livraison)).map((t) => ({ id: t.ticketId, branche: t.branche }));
  return {
    environnement: prod ? 'prod' : 'preprod',
    tickets: JSON.stringify(tickets),
    livraison: String(prod ? livraison.numero : livraison.id),
    version: prod ? (livraison.version ?? '') : '',
    base: prod ? (livraison.base ?? '') : '',
    run_id: run.id,
    webhook: new URL(SOURCES.pipeline.chemin, urlRelais).toString(),
  };
}

export function creerExecuteurPipeline(options: OptionsExecuteurPipeline): ExecuteurPipeline {
  const envoyer = options.fetch ?? fetch;
  const delaiMs = options.delaiMs ?? 30_000;
  const entetes = {
    Authorization: `Bearer ${options.jeton}`,
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': VERSION_API_GITHUB,
    'User-Agent': 'spec-to-prod',
  };

  async function lancerPipeline(projet: Projet & { depot: string }, inputs: Record<string, string>): Promise<ReponseLancement> {
    const url = `https://api.github.com/repos/${projet.depot}/actions/workflows/${FICHIER_PIPELINE}/dispatches`;
    let reponse: Response;
    try {
      reponse = await envoyer(url, {
        method: 'POST',
        headers: { ...entetes, 'Content-Type': 'application/json' },
        body: JSON.stringify({ ref: projet.branchePrincipale, inputs }),
        signal: AbortSignal.timeout(delaiMs),
      });
    } catch (erreur) {
      // Pas de nouvel essai automatique : un doublon lancerait deux déploiements.
      throw new Error('GitHub est injoignable. Vérifiez l’onglet Actions du dépôt avant de relancer.', { cause: erreur });
    }
    if (!reponse.ok) throw new Error(await messageErreur(reponse, projet));
    return { urlSession: `https://github.com/${projet.depot}/actions/workflows/${FICHIER_PIPELINE}` };
  }

  return {
    async lancer(demande: DemandeRun): Promise<ReponseLancement> {
      const { run, ticket, projet } = demande;
      if (run.type !== 'preprod' && run.type !== 'deploiement') throw new Error('seuls la préprod et la prod passent par le pipeline du projet.');
      verifierProjet(projet);
      if (!ticket.branche) throw new Error('ce ticket n’a pas de branche à déployer.');
      return lancerPipeline(projet, entreesPipeline(demande, options.urlRelais));
    },

    async lancerLivraison(demande: DemandeLivraison): Promise<ReponseLancement> {
      verifierProjet(demande.projet);
      if (demande.run.type === 'deploiement' && (!demande.livraison.version || !demande.livraison.numero)) {
        throw new Error('cette livraison n’a pas de version testée en préprod.');
      }
      return lancerPipeline(demande.projet, entreesLivraison(demande, options.urlRelais));
    },

    async lireBranchePrincipale(projet: Projet): Promise<string> {
      verifierProjet(projet);
      const url = `https://api.github.com/repos/${projet.depot}/commits/${encodeURIComponent(projet.branchePrincipale)}`;
      let reponse: Response;
      try {
        reponse = await envoyer(url, { headers: { ...entetes, Accept: 'application/vnd.github.sha' }, signal: AbortSignal.timeout(delaiMs) });
      } catch (erreur) {
        throw new Error('GitHub est injoignable : impossible de vérifier la branche principale.', { cause: erreur });
      }
      if (!reponse.ok) throw new Error(await messageErreur(reponse, projet));
      const sha = (await reponse.text()).trim();
      if (!/^[0-9a-f]{7,40}$/i.test(sha)) throw new Error('GitHub n’a pas renvoyé de commit pour la branche principale.');
      return sha;
    },
  };
}

function verifierProjet(projet: Projet | null): asserts projet is Projet & { depot: string } {
  if (!projet) throw new Error('ce ticket n’est rattaché à aucun projet, donc à aucun pipeline.');
  if (!projet.depot) throw new Error(`le projet ${projet.nom} n’a pas de dépôt GitHub.`);
}

async function messageErreur(reponse: Response, projet: Projet & { depot: string }): Promise<string> {
  const corps = (await reponse.json().catch(() => null)) as { message?: unknown } | null;
  const detail = typeof corps?.message === 'string' ? ` Détail : ${corps.message.slice(0, 300)}` : '';
  const messages: Record<number, string> = {
    401: 'le jeton GitHub est refusé. Générez un nouveau jeton et mettez à jour le fichier .env du serveur.',
    403: `le jeton GitHub n’a pas le droit de lancer les pipelines de ${projet.depot} (droit Actions en écriture).`,
    404: `pipeline introuvable : ${FICHIER_PIPELINE} doit être présent sur la branche ${projet.branchePrincipale} de ${projet.depot}.`,
    422: `GitHub refuse le lancement : le pipeline ${FICHIER_PIPELINE} doit accepter workflow_dispatch avec les bonnes entrées.`,
  };
  return (messages[reponse.status] ?? `GitHub a répondu ${reponse.status}.`) + detail;
}
