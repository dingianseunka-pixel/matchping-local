import type { UpcomingEvent } from "./sports-types";
import { eventParticipantsIdentity } from "./event-dedupe";
import { nameScore } from "./fuzzy-name";


export type MatchResultLookup = {
  externalId: string;
  home: string;
  away: string;
  timestamp: string;
  league?: string | null;
  sport?: string | null;
  sourceUrl?: string | null;
};

type SportsDbEvent = Record<string, string | null>;

type EspnEvent = {
  id?: string;
  date?: string;
  name?: string;
  competitions?: Array<{
    competitors?: Array<{
      homeAway?: string;
      score?: number | string | { value?: number | string; displayValue?: string };
      team?: { displayName?: string; name?: string };
    }>;
    status?: { type?: { completed?: boolean; description?: string; name?: string } };
  }>;
};

type EspnTennisCompetition = {
  id?: string;
  date?: string;
  startDate?: string;
  status?: { type?: { completed?: boolean; description?: string; name?: string } };
  competitors?: Array<{
    homeAway?: string;
    order?: number;
    winner?: boolean;
    athlete?: { displayName?: string; fullName?: string; shortName?: string };
  }>;
};

type EspnTennisEvent = {
  groupings?: Array<{ competitions?: EspnTennisCompetition[] }>;
};

type ApiFootballFixture = {
  fixture?: {
    id?: number;
    date?: string;
    status?: { long?: string; short?: string };
    venue?: { name?: string };
  };
  league?: { name?: string };
  teams?: {
    home?: { name?: string };
    away?: { name?: string };
  };
  goals?: { home?: number | null; away?: number | null };
  score?: { fulltime?: { home?: number | null; away?: number | null } };
};

type LiveScoreEvent = {
  Eid?: string;
  Esd?: number | string;
  Eps?: string;
  Tr1?: number | string | null;
  Tr2?: number | string | null;
  T1?: Array<{ Nm?: string }>;
  T2?: Array<{ Nm?: string }>;
};

type LiveScoreStage = {
  Snm?: string;
  Cnm?: string;
  Events?: LiveScoreEvent[];
};

function normalize(value: string | null | undefined) {
  return (value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/\b(fc|cf|sc|club|team)\b/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

function sameName(left: string, right: string) {
  const a = normalize(left);
  const b = normalize(right);
  if (!a || !b) return false;
  if (a === b) return true;
  if (a.length >= 5 && b.includes(a)) return true;
  if (b.length >= 5 && a.includes(b)) return true;
  const aTokens = a.split(" ").filter((token) => token.length > 1);
  const bTokens = new Set(b.split(" ").filter((token) => token.length > 1));
  return aTokens.length > 0 && aTokens.every((token) => bTokens.has(token));
}

function htmlText(value: string) {
  return value
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;|&#160;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&#x27;|&#39;/gi, "'")
    .replace(/&quot;/gi, '"')
    .replace(/\s+/g, " ")
    .trim();
}

function searchDate(timestamp: string) {
  const date = new Date(timestamp);
  if (!Number.isFinite(date.getTime())) return "";
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}-${String(date.getUTCDate()).padStart(2, "0")}`;
}

/**
 * Last-resort lookup for regional leagues absent from the normal feeds.
 * SofaScore, AiScore and other score providers expose completed results in
 * their public search snippets even when their APIs reject server requests.
 * A result is accepted only from an explicit completion phrase and when both
 * participants occur in that same snippet, avoiding H2H/prediction scores.
 */
async function fetchIndexedResult(match: MatchResultLookup): Promise<UpcomingEvent | null> {
  const date = searchDate(match.timestamp);
  if (!date) return null;
  // Keep this broad: exact quotes plus "final score" can suppress freshly
  // indexed result pages, especially when a provider drops FC/W suffixes.
  const query = `${match.home} ${match.away} ${date} score`;
  try {
    let response = await fetch(`https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`, {
      headers: { "User-Agent": "Mozilla/5.0 (compatible; MatchPing/1.0)" },
      signal: AbortSignal.timeout(8_000),
    });
    // DuckDuckGo occasionally challenges data-centre IPs. Jina's public text
    // reader provides the same indexed snippets through a separate route.
    if (!response.ok || (response.headers.get("content-length") ?? "") === "0") return null;
    let html = await response.text();
    if (/anomaly\.js|bots use DuckDuckGo/i.test(html)) {
      response = await fetch(
        `https://r.jina.ai/https://lite.duckduckgo.com/html/?q=${encodeURIComponent(query)}`,
        { headers: { Accept: "text/plain" }, signal: AbortSignal.timeout(12_000) },
      );
      if (!response.ok) return null;
      html = await response.text();
    }
    const snippets = /class="result__snippet"/i.test(html)
      ? [...html.matchAll(/class="result__snippet"[^>]*>([\s\S]*?)<\/a>/gi)].map((item) => htmlText(item[1] ?? ""))
      : html.split(/\n(?=## |\[)/).map((item) => htmlText(item));
    for (const snippet of snippets) {
      if (!sameName(snippet, match.home) && !normalize(snippet).includes(normalize(match.home))) continue;
      if (!sameName(snippet, match.away) && !normalize(snippet).includes(normalize(match.away))) continue;
      if (!/(?:final score|match result is|result is|ended|full[ -]?time|complete(?:d)?)/i.test(snippet)) continue;
      const scoreMatch = snippet.match(/(?:final score|result is(?: as follows)?|ended|full[ -]?time)[^0-9]{0,30}(\d{1,2})\s*[-:]\s*(\d{1,2})/i);
      if (!scoreMatch) continue;
      const homeScore = Number(scoreMatch[1]);
      const awayScore = Number(scoreMatch[2]);
      if (!Number.isFinite(homeScore) || !Number.isFinite(awayScore)) continue;
      return {
        external_id: `indexed:${match.externalId}`,
        event_name: `${match.home} vs ${match.away}`,
        home: match.home,
        away: match.away,
        timestamp: match.timestamp,
        league: match.league ?? undefined,
        status: "Match Finished",
        home_score: homeScore,
        away_score: awayScore,
      };
    }
  } catch {
    // Search providers are deliberately best-effort; normal feeds still run.
  }
  return null;
}

