export declare function memeVersion(lue: unknown, attendue: unknown): boolean;
export declare function construireCorps(runId: string, type: string, champs?: Record<string, unknown>): { runId: string; evenement: Record<string, unknown> };
export declare function signaler(
  type: string,
  champs: Record<string, unknown>,
  env?: Record<string, string | undefined>,
  options?: { essais?: number; pauseMs?: number },
): Promise<{ ok: boolean; statut: number; texte: string }>;
export declare function attendreVersion(
  url: string,
  attendue: string,
  options?: { champ?: string; minutes?: number; pauseMs?: number; fetcher?: typeof fetch; journal?: (m: string) => void },
): Promise<{ ok: boolean; version: unknown }>;
export declare const BRANCHE_PREPROD: string;
export declare function brancheValide(nom: unknown): boolean;
export declare function lireTickets(json: string | undefined): { id: number; branche: string }[];
export interface Ecarte {
  ticket: number;
  motif: string;
  fichiers: string[];
}
export declare function assembler(options: {
  tickets: { id: number; branche: string }[];
  principale: string;
  cwd?: string;
  journal?: (m: string) => void;
}): { base: string; version: string; inclus: number[]; ecartes: Ecarte[] };
export declare function livrer(options: {
  version: string;
  numero: number | string;
  principale: string;
  cwd?: string;
  journal?: (m: string) => void;
}): { version: string; dejaFusionne: boolean; tag: string };
