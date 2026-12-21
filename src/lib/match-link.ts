/**
 * Snabb upplösning av matchlänkar (Hajper → Stake).
 *
 * Optimeringar:
 *  - Hajper provas först och Stake används som reserv.
 *  - Resultat cachas i minnet (och sessionStorage) så andra klicket är direkt.
 *  - Hård timeout så fliken aldrig står och snurrar i evighet.
 *  - prefetchMatchLink() kan köras vid hover/touch-start innan klicket.
 */

export type UrlResolver = (args: { data: never }) => Promise<{
  url: string;
  matched: boolean;
  via?: string;
}>;

export type MatchLinkRequest = {
  key: string;
  hajper: { fn: UrlResolver; payload: unknown };
  stake?: { fn: UrlResolver; payload: unknown } | null;
  fallbackUrl: string;
  stakeFallbackUrl?: string;
  /** Sätts när en förhandskontroll visat att matchen bara finns hos Stake. */
  preferStake?: boolean;
};

export type MatchLinkResult = {
  url: string;
  matched: boolean;
  source: "hajper" | "stake" | "fallback";
};

const RESOLVE_TIMEOUT_MS = 12_000;
const TTL_MATCHED_MS = 10 * 60_000;
const TTL_UNMATCHED_MS = 60_000;
// v17 rensar poster där Stake kunde vinna trots att Hajper är förstahandsval.
const STORE_KEY = "match-link-cache-v18";

type Entry = { promise: Promise<MatchLinkResult>; expiresAt: number };

const memory = new Map<string, Entry>();

function readStore(): Record<string, { result: MatchLinkResult; expiresAt: number }> {
  if (typeof sessionStorage === "undefined") return {};
  try {
    return JSON.parse(sessionStorage.getItem(STORE_KEY) ?? "{}");
  } catch {
    return {};
  }
}

function writeStore(key: string, result: MatchLinkResult, expiresAt: number) {
  if (typeof sessionStorage === "undefined") return;
  try {
    const store = readStore();
    store[key] = { result, expiresAt };
    // håll cachen liten
    const entries = Object.entries(store).filter(([, v]) => v.expiresAt > Date.now());
    sessionStorage.setItem(STORE_KEY, JSON.stringify(Object.fromEntries(entries.slice(-150))));
  } catch {
    /* ignorera */
  }
}

function fromStore(key: string): MatchLinkResult | null {
  const hit = readStore()[key];
  if (hit && hit.expiresAt > Date.now()) return hit.result;
  return null;
}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T | null> {
  return Promise.race([
    p.catch(() => null),
    new Promise<null>((resolve) => setTimeout(() => resolve(null), ms)),
  ]);
}

async function compute(req: MatchLinkRequest): Promise<MatchLinkResult> {
  const hajperPromise = req.hajper
    .fn({ data: req.hajper.payload as never })
    .catch(() => null);
  const hajper = await withTimeout(hajperPromise, RESOLVE_TIMEOUT_MS);
  const hajperHit = hajper?.matched && hajper.url ? hajper : null;

  // Hajper är det enda alternativet för biljettknappen. Stake används inte
  // längre som reserv vid klick.
  if (hajperHit) {
    return { url: hajperHit.url, matched: true, source: "hajper" };
  }

  // Ingen verifierad Hajper-träff: skicka till Hajpers sportsbook-sökning.
  if (hajper?.url) return { url: hajper.url, matched: false, source: "hajper" };
  return { url: req.fallbackUrl, matched: false, source: "fallback" };
}

export function resolveMatchLink(req: MatchLinkRequest): Promise<MatchLinkResult> {
  const now = Date.now();
  const cached = memory.get(req.key);
  if (cached && cached.expiresAt > now) return cached.promise;

  const stored = fromStore(req.key);
  if (stored) {
    const promise = Promise.resolve(stored);
    memory.set(req.key, { promise, expiresAt: now + TTL_UNMATCHED_MS });
    return promise;
  }

  const promise = compute(req).then((result) => {
    const ttl = result.matched ? TTL_MATCHED_MS : TTL_UNMATCHED_MS;
    memory.set(req.key, { promise: Promise.resolve(result), expiresAt: Date.now() + ttl });
    writeStore(req.key, result, Date.now() + ttl);
    return result;
  });

  memory.set(req.key, { promise, expiresAt: now + TTL_MATCHED_MS });
  return promise;
}

/** Startar upplösningen i bakgrunden (hover/touch) så klicket blir omedelbart. */
export function prefetchMatchLink(req: MatchLinkRequest) {
  void resolveMatchLink(req).catch(() => null);
}