/**
 * UFC:s egen sida lägger ofta in smeknamn mellan för- och efternamn medan
 * ESPN bara använder folkbokfört namn. För fighters räcker därför samma
 * första och sista namn (eller samma unika efternamn) även när mittendelen
 * skiljer sig. Den striktare lagmatchningen ovan används fortfarande för
 * övriga sporter.
 */
function sameFighter(left: string, right: string) {
  if (sameName(left, right)) return true;
  const a = normalize(left).split(" ").filter(Boolean);
  const b = normalize(right).split(" ").filter(Boolean);
  if (!a.length || !b.length) return false;
  const firstMatches = a[0] === b[0] || a[0]?.[0] === b[0]?.[0];
  const lastMatches = a.at(-1) === b.at(-1);
  if (a.length >= 2 && b.length >= 2 && firstMatches && lastMatches) return true;
  const last = a.at(-1);
  return Boolean(last && last.length >= 5 && lastMatches);
}

function matchesSides(target: MatchResultLookup, home: string, away: string) {
  return (
    (sameName(target.home, home) && sameName(target.away, away)) ||
    (sameName(target.home, away) && sameName(target.away, home))
  );
}

/**
 * Spelbolagen skriver lagnamn på sitt eget sätt ("Saint Louis City SC",
 * "NY Red Bulls", "Aek Aten") medan resultatkällorna använder officiella namn
 * ("St. Louis CITY SC", "Red Bull New York", "AEK Athens"). Den strikta
 * jämförelsen ovan missade dem, och matcherna låg kvar som öppna bett för
 * evigt. Därför poängsätts paret tolerant som sista utväg.
 */
function pairScore(target: MatchResultLookup, candidate: UpcomingEvent) {
  const straight =
    (nameScore(target.home, candidate.home ?? "") + nameScore(target.away, candidate.away ?? "")) /
    2;
  const reversed =
    (nameScore(target.home, candidate.away ?? "") + nameScore(target.away, candidate.home ?? "")) /
    2;
  return Math.max(straight, reversed);
}

function fuzzyPairHit(
  target: MatchResultLookup,
  candidates: UpcomingEvent[],
): UpcomingEvent | undefined {
  const targetTime = Date.parse(target.timestamp);
  if (!Number.isFinite(targetTime)) return undefined;
  const scored = candidates
    .map((candidate) => ({
      candidate,
      score: pairScore(target, candidate),
      distance: Math.abs(Date.parse(candidate.timestamp ?? "") - targetTime),
    }))
    .filter(
      ({ score, distance }) =>
        score >= 0.72 && Number.isFinite(distance) && distance <= 24 * 60 * 60 * 1000,
    )
    .sort((left, right) => right.score - left.score || left.distance - right.distance);
  const best = scored[0];
  if (!best) return undefined;
  // Samma match dyker upp från flera källor (ESPN, LiveScore, SportsDB) och de
  // träffarna får inte räknas som tvetydiga — det gjorde att inget alls
  // avräknades. Bara ett *annat* lagpar med nästan samma poäng gör oss osäkra.
  const runnerUp = scored.find(
    ({ candidate }) =>
      eventParticipantsIdentity(candidate) !== eventParticipantsIdentity(best.candidate),
  );
  // Ligger ett annat lagpar lika högt vinner den match som ligger närmast den
  // bettade starttiden; är även tiden lika nära avstår vi.
  if (runnerUp && best.score - runnerUp.score < 0.06 && runnerUp.distance <= best.distance)
    return undefined;


  return best.candidate;
}


