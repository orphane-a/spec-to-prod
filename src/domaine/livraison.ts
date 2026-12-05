import { z } from 'zod';
import { compterResultats } from './recette';
import { etapesDeploiementSchema, type EtapesDeploiement, type Nature, type Ticket } from './types';

/**
 * Livraisons groupées (tâche C) : la préprod d'un projet assemble la branche principale
 * et les branches de tous ses tickets prêts ; une livraison envoie en prod exactement la version testée.
 * Fonctions pures, testées comme la machine à états. Les tickets, eux, passent toujours par la machine à états.
 */

export const STATUTS_LIVRAISON = ['assemblage', 'preprod', 'echec_assemblage', 'remplacee', 'prod', 'livree', 'echec_prod'] as const;
export type StatutLivraison = (typeof STATUTS_LIVRAISON)[number];

export const LIBELLES_STATUT_LIVRAISON: Record<StatutLivraison, string> = {
  assemblage: 'Préprod en cours de reconstruction',
  preprod: 'En ligne en préprod',
  echec_assemblage: 'Reconstruction de la préprod en échec',
  remplacee: 'Remplacée par une version plus récente',
  prod: 'Mise en prod en cours',
  livree: 'En ligne en prod',
  echec_prod: 'Mise en prod en échec',
};

export interface TicketDeLivraison {
  ticketId: number;
  ordre: number;
  titre: string;
  nature: Nature;
  /** Branche figée au moment de l'assemblage. */
  branche: string;
  /** null tant que l'assemblage n'a pas répondu. */
  inclus: boolean | null;
  motif: string | null;
}

export interface Livraison {
  id: number;
  projetId: number;
  /** Numéro par projet, attribué au clic sur Livrer en prod. */
  numero: number | null;
  statut: StatutLivraison;
  /** Commit assemblé, publié en préprod puis livré tel quel. */
  version: string | null;
  /** Commit de la branche principale au moment de l'assemblage. */
  base: string | null;
  urlPreprod: string | null;
  notes: string | null;
  motifEchec: string | null;
  etapes: EtapesDeploiement | null;
  creeLe: string;
  misAJourLe: string;
  livreeLe: string | null;
  tickets: TicketDeLivraison[];
}

export interface Ecarte {
  ticket: number;
  motif: string;
  fichiers?: string[];
}

export type EvenementLivraison =
  | { type: 'PREPROD_ASSEMBLEE'; urlPreprod: string; version: string; base: string; inclus: number[]; ecartes: Ecarte[] }
  | { type: 'REMPLACER' }
  | { type: 'LIVRER'; numero: number; notes: string }
  | { type: 'ETAPE_DEPLOIEMENT'; etapes: EtapesDeploiement }
  | { type: 'DEPLOIEMENT_TERMINE'; version: string }
  | { type: 'ECHEC'; motif: string }
  | { type: 'RELANCER' }
  /** Relance d'une livraison refusée parce que la branche principale a bougé : la préprod est reconstruite d'abord. */
  | { type: 'REASSEMBLER' };

export type ResultatLivraison = { ok: true; livraison: Livraison } | { ok: false; message: string };

const ACCEPTE: Record<EvenementLivraison['type'], readonly StatutLivraison[]> = {
  PREPROD_ASSEMBLEE: ['assemblage'],
  REMPLACER: ['preprod'],
  LIVRER: ['preprod'],
  ETAPE_DEPLOIEMENT: ['prod'],
  DEPLOIEMENT_TERMINE: ['prod'],
  ECHEC: ['assemblage', 'prod'],
  RELANCER: ['echec_prod'],
  REASSEMBLER: ['echec_prod'],
};

/** Début du motif d'une livraison dont la préprod vient d'être reconstruite et attend un nouveau clic. */
export const MOTIF_PREPROD_RECONSTRUITE = 'Préprod reconstruite sur la nouvelle branche principale.';

/** Le pipeline a refusé la mise en prod parce que la branche principale a bougé depuis l'assemblage. */
export function brancheABouge(motif: string | null): boolean {
  return /a bougé depuis l.assemblage/i.test(motif ?? '');
}

/**
 * Tickets envoyés au pipeline d'assemblage. Une livraison numérotée (reconstruite après un refus de mise en prod)
 * ne réassemble que les tickets qu'elle livre ; sinon, tous les tickets demandés.
 */
