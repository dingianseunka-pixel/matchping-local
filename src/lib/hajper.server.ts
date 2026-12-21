import type { UpcomingEvent } from "./sports-types";
import { dedupeEvents } from "./event-dedupe";
import { participantIdentityMatches } from "./watch-event-context";
import {
  countryIdentityMatches,
  leagueIdentityMatches,
  sportIdentityMatches,
} from "./league-identity";

const SEARCH_URL = "https://www.hajper.com/sportsbook-search-service/public/search";
const SEO_URL = "https://www.hajper.com/sportsbook-api/api/events/seo";
export const HAJPER_SPORTSBOOK_URL = "https://www.hajper.com/sv/sportsbook";

type SeoEvent = {
  id: number;
  eventName?: string | null;
  sportId?: number | null;
  sportName?: string | null;
  leagueId?: number | null;
  regionName?: string | null;
  leagueName?: string | null;
  startingOn?: string | null;
  homeParticipantName?: string | null;
  awayParticipantName?: string | null;
};

const NORMALIZE_REPLACEMENTS: Array<[RegExp, string]> = [
  [/\buefa\b/g, " "],
  [/\blaliga\b/g, " la liga "],
  [/\beuropa\b/g, " europe "],
  [/\bint\s+klubb\b|\binternational\s+clubs?\b|\beurope\b/g, " intlclub "],
  [/\busa\b|\bu\s*s\s*a\b|\bunited\s+states\b|\bamerica\b|\bamerican\b/g, " usa "],
  [/\bspanien\b|\bspain\b|\bspanish\b/g, " spain "],
  [/\bengland\b|\benglish\b/g, " england "],
  [/\btyskland\b|\bgermany\b|\bgerman\b/g, " germany "],
  [/\bitalien\b|\bitaly\b|\bitalian\b/g, " italy "],
  [/\bfrankrike\b|\bfrance\b|\bfrench\b/g, " france "],
  [/\bportugal\b|\bportuguese\b/g, " portugal "],
  [/\bnederlander(?:na)?\b|\bnetherlands\b|\bdutch\b/g, " netherlands "],
  [/\bturkiet\b|\bturkey\b|\bturkish\b/g, " turkey "],
  [/\becuadorian\b/g, " ecuador "],
  [/\bfotboll\b|\bsoccer\b|\bfootball\b/g, " soccer "],
  [/\bbaseboll\b|\bbaseball\b/g, " baseball "],
  [/\bbasket\b|\bbasketball\b/g, " basketball "],
];

function normalize(v: string) {
  let out = v
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\([^)]*\)/g, " ");
  for (const [pattern, replacement] of NORMALIZE_REPLACEMENTS)
    out = out.replace(pattern, replacement);
  return out
    .replace(/\b(fc|cf|sc|ac|afc|if|bk|club|team|the)\b/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function tokens(v: string) {
  return normalize(v)
    .split(" ")
    .filter((t) => t.length > 2);
}

function similarity(a: string, b: string) {
  const ta = tokens(a);
  const tb = tokens(b);
  if (!ta.length || !tb.length) return 0;
  const hits = ta.filter((t) => tb.some((o) => o === t || o.includes(t) || t.includes(o)));
  return hits.length / Math.max(ta.length, tb.length);
}

function normalizedRaw(v: string) {
  return v
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

type HajperLeagueRef = { sportId: number; leagueId: number };

function hasAny(text: string, values: string[]) {
  return values.some((value) => text.includes(value));
}

function uniqueLeagueRefs(refs: HajperLeagueRef[]) {
  return Array.from(new Map(refs.map((ref) => [`${ref.sportId}:${ref.leagueId}`, ref])).values());
}

/**
 * Vissa ligor heter något annat hos Hajper än i våra kort. Koppla dem direkt
 * till Hajpers liga-id så vi inte råkar ta fel liga eller får tomma tabeller.
 */
function canonicalHajperLeagueRefs(input: {
  entityType?: "team" | "player" | "league";
  name: string;
  league?: string | null;
  country?: string | null;
  sport?: string | null;
}): HajperLeagueRef[] {
  const text = normalize(
    [input.name, input.league, input.country, input.sport].filter(Boolean).join(" "),
  );
  const raw = normalizedRaw([input.name, input.league].filter(Boolean).join(" "));
  const refs: HajperLeagueRef[] = [];

  if (hasAny(text, ["england premier league", "english premier league"]))
    refs.push({ sportId: 1, leagueId: 134 });
  else if (text.includes("scotland premier league") || text.includes("scottish premier league"))
    refs.push({ sportId: 1, leagueId: 508 });
  else if (text.includes("premier league") && text.includes("england"))
    refs.push({ sportId: 1, leagueId: 134 });

  if (text.includes("champions league")) refs.push({ sportId: 1, leagueId: 501 });
  if (
    raw.includes("europa league") ||
    text.includes("europe league") ||
    text.includes("europa league")
  )
    refs.push({ sportId: 1, leagueId: 610 });
  if (text.includes("la liga")) refs.push({ sportId: 1, leagueId: 171 });
  if (
    text.includes("serie a") &&
    (text.includes("italy") || text.includes("italian") || !text.includes("brazil"))
  )
    refs.push({ sportId: 1, leagueId: 148 });
  if (text.includes("bundesliga") && !text.includes("austria"))
    refs.push({ sportId: 1, leagueId: 102 });
  if (text.includes("ligue 1") || text.includes("france ligue"))
    refs.push({ sportId: 1, leagueId: 395 });

  if (raw === "mlb" || text.includes("major league baseball") || text.includes("mlb"))
    refs.push({ sportId: 12, leagueId: 14 });
  if (text.includes("nippon professional baseball") || text.includes("npb"))
    refs.push({ sportId: 12, leagueId: 469 });
  if (raw === "b league" || raw === "b league" || text.includes("b league"))
    refs.push({ sportId: 2, leagueId: 883 });

  return uniqueLeagueRefs(refs);
}

function withCanonicalContext(input: {
  entityType?: "team" | "player" | "league";
  name: string;
  league?: string | null;
  country?: string | null;
  sport?: string | null;
}) {
  const rawName = normalizedRaw(input.name);
  if (input.entityType === "team" && (rawName === "barcelona" || rawName === "fc barcelona")) {
    return {
      ...input,
      league: input.league || "LaLiga",
      country: input.country || "Spain",
      sport: input.sport || "Soccer",
    };
  }
  if (input.entityType === "league") {
    const text = normalize([input.name, input.league].filter(Boolean).join(" "));
    if (text.includes("champions league")) {
      return {
        ...input,
        league: "Champions League",
        country: "Int Klubb",
        sport: input.sport || "Soccer",
      };
    }
    if (
      rawName.includes("europa league") ||
      text.includes("europe league") ||
      text.includes("europa league")
    ) {
      return {
        ...input,
        league: "Europa League",
        country: "Int Klubb",
        sport: input.sport || "Soccer",
      };
    }
    if (text.includes("england premier league") || text.includes("english premier league")) {
      return {
        ...input,
        league: "Premier League",
        country: "England",
        sport: input.sport || "Soccer",
      };
    }
    if (rawName === "mlb" || text.includes("major league baseball")) {
      return { ...input, league: "MLB", country: "USA", sport: "Baseball" };
    }
    if (text.includes("nippon professional baseball") || text.includes("npb")) {
      return { ...input, league: "NPB", country: "Japan", sport: "Baseball" };
    }
    if (rawName === "b league" || text.includes("b league")) {
      return { ...input, league: "B-League", country: "Japan", sport: "Basketball" };
    }
  }
  return input;
}

function eventUrl(ev: SeoEvent) {
  const slug = (value: string) =>
    value
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9()]+/g, "-")
      .replace(/^-+|-+$/g, "");
  const sport = slug(ev.sportName ?? "sport");
  const league = slug([ev.regionName, ev.leagueName].filter(Boolean).join(" ") || "liga");
  const participants = slug(
    [ev.homeParticipantName, ev.awayParticipantName].filter(Boolean).join(" ") ||
      ev.eventName ||
      "match",
  );

  // Hajpers klientrouter kräver hela sport- och ligakedjan för att öppna
  // eventpanelen. Den korta /event/<id>-adressen landar på sportsbokens start.
  if (ev.sportId && ev.leagueId) {
    return `https://www.hajper.com/sv/sportsbook/sport/${ev.sportId}-${sport}/leagues/${ev.leagueId}-${league}/events/${ev.id}-${participants}`;
  }
  return `${HAJPER_SPORTSBOOK_URL}?overlay=search&searchQuery=${encodeURIComponent(ev.eventName ?? participants)}`;
}

