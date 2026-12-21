/**
 * BetMGM Sverige (www.betmgm.se) är tredje matchkällan vid sidan av Hajper och
 * Stake. Sportboken renderas i webbläsaren och ligger bakom Imperva, så
 * servern läser sidorna via Firecrawl (connector-gateway) och parsar
 * markdownen: liganamn står strax före marknadsrubriken "1x2", och varje match
 * inleds med en tidsrad ("Idag @ 19:00") följd av hemma- och bortalag.
 */

import type { UpcomingEvent } from "./sports-types";
import { participantIdentityMatches } from "./watch-event-context";
import { leagueIdentityMatches, sportIdentityMatches } from "./league-identity";

export const BETMGM_WEB_HOST = "https://www.betmgm.se";
export const BETMGM_SPORTSBOOK_URL = `${BETMGM_WEB_HOST}/sport`;

const GATEWAY = "https://connector-gateway.lovable.dev/firecrawl/v2";
const TZ = "Europe/Stockholm";

export type BetmgmSport = "mma" | "tennis" | "football" | "nba" | "boxing" | "baseball";

export type BetmgmSportEvent = {
  home: string;
  away: string;
  startingOn: string;
  leagueName: string | null;
  sport: BetmgmSport;
  eventName: string;
  url: string;
};

const SPORT_PATHS: Record<BetmgmSport, string[]> = {
  football: ["sport/fotboll"],
  tennis: ["sport/tennis"],
  nba: ["sport/basket"],
  mma: ["sport/mma", "sport/kampsport"],
  boxing: ["sport/boxning"],
  baseball: ["sport/baseball"],
};

const ALL_PATHS = ["sport/fotboll", "sport/tennis", "sport/basket", "sport/mma", "sport/baseball"];

