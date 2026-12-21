/**
 * Stake.com som extra matchkälla för MMA, tennis och fotboll.
 *
 * Stake ligger bakom Cloudflare, så servern kan inte hämta sidorna direkt.
 * Vi går därför via Firecrawl (connector-gateway) och parsar markdownen:
 * sportens "/all"-sida ger galor/turneringar, och varje eventsida listar
 * matcherna med namn och starttid.
 */

import { leagueIdentityMatches } from "./league-identity";

export type StakeSportEvent = {
  home: string;
  away: string;
  startingOn: string;
  leagueName: string | null;
  eventName: string;
  url: string;
};

type FirecrawlSearchResult = {
  url?: string;
  title?: string;
  description?: string;
};

const GATEWAY = "https://connector-gateway.lovable.dev/firecrawl/v2";
const MONTHS: Record<string, number> = {
  jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5,
  jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11,
};

const cache = new Map<string, { events: StakeSportEvent[]; at: number }>();
const TTL_MS = 15 * 60_000;
const scrapeCache = new Map<string, { markdown: string | null; expiresAt: number }>();
const pendingScrapes = new Map<string, Promise<string | null>>();

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function scrapeOnce(
  url: string,
): Promise<{ markdown: string | null; retryAfterMs: number }> {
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
      body: JSON.stringify({ url, formats: ["markdown"], onlyMainContent: false }),
    });
    if (!res.ok) {
      const body = await res.text();
      console.error(`Stake scrape failed [${res.status}]: ${body}`);
      if (res.status === 429) {
        const secs = Number(body.match(/retry after (\d+)s/)?.[1] ?? 20);
        return { markdown: null, retryAfterMs: Math.min(secs + 3, 50) * 1000 };
      }
      return { markdown: null, retryAfterMs: 0 };
    }
    const json = (await res.json()) as {
      markdown?: string;
      data?: { markdown?: string };
    };
    return { markdown: json.markdown ?? json.data?.markdown ?? null, retryAfterMs: 0 };
  } catch {
    return { markdown: null, retryAfterMs: 0 };
  } finally {
    clearTimeout(timer);
  }
}