export function ticketsAAssembler(livraison: Livraison): TicketDeLivraison[] {
  return livraison.numero === null ? livraison.tickets : livraison.tickets.filter((t) => t.inclus);
}

/** Deux versions désignent le même commit : une version courte (7 caractères) reconnaît le commit complet. */
export function memeVersion(a: string | null, b: string | null): boolean {
  const x = (a ?? '').trim().toLowerCase();
  const y = (b ?? '').trim().toLowerCase();
  if (!x || !y) return false;
  if (x.length < 7 || y.length < 7) return x === y;
  return x.startsWith(y) || y.startsWith(x);
}

const echec = (message: string): ResultatLivraison => ({ ok: false, message });

/** Statuts d'une livraison. La date est injectée : la fonction reste pure. */
export function transitionLivraison(livraison: Livraison, evenement: EvenementLivraison, maintenant: string): ResultatLivraison {
  if (!ACCEPTE[evenement.type].includes(livraison.statut)) {
    return echec(`Événement ${evenement.type} impossible : livraison ${LIBELLES_STATUT_LIVRAISON[livraison.statut].toLowerCase()}.`);
  }
  const l: Livraison = { ...livraison, misAJourLe: maintenant };

  switch (evenement.type) {
    case 'PREPROD_ASSEMBLEE': {
      if (!/^https?:\/\/\S+$/i.test(evenement.urlPreprod.trim())) return echec('La préprod doit être un lien web.');
      if (!evenement.version.trim() || !evenement.base.trim()) return echec('La version assemblée et la base sont obligatoires.');
      const attendus = new Set(ticketsAAssembler(livraison).map((t) => t.ticketId));
      const ecartes = new Map(evenement.ecartes.map((e) => [e.ticket, e]));
      const recus = [...evenement.inclus, ...ecartes.keys()];
      if (recus.length !== attendus.size || new Set(recus).size !== recus.length || recus.some((id) => !attendus.has(id))) {
        return echec('Le pipeline doit rendre compte de chaque ticket demandé, une seule fois : inclus ou écarté.');
      }
      if (livraison.numero !== null) return preprodReconstruite(l, evenement, ecartes);
      return {
        ok: true,
        livraison: {
          ...l,
          statut: 'preprod',
          version: evenement.version.trim(),
          base: evenement.base.trim(),
          urlPreprod: evenement.urlPreprod.trim(),
          tickets: livraison.tickets.map((t) => {
            const e = ecartes.get(t.ticketId);
            return e ? { ...t, inclus: false, motif: motifEcart(e) } : { ...t, inclus: true, motif: null };
          }),
        },
      };
    }
    case 'REMPLACER':
      return { ok: true, livraison: { ...l, statut: 'remplacee' } };
    case 'LIVRER':
      if (!livraison.tickets.some((t) => t.inclus)) return echec('Aucun ticket à livrer.');
      return { ok: true, livraison: { ...l, statut: 'prod', numero: evenement.numero, notes: evenement.notes, motifEchec: null, etapes: null } };
    case 'ETAPE_DEPLOIEMENT':
      return { ok: true, livraison: { ...l, etapes: evenement.etapes } };
    case 'DEPLOIEMENT_TERMINE':
      // La prod doit afficher exactement le commit testé en préprod.
      if (!memeVersion(evenement.version, livraison.version)) {
        return echec(`La prod affiche la version ${evenement.version.trim() || 'vide'}, alors que la préprod testée est en version ${livraison.version}.`);
      }
      return { ok: true, livraison: { ...l, statut: 'livree', livreeLe: maintenant, etapes: { fusion: 'vert', envoi: 'vert', verification: 'vert' } } };
    case 'ECHEC':
      return {
        ok: true,
        livraison: {
          ...l,
          // Une livraison numérotée qui se reconstruit reste une mise en prod en échec : ses tickets sont déjà en Déploiement.
          statut: livraison.statut === 'assemblage' && livraison.numero === null ? 'echec_assemblage' : 'echec_prod',
          motifEchec:
            livraison.statut === 'assemblage' && livraison.numero !== null
              ? `La préprod n’a pas pu être reconstruite : ${evenement.motif.trim() || 'étape en échec.'}`
              : evenement.motif.trim() || 'Étape en échec.',
        },
      };
    case 'RELANCER':
      return { ok: true, livraison: { ...l, statut: 'prod', motifEchec: null, etapes: null } };
    case 'REASSEMBLER':
      return { ok: true, livraison: { ...l, statut: 'assemblage', motifEchec: null, etapes: null } };
  }
}