const HEADERS = {
  accept: "application/json, text/plain, */*",
  "accept-language": "sv-SE,sv;q=0.9,en;q=0.8",
  "user-agent":
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
  referer: "https://www.hajper.com/sv/sportsbook",
};

async function fetchText(
  url: string,
  timeoutMs: number,
  extraHeaders?: Record<string, string>,
): Promise<string | null> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      headers: { ...HEADERS, ...(extraHeaders ?? {}) },
    });
    if (!res.ok) return null;
    return await res.text();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}


function parse(text: string | null): unknown | null {
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/**
 * Hajper ligger bakom Cloudflare och blockerar ibland anrop från vår
 * serverruntime. Vi minns vilken källa som senast fungerade och använder den
 * först – annars sköt vi iväg fyra anrop per uppslag, vilket gjorde
 * masshämtningen av ligor extremt långsam (minuter i stället för sekunder).
 */
let preferredSource = 0;

async function getJson(url: string, timeoutMs = 8000): Promise<unknown | null> {
  const encoded = encodeURIComponent(url);
  const sources: Array<() => Promise<string | null>> = [
    () => fetchText(url, timeoutMs),
    // Hajper svarar 403 på anrop från vår serverruntime (Cloudflare-skydd).
    // r.jina.ai hämtar sidan åt oss och returnerar rå JSON.
    () =>
      fetchText(`https://r.jina.ai/${url}`, timeoutMs + 6000, {
        "x-respond-with": "text",
        accept: "text/plain, application/json, */*",
      }),
    () => fetchText(`https://api.allorigins.win/raw?url=${encoded}`, timeoutMs + 4000),
    () => fetchText(`https://api.codetabs.com/v1/proxy/?quest=${encoded}`, timeoutMs + 4000),
    async () => {
      const wrapped = parse(
        await fetchText(`https://api.allorigins.win/get?url=${encoded}`, timeoutMs + 4000),
      ) as { contents?: string } | null;
      return wrapped?.contents ?? null;
    },
  ];


  // Snabbvägen: prova enbart den källa som fungerade sist.
  const fast = parse(await sources[preferredSource]().catch(() => null));
  if (fast) return fast;

  for (let attempt = 0; attempt < 2; attempt++) {
    const json = await new Promise<unknown | null>((resolve) => {
      let pending = sources.length;
      let done = false;

      sources.forEach((source, index) => {
        source()
          .then((text) => {
            if (done) return;
            const parsed = parse(text);
            if (!parsed) return;
            done = true;
            preferredSource = index;
            resolve(parsed);
          })
          .catch(() => null)
          .finally(() => {
            pending -= 1;
            if (!pending && !done) resolve(null);
          });
      });
    });
    if (json) return json;
    await new Promise((r) => setTimeout(r, 500));
  }
  return null;
}

/** Kör uppgifter med begränsad samtidighet och en hård tidsbudget. */
async function pooled<T, R>(
  items: T[],
  limit: number,
  deadline: number | null,
  worker: (item: T) => Promise<R>,
): Promise<R[]> {
  const out: R[] = [];
  let cursor = 0;
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length && (deadline === null || Date.now() < deadline)) {
      const item = items[cursor++];
      try {
        out.push(await worker(item));
      } catch {
        /* hoppa över trasiga uppslag */
      }
    }
  });
  await Promise.all(runners);
  return out;
}

const urlCache = new Map<string, { url: string; matched: boolean; at: number }>();
const scheduleCache = new Map<string, { events: UpcomingEvent[]; at: number }>();
const CACHE_TTL = 30 * 60 * 1000;
const SCHEDULE_CACHE_VERSION = "hajper-v9";

type SearchHit = { eventIds: number[]; leagues: Array<{ leagueId: number; sportId: number }> };

