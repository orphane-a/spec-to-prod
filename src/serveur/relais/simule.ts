import { ticketsAAssembler } from '../../domaine/livraison';
import { retourRecette } from '../../domaine/recette';
import type { ControlesDev, Evenement, ScenarioSaisie, Ticket } from '../../domaine/types';
import type { EvenementLivraison } from '../../domaine/livraison';
import type { Projet } from '../base/depots';
import { QuotaAtteintErreur, type DemandeLivraison, type DemandeRun, type Executeur, type ExecuteurPipeline, type ReponseLancement } from './executeur';
import { CHEMIN_BUG, SOURCES } from './webhooks';

/**
 * Mode simulé : un faux Claude et un faux pipeline qui répondent après quelques secondes
 * en appelant les vrais webhooks signés du relais. Aucun quota n'est consommé.
 *
 * Mots clés reconnus dans la description d'un ticket, valables une seule fois
 * pour que le bouton Relancer montre la reprise :
 *   #simu:echec-spec          la rédaction de spec échoue
 *   #simu:echec-design        la conception de la maquette échoue
 *   #simu:iterations          la boucle de dev atteint le maximum d'itérations
 *   #simu:quota               le lancement est refusé pour quota atteint
 *   #simu:echec-preprod       le déploiement en préprod échoue
 *   #simu:echec-deploiement   le déploiement en prod échoue à l'envoi sur le serveur
 *   #simu:bug-trouve          pendant le dev, l'agent de test signale un bug hors du ticket
 *   #simu:conflit             livraisons groupées : la branche est écartée de l'assemblage pour conflit
 *   #simu:branche-bouge       livraisons groupées : la branche principale bouge juste avant la mise en prod
 *
 * Livraisons groupées : le faux pipeline assemble les tickets demandés, publie une version
 * qui devient la branche principale simulée une fois livrée en prod.
 *
 * Reprise après un renvoi en dev : le faux Claude ajoute un scénario de vérification
 * par point échoué de la recette, comme le demande le prompt de la tâche dev.
 */

export type Envoyer = (chemin: string, corps: object) => Promise<void>;

export interface OptionsSimulation {
  delaiMs: number;
  envoyer: Envoyer;
  journaliser?: (message: string) => void;
}

type Etape = { apres: number; corps: Evenement | EvenementLivraison; quota?: number };

type MotCle = 'echec-spec' | 'echec-design' | 'iterations' | 'quota' | 'echec-preprod' | 'echec-deploiement' | 'bug-trouve' | 'conflit' | 'branche-bouge';

/** Commit simulé : sept chiffres, lisibles comme un hash court. */
const commitSimule = (n: number) => `5${String(n).padStart(6, '0')}`;

export class Simulation {
  private readonly minuteries = new Set<NodeJS.Timeout>();
  private readonly dejaJoues = new Set<string>();
  private pourcentageQuota = 12;
  /** Branche principale simulée de chaque projet : le dernier commit livré en prod. */
  private readonly principales = new Map<number, string>();
  private reconstructions = 1;

  constructor(private readonly options: OptionsSimulation) {}

  readonly claude: Executeur = {
    lancer: async ({ run, ticket }: DemandeRun): Promise<ReponseLancement> => {
      if (this.consommer(ticket, 'quota')) {
        throw new QuotaAtteintErreur(new Date(Date.now() + 2 * 3600_000).toISOString());
      }
      const etapes = run.type === 'spec' ? this.etapesSpec(ticket) : run.type === 'design' ? this.etapesDesign(ticket) : this.etapesDev(ticket);
      this.programmer(SOURCES.claude.chemin, run.id, etapes);
      if (run.type === 'dev' && this.consommer(ticket, 'bug-trouve')) this.signalerBug(run.id, ticket);
      return { urlSession: `simulation:${run.id.slice(0, 8)}` };
    },
  };

  readonly deploiement: ExecuteurPipeline = {
    lancer: async ({ run, ticket }: DemandeRun): Promise<ReponseLancement> => {
      const etapes = run.type === 'preprod' ? this.etapesPreprod(ticket) : this.etapesDeploiement(ticket);
      this.programmer(SOURCES.pipeline.chemin, run.id, etapes);
      return {};
    },
    lancerLivraison: async (demande: DemandeLivraison): Promise<ReponseLancement> => {
      const etapes = demande.run.type === 'preprod' ? this.etapesAssemblage(demande) : this.etapesLivraison(demande);
      this.programmer(SOURCES.pipeline.chemin, demande.run.id, etapes);
      return { urlSession: `simulation:${demande.run.id.slice(0, 8)}` };
    },
    lireBranchePrincipale: async (projet: Projet): Promise<string> => this.principale(projet.id),
  };