function score(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  if (value && typeof value === "object") {
    const candidate = value as { value?: unknown; displayValue?: unknown };
    return score(candidate.value ?? candidate.displayValue);
  }
  return null;
}

async function getJson<T>(url: string): Promise<T | null> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 7000);
  try {
    const response = await fetch(url, {
      signal: controller.signal,
      headers: { accept: "application/json", "user-agent": "MatchPing/1.0" },
    });
    if (!response.ok) return null;
    return (await response.json()) as T;
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

async function getApiFootballFixtures(date: string): Promise<ApiFootballFixture[]> {
  const apiKey = process.env["API_SPORTS_KEY"];
  if (!apiKey) return [];
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12_000);
  try {
    const response = await fetch(
      `https://v3.football.api-sports.io/fixtures?date=${encodeURIComponent(date)}`,
      {
        signal: controller.signal,
        headers: { accept: "application/json", "x-apisports-key": apiKey },
      },
    );
    if (!response.ok) return [];
    const data = (await response.json()) as { response?: ApiFootballFixture[] };
    return data.response ?? [];
  } catch {
    return [];
  } finally {
    clearTimeout(timeout);
  }
}

function liveScoreTimestamp(value: number | string | undefined): string | null {
  const raw = String(value ?? "");
  const match = /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})$/.exec(raw);
  if (!match) return null;
  const [, year, month, day, hour, minute, second] = match;
  const timestamp = Date.UTC(
    Number(year),
    Number(month) - 1,
    Number(day),
    Number(hour),
    Number(minute),
    Number(second),
  );
  return Number.isFinite(timestamp) ? new Date(timestamp).toISOString() : null;
}

function liveScoreResult(event: LiveScoreEvent, stage: LiveScoreStage): UpcomingEvent | null {
  const home = event.T1?.[0]?.Nm ?? "";
  const away = event.T2?.[0]?.Nm ?? "";
  const homeScore = score(event.Tr1);
  const awayScore = score(event.Tr2);
  const timestamp = liveScoreTimestamp(event.Esd);
  const status = normalize(event.Eps);
  const completed = /^(ft|aet|pen|finished|final)$/.test(status);
  if (!home || !away || homeScore == null || awayScore == null || !timestamp || !completed)
    return null;
  return {
    external_id: `result:livescore:${event.Eid ?? event.Esd}`,
    event_name: `${home} vs ${away}`,
    home,
    away,
    home_score: homeScore,
    away_score: awayScore,
    status: event.Eps ?? "FT",
    league: [stage.Cnm, stage.Snm].filter(Boolean).join(" · ") || undefined,
    sport: "Soccer",
    timestamp,
  };
}

async function fetchLiveScoreResults(dates: Set<string>): Promise<UpcomingEvent[]> {
  const responses = await Promise.all(
    [...dates].map(async (date) => {
      const compactDate = date.replace(/-/g, "");
      const data = await getPlainJson<{ Stages?: LiveScoreStage[] }>(
        `https://prod-public-api.livescore.com/v1/api/app/date/soccer/${compactDate}/1`,
      );
      return (data?.Stages ?? []).flatMap((stage) =>
        (stage.Events ?? [])
          .map((event) => liveScoreResult(event, stage))
          .filter((event): event is UpcomingEvent => event != null),
      );
    }),
  );
  return responses.flat();
}

function dateKeys(timestamp: string) {
  const center = Date.parse(timestamp);
  if (!Number.isFinite(center)) return [];
  return [-2, -1, 0, 1, 2].map((offset) =>
    new Date(center + offset * 24 * 60 * 60 * 1000).toISOString().slice(0, 10),
  );
}

function sportsDbSport(sport: string | null | undefined) {
  const value = normalize(sport);
  if (/baseball|mlb/.test(value)) return "Baseball";
  if (/basket|nba|wnba/.test(value)) return "Basketball";
  if (/hockey|nhl/.test(value)) return "Ice Hockey";
  if (/american football|nfl/.test(value)) return "American Football";
  if (/tennis|atp|wta/.test(value)) return "Tennis";
  if (/soccer|fotboll|football/.test(value)) return "Soccer";
  return null;
}

