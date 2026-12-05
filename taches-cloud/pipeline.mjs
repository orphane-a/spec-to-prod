#!/usr/bin/env node
// Outil des pipelines GitHub Actions des projets pilotés par Spec to prod.
//
//   node pipeline.mjs signaler <TYPE> ['{"champ": "valeur"}']
//       Envoie l'événement au kanban. Variables : WEBHOOK, RUN_ID, SPEC_TO_PROD_SECRET,
//       et SPEC_TO_PROD_URL qui, si elle est définie, doit préfixer WEBHOOK.
//
//   node pipeline.mjs attendre <url> <version> [--champ commit] [--minutes 25]
//       Interroge l'URL jusqu'à ce qu'elle affiche la version attendue : le texte brut
//       de la réponse, ou le champ JSON donné par --champ. Une version courte (7 caractères)
//       suffit à reconnaître un commit complet, et inversement.
//
//   node pipeline.mjs assembler [--sortie assemblage.json]
//       Livraisons groupées, préprod. Variables : TICKETS ('[{"id":12,"branche":"claude/12-x"}]')
//       et BRANCHE_PRINCIPALE. Reconstruit la branche livraison/preprod depuis la branche principale
//       en fusionnant les branches dans l'ordre donné. Une branche en conflit est écartée, avec les
//       fichiers et le ticket en cause ; les autres sont assemblées. Le dépôt reste sur le commit
//       assemblé, que le pipeline teste, construit, pousse et déploie.
//
//   node pipeline.mjs signaler-assemblage <assemblage.json> <url-preprod>
//       Envoie PREPROD_ASSEMBLEE au kanban : version, base, tickets inclus et écartés.
//
//   node pipeline.mjs livrer
//       Livraisons groupées, prod. Variables : VERSION (commit testé en préprod), LIVRAISON (numéro)
//       et BRANCHE_PRINCIPALE. Avance la branche principale jusqu'au commit testé, sans nouvelle
//       fusion, pose le tag livraison-<numéro> et laisse le dépôt sur ce commit. Refuse si la
//       branche principale a bougé depuis l'assemblage. Une relance ne refusionne rien.
//
// Aucune dépendance : Node 20 ou plus, git 2.38 ou plus.

import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { envoyer } from './signaler.mjs';

const attendreMs = (ms) => new Promise((r) => setTimeout(r, ms));

export function memeVersion(lue, attendue) {
  const a = String(lue ?? '').trim();
  const b = String(attendue ?? '').trim();
  if (a.length < 7 || b.length < 7) return a !== '' && a === b;
  return a.startsWith(b) || b.startsWith(a);
}

export function construireCorps(runId, type, champs = {}) {
  return { runId, evenement: { type, ...champs } };
}

export async function signaler(type, champs, env = process.env, options) {
  const { WEBHOOK, RUN_ID, SPEC_TO_PROD_SECRET, SPEC_TO_PROD_URL } = env;
  if (!WEBHOOK || !RUN_ID || !SPEC_TO_PROD_SECRET) throw new Error('WEBHOOK, RUN_ID et SPEC_TO_PROD_SECRET sont obligatoires.');
  if (SPEC_TO_PROD_URL && !WEBHOOK.startsWith(SPEC_TO_PROD_URL.replace(/\/?$/, '/'))) {
    throw new Error(`Webhook refusé : il doit commencer par ${SPEC_TO_PROD_URL}.`);
  }
  const resultat = await envoyer(WEBHOOK, construireCorps(RUN_ID, type, champs), SPEC_TO_PROD_SECRET, options);
  if (!resultat.ok) throw new Error(`Signalement ${type} refusé (statut ${resultat.statut}) : ${resultat.texte}`);
  return resultat;
}

/** Version affichée par l'URL : texte brut, ou champ d'une réponse JSON. */
async function lireVersion(url, champ, fetcher) {
  const separateur = url.includes('?') ? '&' : '?';
  const reponse = await fetcher(`${url}${separateur}t=${Date.now()}`, { headers: { 'Cache-Control': 'no-cache' }, signal: AbortSignal.timeout(15_000) });
  if (!reponse.ok) return null;
  const texte = await reponse.text();
  if (!champ) return texte;
  try {
    return JSON.parse(texte)?.[champ] ?? null;
  } catch {
    return null;
  }
}

export async function attendreVersion(url, attendue, { champ, minutes = 25, pauseMs = 15_000, fetcher = fetch, journal = console.log } = {}) {
  const limite = Date.now() + minutes * 60_000;
  let derniere;
  for (;;) {
    try {
      derniere = await lireVersion(url, champ, fetcher);
    } catch {
      derniere = null;
    }
    if (memeVersion(derniere, attendue)) return { ok: true, version: derniere };
    if (Date.now() + pauseMs > limite) return { ok: false, version: derniere };
    journal(`En attente de la version ${attendue} sur ${url}, version lue : ${derniere ?? 'aucune'}.`);
    await attendreMs(pauseMs);
  }
}

// ---------- Livraisons groupées ----------