  private principale(projetId: number): string {
    return this.principales.get(projetId) ?? commitSimule(0);
  }

  /** Assemble la branche principale simulée et les branches demandées, dans l'ordre ; écarte celles marquées #simu:conflit. */
  private etapesAssemblage({ livraison, tickets }: DemandeLivraison): Etape[] {
    const d = this.options.delaiMs;
    if (tickets.some((t) => this.consommer(t, 'echec-preprod'))) {
      return [{ apres: d, corps: { type: 'ECHEC', motif: 'Les tests échouent sur la version assemblée (simulation).' } }];
    }
    const parId = new Map(tickets.map((t) => [t.id, t]));
    const ecartes = ticketsAAssembler(livraison)
      .filter((t) => {
        const ticket = parId.get(t.ticketId);
        return ticket !== undefined && this.consommer(ticket, 'conflit');
      })
      .map((t) => ({ ticket: t.ticketId, motif: 'Conflit avec la branche principale ou un ticket assemblé avant lui (simulation).', fichiers: ['src/app.ts'] }));
    const inclus = ticketsAAssembler(livraison).map((t) => t.ticketId).filter((id) => !ecartes.some((e) => e.ticket === id));
    return [
      {
        apres: d,
        corps: {
          type: 'PREPROD_ASSEMBLEE',
          urlPreprod: `https://preprod.exemple.test/projet-${livraison.projetId}`,
          // Une reconstruction donne une nouvelle version : la base change.
          version: livraison.numero === null ? commitSimule(livraison.id) : commitSimule(livraison.id * 1000 + this.reconstructions++),
          base: this.principale(livraison.projetId),
          inclus,
          ecartes,
        },
      },
    ];
  }

  /** Avance rapide de la branche principale simulée sur le commit testé, comme le vrai pipeline. */
  private etapesLivraison({ livraison, tickets }: DemandeLivraison): Etape[] {
    const d = this.options.delaiMs;
    if (tickets.some((t) => this.consommer(t, 'branche-bouge'))) {
      // Un commit arrive sur la branche principale hors du kanban : le pipeline refuse l'avance rapide.
      this.principales.set(livraison.projetId, commitSimule(900000 + livraison.id));
    }
    const principale = this.principale(livraison.projetId);
    if (principale !== livraison.version && principale !== livraison.base) {
      return [{ apres: d, corps: { type: 'ECHEC', motif: 'La branche principale a bougé depuis l’assemblage (simulation).' } }];
    }
    const etapes: Etape[] = [{ apres: d, corps: { type: 'ETAPE_DEPLOIEMENT', etapes: { fusion: 'vert', envoi: 'en_cours', verification: 'en_attente' } } }];
    if (tickets.some((t) => this.consommer(t, 'echec-deploiement'))) {
      this.principales.set(livraison.projetId, livraison.version!);
      return [...etapes, { apres: d, corps: { type: 'ECHEC', motif: 'Le serveur de production ne répond pas (simulation).' } }];
    }
    this.principales.set(livraison.projetId, livraison.version!);
    return [
      ...etapes,
      { apres: d, corps: { type: 'ETAPE_DEPLOIEMENT', etapes: { fusion: 'vert', envoi: 'vert', verification: 'en_cours' } } },
      { apres: d, corps: { type: 'DEPLOIEMENT_TERMINE', version: livraison.version! } },
    ];
  }

  /** Annule les réponses en attente, à l'arrêt du serveur ou en fin de test. */
  arreter(): void {
    for (const m of this.minuteries) clearTimeout(m);
    this.minuteries.clear();
  }

  private consommer(ticket: Ticket, mot: MotCle): boolean {
    const cle = `${ticket.id}:${mot}`;
    if (!ticket.description.includes(`#simu:${mot}`) || this.dejaJoues.has(cle)) return false;
    this.dejaJoues.add(cle);
    return true;
  }