function espnPath(league: string | null | undefined, sport: string | null | undefined) {
  const value = normalize(`${league ?? ""} ${sport ?? ""}`);
  if (/champions league/.test(value)) return "soccer/uefa.champions";
  if (/europa league/.test(value)) return "soccer/uefa.europa";
  if (/conference league/.test(value)) return "soccer/uefa.europa.conf";
  if (/la liga|spanish/.test(value)) return "soccer/esp.1";
  if (/premier league|english/.test(value)) return "soccer/eng.1";
  if (/bundesliga|german/.test(value)) return "soccer/ger.1";
  if (/serie a|italian/.test(value)) return "soccer/ita.1";
  if (/ligue 1|french/.test(value)) return "soccer/fra.1";
  if (/saudi|ksa/.test(value)) return "soccer/ksa.1";
  if (/j1|j league|j league|japan|japanese/.test(value)) return "soccer/jpn.1";
  if (/mls|major league soccer/.test(value)) return "soccer/usa.1";
  if (/mlb|baseball/.test(value)) return "baseball/mlb";
  if (/wnba/.test(value)) return "basketball/wnba";
  if (/nba/.test(value)) return "basketball/nba";
  if (/nhl|ice hockey/.test(value)) return "hockey/nhl";
  if (/nfl|american football/.test(value)) return "football/nfl";
  return null;
}

/**
 * Reservligor: saknar matchen liga/sport (vanligt när den kommer från en
 * spelbolagssida) frågar vi ändå de största serierna hos ESPN. Utan detta
 * blev slutresultatet borta så fort ligan inte kunde kännas igen.
 */
// ESPN:s samlade fotbollsflöde täcker alla serier på en och samma dag.
const FALLBACK_SOCCER_PATHS = ["soccer/all"];

const FALLBACK_US_PATHS = ["basketball/nba", "baseball/mlb", "hockey/nhl", "football/nfl"];

const BASKETBALL_PATHS = [
  "basketball/nba",
  "basketball/wnba",
  "basketball/mens-college-basketball",
  "basketball/womens-college-basketball",
];

function espnFallbackPaths(match: MatchResultLookup): string[] {
  const value = normalize(`${match.league ?? ""} ${match.sport ?? ""}`);
  // MMA hanteras av sin egen källa; tennis finns inte i det här flödet.
  if (/mma|ufc|bellator|pfl|fight|tennis|atp|wta/.test(value)) return [];
  if (/basket|nba|wnba|euroleague|eurocup|ncaa|acb/.test(value)) return BASKETBALL_PATHS;
  if (/hockey|baseball|nhl|mlb|nfl/.test(value)) return FALLBACK_US_PATHS;
  // Allt annat (även okänd liga) slås upp i det samlade fotbollsflödet.
  return value ? FALLBACK_SOCCER_PATHS : [...FALLBACK_SOCCER_PATHS, ...FALLBACK_US_PATHS];
}

function sportsDbResult(row: SportsDbEvent): UpcomingEvent | null {
  const homeScore = score(row.intHomeScore);
  const awayScore = score(row.intAwayScore);
  const home = row.strHomeTeam ?? "";
  const away = row.strAwayTeam ?? "";
  const rawTimestamp = row.strTimestamp;
  const status = normalize(row.strStatus);
  const completed =
    /finished|final|match finished|after extra time|after penalties|^ft$|^aet$|^pen$/.test(status);
  if (!home || !away || homeScore == null || awayScore == null || !rawTimestamp || !completed)
    return null;
  const parsed = Date.parse(rawTimestamp.endsWith("Z") ? rawTimestamp : `${rawTimestamp}Z`);
  if (!Number.isFinite(parsed)) return null;
  return {
    external_id: `result:sdb:${row.idEvent ?? `${home}-${away}-${rawTimestamp}`}`,
    event_name: `${home} vs ${away}`,
    home,
    away,
    home_score: homeScore,
    away_score: awayScore,
    status: row.strStatus ?? "Finished",
    league: row.strLeague ?? undefined,
    sport: row.strSport ?? undefined,
    venue: row.strVenue ?? undefined,
    timestamp: new Date(parsed).toISOString(),
  };
}

function espnResult(event: EspnEvent, path: string): UpcomingEvent | null {
  const competition = event.competitions?.[0];
  const homeRow = competition?.competitors?.find((row) => row.homeAway === "home");
  const awayRow = competition?.competitors?.find((row) => row.homeAway === "away");
  const home = homeRow?.team?.displayName ?? homeRow?.team?.name ?? "";
  const away = awayRow?.team?.displayName ?? awayRow?.team?.name ?? "";
  const homeScore = score(homeRow?.score);
  const awayScore = score(awayRow?.score);
  const parsed = event.date ? Date.parse(event.date) : Number.NaN;
  if (
    !home ||
    !away ||
    homeScore == null ||
    awayScore == null ||
    !Number.isFinite(parsed) ||
    competition?.status?.type?.completed !== true
  )
    return null;
  return {
    external_id: `result:espn:${path}:${event.id ?? event.date}`,
    event_name: `${home} vs ${away}`,
    home,
    away,
    home_score: homeScore,
    away_score: awayScore,
    status: competition?.status?.type?.description ?? competition?.status?.type?.name ?? "Final",
    league: path,
    timestamp: new Date(parsed).toISOString(),
  };
}