export const BRANCHE_PREPROD = 'livraison/preprod';
const BRANCHES_RESERVEES = ['main', 'master', 'preprod', BRANCHE_PREPROD];

/** Même contrôle que brancheValide dans src/domaine/livraison.ts. */
export function brancheValide(nom) {
  return typeof nom === 'string' && /^[A-Za-z0-9][A-Za-z0-9._/-]{0,199}$/.test(nom) && !/\.\.|\/\/|\/$|\.lock$/.test(nom) && !BRANCHES_RESERVEES.includes(nom);
}

/** Lit et valide la liste des tickets à assembler : une erreur arrête tout, rien n'est assemblé. */
export function lireTickets(json) {
  let tickets;
  try {
    tickets = JSON.parse(json ?? '');
  } catch {
    throw new Error('TICKETS doit être une liste JSON.');
  }
  if (!Array.isArray(tickets)) throw new Error('TICKETS doit être une liste JSON.');
  const vus = new Set();
  for (const t of tickets) {
    if (!Number.isInteger(t?.id) || t.id <= 0 || vus.has(t.id)) throw new Error(`Ticket refusé : ${JSON.stringify(t)}`);
    if (!brancheValide(t.branche)) throw new Error(`Branche refusée pour le ticket ${t.id} : ${JSON.stringify(t.branche)}`);
    vus.add(t.id);
  }
  return tickets.map((t) => ({ id: t.id, branche: t.branche }));
}