  private programmer(chemin: string, runId: string, etapes: Etape[]): void {
    let cumul = 0;
    for (const etape of etapes) {
      cumul += etape.apres;
      const minuterie = setTimeout(() => {
        this.minuteries.delete(minuterie);
        const corps = { runId, evenement: etape.corps, ...(etape.quota !== undefined ? { quota: { pourcentageSemaine: etape.quota } } : {}) };
        this.options.envoyer(chemin, corps).catch((e: unknown) => {
          this.options.journaliser?.(`Simulation : envoi refusé (${e instanceof Error ? e.message : String(e)})`);
        });
      }, cumul);
      this.minuteries.add(minuterie);
    }
  }

  /** L'agent de test croise une anomalie hors du ticket et la signale, pendant la première itération. */
  private signalerBug(runId: string, ticket: Ticket): void {
    const minuterie = setTimeout(() => {
      this.minuteries.delete(minuterie);
      const bug = {
        titre: 'Message d’erreur absent sur la page d’accueil',
        description: `Trouvé pendant le test exploratoire de « ${ticket.titre} ». Ouvrir la page d’accueil hors connexion : la page reste blanche au lieu d’afficher un message (simulation).`,
      };
      this.options.envoyer(CHEMIN_BUG, { runId, bug }).catch((e: unknown) => {
        this.options.journaliser?.(`Simulation : signalement de bug refusé (${e instanceof Error ? e.message : String(e)})`);
      });
    }, Math.max(1, Math.floor(this.options.delaiMs / 2)));
    this.minuteries.add(minuterie);
  }

  private quotaSuivant(consommation: number): number {
    this.pourcentageQuota = Math.min(99, this.pourcentageQuota + consommation);
    return this.pourcentageQuota;
  }

  private etapesSpec(ticket: Ticket): Etape[] {
    const d = this.options.delaiMs;
    if (this.consommer(ticket, 'echec-spec')) {
      return [{ apres: d, corps: { type: 'ECHEC', motif: 'La rédaction de la spec a échoué (simulation).' } }];
    }
    return [{ apres: d, corps: { type: 'SPEC_PRETE', spec: specSimulee(ticket) }, quota: this.quotaSuivant(2) }];
  }

  private etapesDesign(ticket: Ticket): Etape[] {
    const d = this.options.delaiMs;
    if (this.consommer(ticket, 'echec-design')) {
      return [{ apres: d, corps: { type: 'ECHEC', motif: 'La conception de la maquette a échoué (simulation).' } }];
    }
    const branche = (ticket.branche ?? `claude/${ticket.id}`).replace('claude/', '');
    return [
      {
        apres: d,
        corps: { type: 'DESIGN_PRET', resume: designSimule(ticket), urlMaquette: `https://maquette.exemple.test/${branche}/ticket-${ticket.id}.html` },
        quota: this.quotaSuivant(2),
      },
    ];
  }

  private etapesDev(ticket: Ticket): Etape[] {
    const d = this.options.delaiMs;
    if (this.consommer(ticket, 'iterations')) {
      const enEchec: ControlesDev = { unitaires: 'vert', non_regression: 'rouge', exploratoire: 'rouge' };
      return Array.from({ length: ticket.iterationMax }, (_, i) => ({
        apres: d,
        corps: { type: 'ITERATION_TERMINEE', iteration: i + 1, controles: enEchec },
        quota: this.quotaSuivant(1),
      }));
    }
    const iterations: ControlesDev[] = [
      { unitaires: 'vert', non_regression: 'rouge', exploratoire: 'en_attente' },
      { unitaires: 'vert', non_regression: 'vert', exploratoire: 'rouge' },
      { unitaires: 'vert', non_regression: 'vert', exploratoire: 'vert' },
    ];
    return [
      ...iterations.map((controles, i) => ({
        apres: d,
        corps: { type: 'ITERATION_TERMINEE', iteration: i + 1, controles } satisfies Evenement,
        quota: this.quotaSuivant(1),
      })),
      {
        apres: d,
        corps: {
          type: 'DEV_TERMINE',
          controles: iterations.at(-1)!,
          scenarios: scenariosSimules(ticket),
        },
      },
    ];
  }