/** Sant för MMA/UFC-bevakningar – de saknar mållista och avgörs på vinnare. */
function isMma(match: MatchResultLookup) {
  return /mma|ufc|bellator|pfl|fight/.test(normalize(`${match.sport ?? ""} ${match.league ?? ""}`));
}

function isTennis(match: MatchResultLookup) {
  return /tennis|atp|wta/.test(normalize(`${match.sport ?? ""} ${match.league ?? ""}`));
}

type EspnMmaEvent = {
  competitions?: Array<{
    id?: string;
    date?: string;
    status?: { type?: { completed?: boolean; description?: string } };
    competitors?: Array<{
      order?: number;
      winner?: boolean;
      athlete?: { displayName?: string; fullName?: string; shortName?: string };
    }>;
  }>;
};

/**
 * ESPN listar varje fight som en egen "competition" inom galan. Vinnaren
 * markeras med `winner: true`, så resultatet blir 1–0 för den som vann.
 */
function mmaResults(events: EspnMmaEvent[], league: string): UpcomingEvent[] {
  const out: UpcomingEvent[] = [];
  for (const event of events) {
    for (const competition of event.competitions ?? []) {
      const sorted = [...(competition.competitors ?? [])].sort(
        (left, right) => (left.order ?? 0) - (right.order ?? 0),
      );
      const [first, second] = sorted;
      const home = first?.athlete?.displayName ?? first?.athlete?.fullName ?? "";
      const away = second?.athlete?.displayName ?? second?.athlete?.fullName ?? "";
      const decided = first?.winner === true || second?.winner === true;
      const parsed = competition.date ? Date.parse(competition.date) : Number.NaN;
      if (!home || !away || !decided || !Number.isFinite(parsed)) continue;
      out.push({
        external_id: `result:espn-mma:${competition.id ?? `${home}-${away}`}`,
        event_name: `${home} vs ${away}`,
        home,
        away,
        home_score: first?.winner ? 1 : 0,
        away_score: second?.winner ? 1 : 0,
        status: competition.status?.type?.description ?? "Final",
        league,
        sport: "MMA",
        timestamp: new Date(parsed).toISOString(),
      });
    }
  }
  return out;
}

/** ESPN blockerar egna user-agents, så MMA-svaren hämtas utan extra headers. */
async function getPlainJson<T>(url: string): Promise<T | null> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) return null;
    return (await response.json()) as T;
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

async function fetchMmaResults(dates: Set<string>): Promise<UpcomingEvent[]> {
  const leagues = ["ufc", "pfl", "bellator"];
  const responses = await Promise.all(
    [...dates].flatMap((date) =>
      leagues.map(async (league) => {
        const data = await getPlainJson<{ events?: EspnMmaEvent[] }>(
          `https://site.api.espn.com/apis/site/v2/sports/mma/${league}/scoreboard?dates=${date}`,
        );
        return mmaResults(data?.events ?? [], league.toUpperCase());
      }),
    ),
  );
  return responses.flat();
}

function tennisResults(events: EspnTennisEvent[], tour: string): UpcomingEvent[] {
  const results: UpcomingEvent[] = [];
  for (const event of events) {
    for (const grouping of event.groupings ?? []) {
      for (const competition of grouping.competitions ?? []) {
        if (!competition.status?.type?.completed) continue;
        const competitors = [...(competition.competitors ?? [])].sort(
          (left, right) => (left.order ?? 0) - (right.order ?? 0),
        );
        const homeRow = competitors.find((row) => row.homeAway === "home") ?? competitors[0];
        const awayRow = competitors.find((row) => row.homeAway === "away") ?? competitors[1];
        const home = homeRow?.athlete?.displayName ?? homeRow?.athlete?.fullName ?? "";
        const away = awayRow?.athlete?.displayName ?? awayRow?.athlete?.fullName ?? "";
        const playedAt = competition.date ?? competition.startDate;
        const parsed = playedAt ? Date.parse(playedAt) : Number.NaN;
        const decided = homeRow?.winner === true || awayRow?.winner === true;
        if (!home || !away || !decided || !Number.isFinite(parsed)) continue;
        results.push({
          external_id: `result:espn-tennis:${competition.id ?? `${home}-${away}-${playedAt}`}`,
          event_name: `${home} vs ${away}`,
          home,
          away,
          home_score: homeRow?.winner ? 1 : 0,
          away_score: awayRow?.winner ? 1 : 0,
          status: competition.status?.type?.description ?? "Final",
          league: tour.toUpperCase(),
          sport: "Tennis",
          timestamp: new Date(parsed).toISOString(),
        });
      }
    }
  }
  return results;
}

