/**
 * Sista bokmakarsvepningen: när Hajper, Stake och BetMGM inte hittar någon
 * kommande match för en bevakning går vi igenom samtliga stora svenska
 * spelsidor (Spelinspektionens licensmarknad) och letar matchen där i stället.
 *
 * Alla sidor renderas i webbläsaren och är geoblockade, så de läses via
 * Firecrawl med svensk plats. Markdownen har samma grundform som BetMGM
 * (liganamn ovanför "1x2", tidsrad "Idag @ 19:00" följt av lagen), därför
 * återanvänds BetMGM-parsern.
 */

import type { UpcomingEvent } from "./sports-types";
import { participantIdentityMatches } from "./watch-event-context";
import { leagueIdentityMatches, sportIdentityMatches } from "./league-identity";
import {
  isEsportsLeague,
  parseSportPage,
  scrape,
  similarity,
  type BetmgmSport,
  type BetmgmSportEvent,
} from "./betmgm.server";

type BookPath = { url: string; sport: BetmgmSport };
type Book = { id: string; label: string; paths: BookPath[] };

const path = (url: string, sport: BetmgmSport): BookPath => ({ url, sport });

/** Svenska licensierade spelbolag med öppna sportboksidor. */
const BOOKS: Book[] = [
  {
    id: "unibet",
    label: "Unibet",
    paths: [
      path("https://www.unibet.se/betting/sports/filter/football/all/matches", "football"),
      path("https://www.unibet.se/betting/sports/filter/tennis/all/matches", "tennis"),
      path("https://www.unibet.se/betting/sports/filter/basketball/all/matches", "nba"),
      path("https://www.unibet.se/betting/sports/filter/mixed_martial_arts/all/matches", "mma"),
      path("https://www.unibet.se/betting/sports/filter/baseball/all/matches", "baseball"),
    ],
  },
  {
    id: "betsson",
    label: "Betsson",
    paths: [
      path("https://www.betsson.se/sv/odds/fotboll", "football"),
      path("https://www.betsson.se/sv/odds/tennis", "tennis"),
      path("https://www.betsson.se/sv/odds/basket", "nba"),
      path("https://www.betsson.se/sv/odds/mma", "mma"),
      path("https://www.betsson.se/sv/odds/baseboll", "baseball"),
    ],
  },
  {
    id: "svenskaspel",
    label: "Svenska Spel",
    paths: [
      path("https://spela.svenskaspel.se/sport/fotboll", "football"),
      path("https://spela.svenskaspel.se/sport/tennis", "tennis"),
      path("https://spela.svenskaspel.se/sport/basket", "nba"),
      path("https://spela.svenskaspel.se/sport/kampsport", "mma"),
      path("https://spela.svenskaspel.se/sport/baseboll", "baseball"),
    ],
  },
  {
    id: "leovegas",
    label: "LeoVegas",
    paths: [
      path("https://www.leovegas.com/sv-se/sport/fotboll", "football"),
      path("https://www.leovegas.com/sv-se/sport/tennis", "tennis"),
      path("https://www.leovegas.com/sv-se/sport/basket", "nba"),
      path("https://www.leovegas.com/sv-se/sport/baseboll", "baseball"),
    ],
  },
  {
    id: "nordicbet",
    label: "NordicBet",
    paths: [
      path("https://www.nordicbet.com/sv/odds/fotboll", "football"),
      path("https://www.nordicbet.com/sv/odds/tennis", "tennis"),
      path("https://www.nordicbet.com/sv/odds/basket", "nba"),
      path("https://www.nordicbet.com/sv/odds/baseboll", "baseball"),
    ],
  },
  {
    id: "expekt",
    label: "Expekt",
    paths: [
      path("https://www.expekt.se/sport/fotboll", "football"),
      path("https://www.expekt.se/sport/tennis", "tennis"),
      path("https://www.expekt.se/sport/basket", "nba"),
      path("https://www.expekt.se/sport/baseboll", "baseball"),
    ],
  },
  {
    id: "coolbet",
    label: "Coolbet",
    paths: [
      path("https://www.coolbet.se/sv/sportsbook/soccer", "football"),
      path("https://www.coolbet.se/sv/sportsbook/tennis", "tennis"),
      path("https://www.coolbet.se/sv/sportsbook/basketball", "nba"),
      path("https://www.coolbet.se/sv/sportsbook/mma", "mma"),
      path("https://www.coolbet.se/sv/sportsbook/baseball", "baseball"),
    ],
  },
  {
    id: "atg",
    label: "ATG",
    paths: [
      path("https://www.atg.se/sport/fotboll", "football"),
      path("https://www.atg.se/sport/tennis", "tennis"),
      path("https://www.atg.se/sport/basket", "nba"),
      path("https://www.atg.se/sport/baseboll", "baseball"),
    ],
  },
  {
    id: "betfair",
    label: "Betfair",
    paths: [
      path("https://www.betfair.se/sport/football", "football"),
      path("https://www.betfair.se/sport/tennis", "tennis"),
      path("https://www.betfair.se/sport/baseball", "baseball"),
    ],
  },
];