const cache = new Map<string, { events: BetmgmSportEvent[]; at: number }>();
const TTL_MS = 15 * 60_000;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function scrapeOnce(url: string): Promise<{ markdown: string | null; retryAfterMs: number }> {
  const lovableKey = process.env.LOVABLE_API_KEY;
  const firecrawlKey = process.env.FIRECRAWL_API_KEY;
  if (!lovableKey || !firecrawlKey) return { markdown: null, retryAfterMs: 0 };

  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 45_000);
  try {
    const res = await fetch(`${GATEWAY}/scrape`, {
      method: "POST",
      signal: ctl.signal,
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${lovableKey}`,
        "X-Connection-Api-Key": firecrawlKey,
      },
      body: JSON.stringify({
        url,
        formats: ["markdown"],
        onlyMainContent: false,
        waitFor: 8000,
        // Sportboken är geoblockad utanför Sverige.
        location: { country: "SE" },
      }),
    });
    if (!res.ok) {
      const body = await res.text();
      console.error(`BetMGM scrape failed [${res.status}]: ${body.slice(0, 200)}`);
      if (res.status === 429) {
        const secs = Number(body.match(/retry after (\d+)s/)?.[1] ?? 20);
        return { markdown: null, retryAfterMs: Math.min(secs + 3, 50) * 1000 };
      }
      return { markdown: null, retryAfterMs: 0 };
    }
    const json = (await res.json()) as { markdown?: string; data?: { markdown?: string } };
    return { markdown: json.markdown ?? json.data?.markdown ?? null, retryAfterMs: 0 };
  } catch {
    return { markdown: null, retryAfterMs: 0 };
  } finally {
    clearTimeout(timer);
  }
}

/** Firecrawl tillåter ~10 anrop/min, så vi backar av vid 429. */
export async function scrape(url: string): Promise<string | null> {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const { markdown, retryAfterMs } = await scrapeOnce(url);
    if (markdown) return markdown;
    if (!retryAfterMs) return null;
    await sleep(retryAfterMs);
  }
  return null;
}

function zoneOffsetMs(at: number) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: TZ,
    hour12: false,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(new Date(at));
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? "0");
  const asUtc = Date.UTC(
    get("year"),
    get("month") - 1,
    get("day"),
    get("hour") % 24,
    get("minute"),
    get("second"),
  );
  return asUtc - at;
}

/** Svensk lokaltid -> ISO i UTC. */
function stockholmToIso(y: number, m: number, d: number, hh: number, mm: number) {
  const guess = Date.UTC(y, m, d, hh, mm);
  const utc = guess - zoneOffsetMs(guess);
  return new Date(utc).toISOString();
}

function stockholmToday(now: Date) {
  const offset = zoneOffsetMs(now.getTime());
  const local = new Date(now.getTime() + offset);
  return {
    year: local.getUTCFullYear(),
    month: local.getUTCMonth(),
    day: local.getUTCDate(),
    weekday: local.getUTCDay(),
  };
}

const WEEKDAYS: Record<string, number> = {
  son: 0, mon: 1, tis: 2, ons: 3, tor: 4, fre: 5, lor: 6,
};

const MONTHS: Record<string, number> = {
  jan: 0, feb: 1, mar: 2, apr: 3, maj: 4, jun: 5,
  jul: 6, aug: 7, sep: 8, okt: 9, nov: 10, dec: 11,
};

function deaccent(v: string) {
  return v
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

/** "Idag @ 19:00", "Imorgon @ 13:00", "sön @ 16:00", "12 aug @ 19:00" -> ISO. */
function parseStartTime(line: string, now: Date): string | null {
  const m = line.match(/^(.+?)\s*@\s*(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  const hh = Number(m[2]);
  const mm = Number(m[3]);
  if (hh > 23 || mm > 59) return null;

  const label = deaccent(m[1].trim()).replace(/\./g, "");
  const today = stockholmToday(now);
  const build = (addDays: number) =>
    stockholmToIso(today.year, today.month, today.day + addDays, hh, mm);

  if (label === "idag") return build(0);
  if (label === "imorgon" || label === "i morgon") return build(1);

  const dateMatch = label.match(/^(\d{1,2})\s+([a-z]{3})/);
  if (dateMatch) {
    const month = MONTHS[dateMatch[2]];
    if (month === undefined) return null;
    const day = Number(dateMatch[1]);
    let year = today.year;
    // Sidan saknar årtal — välj det år som ligger närmast framåt i tiden.
    if (month < today.month - 1) year += 1;
    return stockholmToIso(year, month, day, hh, mm);
  }

  const weekday = WEEKDAYS[label.slice(0, 3)];
  if (weekday === undefined) return null;
  const delta = (weekday - today.weekday + 7) % 7 || 7;
  return build(delta);
}

const NOISE = new Set([
  "1x2",
  "moneyline",
  "matchvinnare",
  "vinnare",
  "overunder",
  "janej",
  "live",
  "visa mer",
  "fulltid",
  "totala mal",
  "bada lagen gor mal",
  "utvalda evenemang",
  "bet builder-ikonbb",
]);

function isNoise(line: string) {
  const key = deaccent(line).trim();
  return NOISE.has(key) || /^\d+([.,]\d+)?$/.test(key) || /^[ÖU]\s?\d/i.test(line);
}

function isPrimaryMarket(line: string) {
  const key = deaccent(line).trim().replace(/\s+/g, " ");
  return key === "1x2" || key === "moneyline" || key === "matchvinnare" || key === "vinnare";
}

function looksLikeTeam(line: string) {
  if (line.length < 2 || line.length > 60) return false;
  if (line.startsWith("[") || line.startsWith("#") || line.startsWith("-")) return false;
  if (isNoise(line)) return false;
  return /[a-zA-ZÀ-ÿ]/.test(line);
}

/** Sidan blandar in simulerade e-sportmatcher — de är inte riktiga matcher. */
export function isEsportsLeague(league: string | null) {
  if (!league) return false;
  return /(esport|cyber|\(\s*\d+x\d+\s*min|virtual|simulated|fifa|ebattle)/i.test(league);
}

export function parseSportPage(
  markdown: string,
  url: string,
  now: Date,
  sport: BetmgmSport = "football",
): BetmgmSportEvent[] {
  const lines = markdown.split("\n").map((l) => l.trim());
  const out: BetmgmSportEvent[] = [];
  const seen = new Set<string>();
  let league: string | null = null;

  for (let i = 0; i < lines.length; i += 1) {
    if (isPrimaryMarket(lines[i])) {
      // Liganamnet står som närmaste textrad ovanför marknadsrubrikerna.
      for (let j = i - 1; j >= Math.max(0, i - 5); j -= 1) {
        const candidate = lines[j];
        if (!candidate || isNoise(candidate)) continue;
        if (!looksLikeTeam(candidate)) break;
        league = candidate;
        break;
      }
      continue;
    }

    const startingOn = parseStartTime(lines[i], now);
    if (!startingOn) continue;

    const sides: string[] = [];
    for (let j = i + 1; j < Math.min(i + 10, lines.length) && sides.length < 2; j += 1) {
      const candidate = lines[j];
      if (!candidate) continue;
      if (parseStartTime(candidate, now)) break;
      if (!looksLikeTeam(candidate)) continue;
      sides.push(candidate);
    }
    if (sides.length !== 2) continue;

    const key = `${sides[0]}|${sides[1]}|${startingOn}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      home: sides[0],
      away: sides[1],
      startingOn,
      leagueName: league,
      sport,
      eventName: `${sides[0]} vs ${sides[1]}`,
      url,
    });
  }
  return out;
}