async function searchHajper(query: string): Promise<SearchHit> {
  const url =
    `${SEARCH_URL}?eventTypes=Fixture&eventTypes=AggregateFixture` +
    `&franchiseCode=SWEDEN_HAJPER&locale=sv&query=${encodeURIComponent(query)}`;
  const json = (await getJson(url)) as {
    events?: { id?: number }[];
    leagues?: { leagueId?: number; sportId?: number }[];
  } | null;
  return {
    eventIds: (json?.events ?? [])
      .map((e) => e?.id)
      .filter((id): id is number => typeof id === "number"),
    leagues: (json?.leagues ?? [])
      .filter((l) => typeof l?.leagueId === "number" && typeof l?.sportId === "number")
      .map((l) => ({ leagueId: l.leagueId as number, sportId: l.sportId as number })),
  };
}

async function fetchSeo(ids: number[]): Promise<SeoEvent[]> {
  if (!ids.length) return [];
  const params = ids.map((id) => `filters.eventIds=${id}`).join("&");
  const json = await getJson(`${SEO_URL}?${params}&franchiseCode=SWEDEN_HAJPER&locale=sv`);
  return Array.isArray(json) ? (json as SeoEvent[]) : [];
}

async function fetchLeagueSeoById(leagueId: number, sportId: number): Promise<SeoEvent[]> {
  const json = await getJson(
    `${SEO_URL}?filters.leagueIds=${leagueId}&filters.sportIds=${sportId}&franchiseCode=SWEDEN_HAJPER&locale=sv`,
  );
  return Array.isArray(json) ? (json as SeoEvent[]) : [];
}

async function fetchLeagueSeo(ev: SeoEvent): Promise<SeoEvent[]> {
  if (!ev.leagueId || !ev.sportId) return [];
  return fetchLeagueSeoById(ev.leagueId, ev.sportId);
}

/**
 * Hajper indexerar ligor med korta namn ("Premier League") medan våra kort ofta
 * har längre namn ("English Premier League"). Vi provar därför även varianter
 * utan nationalitets-/landsprefix.
 */
const QUERY_PREFIXES =
  /^(english|british|spanish|italian|german|french|dutch|portuguese|scottish|turkish|greek|belgian|swiss|austrian|danish|norwegian|swedish|finnish|polish|russian|ukrainian|japanese|chinese|korean|indian|australian|american|canadian|mexican|brazilian|argentine|argentinian|england|spain|italy|germany|france|netherlands|portugal|scotland|turkey|japan|sverige|svenska|engelska|spanska|italienska|tyska|franska)\s+/i;

function queryVariants(value?: string | null): string[] {
  const base = (value ?? "").trim();
  if (!base) return [];
  const out = [base];
  const stripped = base.replace(QUERY_PREFIXES, "").trim();
  if (stripped.length > 2 && stripped !== base) out.push(stripped);
  const words = stripped.split(/\s+/);
  if (words.length >= 2) out.push(words.slice(-1)[0]);
  return out;
}

function uniqueSeoEvents(events: SeoEvent[]): SeoEvent[] {
  const map = new Map<number, SeoEvent>();
  for (const event of events) {
    if (typeof event.id === "number") map.set(event.id, event);
  }
  return Array.from(map.values());
}

function effectiveEntityName(input: {
  entityType?: "team" | "player" | "league";
  name: string;
  league?: string | null;
  sport?: string | null;
}) {
  return input.name;
}

function leagueText(ev: SeoEvent) {
  return [ev.regionName, ev.leagueName].filter(Boolean).join(" ");
}

function leagueContextScore(
  ev: SeoEvent,
  input: {
    entityType?: "team" | "player" | "league";
    name: string;
    league?: string | null;
    country?: string | null;
    sport?: string | null;
  },
) {
  const text = leagueText(ev);
  return Math.max(
    similarity(input.league ?? "", text),
    input.entityType === "league" ? similarity(input.name, text) : 0,
    similarity(input.country ?? "", ev.regionName ?? ""),
    similarity(input.sport ?? "", ev.sportName ?? ""),
  );
}

function matchesLeagueContext(
  ev: SeoEvent,
  input: {
    entityType?: "team" | "player" | "league";
    name: string;
    league?: string | null;
    country?: string | null;
    sport?: string | null;
  },
) {
  const text = leagueText(ev);
  // Hajper svarar på svenska ("Tyskland", "Fotboll"). Räkna en språkträff som
  // full poäng, annars faller t.ex. German Bundesliga bort och hamnar hos Stake.
  const wantedLeague = [input.entityType === "league" ? input.name : "", input.league]
    .filter(Boolean)
    .join(" ")
    .trim();
  const leagueAlias = wantedLeague ? leagueIdentityMatches(wantedLeague, text) : false;
  const leagueScore = Math.max(
    similarity(input.league ?? "", text),
    input.entityType === "league" ? similarity(input.name, text) : 0,
    leagueAlias ? 1 : 0,
  );
  const countryAlias =
    !!input.country && !!ev.regionName && countryIdentityMatches(input.country, ev.regionName);
  const countryScore = Math.max(
    similarity(input.country ?? "", ev.regionName ?? ""),
    countryAlias ? 1 : 0,
  );
  const sportScore = Math.max(
    similarity(input.sport ?? "", ev.sportName ?? ""),
    input.sport && ev.sportName && sportIdentityMatches(input.sport, ev.sportName) ? 1 : 0,
  );

  // Samma liganamn kan finnas i flera sporter (Bundesliga finns bland annat
  // i fotboll, tennis och handboll). Ett liganamn får aldrig väga upp fel sport.
  if (input.sport && ev.sportName && sportScore < 0.65) return false;
  // A verified participant may play a cup or international tournament.
  if (input.entityType !== "league") return true;
  if (input.country && ev.regionName && countryScore < 0.65) return false;
  if (input.league && ev.leagueName && !leagueIdentityMatches(input.league, text)) return false;

  if (input.entityType === "league") {
    // Rätt sport räcker inte – liganamnet måste stämma på riktigt.
    return leagueAlias && Math.max(leagueScore, countryScore) >= 0.45;
  }
  if (input.league) return !ev.leagueName || leagueIdentityMatches(input.league, text);
  if (input.country) return countryScore >= 0.65;
  if (input.sport) return sportScore >= 0.65;
  return true;
}

