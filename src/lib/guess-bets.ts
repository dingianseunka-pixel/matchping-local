/**
 * "Gissa bet": en enkel vinnargissning per match, utan favoriter.
 * Sparas endast i webbläsaren. Efter matchen avgörs gissningen och räknas
 * i rankningens egen gissningstabell.
 */
import { betNameToken, betNameTokens, matchBetKey, normalizeBetName, resolveSharedSide } from "@/lib/bet-sync";

export const GUESS_EVENT = "matchping:guess-bet";
const PREFIX = "mp:guessBet:";

/** Direction of the guess relative to the watched team: wins or loses the match. */
export type GuessDirection = "win" | "lose";

export type GuessBet = {
  key: string;
  externalId: string;
  home: string;
  away: string;
  timestamp: string | null;
  league?: string | null;
  sport?: string | null;
  pick: "home" | "away";
  /** Legacy guesses are always "win" (the watched team wins). */
  direction?: GuessDirection;
  watchId?: string;
  watchName?: string;
  outcome?: "win" | "loss" | "void";
};

export function guessKey(e: { external_id?: string; home: string; away: string; timestamp: string | null }) {
  return matchBetKey(e.home, e.away, e.timestamp) ?? `id:${e.external_id ?? ""}`;
}

export function watchGuessKey(watchId: string, event: Parameters<typeof guessKey>[0]) {
  return `watch:${watchId}:${guessKey(event)}`;
}

/** Settles a guess from the final score. A draw means the team neither wins nor loses. */
export function resolveGuessOutcome(
  pick: "home" | "away",
  direction: GuessDirection,
  homeScore: number,
  awayScore: number,
): "win" | "loss" {
  if (homeScore === awayScore) return "loss";
  const pickWins = (homeScore > awayScore) === (pick === "home");
  return direction === "lose" ? (pickWins ? "loss" : "win") : pickWins ? "win" : "loss";
}

/** Resolve only the watched participant; never guess a side by position. */
export function watchedGuessSide(name: string, event: { home: string; away: string }): "home" | "away" | null {
  const normalized = normalizeBetName(name);
  if (!normalized) return null;
  const exact = [event.home, event.away].map((side) => normalizeBetName(side) === normalized);
  if (exact[0] !== exact[1]) return exact[0] ? "home" : "away";
  const tokens = new Set(betNameTokens(name));
  const matches = [event.home, event.away].map((side) => betNameTokens(side).some((token) => tokens.has(token)));
  if (matches[0] === matches[1]) return null;
  const resolved = resolveSharedSide(betNameToken(name), [event.home, event.away]);
  return resolved === event.home ? "home" : resolved === event.away ? "away" : matches[0] ? "home" : "away";
}

function emit() {
  try {
    window.dispatchEvent(new Event(GUESS_EVENT));
  } catch {
    /* ignore */
  }
}

export function readGuess(key: string): GuessBet | null {
  try {
    const raw = localStorage.getItem(PREFIX + key);
    return raw ? (JSON.parse(raw) as GuessBet) : null;
  } catch {
    return null;
  }
}

export function saveGuess(g: GuessBet | null, key: string) {
  try {
    if (!g) localStorage.removeItem(PREFIX + key);
    else localStorage.setItem(PREFIX + key, JSON.stringify(g));
  } catch {
    /* ignore */
  }
  emit();
}

export function listGuesses(): GuessBet[] {
  const out: GuessBet[] = [];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k?.startsWith(PREFIX)) continue;
      const raw = localStorage.getItem(k);
      if (!raw) continue;
      try {
        out.push(JSON.parse(raw) as GuessBet);
      } catch {
        /* skip */
      }
    }
  } catch {
    /* ignore */
  }
  return out;
}

export type GuessStats = { id: string; name: string; guesses: number; wins: number; losses: number; pending: number };

/** New guesses aggregate under the watch identity; preserve old match guesses. */
export function guessStatsByTeam(guesses: GuessBet[]): GuessStats[] {
  const map = new Map<string, GuessStats>();
  const ownedMatches = new Set(guesses.filter((g) => g.watchId).map((g) => `${guessKey({ ...g, external_id: g.externalId })}:${g.pick}`));
  for (const g of guesses) {
    if (!g.watchId && ownedMatches.has(`${guessKey({ ...g, external_id: g.externalId })}:${g.pick}`)) continue;
    const name = (g.watchName || (g.pick === "home" ? g.home : g.away)).trim();
    if (!name) continue;
    const id = g.watchId ? `watch:${g.watchId}` : name.toLowerCase().replace(/\s+/g, " ");
    const s = map.get(id) ?? { id, name, guesses: 0, wins: 0, losses: 0, pending: 0 };
    s.guesses += 1;
    if (g.outcome === "win") s.wins += 1;
    else if (g.outcome === "loss") s.losses += 1;
    else if (!g.outcome) s.pending += 1;
    map.set(id, s);
  }
  return [...map.values()];
}