function creerGit(cwd) {
  const git = (...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  git.essayer = (...args) => {
    try {
      return { ok: true, sortie: git(...args) };
    } catch (erreur) {
      return { ok: false, sortie: String(erreur.stdout ?? '').trim() };
    }
  };
  return git;
}

const lignes = (texte) =>
  texte
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

function verifierPrincipale(principale) {
  if (!['main', 'master'].includes(principale) && !brancheValide(principale)) throw new Error(`Branche principale refusée : ${principale}`);
}

/**
 * Reconstruit livraison/preprod depuis origin/<principale> avec les branches des tickets, dans l'ordre.
 * Rend { base, version, inclus, ecartes } ; le dépôt reste sur le commit assemblé.
 */
export function assembler({ tickets, principale, cwd = process.cwd(), journal = console.log }) {
  verifierPrincipale(principale);
  const git = creerGit(cwd);
  git('fetch', '--quiet', 'origin', `+refs/heads/${principale}:refs/remotes/origin/${principale}`);
  const base = git('rev-parse', `origin/${principale}`);
  git('checkout', '--quiet', '-B', BRANCHE_PREPROD, base);

  const inclus = [];
  const ecartes = [];
  const fichiersDe = new Map();
  for (const { id, branche } of tickets) {
    const distante = `refs/remotes/origin/${branche}`;
    if (!git.essayer('fetch', '--quiet', 'origin', `+refs/heads/${branche}:${distante}`).ok) {
      ecartes.push({ ticket: id, motif: `La branche ${branche} est introuvable sur le dépôt.`, fichiers: [] });
      journal(`#${id} écarté : branche ${branche} introuvable.`);
      continue;
    }
    if (git.essayer('merge', '--no-ff', '--no-edit', '-m', `Assemble #${id} (${branche})`, distante).ok) {
      inclus.push(id);
      fichiersDe.set(id, lignes(git('diff', '--name-only', base, distante)));
      continue;
    }
    const fichiers = lignes(git.essayer('diff', '--name-only', '--diff-filter=U').sortie);
    git.essayer('merge', '--abort');
    git('reset', '--quiet', '--hard', 'HEAD');
    // En cause : la branche principale si la branche seule n'y fusionne pas, sinon les tickets assemblés qui touchent les mêmes fichiers.
    const avecPrincipale = !git.essayer('merge-tree', '--write-tree', base, distante).ok;
    const enCause = avecPrincipale ? [] : inclus.filter((autre) => fichiersDe.get(autre).some((f) => fichiers.includes(f)));
    const avec = avecPrincipale ? 'la branche principale' : enCause.length ? enCause.map((t) => `#${t}`).join(', ') : 'les tickets assemblés avant lui';
    const liste = fichiers.length ? ` (fichiers : ${fichiers.slice(0, 10).join(', ')})` : '';
    const motif = `Conflit avec ${avec}${liste}.`;
    ecartes.push({ ticket: id, motif, fichiers: fichiers.slice(0, 200) });
    journal(`#${id} écarté : ${motif}`);
  }
  const version = git('rev-parse', 'HEAD');
  journal(`Assemblage ${version.slice(0, 7)} sur ${principale} ${base.slice(0, 7)} : ${inclus.length} inclus, ${ecartes.length} écarté(s).`);
  return { base, version, inclus, ecartes };
}

/**
 * Avance origin/<principale> jusqu'au commit testé (avance rapide, jamais de nouvelle fusion),
 * pose le tag livraison-<numero> et place le dépôt sur ce commit.
 */
export function livrer({ version, numero, principale, cwd = process.cwd(), journal = console.log }) {
  verifierPrincipale(principale);
  if (!/^[0-9a-f]{7,40}$/i.test(version ?? '')) throw new Error(`Version refusée : ${version}`);
  if (!/^[0-9]+$/.test(String(numero ?? ''))) throw new Error(`Numéro de livraison refusé : ${numero}`);
  const git = creerGit(cwd);
  git('fetch', '--quiet', '--tags', 'origin', `+refs/heads/${principale}:refs/remotes/origin/${principale}`, `+refs/heads/${BRANCHE_PREPROD}:refs/remotes/origin/${BRANCHE_PREPROD}`);
  if (!git.essayer('cat-file', '-e', `${version}^{commit}`).ok) git('fetch', '--quiet', 'origin', version);
  const commit = git('rev-parse', `${version}^{commit}`);
  const tete = git('rev-parse', `origin/${principale}`);

  const dejaFusionne = git.essayer('merge-base', '--is-ancestor', commit, tete).ok;
  if (dejaFusionne) {
    journal(`${commit.slice(0, 7)} est déjà dans ${principale} : rien à fusionner.`);
  } else {
    if (!git.essayer('merge-base', '--is-ancestor', tete, commit).ok) {
      throw new Error(`La branche ${principale} a bougé depuis l’assemblage (elle est sur ${tete.slice(0, 7)}) : rien n’est fusionné. Reconstruisez la préprod puis livrez de nouveau.`);
    }
    // Avance rapide seulement : si la branche bouge entre temps, le push est refusé.
    git('push', '--quiet', 'origin', `${commit}:refs/heads/${principale}`);
    journal(`${principale} avance jusqu’à ${commit.slice(0, 7)}.`);
  }

  const tag = `livraison-${numero}`;
  const existant = git.essayer('rev-parse', `refs/tags/${tag}^{commit}`);
  if (!existant.ok) {
    git('-c', 'tag.gpgSign=false', 'tag', '-a', tag, commit, '-m', `Livraison ${numero}`);
    git('push', '--quiet', 'origin', `refs/tags/${tag}`);
  } else if (existant.sortie !== commit) {
    throw new Error(`Le tag ${tag} existe déjà sur un autre commit (${existant.sortie.slice(0, 7)}).`);
  }
  git('checkout', '--quiet', '--detach', commit);
  return { version: commit, dejaFusionne, tag };
}

function option(args, nom, defaut) {
  const i = args.indexOf(nom);
  return i >= 0 ? args[i + 1] : defaut;
}

async function principal([commande, ...args]) {
  if (commande === 'signaler') {
    const [type, json] = args;
    if (!type) throw new Error('Usage : node pipeline.mjs signaler <TYPE> [json]');
    await signaler(type, json ? JSON.parse(json) : {});
    console.log(`Signalé : ${type}`);
    return 0;
  }
  if (commande === 'attendre') {
    const [url, version] = args;
    if (!url || !version) throw new Error('Usage : node pipeline.mjs attendre <url> <version> [--champ commit] [--minutes 25]');
    const r = await attendreVersion(url, version, { champ: option(args, '--champ'), minutes: Number(option(args, '--minutes', '25')) });
    if (r.ok) {
      console.log(`Version ${version} en ligne sur ${url}.`);
      return 0;
    }
    console.error(`La version ${version} n'est pas apparue sur ${url}. Dernière version lue : ${r.version ?? 'aucune'}.`);
    return 1;
  }
  if (commande === 'assembler') {
    const resultat = assembler({ tickets: lireTickets(process.env.TICKETS), principale: process.env.BRANCHE_PRINCIPALE || 'main' });
    writeFileSync(option(args, '--sortie', 'assemblage.json'), JSON.stringify(resultat));
    if (process.env.GITHUB_ENV) writeFileSync(process.env.GITHUB_ENV, `VERSION=${resultat.version}\n`, { flag: 'a' });
    return 0;
  }
  if (commande === 'signaler-assemblage') {
    const [fichier, urlPreprod] = args;
    if (!fichier || !urlPreprod) throw new Error('Usage : node pipeline.mjs signaler-assemblage <assemblage.json> <url-preprod>');
    const { base, version, inclus, ecartes } = JSON.parse(readFileSync(fichier, 'utf8'));
    await signaler('PREPROD_ASSEMBLEE', { urlPreprod, version, base, inclus, ecartes });
    console.log(`Signalé : PREPROD_ASSEMBLEE ${version.slice(0, 7)}`);
    return 0;
  }
  if (commande === 'livrer') {
    const { VERSION, LIVRAISON, BRANCHE_PRINCIPALE } = process.env;
    const resultat = livrer({ version: VERSION, numero: LIVRAISON, principale: BRANCHE_PRINCIPALE || 'main' });
    if (process.env.GITHUB_ENV) writeFileSync(process.env.GITHUB_ENV, `VERSION=${resultat.version}\n`, { flag: 'a' });
    return 0;
  }
  throw new Error('Commandes : signaler, attendre, assembler, signaler-assemblage, livrer.');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    process.exitCode = await principal(process.argv.slice(2));
  } catch (erreur) {
    console.error(erreur instanceof Error ? erreur.message : String(erreur));
    process.exitCode = 2;
  }
}