  private etapesPreprod(ticket: Ticket): Etape[] {
    const d = this.options.delaiMs;
    if (this.consommer(ticket, 'echec-preprod')) {
      return [{ apres: d, corps: { type: 'ECHEC', motif: 'La préprod ne répond pas après le déploiement (simulation).' } }];
    }
    const branche = (ticket.branche ?? `claude/${ticket.id}`).replace('claude/', '');
    return [{ apres: d, corps: { type: 'PREPROD_DEPLOYEE', urlPreprod: `https://preprod.exemple.test/${branche}`, version: `simu${ticket.id}` } }];
  }

  private etapesDeploiement(ticket: Ticket): Etape[] {
    const d = this.options.delaiMs;
    const etapes: Etape[] = [
      { apres: d, corps: { type: 'ETAPE_DEPLOIEMENT', etapes: { fusion: 'vert', envoi: 'en_cours', verification: 'en_attente' } } },
    ];
    if (this.consommer(ticket, 'echec-deploiement')) {
      return [...etapes, { apres: d, corps: { type: 'ECHEC', motif: 'Le serveur de production ne répond pas (simulation).' } }];
    }
    return [
      ...etapes,
      { apres: d, corps: { type: 'ETAPE_DEPLOIEMENT', etapes: { fusion: 'vert', envoi: 'vert', verification: 'en_cours' } } },
      { apres: d, corps: { type: 'DEPLOIEMENT_TERMINE', version: `v1.0.${ticket.id}` } },
    ];
  }
}

function specSimulee(ticket: Ticket): string {
  return [
    `# ${ticket.titre}`,
    '',
    '_Spec rédigée par le faux Claude du mode simulé._',
    '',
    '## Contexte',
    '',
    ticket.description.replace(/#simu:[a-z-]+/g, '').trim() || 'Aucune description fournie.',
    '',
    '## Exigences indispensables',
    '',
    '1. Le parcours principal fonctionne de bout en bout.',
    '2. Les erreurs de saisie affichent un message clair en français.',
    '3. L’interface reste utilisable sur téléphone.',
    '',
    '## Critères d’acceptation',
    '',
    '- Étant donné une saisie valide, quand je valide, alors le résultat s’affiche.',
    '- Étant donné une saisie vide, quand je valide, alors un message explique quoi corriger.',
  ].join('\n');
}

function designSimule(ticket: Ticket): string {
  return [
    `# Design : ${ticket.titre}`,
    '',
    '_Maquette conçue par le faux Claude du mode simulé._',
    '',
    '## Écrans',
    '',
    '1. Écran principal avec le formulaire et le résultat.',
    '2. État d’erreur avec un message sous le champ concerné.',
    '',
    '## Textes',
    '',
    '- Bouton principal : Valider',
    '- Message d’erreur : Ce champ est obligatoire.',
  ].join('\n');
}

function scenariosSimules(ticket: Ticket): ScenarioSaisie[] {
  const retour = retourRecette(ticket);
  const verifications = (retour?.echecs ?? []).map((e) => ({
    objectif: `Vérifier : ${e.objectif}`,
    etapes: e.etapes,
    resultatAttendu: e.resultatAttendu,
  }));
  return [...verifications, ...scenariosDeBase(ticket)];
}

function scenariosDeBase(ticket: Ticket): ScenarioSaisie[] {
  if (ticket.nature === 'bug') {
    return [
      { objectif: 'Rejouer le bug', etapes: `Ouvrir la préprod et refaire le parcours décrit dans « ${ticket.titre} ».`, resultatAttendu: 'Le bug ne se produit plus.' },
      { objectif: 'Vérifier le cas voisin', etapes: 'Refaire le parcours avec une donnée proche, par exemple un autre jour ou un autre compte.', resultatAttendu: 'Tout fonctionne comme avant la correction.' },
    ];
  }
  return [
    { objectif: 'Cas nominal', etapes: `Ouvrir la préprod et utiliser « ${ticket.titre} » avec des données valides.`, resultatAttendu: 'Le résultat attendu s’affiche sans erreur.' },
    { objectif: 'Cas d’erreur', etapes: 'Valider le formulaire avec un champ obligatoire vide.', resultatAttendu: 'Un message clair indique le champ à corriger.' },
    { objectif: 'Affichage sur téléphone', etapes: 'Refaire le cas nominal sur un téléphone.', resultatAttendu: 'Tout reste lisible et utilisable.' },
  ];
}
