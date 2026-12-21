/**
 * Reservkälla när bokmakarna (Hajper/Stake) är blockerade eller rate-limitade.
 *
 * Bokmakarnas API:er ligger bakom Cloudflare och Stake-läsningen har en hård
 * kvot. Utan en oberoende källa blir bevakningskorten tomma trots att matchen
 * finns. Här slår vi upp bevakningen på namn i TheSportsDB/ESPN (och API-Sports
 * för MMA) och returnerar deras kommande matcher.
 */

import type { UpcomingEvent } from "./sports-types";
import { leagueIdentityMatches } from "./league-identity";

export type FallbackInput = {
  entityType?: "team" | "player" | "league";
  name: string;
  league?: string | null;
  country?: string | null;
  sport?: string | null;
  limit?: number | null;
};

function normalize(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function nameScore(wanted: string, candidate: string) {
  const a = normalize(wanted);
  const b = normalize(candidate);
  if (!a || !b) return 0;
  if (a === b) return 1;
  if (b.includes(a) || a.includes(b)) return 0.8;
  const at = new Set(a.split(" ").filter((t) => t.length > 1));
  const bt = new Set(b.split(" ").filter((t) => t.length > 1));
  if (!at.size || !bt.size) return 0;
  let hits = 0;
  for (const token of at) if (bt.has(token)) hits += 1;
  return hits / Math.max(at.size, bt.size);
}

function isMma(input: FallbackInput) {
  const text = normalize(`${input.sport ?? ""} ${input.league ?? ""}`);
  return /\b(mma|ufc|pfl|bellator|ksw|oktagon|rizin|lfa|fighting)\b/.test(text);
}

function futureOnly(events: UpcomingEvent[], limit: number) {
  const now = Date.now();
  return events
    .filter((event) => {
      if (!event.timestamp) return false;
      const time = Date.parse(event.timestamp);
      return Number.isFinite(time) && time > now;
    })
    .sort((left, right) => Date.parse(left.timestamp!) - Date.parse(right.timestamp!))
    .slice(0, limit);
}

async function mmaFallback(input: FallbackInput, limit: number): Promise<UpcomingEvent[]> {
  const { searchMmaFighters, getUpcomingMmaFightsForFighter } = await import("./apisports.server");
  const fighters = await searchMmaFighters(input.name).catch(() => []);
  const best = fighters
    .map((fighter) => ({ fighter, score: nameScore(input.name, fighter.name) }))
    .sort((a, b) => b.score - a.score)[0];
  if (!best || best.score < 0.6) return [];
  const events = await getUpcomingMmaFightsForFighter(best.fighter.external_id).catch(() => []);
  return futureOnly(events, limit);
}

/** Matchar bevakningen mot TheSportsDB/ESPN och hämtar deras schema. */
export async function fetchFallbackSchedule(input: FallbackInput): Promise<UpcomingEvent[]> {
  const limit = Math.min(Math.max(input.limit ?? 20, 1), 100);

  if (isMma(input)) {
    const fights = await mmaFallback(input, limit).catch(() => []);
    if (fights.length) return fights;
  }

  const {
    searchSportsEntity,
    fetchScheduleForTeam,
    fetchScheduleForLeague,
  } = await import("./sportsdb.server");

  const wantedLeague = [input.name, input.league, input.country].filter(Boolean).join(" ");
  const results = await searchSportsEntity(input.name).catch(() => []);
  if (!results.length) return [];

  const wantLeague = input.entityType === "league";
  const ranked = results
    .filter((result) => (wantLeague ? result.entity_type === "league" : result.entity_type !== "league"))
    .map((result) => {
      let score = nameScore(input.name, result.name);
      if (input.league && result.league && nameScore(input.league, result.league) > 0.5) score += 0.25;
      if (input.country && result.country && nameScore(input.country, result.country) > 0.5) score += 0.25;
      if (input.sport && result.sport && nameScore(input.sport, result.sport) > 0.5) score += 0.15;
      return { result, score };
    })
    .filter((entry) => entry.score >= 0.6)
    .sort((a, b) => b.score - a.score)
    .slice(0, 3);

  for (const { result } of ranked) {
    const events = wantLeague
      ? await fetchScheduleForLeague(result.external_id.replace(/^league:/, ""), {
          name: result.name,
          sport: result.sport ?? input.sport,
        }).catch(() => [])
      : await fetchScheduleForTeam(result.external_id, {
          name: result.name,
          league: result.league ?? input.league,
          sport: result.sport ?? input.sport,
        }).catch(() => []);

    const usable = wantLeague
      ? events.filter((event) => !event.league || leagueIdentityMatches(wantedLeague, event.league))
      : events;
    const future = futureOnly(usable, limit);
    if (future.length) return future;
  }

  return [];
}