/**
 * Compte rendu de la reconstruction d'une livraison numérotée. Elle ne part jamais seule en prod :
 * elle repasse en échec de mise en prod, et le prochain Relancer, le clic d'Anne, livre la nouvelle version.
 * Si un ticket livré est écarté, l'ancienne version et l'ancienne base restent : un Relancer reconstruira encore.
 */
function preprodReconstruite(l: Livraison, e: Extract<EvenementLivraison, { type: 'PREPROD_ASSEMBLEE' }>, ecartes: Map<number, Ecarte>): ResultatLivraison {
  if (ecartes.size > 0) {
    const detail = [...ecartes.values()].map((x) => `#${x.ticket} : ${motifEcart(x)}`).join(' ');
    return {
      ok: true,
      livraison: {
        ...l,
        statut: 'echec_prod',
        motifEchec: `La préprod reconstruite écarte un ticket livré. ${detail} Corrigez sa branche, puis relancez la livraison.`,
      },
    };
  }
  const version = e.version.trim();
  return {
    ok: true,
    livraison: {
      ...l,
      statut: 'echec_prod',
      version,
      base: e.base.trim(),
      urlPreprod: e.urlPreprod.trim(),
      motifEchec: `${MOTIF_PREPROD_RECONSTRUITE} Nouvelle version ${version.slice(0, 7)} : vérifiez la préprod, puis relancez la livraison pour l’envoyer en prod.`,
    },
  };
}

export function motifEcart(e: Ecarte): string {
  const motif = e.motif.trim() || 'Conflit avec la branche principale ou un autre ticket.';
  const fichiers = (e.fichiers ?? []).filter((f) => f.trim()).slice(0, 20);
  return fichiers.length ? `${motif.replace(/\.$/, '')}. Fichiers en cause : ${fichiers.join(', ')}.` : motif;
}

/** Tickets d'un projet dans la préprod (en attente ou inclus), dans leur ordre d'arrivée : l'ordre d'assemblage. */
export function membresPreprod<T extends Pick<Ticket, 'id' | 'projetId' | 'etatPreprod' | 'preprodDepuis' | 'colonne'>>(tickets: readonly T[], projetId: number): T[] {
  return tickets
    .filter((t) => t.projetId === projetId && (t.colonne === 'dev' || t.colonne === 'test') && (t.etatPreprod === 'attente' || t.etatPreprod === 'incluse'))
    .sort((a, b) => (a.preprodDepuis ?? '').localeCompare(b.preprodDepuis ?? '') || a.id - b.id);
}

/** Identifiants des membres, pour comparer avant et après une action. */
export const signatureMembres = (membres: readonly { id: number }[]) => membres.map((m) => m.id).join(',');

export interface ContexteLivraison {
  membres: readonly Ticket[];
  /** Dernière livraison en ligne en préprod, ou null. */
  enLigne: Livraison | null;
  assemblageEnCours: boolean;
  assemblageDemande: boolean;
  prodEnCours: boolean;
}

/** Raisons qui empêchent de livrer, en français. Liste vide : la livraison est possible. */
export function raisonsDeRefus({ membres, enLigne, assemblageEnCours, assemblageDemande, prodEnCours }: ContexteLivraison): string[] {
  const raisons: string[] = [];
  if (prodEnCours) raisons.push('Une livraison de ce projet est déjà en cours de mise en prod.');
  if (membres.length === 0) raisons.push('Aucun ticket dans la préprod.');
  if (assemblageEnCours || assemblageDemande) raisons.push('La préprod est en cours de reconstruction : attendez la nouvelle version.');
  else if (membres.length > 0) {
    const inclusEnLigne = new Set(enLigne?.tickets.filter((t) => t.inclus).map((t) => t.ticketId) ?? []);
    const aJour = enLigne && membres.every((m) => m.etatPreprod === 'incluse' && inclusEnLigne.has(m.id)) && inclusEnLigne.size === membres.length;
    if (!aJour) raisons.push('La préprod en ligne ne correspond plus à la liste des tickets : attendez sa reconstruction.');
  }
  for (const m of membres) {
    if (m.blocage) raisons.push(`Le ticket #${m.id} est bloqué.`);
    const { echoues } = compterResultats(m.scenarios);
    if (echoues > 0) raisons.push(`Le ticket #${m.id} a ${echoues > 1 ? `${echoues} scénarios échoués` : 'un scénario échoué'} : renvoyez le en dev ou retirez le de la préprod.`);
  }
  return raisons;
}