async function fetchTennisResults(dates: Set<string>): Promise<UpcomingEvent[]> {
  const tours = ["atp", "wta"];
  const responses = await Promise.all(
    [...dates].flatMap((date) =>
      tours.map(async (tour) => {
        const data = await getPlainJson<{ events?: EspnTennisEvent[] }>(
          `https://site.api.espn.com/apis/site/v2/sports/tennis/${tour}/scoreboard?dates=${date}`,
        );
        return tennisResults(data?.events ?? [], tour);
      }),
    ),
  );
  const results = responses.flat();
  if (results.length) return results;

  // ATP/WTA-flödet saknar mindre ITF- och Challenger-turneringar. ESPN:s
  // gemensamma tennisflöde innehåller dem och används därför som bred reserv.
  const allResponses = await Promise.all(
    [...dates].map(async (date) => {
      const data = await getPlainJson<{ events?: EspnTennisEvent[] }>(
        `https://site.api.espn.com/apis/site/v2/sports/tennis/scoreboard?dates=${date}&limit=1000`,
      );
      return tennisResults(data?.events ?? [], "tennis");
    }),
  );
  return allResponses.flat();
}

function apiFootballResult(row: ApiFootballFixture): UpcomingEvent | null {
  const home = row.teams?.home?.name ?? "";
  const away = row.teams?.away?.name ?? "";
  const homeScore = score(row.goals?.home ?? row.score?.fulltime?.home);
  const awayScore = score(row.goals?.away ?? row.score?.fulltime?.away);
  const parsed = row.fixture?.date ? Date.parse(row.fixture.date) : Number.NaN;
  const status = row.fixture?.status?.short ?? "";
  if (
    !home ||
    !away ||
    homeScore == null ||
    awayScore == null ||
    !Number.isFinite(parsed) ||
    !["FT", "AET", "PEN"].includes(status)
  )
    return null;
  return {
    external_id: `result:api-football:${row.fixture?.id ?? row.fixture?.date}`,
    event_name: `${home} vs ${away}`,
    home,
    away,
    home_score: homeScore,
    away_score: awayScore,
    status: row.fixture?.status?.short ?? row.fixture?.status?.long ?? "Finished",
    league: row.league?.name,
    sport: "Soccer",
    venue: row.fixture?.venue?.name,
    timestamp: new Date(parsed).toISOString(),
  };
}