async function fetchPages(paths: string[], cacheKey: string): Promise<BetmgmSportEvent[]> {
  const cached = cache.get(cacheKey);
  if (cached && Date.now() - cached.at < TTL_MS) return cached.events;

  const now = new Date();
  const pages = await Promise.all(
    paths.map(async (path) => {
      const url = `${BETMGM_WEB_HOST}/${path}`;
      const markdown = await scrape(url);
      const sport: BetmgmSport = path.includes("tennis")
        ? "tennis"
        : path.includes("basket")
          ? "nba"
          : path.includes("baseball") || path.includes("baseboll")
            ? "baseball"
          : path.includes("mma") || path.includes("kampsport")
            ? "mma"
            : "football";
      return markdown ? parseSportPage(markdown, url, now, sport) : [];
    }),
  );

  const cutoff = now.getTime() - 6 * 3_600_000;
  const events = pages
    .flat()
    .filter((e) => !isEsportsLeague(e.leagueName))
    .filter((e) => new Date(e.startingOn).getTime() > cutoff)
    .sort((a, b) => a.startingOn.localeCompare(b.startingOn));

  if (events.length) cache.set(cacheKey, { events, at: Date.now() });
  return events.length ? events : (cached?.events ?? []);
}

export async function fetchBetmgmSportEvents(sport: BetmgmSport): Promise<BetmgmSportEvent[]> {
  return fetchPages(SPORT_PATHS[sport], `sport:${sport}`);
}

async function allEvents(): Promise<BetmgmSportEvent[]> {
  return fetchPages(ALL_PATHS, "all");
}

function normalize(v: string) {
  return v
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\([^)]*\)/g, " ")
    .replace(/\b(fc|cf|sc|ac|afc|if|bk|club|team|the|uefa)\b/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function tokens(v: string) {
  return normalize(v)
    .split(" ")
    .filter((t) => t.length > 2);
}

export function similarity(a: string, b: string) {
  const ta = tokens(a);
  const tb = tokens(b);
  if (!ta.length || !tb.length) return 0;
  const hits = ta.filter((t) => tb.some((o) => o === t || o.includes(t) || t.includes(o)));
  return hits.length / Math.max(ta.length, tb.length);
}

type WatchInput = {
  entityType?: "team" | "player" | "league";
  name: string;
  league?: string | null;
  country?: string | null;
  sport?: string | null;
};

export function matchesBetmgmEvent(event: BetmgmSportEvent, input: WatchInput) {
  if (input.sport && !sportIdentityMatches(input.sport, event.sport)) return false;
  const leagueText = event.leagueName ?? "";
  if (input.entityType === "league") {
    const wanted = [input.name, input.league, input.country].filter(Boolean).join(" ");
    return Boolean(leagueText) && leagueIdentityMatches(wanted, leagueText);
  }
  const score = Math.max(similarity(input.name, event.home), similarity(input.name, event.away));
  if (score < 0.75) return false;
  if (!participantIdentityMatches(input.name, event.home) && !participantIdentityMatches(input.name, event.away)) return false;
  return true;
}

function toUpcomingEvent(event: BetmgmSportEvent): UpcomingEvent {
  return {
    external_id: `betmgm:${event.home}-${event.away}-${event.startingOn}`,
    event_name: event.eventName,
    home: event.home,
    away: event.away,
    home_score: null,
    away_score: null,
    status: "Kommande",
    league: event.leagueName ?? undefined,
    sport: event.sport,
    venue: undefined,
    timestamp: event.startingOn,
  };
}

export async function fetchBetmgmScheduleForWatch(
  input: WatchInput & { limit?: number | null },
): Promise<UpcomingEvent[]> {
  const limit = Math.min(Math.max(input.limit ?? 60, 1), 100);
  const now = Date.now();
  const events = await allEvents();
  return events
    .filter((event) => matchesBetmgmEvent(event, input))
    .map(toUpcomingEvent)
    .filter((event) => new Date(event.timestamp as string).getTime() > now)
    .slice(0, limit);
}

export function betmgmEventUrl(event: BetmgmSportEvent) {
  return event.url || BETMGM_SPORTSBOOK_URL;
}

export async function resolveBetmgmEventUrl(input: {
  home?: string | null;
  away?: string | null;
  name: string;
  timestamp?: string | null;
  league?: string | null;
  country?: string | null;
  sport?: string | null;
}): Promise<{ url: string; matched: boolean } | null> {
  const events = await allEvents();
  if (!events.length) return null;

  const target = input.timestamp ? new Date(input.timestamp).getTime() : null;
  let best: { event: BetmgmSportEvent; score: number } | null = null;

  for (const event of events) {
    let score: number;
    if (input.home && input.away) {
      score = Math.max(
        similarity(input.home, event.home) + similarity(input.away, event.away),
        similarity(input.home, event.away) + similarity(input.away, event.home),
      );
      if (score < 1.4) continue;
    } else {
      score = Math.max(similarity(input.name, event.home), similarity(input.name, event.away));
      if (score < 0.8) continue;
    }

    if (target) {
      const diffH = Math.abs(new Date(event.startingOn).getTime() - target) / 3_600_000;
      if (diffH > 36) continue;
      score += diffH < 6 ? 1 : 0.5;
    }

    if (!best || score > best.score) best = { event, score };
  }

  if (!best) return null;
  return { url: betmgmEventUrl(best.event), matched: true };
}