function canonicalStakeEventUrl(value: string): string | null {
  try {
    const url = new URL(value);
    if (!/(^|\.)stake\.com$/i.test(url.hostname)) return null;
    url.hostname = "stake.com";
    const path = url.pathname.replace(/^\/[a-z]{2}\/sports\//i, "/sports/");
    // En riktig matchsida har sport/kategori/turnering/event. Acceptera inte
    // en turneringssida som en exakt matchlänk.
    if (!/^\/sports\/(?!search(?:\/|$))[^/]+\/[^/]+\/[^/]+\/[^/]+\/?$/i.test(path)) return null;
    url.pathname = path;
    url.search = "";
    url.hash = "";
    return url.toString().replace(/\/$/, "");
  } catch {
    return null;
  }
}

async function searchStakeEventUrl(input: {
  home?: string | null;
  away?: string | null;
  name: string;
}): Promise<string | null> {
  const lovableKey = process.env.LOVABLE_API_KEY;
  const firecrawlKey = process.env.FIRECRAWL_API_KEY;
  if (!lovableKey || !firecrawlKey) return null;
  const participants = [input.home, input.away].filter((value): value is string => !!value?.trim());
  const query = participants.length === 2
    ? `site:stake.com/sports "${participants[0]}" "${participants[1]}"`
    : `site:stake.com/sports "${input.name}"`;
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 20_000);
  try {
    const response = await fetch(`${GATEWAY}/search`, {
      method: "POST",
      signal: ctl.signal,
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${lovableKey}`,
        "X-Connection-Api-Key": firecrawlKey,
      },
      body: JSON.stringify({ query, limit: 8 }),
    });
    if (!response.ok) {
      const body = await response.text();
      console.error(`Stake search failed [${response.status}]: ${body}`);
      return null;
    }
    const json = (await response.json()) as {
      data?: FirecrawlSearchResult[] | { web?: FirecrawlSearchResult[] };
      web?: FirecrawlSearchResult[];
    };
    const results = Array.isArray(json.data)
      ? json.data
      : json.data?.web ?? json.web ?? [];
    const wanted = participants.length ? participants : [input.name];
    for (const result of results) {
      const url = result.url ? canonicalStakeEventUrl(result.url) : null;
      if (!url) continue;
      const evidence = `${url} ${result.title ?? ""} ${result.description ?? ""}`;
      if (wanted.every((name) => stakeNameSimilarity(name, evidence) >= 0.5)) return url;
    }
    return null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** Firecrawl tillåter ~10 anrop/min, så vi backar av vid 429. */
async function scrape(url: string): Promise<string | null> {
  const cached = scrapeCache.get(url);
  if (cached && cached.expiresAt > Date.now()) return cached.markdown;
  const pending = pendingScrapes.get(url);
  if (pending) return pending;

  const request = (async () => {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const { markdown, retryAfterMs } = await scrapeOnce(url);
      if (markdown) {
        scrapeCache.set(url, { markdown, expiresAt: Date.now() + TTL_MS });
        return markdown;
      }
      // Vänta inte upp till en minut inne i ett biljettklick. En kort negativ
      // cache stoppar dessutom alla kort från att samtidigt förbruka kvoten.
      if (!retryAfterMs || retryAfterMs > 10_000) break;
      await sleep(retryAfterMs);
    }
    scrapeCache.set(url, { markdown: null, expiresAt: Date.now() + 60_000 });
    return null;
  })();
  pendingScrapes.set(url, request);
  try {
    return await request;
  } finally {
    pendingScrapes.delete(url);
  }
}


/** "Sat, Aug 012:00 PM" -> ISO (Stake visar UTC för oinloggade). */
function parseStartTime(line: string, now: Date): string | null {
  const m = line.match(
    /^[A-Za-z]{3},\s*([A-Za-z]{3})\s*(\d{1,2})\s*(\d{1,2}):(\d{2})\s*(AM|PM)$/i,
  );
  if (!m) return null;
  const month = MONTHS[m[1].toLowerCase()];
  if (month === undefined) return null;
  const day = Number(m[2]);
  let hour = Number(m[3]) % 12;
  if (m[5].toUpperCase() === "PM") hour += 12;
  const minute = Number(m[4]);

  let year = now.getUTCFullYear();
  let ts = Date.UTC(year, month, day, hour, minute);
  // Sidan saknar årtal — välj det år som ligger närmast framåt i tiden.
  if (ts < now.getTime() - 7 * 864e5) {
    year += 1;
    ts = Date.UTC(year, month, day, hour, minute);
  }
  return new Date(ts).toISOString();
}

/**
 * Stakes söksida länkar direkt till matcherna, men länkarna kan vara relativa,
 * språkprefixade och betydligt djupare än ligasidorna. Läs dem separat så att
 * biljettknappen kan öppna själva eventet i stället för en generell söksida.
 */
function parseStakeSearchPage(
  markdown: string,
  now: Date,
  fallbackTimestamp?: string | null,
): StakeSportEvent[] {
  const lines = markdown.split("\n").map((line) => line.trim());
  const out: StakeSportEvent[] = [];
  const seen = new Set<string>();
  const linkPattern = /^\[(.+?)\]\((https:\/\/stake\.com|https:\/\/www\.stake\.com)?(\/(?:[a-z]{2}\/)?sports\/[^)]+)\)$/i;

  for (let index = 0; index < lines.length; index += 1) {
    const link = lines[index].match(linkPattern);
    if (!link) continue;

    const sides = link[1]
      .split(/\s+(?:-|–|—|vs\.?|v)\s+/i)
      .map((side) => side.trim())
      .filter(Boolean);
    if (sides.length !== 2) continue;

    const rawPath = link[3].replace(/^\/[a-z]{2}\/sports\//i, "/sports/");
    const eventUrl = canonicalStakeEventUrl(`https://stake.com${rawPath}`);
    if (!eventUrl) continue;
    if (seen.has(eventUrl)) continue;

    let startingOn: string | null = null;
    for (let offset = 1; offset <= 6 && !startingOn; offset += 1) {
      const before = lines[index - offset];
      const after = lines[index + offset];
      if (before) startingOn = parseStartTime(before, now);
      if (!startingOn && after) startingOn = parseStartTime(after, now);
    }
    startingOn = startingOn ?? fallbackTimestamp ?? null;
    if (!startingOn) continue;

    const pathParts = rawPath.split("/").filter(Boolean);
    const leagueName = pathParts.length > 3
      ? pathParts.slice(2, -1).join(" ").replace(/-/g, " ")
      : null;
    seen.add(eventUrl);
    out.push({
      home: sides[0],
      away: sides[1],
      startingOn,
      leagueName,
      eventName: `${sides[0]} vs ${sides[1]}`,
      url: eventUrl,
    });
  }

  return out;
}

const STAKE_SLUGS: Record<"mma" | "tennis" | "football" | "nba" | "boxing", string> = {
  boxing: "boxing",
  mma: "mma",
  tennis: "tennis",
  football: "soccer",
  nba: "basketball",
};

/* ------------------------------------------------------------------ */
/* Stakes egna öppna match-API. Sidskrapning via Firecrawl tar slut på  */
/* krediter och rate-limitas, vilket gjorde att matcher som syns på     */
/* stake.com inte kunde hittas. API:t är öppet, snabbt och komplett.    */
/* ------------------------------------------------------------------ */

const STAKE_GRAPHQL = "https://stake.com/_api/graphql";
const FIXTURE_PAGE_SIZE = 50;

type StakeFixture = {
  id: string;
  name: string;
  slug: string;
  status: string | null;
  startTime: string | null;
  tournament?: {
    name?: string | null;
    slug?: string | null;
    category?: {
      name?: string | null;
      slug?: string | null;
      sport?: { name?: string | null; slug?: string | null } | null;
    } | null;
  } | null;
};

const FIXTURE_QUERY = `query stakeUpcoming($sport: String!, $limit: Int!, $offset: Int!) {
  slugSport(sport: $sport) {
    fixtureList(type: upcoming, limit: $limit, offset: $offset) {
      id
      name
      slug
      status
      startTime
      tournament {
        name
        slug
        category { name slug sport { name slug } }
      }
    }
  }
}`;

async function stakeFixturePage(
  slug: string,
  offset: number,
): Promise<StakeFixture[]> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 15_000);
  try {
    const res = await fetch(STAKE_GRAPHQL, {
      method: "POST",
      signal: ctl.signal,
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        "x-language": "en",
        "User-Agent":
          "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36",
      },
      body: JSON.stringify({
        query: FIXTURE_QUERY,
        variables: { sport: slug, limit: FIXTURE_PAGE_SIZE, offset },
      }),
    });
    if (!res.ok) {
      console.error(`Stake API failed [${res.status}] för ${slug}@${offset}`);
      return [];
    }
    const json = (await res.json()) as {
      data?: { slugSport?: { fixtureList?: StakeFixture[] } | null } | null;
    };
    return json.data?.slugSport?.fixtureList ?? [];
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

/** "Home - Away" → deltagare. Delas på första " - " så att namn med bindestreck överlever. */
function splitFixtureName(name: string): { home: string; away: string } | null {
  const index = name.indexOf(" - ");
  if (index < 0) return null;
  const home = name.slice(0, index).trim();
  const away = name.slice(index + 3).trim();
  if (!home || !away) return null;
  return { home, away };
}

function fixtureToEvent(fixture: StakeFixture): StakeSportEvent | null {
  const sides = splitFixtureName(fixture.name ?? "");
  if (!sides || !fixture.slug || !fixture.startTime) return null;
  const time = Date.parse(fixture.startTime);
  if (!Number.isFinite(time)) return null;
  const tournament = fixture.tournament;
  const sportSlug = tournament?.category?.sport?.slug;
  const categorySlug = tournament?.category?.slug;
  const tournamentSlug = tournament?.slug;
  if (!sportSlug || !categorySlug || !tournamentSlug) return null;
  const eventUrl = canonicalStakeEventUrl(
    `https://stake.com/sports/${sportSlug}/${categorySlug}/${tournamentSlug}/${fixture.slug}`,
  );
  if (!eventUrl) return null;
  return {
    home: sides.home,
    away: sides.away,
    startingOn: new Date(time).toISOString(),
    leagueName: tournament?.name ?? tournament?.category?.name ?? null,
    eventName: `${sides.home} vs ${sides.away}`,
    // Stakes fungerande eventadress består alltid av sport/land/liga/event-slug,
    // t.ex. /sports/soccer/japan/j-league/46773836-kashima-antlers-nagoya-grampus.
    url: eventUrl,
  };
}

/**
 * Hämtar kommande matcher direkt från Stakes API. Flera sidor läses parallellt
 * så att även matcher långt fram i listan (t.ex. små ligor) kommer med.
 */
async function fetchStakeFixtures(
  slug: string,
  pages: number,
): Promise<StakeSportEvent[]> {
  const events: StakeSportEvent[] = [];
  const seen = new Set<string>();
  for (let page = 0; page < pages; page += 3) {
    const batch = await Promise.all(
      [0, 1, 2]
        .map((offsetIndex) => page + offsetIndex)
        .filter((index) => index < pages)
        .map((index) => stakeFixturePage(slug, index * FIXTURE_PAGE_SIZE)),
    );
    const fixtures = batch.flat();
    for (const fixture of fixtures) {
      if (fixture.status && /ended|closed|cancel/i.test(fixture.status)) continue;
      const event = fixtureToEvent(fixture);
      if (!event || seen.has(event.url)) continue;
      seen.add(event.url);
      events.push(event);
    }
    // Sista sidan var inte full → inga fler matcher finns att hämta.
    if (fixtures.length < batch.filter(Boolean).length * FIXTURE_PAGE_SIZE) break;
  }
  return events;
}

export async function fetchStakeSportEvents(
  sport: "mma" | "tennis" | "football" | "nba" | "boxing",
  options?: { deep?: boolean },
): Promise<StakeSportEvent[]> {
  const key = options?.deep ? `${sport}:deep` : sport;
  // Ett djupt uppslag får inte återanvända den kortare sportlistan. Den vanliga
  // kontrollen laddar bara de första 600 matcherna; små ligor längre ned på
  // Stake försvann därför även när biljettklicket uttryckligen bad om djupsök.
  const cached = cache.get(key);
  if (cached && Date.now() - cached.at < TTL_MS) return cached.events;

  const slug = STAKE_SLUGS[sport];
  const now = Date.now();
  const events = await fetchStakeFixtures(slug, options?.deep ? 24 : 12);

  const cutoff = now - 6 * 3600_000;
  const fresh = events
    .filter((event) => Date.parse(event.startingOn) > cutoff)
    .sort((a, b) => a.startingOn.localeCompare(b.startingOn));

  if (fresh.length) cache.set(key, { events: fresh, at: Date.now() });
  return fresh.length ? fresh : (cached?.events ?? []);
}


function stakeNameTokens(value: string): string[] {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/['’]s\b/g, "") // remove possessive 's
    .replace(/[^a-z0-9]+/g, " ")
    .split(" ")
    .filter((t) => t.length > 1)
    .map(t => (t.endsWith('s') && t.length > 5) ? t.slice(0, -1) : t);
}

function stakeNameSimilarity(a: string, b: string): number {
  const left = stakeNameTokens(a);
  const right = stakeNameTokens(b);
  if (!left.length || !right.length) return 0;
  
  const shorter = left.length <= right.length ? left : right;
  const longer = left.length <= right.length ? right : left;
  
  const hits = shorter.filter((token) => longer.includes(token)).length;
  const score = hits / shorter.length;
  const lengthPenalty = Math.min(left.length, right.length) / Math.max(left.length, right.length);
  
  return score * (0.8 + 0.2 * lengthPenalty);
}

/**
 * Generiska liga-ord som inte får avgöra en träff på egen hand. Annars matchar
 * "Saudi-Arabian Pro League" belgiska "Pro League".
 */
/** Kräver att särskiljande ord (land/region) finns i Stakes liganamn. */
export function stakeLeagueMatches(wanted: string, candidate: string) {
  return leagueIdentityMatches(wanted, candidate);
}

export function stakeSearchUrl(name: string) {

  return `https://stake.com/sports/search?query=${encodeURIComponent(name)}`;
}

function bestStakeMatch(
  events: StakeSportEvent[],
  input: {
    name: string;
    home?: string | null;
    away?: string | null;
    timestamp?: string | null;
    league?: string | null;
  },
): StakeSportEvent | null {
  const targetTime = input.timestamp ? Date.parse(input.timestamp) : NaN;
  let best: { event: StakeSportEvent; score: number } | null = null;

  for (const event of events) {
    let score = 0;
    if (input.home && input.away) {
      const directHome = stakeSameParticipant(input.home, event.home) ? 1.0 : stakeNameSimilarity(input.home, event.home);
      const directAway = stakeSameParticipant(input.away, event.away) ? 1.0 : stakeNameSimilarity(input.away, event.away);
      const swappedHome = stakeSameParticipant(input.home, event.away) ? 1.0 : stakeNameSimilarity(input.home, event.away);
      const swappedAway = stakeSameParticipant(input.away, event.home) ? 1.0 : stakeNameSimilarity(input.away, event.home);
      const directValid = directHome >= 0.72 && directAway >= 0.72;
      const swappedValid = swappedHome >= 0.72 && swappedAway >= 0.72;
      if (!directValid && !swappedValid) continue;
      score = Math.max(directHome + directAway, swappedHome + swappedAway);
    } else {
      score = Math.max(
        stakeSameParticipant(input.name, event.home) ? 1.0 : stakeNameSimilarity(input.name, event.home),
        stakeSameParticipant(input.name, event.away) ? 1.0 : stakeNameSimilarity(input.name, event.away),
      );
      if (score < 0.75) continue;
    }

    if (Number.isFinite(targetTime)) {
      const differenceHours = Math.abs(Date.parse(event.startingOn) - targetTime) / 3_600_000;
      if (differenceHours > 12) continue;
      score += differenceHours <= 6 ? 1 : 0.5;
    }
    if (input.league && event.leagueName && (stakeSameParticipant(input.league, event.leagueName) || stakeNameSimilarity(input.league, event.leagueName) >= 0.5)) {
      score += 0.25;
    }
    if (!best || score > best.score) best = { event, score };
  }

  return best?.event ?? null;
}

/**
 * Hittar närmaste kommande Stake-match för ett lag/en spelare.
 * Används som automatisk fallback när Hajper saknar matchen.
 */
export async function resolveStakeEventUrl(
  input: {
    name: string;
    sport: "mma" | "tennis" | "football" | "nba" | "boxing";
    home?: string | null;
    away?: string | null;
    timestamp?: string | null;
    league?: string | null;
    eventUrl?: string | null;
  },
): Promise<{ url: string; matched: boolean }> {
  if (input.eventUrl) {
    const exactUrl = canonicalStakeEventUrl(input.eventUrl);
    if (exactUrl) return { url: exactUrl, matched: true };
  }
  const searchTerm = input.home && input.away
    ? `${input.home} ${input.away}`
    : input.name;

  // Stakes eget API är den säkraste källan: den listar alla kommande matcher
  // med exakta slugs, så länken går hela vägen till rätt matchsida.
  const apiEvents = await fetchStakeSportEvents(input.sport, { deep: true }).catch(
    () => [] as StakeSportEvent[],
  );
  const apiMatch = bestStakeMatch(apiEvents, input);
  if (apiMatch) return { url: apiMatch.url, matched: true };

  // Övriga sporter i API:t kan innehålla matchen om bevakningens sportetikett
  // var fel (t.ex. en boxningsgala märkt som MMA).
  const alternates = (["mma", "boxing", "tennis", "football", "nba"] as const).filter(
    (key) => key !== input.sport,
  );
  for (const key of alternates) {
    const events = await fetchStakeSportEvents(key).catch(() => [] as StakeSportEvent[]);
    const hit = bestStakeMatch(events, input);
    if (hit) return { url: hit.url, matched: true };
  }

  // Sista utvägen: skrapning/sökindex (kräver Firecrawl-krediter).
  const searchMarkdown = await scrape(stakeSearchUrl(searchTerm)).catch(() => null);
  if (searchMarkdown) {
    const directEvents = parseStakeSearchPage(searchMarkdown, new Date(), input.timestamp);
    const directMatch = bestStakeMatch(directEvents, input);
    if (directMatch) return { url: directMatch.url, matched: true };
  }

  const indexedEventUrl = await searchStakeEventUrl(input);
  if (indexedEventUrl) return { url: indexedEventUrl, matched: true };

  return { url: stakeSearchUrl(searchTerm), matched: false };

}

/* ------------------------------------------------------------------ */
/* Schema för bevakningar: samma format som Hajper-schemat använder.    */
/* ------------------------------------------------------------------ */

function stakeAliases(value: string): string[] {
  const trimmed = value.trim();
  const [last, first] = trimmed.split(",").map((p) => p.trim());
  const out = [trimmed];
  if (first) out.push(`${first} ${last}`);
  return out.filter(Boolean);
}

/** Namnjämförelse som klarar "Efternamn, Förnamn" och lagsuffix. */
export function stakeSameParticipant(candidate: string, participant: string) {
  for (const a of stakeAliases(candidate)) {
    for (const b of stakeAliases(participant)) {
      if (stakeNameSimilarity(a, b) >= 0.7) return true;
      const ta = stakeNameTokens(a);
      const tb = stakeNameTokens(b);
      if (!ta.length || !tb.length) continue;
      const shorter = ta.length <= tb.length ? ta : tb;
      const longer = ta.length <= tb.length ? tb : ta;
      if (shorter.every((t) => longer.includes(t))) return true;
    }
  }
  return false;
}

export function stakeSportKeys(input: { sport?: string | null; league?: string | null }) {
  const s = `${input.sport ?? ""} ${input.league ?? ""}`.toLowerCase();
  const keys: Array<"mma" | "tennis" | "football" | "nba" | "boxing"> = [];
  if (/boxning|boxing|boxe/.test(s)) keys.push("boxing");
  if (/mma|ufc|bellator|pfl|rizin|kampsport/.test(s)) keys.push("mma");
  if (/tennis|atp|wta/.test(s)) keys.push("tennis");
  if (/nba|wnba|basket|euroleague|eurocup/.test(s)) keys.push("nba");
  if (/fotboll|soccer|football|liga|league|serie|bundes|cup/.test(s)) keys.push("football");
  return keys.length ? keys : (["football", "tennis", "mma", "nba", "boxing"] as const).slice();
}

export type StakeScheduleEvent = {
  external_id: string;
  event_name: string;
  home: string;
  away: string;
  home_score: number | null;
  away_score: number | null;
  status: string;
  league?: string;
  sport?: string;
  timestamp: string | null;
};

/** Kommande Stake-matcher för ett lag/en spelare/en liga. */
export async function fetchStakeScheduleForWatch(input: {
  entityType?: "team" | "player" | "league";
  name: string;
  league?: string | null;
  country?: string | null;
  sport?: string | null;
  limit?: number | null;
}): Promise<StakeScheduleEvent[]> {
  const limit = input.limit ?? 20;
  const isLeague = input.entityType === "league";
  const name = input.name.trim();
  const out: StakeScheduleEvent[] = [];
  const seen = new Set<string>();

  for (const key of stakeSportKeys(input)) {
    const events = await fetchStakeSportEvents(key).catch(() => [] as StakeSportEvent[]);
    for (const ev of events) {
      const hit = isLeague
        ? stakeLeagueMatches(name, ev.leagueName ?? "")
        : stakeSameParticipant(name, ev.home) || stakeSameParticipant(name, ev.away);

      if (!hit) continue;
      const id = `stake-url:${Buffer.from(ev.url).toString("base64url")}`;
      if (seen.has(id)) continue;
      seen.add(id);
      out.push({
        external_id: id,
        event_name: ev.eventName,
        home: ev.home,
        away: ev.away,
        home_score: null,
        away_score: null,
        status: "scheduled",
        league: ev.leagueName ?? undefined,
        sport: key,
        timestamp: ev.startingOn,
      });
    }
    if (out.length >= limit) break;
  }

  return out
    .sort((a, b) => (a.timestamp ?? "").localeCompare(b.timestamp ?? ""))
    .slice(0, limit);
}