export async function resolveMatchResults(matches: MatchResultLookup[]): Promise<UpcomingEvent[]> {
  const pending = matches.filter((match) => Date.parse(match.timestamp) <= Date.now()).slice(0, 20);
  if (!pending.length) return [];

  const sportsDbQueries = new Map<string, string>();
  const espnQueries = new Set<string>();
  const apiFootballDates = new Set<string>();
  const liveScoreDates = new Set<string>();
  const mmaDates = new Set<string>();
  const tennisDates = new Set<string>();
  const officialUfcUrls = new Map<string, string>();
  for (const match of pending) {
    const sport = sportsDbSport(match.sport);
    // Matcher från egna källor saknar ofta sport/liga. Är sporten okänd
    // frågar vi MMA-källan ändå – annars avräknas aldrig UFC-galor som
    // lagts in manuellt.
    const maybeMma = isMma(match) || sport === null;
    if (match.sourceUrl && /^https?:\/\/(?:www\.)?ufc\.com\/event\//i.test(match.sourceUrl)) {
      officialUfcUrls.set(match.sourceUrl, match.home);
    }
    for (const date of dateKeys(match.timestamp)) {
      sportsDbQueries.set(
        `${date}|${sport ?? ""}`,
        sport
          ? `https://www.thesportsdb.com/api/v1/json/3/eventsday.php?d=${date}&s=${encodeURIComponent(sport)}`
          : `https://www.thesportsdb.com/api/v1/json/3/eventsday.php?d=${date}`,
      );
      // API-Football täcker i princip all fotboll i världen. Saknas sporten
      // frågar vi den ändå – annars tappas resultatet för matcher som kommer
      // från spelbolagskällor utan sport-/ligaetikett.
      if (sport === "Soccer" || sport === null) apiFootballDates.add(date);
      if (sport === "Soccer" || sport === null) liveScoreDates.add(date);
      if (maybeMma) mmaDates.add(date.replace(/-/g, ""));
      if (isTennis(match)) tennisDates.add(date.replace(/-/g, ""));
    }
    const path = espnPath(match.league, match.sport);
    const near = dateKeys(match.timestamp).slice(1, 4);
    if (sport === "Basketball") {
      // Ett bookmakerkort kan bara säga "Basket" även när matchen tillhör
      // WNBA eller college. Fråga därför samtliga breda ESPN-flöden och låt
      // deltagarnamn + tid avgöra träffen. TheSportsDB täcker övriga ligor.
      for (const fallback of BASKETBALL_PATHS) {
        for (const date of dateKeys(match.timestamp)) {
          espnQueries.add(`${fallback}|${date.replace(/-/g, "")}`);
        }
      }
    }
    if (path) {
      for (const date of dateKeys(match.timestamp))
        espnQueries.add(`${path}|${date.replace(/-/g, "")}`);
      // Ligagissningen kan vara fel (samma lagnamn finns i flera serier).
      // Samlade fotbollsflödet fångar upp matchen ändå.
      if (path.startsWith("soccer/")) {
        for (const date of near) espnQueries.add(`soccer/all|${date.replace(/-/g, "")}`);
      }
    } else {
      // Okänd liga: fråga det samlade flödet dagen före/under/efter.
      for (const fallback of espnFallbackPaths(match)) {
        for (const date of near) espnQueries.add(`${fallback}|${date.replace(/-/g, "")}`);
      }
    }
  }

  const [
    directSportsDbResponses,
    sportsDbResponses,
    espnResponses,
    apiFootballResponses,
    liveScoreCandidates,
    mmaCandidates,
    tennisCandidates,
    officialUfcCandidates,
  ] = await Promise.all([
    Promise.all(
      pending.map((match) =>
        getJson<{ event?: SportsDbEvent[] | null }>(
          `https://www.thesportsdb.com/api/v1/json/3/searchevents.php?e=${encodeURIComponent(`${match.home} vs ${match.away}`)}`,
        ),
      ),
    ),
    Promise.all(
      [...sportsDbQueries.values()].map((url) => getJson<{ events?: SportsDbEvent[] | null }>(url)),
    ),
    Promise.all(
      [...espnQueries].slice(0, 150).map(async (key) => {
        const [path, date] = key.split("|");
        const data = await getPlainJson<{ events?: EspnEvent[] }>(
          `https://site.api.espn.com/apis/site/v2/sports/${path}/scoreboard?dates=${date}&limit=500`,
        );
        return { path, events: data?.events ?? [] };
      }),
    ),

    Promise.all([...apiFootballDates].map((date) => getApiFootballFixtures(date))),
    fetchLiveScoreResults(liveScoreDates),
    fetchMmaResults(mmaDates),
    fetchTennisResults(tennisDates),
    Promise.all(
      [...officialUfcUrls].map(async ([url, name]) => {
        try {
          const { fetchSourcePage } = await import("./source-page.server");
          return (await fetchSourcePage(url, name)).events.filter(
            (event) => event.home_score != null && event.away_score != null,
          );
        } catch {
          return [];
        }
      }),
    ).then((groups) => groups.flat()),
  ]);

  const candidates = [
    ...directSportsDbResponses.flatMap((response) => response?.event ?? []).map(sportsDbResult),
    ...sportsDbResponses.flatMap((response) => response?.events ?? []).map(sportsDbResult),
    ...espnResponses.flatMap(({ path, events }) => events.map((event) => espnResult(event, path))),
    ...apiFootballResponses.flatMap((fixtures) => fixtures).map(apiFootballResult),
    ...liveScoreCandidates,
    ...mmaCandidates,
    ...tennisCandidates,
    ...officialUfcCandidates.map((event) => ({ ...event, sport: event.sport ?? "MMA" })),
  ].filter((event): event is UpcomingEvent => event != null);

  if (process.env["MATCH_RESULT_DEBUG"]) {
    console.log("[match-results]", {
      espnQueries: espnQueries.size,
      espnEvents: espnResponses.reduce((sum, r) => sum + r.events.length, 0),
      sdb: sportsDbResponses.filter(Boolean).length,
      apiFootball: apiFootballResponses.reduce((sum, f) => sum + f.length, 0),
      liveScore: liveScoreCandidates.length,
      candidates: candidates.length,
    });
  }

  const mmaOnly = candidates.filter((candidate) => normalize(candidate.sport) === "mma");

  const resolved: UpcomingEvent[] = [];
  for (const target of pending) {
    const targetTime = Date.parse(target.timestamp);
    let hit: UpcomingEvent | undefined = candidates
      .filter((candidate) => matchesSides(target, candidate.home, candidate.away))
      .map((candidate) => ({
        candidate,
        distance: Math.abs(Date.parse(candidate.timestamp ?? "") - targetTime),
      }))
      .filter(({ distance }) => Number.isFinite(distance) && distance <= 24 * 60 * 60 * 1000)
      .sort((left, right) => left.distance - right.distance)[0]?.candidate;
    // MMA-fallback: galor läggs ofta in från egna källor med avrundad tid och
    // annan stavning på motståndaren. Räcker det med att en av fighterna
    // matchar entydigt inom 48 timmar avräknas fighten ändå.
    if (!hit) {
      const near = mmaOnly
        .map((candidate) => ({
          candidate,
          distance: Math.abs(Date.parse(candidate.timestamp ?? "") - targetTime),
        }))
        .filter(({ distance }) => Number.isFinite(distance) && distance <= 72 * 60 * 60 * 1000)
        .filter(
          ({ candidate }) =>
            sameFighter(target.home, candidate.home) ||
            sameFighter(target.home, candidate.away) ||
            sameFighter(target.away, candidate.home) ||
            sameFighter(target.away, candidate.away),
        )
        .sort((left, right) => left.distance - right.distance);
      if (near.length && (near.length === 1 || near[0]!.distance < near[1]!.distance))
        hit = near[0]!.candidate;
    }
    // Tolerant namnjämförelse innan vi går ut på webbsök: samma match men
    // annan stavning av lagnamnet får inte bli ett evigt öppet bett.
    if (!hit) hit = fuzzyPairHit(target, candidates);

    // Keep the exact identity used by the card. Provider names often differ
    // (abbreviations, translated names or sponsor suffixes), which previously
    // caused a resolved score to be returned but never attached to its row.
    if (hit) {
      // Källan kan ha lagen i omvänd ordning mot kortet. Byts namnen måste
      // resultatet byta plats också, annars avräknas bettet åt fel håll.
      const straight =
        (sameFighter(target.home, hit.home) ? 1 : 0) + (sameFighter(target.away, hit.away) ? 1 : 0);
      const reversed =
        (sameFighter(target.home, hit.away) ? 1 : 0) + (sameFighter(target.away, hit.home) ? 1 : 0);
      const flipped = reversed > straight;

      resolved.push({
        ...hit,
        external_id: target.externalId,
        event_name: `${target.home} vs ${target.away}`,
        home: target.home,
        away: target.away,
        home_score: flipped ? hit.away_score : hit.home_score,
        away_score: flipped ? hit.home_score : hit.away_score,
        timestamp: target.timestamp,
        league: target.league ?? hit.league,
        sport: target.sport ?? hit.sport,
      });
    }
  }

  // Webbsökningen kan ta flera sekunder per match. Tidigare kördes den en i
  // taget i loopen ovan, vilket gjorde att avräkningsjobbet hann få timeout
  // och lämnade resten som "Ej avgjord". Kör alla återstående parallellt.
  const providerDone = new Set(resolved.map((event) => event.external_id));
  const indexedTargets = pending.filter((match) => !providerDone.has(match.externalId));
  const indexedHits = await Promise.all(
    indexedTargets.map(async (target) => ({
      target,
      hit: await fetchIndexedResult(target),
    })),
  );
  for (const { target, hit } of indexedHits) {
    if (!hit) continue;
    const straight =
      (sameFighter(target.home, hit.home) ? 1 : 0) +
      (sameFighter(target.away, hit.away) ? 1 : 0);
    const reversed =
      (sameFighter(target.home, hit.away) ? 1 : 0) +
      (sameFighter(target.away, hit.home) ? 1 : 0);
    const flipped = reversed > straight;
    resolved.push({
      ...hit,
      external_id: target.externalId,
      event_name: `${target.home} vs ${target.away}`,
      home: target.home,
      away: target.away,
      home_score: flipped ? hit.away_score : hit.home_score,
      away_score: flipped ? hit.home_score : hit.away_score,
      timestamp: target.timestamp,
      league: target.league ?? hit.league,
      sport: target.sport ?? hit.sport,
    });
  }

  // Sista utvägen: de svenska spelsidornas resultatlistor. De täcker lokala
  // serier och bokmakarnamn som de vanliga resultatkällorna missar, så inga
  // avslutade matcher blir kvar som öppna bett.
  const done = new Set(resolved.map((event) => event.external_id));
  const unresolved = pending.filter((match) => !done.has(match.externalId));
  if (unresolved.length) {
    try {
      const { fetchSwedishBookResults } = await import("./book-results.server");
      resolved.push(...(await fetchSwedishBookResults(unresolved.slice(0, 20))));
    } catch {
      /* bokmakarsvepet är best-effort */
    }
  }
  return resolved;
}