/** Recette faite sur une autre version que celle en ligne : les résultats sont gardés, mais à revoir. */
export function recetteSurAncienneVersion(ticket: Pick<Ticket, 'versionRecette' | 'versionPreprod' | 'scenarios'>): boolean {
  return Boolean(ticket.versionRecette) && !memeVersion(ticket.versionRecette, ticket.versionPreprod) && ticket.scenarios.some((s) => s.resultat !== 'a_tester');
}

/** Avertissements de la confirmation : ils n'interdisent pas la livraison. */
export function avertissements(membres: readonly Ticket[]): string[] {
  const liste: string[] = [];
  for (const m of membres) {
    const { aTester } = compterResultats(m.scenarios);
    if (aTester > 0) liste.push(`#${m.id} ${m.titre} : ${aTester > 1 ? `${aTester} scénarios non testés` : 'un scénario non testé'}.`);
    if (recetteSurAncienneVersion(m)) liste.push(`#${m.id} ${m.titre} : recette faite sur la version ${m.versionRecette}, la préprod est en version ${m.versionPreprod}.`);
  }
  return liste;
}

/** Notes de version : numéros et titres, fonctionnalités puis bugs. */
export function notesDeVersion(tickets: readonly { id: number; titre: string; nature: Nature }[]): string {
  const ligne = (t: { id: number; titre: string }) => `- #${t.id} ${t.titre}`;
  const fonctionnalites = tickets.filter((t) => t.nature !== 'bug');
  const bugs = tickets.filter((t) => t.nature === 'bug');
  const blocs: string[] = [];
  if (fonctionnalites.length) blocs.push(['Fonctionnalités', ...fonctionnalites.map(ligne)].join('\n'));
  if (bugs.length) blocs.push(['Bugs corrigés', ...bugs.map(ligne)].join('\n'));
  return blocs.join('\n\n');
}

export function prochainNumero(livraisons: readonly { numero: number | null }[]): number {
  return livraisons.reduce((max, l) => Math.max(max, l.numero ?? 0), 0) + 1;
}

/** Branches qu’un ticket ne peut pas apporter : le même contrôle dans taches-cloud/pipeline.mjs. */
export const BRANCHES_RESERVEES = ['main', 'master', 'preprod', 'livraison/preprod'];

/** Nom de branche de ticket (claude/12-titre, feature/OPT-012…) : ni espace, ni « .. », ni option git, ni branche réservée. */
export function brancheValide(nom: string): boolean {
  return /^[A-Za-z0-9][A-Za-z0-9._/-]{0,199}$/.test(nom) && !/\.\.|\/\/|\/$|\.lock$/.test(nom) && !BRANCHES_RESERVEES.includes(nom);
}

/** Événements qu'un pipeline peut envoyer pour une livraison : ils valident aussi le webhook. */
export const evenementPipelineLivraisonSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('PREPROD_ASSEMBLEE'),
    urlPreprod: z.string(),
    version: z.string(),
    base: z.string(),
    inclus: z.array(z.number().int().positive()),
    ecartes: z.array(z.object({ ticket: z.number().int().positive(), motif: z.string().max(2000), fichiers: z.array(z.string().max(300)).max(200).optional() })),
  }),
  z.object({ type: z.literal('ETAPE_DEPLOIEMENT'), etapes: etapesDeploiementSchema }),
  z.object({ type: z.literal('DEPLOIEMENT_TERMINE'), version: z.string() }),
  z.object({ type: z.literal('ECHEC'), motif: z.string(), conflit: z.boolean().optional() }),
]);
export type EvenementPipelineLivraison = z.infer<typeof evenementPipelineLivraisonSchema>;