export function matchesHajperEvent(
  ev: SeoEvent,
  input: {
    entityType?: "team" | "player" | "league";
    name: string;
    league?: string | null;
    country?: string | null;
    sport?: string | null;
  },
) {
  const home = ev.homeParticipantName ?? "";
  const away = ev.awayParticipantName ?? "";
  if (/\(/.test(home) || /\(/.test(away)) return false;

  if (input.entityType === "league") return matchesLeagueContext(ev, input);

  const entityName = effectiveEntityName(input);
  const entityScore = Math.max(similarity(entityName, home), similarity(entityName, away));
  return entityScore >= 0.75 &&
    (participantIdentityMatches(input.name, home) || participantIdentityMatches(input.name, away)) &&
    matchesLeagueContext(ev, input);
}

function toUpcomingEvent(ev: SeoEvent): UpcomingEvent | null {
  const home = ev.homeParticipantName ?? "";
  const away = ev.awayParticipantName ?? "";
  const date = ev.startingOn ? new Date(ev.startingOn) : null;
  const timestamp = date && Number.isFinite(date.getTime()) ? date.toISOString() : null;
  if (!home || !away || !timestamp) return null;
  return {
    external_id: `hajper:${ev.id}`,
    event_name: ev.eventName ?? `${home} vs ${away}`,
    home,
    away,
    home_score: null,
    away_score: null,
    status: "Kommande",
    league: (leagueText(ev) || ev.leagueName) ?? undefined,
    sport: ev.sportName ?? undefined,
    venue: undefined,
    timestamp,
  };
}

function sortFuture(events: UpcomingEvent[], limit: number) {
  const now = Date.now();
  return dedupeEvents(events)
    .filter((event) => event.timestamp && new Date(event.timestamp).getTime() > now)
    .sort((a, b) => {
      const ta = a.timestamp ? new Date(a.timestamp).getTime() : Infinity;
      const tb = b.timestamp ? new Date(b.timestamp).getTime() : Infinity;
      return ta - tb;
    })
    .slice(0, limit);
}

function sportKeyFor(input: {
  sport?: string | null;
  league?: string | null;
  entityType?: string;
}): ("mma" | "tennis" | "football" | "nba")[] {
  const s = normalize(`${input.sport ?? ""} ${input.league ?? ""}`);
  const keys: ("mma" | "tennis" | "football" | "nba")[] = [];
  if (/\bmma|ufc|pfl|bellator|lfa|ksw|oktagon|rizin\b/.test(s)) keys.push("mma");
  if (/\btennis|atp|wta|itf|challenger\b/.test(s)) keys.push("tennis");
  if (/\bfotboll|football|soccer|liga|league|serie|bundesliga|allsvenskan\b/.test(s))
    keys.push("football");
  if (/\bnba|wnba|basket|basketball|euroleague|eurocup|ncaa|acb|fiba\b/.test(s)) keys.push("nba");
  return keys.length ? keys : ["football", "tennis", "mma", "nba"];
}

/**
 * Sista Hajper-utvägen: leta i den sportbreda matchlistan (samma källa som
 * katalogen) så att en match som syns i listan alltid också syns i bevakningen.
 */
function participantAliases(value: string): string[] {
  const trimmed = value.trim();
  const [last, first] = trimmed.split(",").map((p) => p.trim());
  const out = [trimmed];
  if (first) out.push(`${first} ${last}`);
  return out.filter(Boolean);
}

/**
 * Namnjämförelse som klarar Hajpers "Efternamn, Förnamn"-format och lag-
 * suffix. Räcker det att alla tokens i det kortare namnet finns i det längre
 * så är det samma deltagare.
 */
function sameParticipant(candidate: string, participant: string) {
  for (const a of participantAliases(candidate)) {
    for (const b of participantAliases(participant)) {
      if (similarity(a, b) >= 0.7) return true;
      const ta = tokens(a);
      const tb = tokens(b);
      if (!ta.length || !tb.length) continue;
      const shorter = ta.length <= tb.length ? ta : tb;
      const longer = ta.length <= tb.length ? tb : ta;
      if (shorter.length >= 1 && shorter.every((t) => longer.includes(t))) return true;
    }
  }
  return false;
}

async function scheduleFromSportCatalogue(
  input: {
    entityType?: "team" | "player" | "league";
    name: string;
    league?: string | null;
    country?: string | null;
    sport?: string | null;
  },
  limit: number,
): Promise<UpcomingEvent[]> {
  const isLeague = input.entityType === "league";
  // Viktigt: matcha alltid på bevakningens egna namn (inte liganamnet som
  // effectiveEntityName kan returnera för spelare), annars hittas aldrig
  // spelaren i Hajpers sportbreda lista.
  const candidates = Array.from(
    new Set([input.name, effectiveEntityName(input)].map((v) => (v ?? "").trim()).filter(Boolean)),
  );
  const seen = new Set<string>();
  const out: UpcomingEvent[] = [];
  for (const key of sportKeyFor(input)) {
    const events = await fetchHajperSportEvents(key).catch(() => [] as HajperSportEvent[]);
    for (const ev of events) {
      const hit = isLeague
        ? candidates.some((c) => leagueIdentityMatches(c, ev.leagueName ?? ""))
        : candidates.some((c) => sameParticipant(c, ev.home) || sameParticipant(c, ev.away));
      if (!hit) continue;
      const id = `hajper:${ev.startingOn}:${normalize(ev.home)}-${normalize(ev.away)}`;
      if (seen.has(id)) continue;
      seen.add(id);
      out.push({
        external_id: id,
        event_name: ev.eventName || `${ev.home} vs ${ev.away}`,
        home: ev.home,
        away: ev.away,
        home_score: null,
        away_score: null,
        status: "Kommande",
        league: ev.leagueName ?? undefined,
        venue: undefined,
        timestamp: ev.startingOn,
      });
    }
  }
  return sortFuture(out, limit);
}

export async function fetchHajperScheduleForWatch(input: {
  entityType?: "team" | "player" | "league";
  name: string;
  league?: string | null;
  country?: string | null;
  sport?: string | null;
  limit?: number | null;
}): Promise<UpcomingEvent[]> {
  input = withCanonicalContext(input);
  // Roster entries discovered at a bookmaker use the source name as their
  // catalogue "league". It is not the event's real competition and must not
  // be used as a league filter (for example Hajper vs LFA 238), otherwise a
  // valid fighter-name match is discarded.
  if (["hajper", "stake"].includes(normalize(input.league ?? ""))) {
    input = { ...input, league: null };
  }
  const limit = Math.min(Math.max(input.limit ?? 60, 1), 100);
  const cacheKey = [
    SCHEDULE_CACHE_VERSION,
    input.entityType,
    input.name,
    input.league,
    input.country,
    input.sport,
    limit,
  ]
    .join("|")
    .toLowerCase();
  const cached = scheduleCache.get(cacheKey);
  if (cached && Date.now() - cached.at < 10 * 60 * 1000) return cached.events;

  const directLeagueRefs = canonicalHajperLeagueRefs(input);
  const directLeagueGroups = directLeagueRefs.length
    ? await Promise.all(
        directLeagueRefs.map((ref) => fetchLeagueSeoById(ref.leagueId, ref.sportId)),
      )
    : [];
  const directSeoEvents = uniqueSeoEvents(directLeagueGroups.flat());

  if (input.entityType === "league" && directSeoEvents.length) {
    const events = sortFuture(
      directSeoEvents
        .filter((event) => matchesHajperEvent(event, input))
        .map(toUpcomingEvent)
        .filter((event): event is UpcomingEvent => Boolean(event)),
      limit,
    );
    if (events.length) {
      scheduleCache.set(cacheKey, { events, at: Date.now() });
      return events;
    }
  }

  const entityName = effectiveEntityName(input);
  const baseQueries = [
    entityName,
    input.name,
    input.league,
    [entityName, input.league].filter(Boolean).join(" "),
  ];
  const queries = Array.from(
    new Set(
      baseQueries
        .flatMap((q) => queryVariants(q))
        .map((q) => q.trim())
        .filter((q) => q.length > 1),
    ),
  ).slice(0, 6);

  const hits = await Promise.all(queries.map((query) => searchHajper(query)));
  const seedEvents = await fetchSeo(
    Array.from(new Set(hits.flatMap((hit) => hit.eventIds))).slice(0, 40),
  );
  const seedMatches = seedEvents.filter((event) => matchesHajperEvent(event, input));
  const leagueSeeds = uniqueSeoEvents(
    (input.entityType === "league"
      ? seedEvents.filter((event) => matchesLeagueContext(event, input))
      : seedMatches
    )
      .filter((event) => event.leagueId && event.sportId)
      .sort((a, b) => leagueContextScore(b, input) - leagueContextScore(a, input)),
  ).slice(0, 4);

  // Hajpers sökning ger ofta bara liga-träffar (t.ex. "Premier League") utan events.
  // Hämta då hela ligans matchlista och låt kontextfiltret välja rätt liga.
  const searchedLeagues = Array.from(
    new Map(
      hits.flatMap((hit) => hit.leagues).map((l) => [`${l.sportId}:${l.leagueId}`, l]),
    ).values(),
  ).slice(0, 12);

  const leagueGroups = await Promise.all([
    ...directLeagueGroups,
    ...leagueSeeds.map((event) => fetchLeagueSeo(event)),
    ...searchedLeagues.map((l) => fetchLeagueSeoById(l.leagueId, l.sportId)),
  ]);
  const allSeoEvents = uniqueSeoEvents([...seedEvents, ...leagueGroups.flat()]);

  let events = sortFuture(
    allSeoEvents
      .filter((event) => matchesHajperEvent(event, input))
      .map(toUpcomingEvent)
      .filter((event): event is UpcomingEvent => Boolean(event)),
    limit,
  );

  // Fallback 1: samma sportbreda Hajper-lista som katalogen bygger på. Om
  // matchen syns i listan måste den också synas i bevakningen.
  if (!events.length) {
    events = await scheduleFromSportCatalogue(input, limit);
  }

  // Hittar Hajper inget? Hämta då matcherna automatiskt från BetMGM istället.
  if (!events.length) {
    const { fetchBetmgmScheduleForWatch } = await import("./betmgm.server");
    events = await fetchBetmgmScheduleForWatch({ ...input, limit });
  }

  if (events.length) scheduleCache.set(cacheKey, { events, at: Date.now() });
  return events;
}

function scoreEvent(
  ev: SeoEvent,
  input: {
    home?: string | null;
    away?: string | null;
    name: string;
    timestamp?: string | null;
    league?: string | null;
    country?: string | null;
    sport?: string | null;
  },
) {
  const home = ev.homeParticipantName ?? "";
  const away = ev.awayParticipantName ?? "";
  let score = 0;

  if (input.home && input.away) {
    const directHome = sameParticipant(input.home, home) ? 1.0 : similarity(input.home, home);
    const directAway = sameParticipant(input.away, away) ? 1.0 : similarity(input.away, away);
    const swappedHome = sameParticipant(input.home, away) ? 1.0 : similarity(input.home, away);
    const swappedAway = sameParticipant(input.away, home) ? 1.0 : similarity(input.away, home);
    const directValid = directHome >= 0.75 && directAway >= 0.75;
    const swappedValid = swappedHome >= 0.75 && swappedAway >= 0.75;
    if (!directValid && !swappedValid) return null;
    score = Math.max(
      directValid ? directHome + directAway : 0,
      swappedValid ? swappedHome + swappedAway : 0,
    );
  } else {
    score = Math.max(
      sameParticipant(input.name, home) ? 1.0 : similarity(input.name, home),
      sameParticipant(input.name, away) ? 1.0 : similarity(input.name, away),
    );
    if (score < 0.75) return null;
  }

  if (/\(/.test(home) || /\(/.test(away)) return null;
  const isTennis = normalize(input.sport ?? "").includes("tennis");
  if (!isTennis && !matchesLeagueContext(ev, { ...input, entityType: "team" })) return null;

  const target = input.timestamp ? new Date(input.timestamp).getTime() : null;
  if (target) {
    if (!ev.startingOn) return null;
    const diffH = Math.abs(new Date(ev.startingOn).getTime() - target) / 3_600_000;
    if (diffH > 12) return null;
    score += diffH < 6 ? 1 : 0.5;
  }

  return score;
}

function bestExactMatch(
  events: SeoEvent[],
  input: {
    home?: string | null;
    away?: string | null;
    name: string;
    timestamp?: string | null;
    league?: string | null;
    country?: string | null;
    sport?: string | null;
  },
) {
  let best: { ev: SeoEvent; score: number } | null = null;
  for (const ev of events) {
    const score = scoreEvent(ev, input);
    if (score == null) continue;
    if (!best || score > best.score) best = { ev, score };
  }
  return best;
}

export async function resolveHajperEventUrl(input: {
  eventId?: number | null;
  entityType?: "team" | "player" | "league";
  home?: string | null;
  away?: string | null;
  name: string;
  timestamp?: string | null;
  league?: string | null;
  country?: string | null;
  sport?: string | null;
}): Promise<{
  url: string;
  matched: boolean;
  via?: "event-id" | "exact" | "lenient" | "betmgm" | "search";
}> {
  input = withCanonicalContext({ ...input, entityType: input.entityType ?? "team" });
  // Poster som ursprungligen hittats hos en bookmaker kan ha källnamnet som
  // katalog-liga. Det är inte matchens verkliga liga och får inte blockera en
  // annars korrekt Hajper-träff.
  if (["hajper", "stake"].includes(normalize(input.league ?? ""))) {
    input = { ...input, league: null };
  }
  if (typeof input.eventId === "number") {
    const [event] = await fetchSeo([input.eventId]);
    // Ett gammalt/kolliderande ID får aldrig räcka på egen hand. Kontrollera
    // samma motståndare, liga och starttid som för övriga exakta träffar.
    if (event && scoreEvent(event, input) != null) {
      return { url: eventUrl(event), matched: true, via: "event-id" };
    }
  }

  const cacheKey = [
    input.home,
    input.away,
    input.name,
    input.timestamp,
    input.league,
    input.country,
  ]
    .join("|")
    .toLowerCase();
  const cached = urlCache.get(cacheKey);
  if (cached && cached.matched && Date.now() - cached.at < CACHE_TTL) {
    return { url: cached.url, matched: true, via: "exact" };
  }

  const queries = Array.from(
    new Set(
      [input.home, input.away, input.name, input.league]
        .flatMap((q) => queryVariants(q))
        .map((q) => q.trim())
        .filter((q) => q.length > 1),
    ),
  ).slice(0, 5);

  const hits = await Promise.all(queries.map((q) => searchHajper(q)));
  const ids = Array.from(new Set(hits.flatMap((hit) => hit.eventIds))).slice(0, 20);

  // Hajpers sökning ger ofta bara liga-träffar utan enskilda events (t.ex.
  // Bundesliga). Utan ligans hela matchlista hittades matchen aldrig och
  // biljetten skickades vidare till Stake. Hämta därför både den kanoniska
  // ligan och de ligor sökningen pekade ut.
  const leagueRefs = uniqueLeagueRefs([
    ...canonicalHajperLeagueRefs(input),
    ...hits.flatMap((hit) => hit.leagues),
  ]).slice(0, 8);

  const [seedEvents, ...leagueGroups] = await Promise.all([
    fetchSeo(ids),
    ...leagueRefs.map((ref) => fetchLeagueSeoById(ref.leagueId, ref.sportId)),
  ]);
  const events = uniqueSeoEvents([...(seedEvents ?? []), ...leagueGroups.flat()]);

  let best = bestExactMatch(events, input);
  let bestLeagueFallback: { ev: SeoEvent; score: number } | null = null;

  for (const ev of events) {
    const home = ev.homeParticipantName ?? "";
    const away = ev.awayParticipantName ?? "";

    if (input.home && input.away) {
      const leagueScore = Math.max(
        similarity(input.league ?? "", ev.leagueName ?? ""),
        similarity(input.country ?? "", ev.regionName ?? ""),
      );
      const fallbackScore =
        Math.max(
          similarity(input.home, home),
          similarity(input.home, away),
          similarity(input.away, home),
          similarity(input.away, away),
        ) + leagueScore;
      if (
        fallbackScore >= 0.9 &&
        (!bestLeagueFallback || fallbackScore > bestLeagueFallback.score)
      ) {
        bestLeagueFallback = { ev, score: fallbackScore };
      }
    }
  }

  if (!best && bestLeagueFallback) {
    best = bestExactMatch(await fetchLeagueSeo(bestLeagueFallback.ev), input);
  }

  if (best) {
    const url = eventUrl(best.ev);
    urlCache.set(cacheKey, { url, matched: true, at: Date.now() });
    return { url, matched: true, via: "exact" };
  }

  // Mildare uppslag – men ENDAST när matchen saknar två kända lag (t.ex. en
  // enskild MMA-fighter). För lagmatcher gav den tidigare varianten fel match
  // (rätt lag, fel motståndare och fel datum), så den är avstängd där.
  const targetMs = input.timestamp ? Date.parse(input.timestamp) : NaN;
  if (!(input.home && input.away)) {
    const nameCandidates = [input.name].map((v) => (v ?? "").trim()).filter((v) => v.length > 1);
    let lenient: { ev: SeoEvent; score: number } | null = null;
    const nowMs = Date.now();
    for (const ev of events) {
      const ts = ev.startingOn ? Date.parse(ev.startingOn) : NaN;
      if (Number.isFinite(ts) && ts < nowMs - 3 * 3600_000) continue;
      // Har vi en känd starttid måste kandidaten ligga inom samma dygn.
      if (Number.isFinite(targetMs)) {
        if (!Number.isFinite(ts)) continue;
        if (Math.abs(ts - targetMs) > 12 * 3600_000) continue;
      }
      const score = Math.max(
        ...nameCandidates.flatMap((q) => [
          similarity(q, ev.homeParticipantName ?? ""),
          similarity(q, ev.awayParticipantName ?? ""),
        ]),
        0,
      );
      if (score >= 0.72 && (!lenient || score > lenient.score)) lenient = { ev, score };
    }
    if (lenient) {
      const url = eventUrl(lenient.ev);
      urlCache.set(cacheKey, { url, matched: true, at: Date.now() });
      return { url, matched: true, via: "lenient" };
    }
  }

  // Ingen träff hos Hajper — försök länka direkt till matchen hos BetMGM.
  const { resolveBetmgmEventUrl } = await import("./betmgm.server");
  const betmgm = await resolveBetmgmEventUrl(input);
  if (betmgm) {
    urlCache.set(cacheKey, { url: betmgm.url, matched: true, at: Date.now() });
    return { ...betmgm, via: "betmgm" as const };
  }

  // Sista utväg: öppna Hajpers sökning på namnet i stället för startsidan.
  const searchTerm = (input.home || input.name || "").trim();
  const searchUrl = searchTerm
    ? `${HAJPER_SPORTSBOOK_URL}?overlay=search&searchQuery=${encodeURIComponent(searchTerm)}`
    : HAJPER_SPORTSBOOK_URL;
  return { url: searchUrl, matched: false, via: "search" };
}

// ============================================================================
// Bulk-hämtning av kommande matcher per sport (används av spelarlistan för MMA
// och tennis när ESPN saknar nästa match).
// ============================================================================

export type HajperSportEvent = {
  home: string;
  away: string;
  startingOn: string;
  leagueName: string | null;
  eventName: string;
};

const HAJPER_SPORT_IDS: Record<"mma" | "tennis" | "football" | "nba" | "boxing", number> = {
  mma: 37,
  tennis: 6,
  football: 1,
  nba: 2,
  boxing: 31,
};

/**
 * Fotboll hämtas uttryckligen land för land. Den tidigare blandade listan med
 * ligaord och ett urval länder hann ofta bara delvis köras innan tidsbudgeten
 * tog slut. Landssökningarna körs nu som en egen, komplett fas och omfattar
 * samtliga marknader som normalt förekommer i den svenska sportsboken.
 */
const HAJPER_FOOTBALL_COUNTRIES = [
  "Sverige", "Norge", "Danmark", "Finland", "Island", "Färöarna",
  "England", "Skottland", "Wales", "Nordirland", "Irland",
  "Spanien", "Italien", "Tyskland", "Frankrike", "Portugal", "Nederländerna",
  "Belgien", "Schweiz", "Österrike", "Polen", "Tjeckien", "Slovakien",
  "Ungern", "Rumänien", "Bulgarien", "Grekland", "Turkiet", "Kroatien",
  "Serbien", "Slovenien", "Bosnien", "Montenegro", "Nordmakedonien",
  "Albanien", "Kosovo", "Moldavien", "Georgien", "Armenien", "Azerbajdzjan",
  "Kazakstan", "Cypern", "Malta", "Luxemburg", "Estland", "Lettland",
  "Litauen", "Belarus", "Ukraina", "Ryssland", "Israel",
  "Brasilien", "Argentina", "Uruguay", "Paraguay", "Chile", "Colombia",
  "Peru", "Bolivia", "Ecuador", "Venezuela", "Guyana", "Surinam",
  "Mexiko", "USA", "Kanada", "Costa Rica", "Honduras", "Guatemala",
  "Panama", "El Salvador", "Nicaragua", "Belize", "Jamaica", "Haiti",
  "Dominikanska republiken", "Trinidad och Tobago", "Kuba", "Puerto Rico",
  "Japan", "Sydkorea", "Nordkorea", "Kina", "Hongkong", "Taiwan",
  "Mongoliet", "Indien", "Pakistan", "Bangladesh", "Sri Lanka", "Nepal",
  "Indonesien", "Malaysia", "Singapore", "Thailand", "Vietnam", "Filippinerna",
  "Myanmar", "Kambodja", "Laos", "Australien", "Nya Zeeland",
  "Saudiarabien", "Förenade Arabemiraten", "Qatar", "Bahrain", "Kuwait",
  "Oman", "Jordanien", "Libanon", "Syrien", "Irak", "Iran", "Uzbekistan",
  "Tadzjikistan", "Turkmenistan", "Kirgizistan",
  "Egypten", "Marocko", "Algeriet", "Tunisien", "Libyen", "Sydafrika",
  "Nigeria", "Ghana", "Elfenbenskusten", "Senegal", "Kamerun", "Mali",
  "Burkina Faso", "Guinea", "Gambia", "Sierra Leone", "Liberia", "Togo",
  "Benin", "Niger", "Kenya", "Uganda", "Tanzania", "Rwanda", "Burundi",
  "Etiopien", "Sudan", "Angola", "Zambia", "Zimbabwe", "Moçambique",
  "Namibia", "Botswana", "Kongo", "DR Kongo", "Gabon", "Madagaskar",
  "Mauritius", "Réunion",
] as const;

const HAJPER_SPORT_QUERIES: Record<"mma" | "tennis" | "football" | "nba" | "boxing", string[]> = {
  boxing: [
    "boxning",
    "boxing",
    "wbc",
    "wbo",
    "wba",
    "ibf",
    "heavyweight",
    "title fight",
    "matchroom",
    "queensberry",
  ],
  mma: [
    "ufc",
    "pfl",
    "bellator",
    "mma",
    "lfa",
    "ksw",
    "oktagon",
    "rizin",
    "cage warriors",
    "one championship",
  ],
  tennis: ["atp", "wta", "itf", "challenger", "tennis", "grand slam", "utr"],
  football: [
    "premier league",
    "laliga",
    "serie a",
    "bundesliga",
    "ligue 1",
    "champions league",
    "europa league",
    "conference league",
    "allsvenskan",
    "superettan",
    "eredivisie",
    "primeira liga",
    "mls",
    "championship",
    "liga mx",
    "fotboll",
    "serie b",
    "2. bundesliga",
    "ligue 2",
    "la liga 2",
    "league one",
    "league two",
    "eliteserien",
    "veikkausliiga",
    "superliga",
    "ekstraklasa",
    "süper lig",
    "super league",
    "brasileirao",
    "primera division",
    "libertadores",
    "j league",
    "k league",
    "j1 league",
    "j2 league",
    "j3 league",
    "japan",
    "japansk",
    "emperor cup",
    "jleague",
    "j.league",
    "afc champions league",
    "asien",
    "saudi pro league",
    "a-league",
    "pro league",
    "liga profesional",
    "cup",
    "cupen",
    "nations league",
    "vm-kval",
    "em-kval",
    "friendly",
    "damallsvenskan",
    "womens",
    // Bred täckning: Hajpers sök returnerar max 25 ligor per fråga, så vi
    // frågar även på länder och generiska serieord för att få med alla ligor.
    "liga",
    "league",
    "division",
    "premier",
    "serie",
    "superliga",
    "kval",
    "damer",
    "women",
    "apertura",
    "clausura",
    "primera",
    "segunda",
    "tercera",
    "copa",
    "taca",
    "coppa",
    "pokal",
    "trophy",
    "shield",
    "playoff",
    "qualification",
    "regionalliga",
    "oberliga",
    "national",
    "u21",
    "u19",
    "youth",
    "reserve",
    "uefa",
    "fifa",
    "afc",
    "caf",
    "concacaf",
    "conmebol",
    "world cup",
    "sverige",
    "norge",
    "danmark",
    "finland",
    "island",
    "england",
    "skottland",
    "wales",
    "irland",
    "spanien",
    "italien",
    "tyskland",
    "frankrike",
    "portugal",
    "nederländerna",
    "belgien",
    "schweiz",
    "österrike",
    "polen",
    "tjeckien",
    "slovakien",
    "ungern",
    "rumänien",
    "bulgarien",
    "grekland",
    "turkiet",
    "ryssland",
    "ukraina",
    "kroatien",
    "serbien",
    "slovenien",
    "bosnien",
    "israel",
    "cypern",
    "kina",
    "korea",
    "australien",
    "indien",
    "indonesien",
    "thailand",
    "vietnam",
    "malaysia",
    "saudi",
    "qatar",
    "emiraten",
    "iran",
    "irak",
    "egypten",
    "marocko",
    "tunisien",
    "algeriet",
    "sydafrika",
    "nigeria",
    "ghana",
    "kenya",
    "brasilien",
    "argentina",
    "chile",
    "colombia",
    "peru",
    "uruguay",
    "paraguay",
    "bolivia",
    "ecuador",
    "venezuela",
    "mexiko",
    "usa",
    "kanada",
    "costa rica",
    "honduras",
    "guatemala",
    "panama",
  ],

  nba: [
    "nba",
    "basketball",
    "basket",
    "wnba",
    "nba summer league",
    "euroleague",
    "eurocup",
    "ncaa",
    "basketligan",
    "liga acb",
    "lega basket",
    "bbl",
    "lnb",
    "vtb",
    "cba",
    "nbl",
    "champions league basketball",
    "fibawc",
    "fiba",
    "women basketball",
    "dambasket",
    "ncaa women",
    "aba league",
    "adriatic league",
    "greek basket",
    "turkish basket",
    "german basket",
    "french basket",
    "polish basket",
    "israeli basket",
    "lithuanian basket",
    "latvian basket",
    "estonian basket",
    "korean basket",
    "japanese basket",
    "philippines basket",
    "australian basket",
    "basket world cup",
    "basket eurobasket",
    "basket olympics",
    "basket qualifiers",
    "euroleague women",
    "betclic elite",
    "liga endesa",
    "ligat winner",
    "liga nacional de basquet",
    "pba basketball",
    "bsn basketball",
    "fiba americup",
  ],
};

const sportEventsCache = new Map<string, { events: HajperSportEvent[]; at: number }>();

export async function fetchHajperSportEvents(
  sport: "mma" | "tennis" | "football" | "nba" | "boxing",
): Promise<HajperSportEvent[]> {
  const cached = sportEventsCache.get(sport);
  if (cached && Date.now() - cached.at < 10 * 60 * 1000) return cached.events;

  const sportId = HAJPER_SPORT_IDS[sport];
  // Fotboll har flest ligor och därmed flest sökfrågor/ligauppslag – den får
  // längre tidsbudget och högre parallellitet så inga ligor faller bort.
  const wide = sport === "football";
  const deadline = Date.now() + 45_000;
  const countryHits = wide
    ? await pooled([...HAJPER_FOOTBALL_COUNTRIES], 24, null, (country) => searchHajper(country))
    : [];
  const queryHits = await pooled(
    HAJPER_SPORT_QUERIES[sport],
    wide ? 20 : 8,
    wide ? null : deadline,
    (query) => searchHajper(query),
  );
  const hits = [...countryHits, ...queryHits];


  const leagueIds = Array.from(
    new Set(
      hits
        .flatMap((hit) => hit.leagues)
        .filter((l) => l.sportId === sportId)
        .map((l) => l.leagueId),
    ),
  ).slice(0, wide ? 800 : 400);

  const seoBySport = await fetchSportSeo(sportId);
  const groups: SeoEvent[][] = [seoBySport];
  groups.push(
    ...(await pooled(leagueIds, wide ? 30 : 12, wide ? null : deadline, (leagueId) =>
      fetchLeagueSeoById(leagueId, sportId),
    )),
  );

  const seedIds = Array.from(new Set(hits.flatMap((hit) => hit.eventIds))).slice(0, 40);
  if (seedIds.length) groups.push(await fetchSeo(seedIds));

  // Runda 2: ligorna som dyker upp i själva matcherna ger oss resten av
  // turneringarna/galorna som sökningen inte listade.
  const seen = new Set(leagueIds);
  const discovered = Array.from(
    new Set(
      groups
        .flat()
        .filter((ev) => ev.sportId === sportId && typeof ev.leagueId === "number")
        .map((ev) => ev.leagueId as number)
        .filter((id) => !seen.has(id)),
    ),
  ).slice(0, wide ? 800 : 400);
  groups.push(
    ...(await pooled(discovered, wide ? 30 : 12, wide ? null : deadline, (leagueId) =>
      fetchLeagueSeoById(leagueId, sportId),
    )),
  );


  const now = Date.now();
  const events: HajperSportEvent[] = [];
  for (const ev of uniqueSeoEvents(groups.flat())) {
    const home = ev.homeParticipantName ?? "";
    const away = ev.awayParticipantName ?? "";
    const ts = ev.startingOn ? Date.parse(ev.startingOn) : NaN;
    if (!home || !away || !Number.isFinite(ts) || ts <= now) continue;
    events.push({
      home,
      away,
      startingOn: new Date(ts).toISOString(),
      // Landet måste följa med. Många länder har annars identiska namn som
      // "Premier League", "Division 1" och "Liga Nacional" och slogs ihop
      // till en enda ligachip i katalogen.
      leagueName: [ev.regionName, ev.leagueName].filter(Boolean).join(" · ") || null,
      eventName: ev.eventName || `${home} - ${away}`,
    });
  }
  events.sort((a, b) => a.startingOn.localeCompare(b.startingOn));

  if (events.length) sportEventsCache.set(sport, { events, at: Date.now() });
  return events;
}

async function fetchSportSeo(sportId: number): Promise<SeoEvent[]> {
  const json = await getJson(
    `${SEO_URL}?filters.sportIds=${sportId}&franchiseCode=SWEDEN_HAJPER&locale=sv`,
  );
  return Array.isArray(json) ? (json as SeoEvent[]) : [];
}