type BookEvent = BetmgmSportEvent & { bookId: string; bookLabel: string };

const cache = new Map<string, { events: BookEvent[]; at: number }>();
/** Svepningen är dyr, så resultatet håller längre än de primära källorna. */
const TTL_MS = 30 * 60_000;

function requestedSport(input: WatchInput): BetmgmSport | null {
  const value = `${input.sport ?? ""} ${input.league ?? ""} ${input.name}`.toLowerCase();
  if (/\b(baseball|baseboll|mlb)\b/.test(value)) return "baseball";
  if (/\b(basket|basketball|nba|wnba)\b/.test(value)) return "nba";
  if (/\b(mma|ufc|kampsport)\b/.test(value)) return "mma";
  if (/\b(boxing|boxning)\b/.test(value)) return "boxing";
  if (/\b(tennis|atp|wta)\b/.test(value)) return "tennis";
  if (/\b(soccer|football|fotboll)\b/.test(value)) return "football";
  return null;
}

async function fetchBook(book: Book, sport: BetmgmSport | null): Promise<BookEvent[]> {
  const cacheKey = `${book.id}:${sport ?? "all"}`;
  const cached = cache.get(cacheKey);
  if (cached && Date.now() - cached.at < TTL_MS) return cached.events;

  const now = new Date();
  const pages: BookEvent[][] = [];
  // En sida i taget per bokmakare: Firecrawl har ~10 anrop/min och alla
  // bokmakare svepas parallellt.
  const relevantPaths = sport ? book.paths.filter((entry) => entry.sport === sport) : book.paths;
  for (const entry of relevantPaths) {
    const markdown = await scrape(entry.url).catch(() => null);
    if (!markdown) continue;
    pages.push(
      parseSportPage(markdown, entry.url, now, entry.sport).map((event) => ({
        ...event,
        bookId: book.id,
        bookLabel: book.label,
      })),
    );
    if (pages.flat().length > 400) break;
  }

  const cutoff = now.getTime() - 6 * 3_600_000;
  const events = pages
    .flat()
    .filter((event) => !isEsportsLeague(event.leagueName))
    .filter((event) => new Date(event.startingOn).getTime() > cutoff)
    .sort((a, b) => a.startingOn.localeCompare(b.startingOn));

  if (events.length) cache.set(cacheKey, { events, at: Date.now() });
  return events.length ? events : (cached?.events ?? []);
}

type WatchInput = {
  entityType?: "team" | "player" | "league";
  name: string;
  league?: string | null;
  country?: string | null;
  sport?: string | null;
  limit?: number | null;
  /** Sveper samtliga sportsidor hos varje bolag, även när sporten kan gissas.
   *  Används för kort som saknar kommande match så att ingen match missas. */
  thorough?: boolean;
};

export function matchesSwedishBooksEvent(event: BookEvent, input: WatchInput) {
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

function toUpcomingEvent(event: BookEvent): UpcomingEvent {
  return {
    external_id: `${event.bookId}:${event.home}-${event.away}-${event.startingOn}`,
    event_name: event.eventName,
    home: event.home,
    away: event.away,
    home_score: null,
    away_score: null,
    status: "Kommande",
    league: event.leagueName ?? undefined,
    venue: undefined,
    timestamp: event.startingOn,
  };
}

/**
 * Sveper samtliga svenska spelsidor parallellt och returnerar matcher som hör
 * till bevakningen. Sidor som blockerar eller saknar data hoppas tyst över.
 */
export async function fetchSwedishBooksScheduleForWatch(
  input: WatchInput,
): Promise<UpcomingEvent[]> {
  const limit = Math.min(Math.max(input.limit ?? 20, 1), 100);
  const now = Date.now();
  const sport = input.thorough ? null : requestedSport(input);

  const results = await Promise.all(BOOKS.map((book) => fetchBook(book, sport).catch(() => [])));

  const seen = new Set<string>();
  return results
    .flat()
    .filter((event) => matchesSwedishBooksEvent(event, input))
    .map(toUpcomingEvent)
    .filter((event) => {
      const at = new Date(event.timestamp as string).getTime();
      if (!Number.isFinite(at) || at <= now) return false;
      const key = `${event.home}|${event.away}|${event.timestamp}`.toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .sort((a, b) => String(a.timestamp).localeCompare(String(b.timestamp)))
    .slice(0, limit);
}
