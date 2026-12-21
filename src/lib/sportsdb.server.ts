import { LEAGUE_PREFIX } from "./sports-providers";
import { SEED_LEAGUES } from "./league-seed";
import type { SearchResult, UpcomingEvent } from "./sports-types";
import { withEventCache } from "./sports-cache.server";
import { mergeEvents } from "./event-dedupe";

const BASE = "https://www.thesportsdb.com/api/v1/json/3";
const ESPN_SITE_BASE = "https://site.api.espn.com/apis/site/v2/sports";
const ESPN_CORE_BASE = "https://sports.core.api.espn.com/v2/sports";
const ESPN_TEAM_PREFIX = "espn-team:";

/** TheSportsDB league id -> ESPN "<sport>/<league>" path. */
const ESPN_PATH_BY_SPORTSDB_LEAGUE_ID: Record<string, string> = {
  "4328": "soccer/eng.1",
  "4329": "soccer/eng.2",
  "4330": "soccer/sco.1",
  "4331": "soccer/ger.1",
  "4332": "soccer/ita.1",
  "4334": "soccer/fra.1",
  "4335": "soccer/esp.1",
  "4338": "soccer/bel.1",
  "4339": "soccer/tur.1",
  "4344": "soccer/por.1",
  "4346": "soccer/usa.1",
  "4350": "soccer/mex.1",
  "4351": "soccer/bra.1",
  "4356": "soccer/aus.1",
  "4358": "soccer/nor.1",
  "4359": "soccer/chn.1",
  "4406": "soccer/arg.1",
  "4400": "soccer/esp.2",
  "4480": "soccer/uefa.champions",
  "4481": "soccer/uefa.europa",
  "4633": "soccer/jpn.1",
  "4668": "soccer/ksa.1",
  "5071": "soccer/uefa.europa.conf",
  "4387": "basketball/nba",
  "4388": "basketball/wnba",
  "4424": "baseball/mlb",
  "4380": "hockey/nhl",
  "4391": "football/nfl",
  "4479": "football/college-football",
  "4607": "basketball/mens-college-basketball",
};

/** Broad ESPN league paths scanned when the exact league is unknown. */
const ESPN_FALLBACK_PATHS_BY_SPORT: Record<string, string[]> = {
  soccer: [
    "soccer/eng.1",
    "soccer/esp.1",
    "soccer/ita.1",
    "soccer/ger.1",
    "soccer/fra.1",
    "soccer/por.1",
    "soccer/ned.1",
    "soccer/tur.1",
    "soccer/ksa.1",
    "soccer/usa.1",
    "soccer/mex.1",
    "soccer/bra.1",
    "soccer/arg.1",
    "soccer/jpn.1",
    "soccer/sco.1",
    "soccer/bel.1",
    "soccer/eng.2",
    "soccer/uefa.champions",
  ],
  basketball: ["basketball/nba", "basketball/wnba", "basketball/nbl", "basketball/mens-college-basketball"],
  baseball: ["baseball/mlb", "baseball/college-baseball"],
  "ice hockey": ["hockey/nhl"],
  hockey: ["hockey/nhl"],
  "american football": ["football/nfl", "football/college-football"],
  rugby: ["rugby/scrum"],
  cricket: ["cricket/league"],
};


async function fetchJson<T = unknown>(
  url: string,
  opts: { retries?: number; timeoutMs?: number } = {},
): Promise<T> {
  const retries = opts.retries ?? 2;
  const timeoutMs = opts.timeoutMs ?? 6000;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const ctl = new AbortController();
    const to = setTimeout(() => ctl.abort(), timeoutMs);
    try {
      const res = await fetch(url, { signal: ctl.signal });
      clearTimeout(to);
      if (!res.ok) {
        if ((res.status === 429 || res.status >= 500) && attempt < retries) {
          await new Promise((r) => setTimeout(r, 300 * 2 ** attempt + Math.random() * 200));
          continue;
        }
        return {} as T;
      }
      const text = await res.text();
      if (!text) return {} as T;
      try {
        return JSON.parse(text) as T;
      } catch {
        return {} as T;
      }
    } catch {
      clearTimeout(to);
      if (attempt < retries) {
        await new Promise((r) => setTimeout(r, 300 * 2 ** attempt + Math.random() * 200));
        continue;
      }
      return {} as T;
    }
  }
  return {} as T;
}

async function fetchPublicJson<T = unknown>(
  url: string,
  opts: { retries?: number; timeoutMs?: number } = {},
): Promise<T> {
  const retries = opts.retries ?? 1;
  const timeoutMs = opts.timeoutMs ?? 6500;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const ctl = new AbortController();
    const to = setTimeout(() => ctl.abort(), timeoutMs);
    try {
      const res = await fetch(url, {
        signal: ctl.signal,
        headers: {
          accept: "application/json",
          "user-agent": "MatchPing/1.0",
        },
      });
      clearTimeout(to);
      if (!res.ok) {
        if ((res.status === 429 || res.status >= 500) && attempt < retries) {
          await new Promise((r) => setTimeout(r, 250 * 2 ** attempt + Math.random() * 150));
          continue;
        }
        return {} as T;
      }
      const text = await res.text();
      if (!text) return {} as T;
      try {
        return JSON.parse(text) as T;
      } catch {
        return {} as T;
      }
    } catch {
      clearTimeout(to);
      if (attempt < retries) {
        await new Promise((r) => setTimeout(r, 250 * 2 ** attempt + Math.random() * 150));
        continue;
      }
      return {} as T;
    }
  }
  return {} as T;
}

type LeagueRow = {
  idLeague?: string | null;
  strLeague?: string | null;
  strSport?: string | null;
  strLeagueAlternate?: string | null;
  strCountry?: string | null;
  strBadge?: string | null;
  strLogo?: string | null;
};

let leagueCache: { at: number; rows: LeagueRow[] } | null = null;

async function fetchAllLeagues(): Promise<LeagueRow[]> {
  const now = Date.now();
  if (leagueCache && now - leagueCache.at < 6 * 3600_000) return leagueCache.rows;
  let dynamicRows: LeagueRow[] = [];
  try {
    const res = await fetchJson<{ leagues?: LeagueRow[] | null }>(`${BASE}/all_leagues.php`);
    dynamicRows = (res?.leagues ?? []) as LeagueRow[];
  } catch {
    dynamicRows = [];
  }
  const seedRows: LeagueRow[] = SEED_LEAGUES.map((l) => ({
    idLeague: l.id,
    strLeague: l.name,
    strSport: l.sport,
    strCountry: l.country,
    strBadge: l.badge,
    strLeagueAlternate: l.aliases?.join(", "),
  }));
  const map = new Map<string, LeagueRow>();
  for (const row of [...seedRows, ...dynamicRows]) {
    if (row.idLeague) map.set(row.idLeague, { ...map.get(row.idLeague), ...row });
  }
  leagueCache = { at: now, rows: Array.from(map.values()) };
  return leagueCache.rows;
}

async function lookupLeague(id: string): Promise<LeagueRow | null> {
  const seeded = SEED_LEAGUES.find((league) => league.id === id);
  const seededRow: LeagueRow | null = seeded
    ? {
        idLeague: seeded.id,
        strLeague: seeded.name,
        strSport: seeded.sport,
        strCountry: seeded.country,
        strBadge: seeded.badge,
      }
    : null;

  try {
    const res = await fetchJson<{ leagues?: LeagueRow[] | null }>(
      `${BASE}/lookupleague.php?id=${encodeURIComponent(id)}`,
    );
    return ((res?.leagues ?? [])[0] as LeagueRow | undefined) ?? seededRow;
  } catch {
    return seededRow;
  }
}

function withLimit<T>(p: Promise<T>, ms: number, fallback: T): Promise<T> {
  return Promise.race([
    p.catch(() => fallback),
    new Promise<T>((resolve) => setTimeout(() => resolve(fallback), ms)),
  ]);
}

type PlayerRow = Record<string, string | null>;

async function searchPlayers(query: string): Promise<PlayerRow[]> {
  const direct = await withLimit(
    fetchJson<{ player?: PlayerRow[] | null }>(
      `${BASE}/searchplayers.php?p=${encodeURIComponent(query)}`,
      { retries: 1, timeoutMs: 5000 },
    ),
    6000,
    {} as { player?: PlayerRow[] | null },
  );
  const rows = (direct?.player ?? []) as PlayerRow[];
  if (rows.length > 0) return rows;

  // Fallback: try last name / first token separately (handles accents & partial names)
  const parts = query.trim().split(/\s+/).filter((p) => p.length >= 3);
  const candidates = parts.length > 1 ? [parts[parts.length - 1], parts[0]] : [];
  for (const part of candidates) {
    const res = await withLimit(
      fetchJson<{ player?: PlayerRow[] | null }>(
        `${BASE}/searchplayers.php?p=${encodeURIComponent(part)}`,
        { retries: 1, timeoutMs: 5000 },
      ),
      6000,
      {} as { player?: PlayerRow[] | null },
    );
    const found = (res?.player ?? []) as PlayerRow[];
    if (found.length > 0) return found;
  }
  return [];
}

type SdbTeamRow = Record<string, string | null>;

type EspnSearchTeamContent = {
  id?: string;
  uid?: string;
  type?: string;
  displayName?: string;
  subtitle?: string;
  sport?: string;
  defaultLeagueSlug?: string;
  link?: { web?: string; app?: string };
  image?: { default?: string; defaultDark?: string };
};

function espnTeamExternalId(path: string, id: string) {
  return `${ESPN_TEAM_PREFIX}${path}:${id}`;
}

function parseEspnTeamExternalId(value: string): { path: string; id: string } | null {
  if (!value.startsWith(ESPN_TEAM_PREFIX)) return null;
  const rest = value.slice(ESPN_TEAM_PREFIX.length);
  const splitAt = rest.lastIndexOf(":");
  if (splitAt <= 0 || splitAt === rest.length - 1) return null;
  return { path: rest.slice(0, splitAt), id: rest.slice(splitAt + 1) };
}

function espnSearchPath(team: EspnSearchTeamContent): string | null {
  const sport = (team.sport ?? "").toLowerCase().trim();
  const league = (team.defaultLeagueSlug ?? "").toLowerCase().trim();
  if (!sport || !league) return null;
  return `${sport}/${league}`;
}

function espnSearchTeamId(team: EspnSearchTeamContent): string | null {
  const fromUid = team.uid?.match(/~t:(\d+)/)?.[1];
  if (fromUid) return fromUid;
  const fromWeb = team.link?.web?.match(/\/id\/(\d+)\//)?.[1] ?? team.link?.web?.match(/\/id\/(\d+)$/)?.[1];
  if (fromWeb) return fromWeb;
  return team.id && /^\d+$/.test(team.id) ? team.id : null;
}

async function searchTeamsByName(name: string): Promise<SdbTeamRow[]> {
  const res = await withLimit(
    fetchJson<{ teams?: SdbTeamRow[] | null }>(
      `${BASE}/searchteams.php?t=${encodeURIComponent(name)}`,
      { retries: 1, timeoutMs: 5000 },
    ),
    6000,
    {} as { teams?: SdbTeamRow[] | null },
  );
  return (res?.teams ?? []) as SdbTeamRow[];
}

/** ESPN's search finds every club sharing a name (Barcelona, Barcelona SC, ...). */
async function searchEspnTeams(query: string): Promise<EspnSearchTeamContent[]> {
  type EspnSearch = {
    results?: Array<{ type?: string; contents?: EspnSearchTeamContent[] }>;
  };
  const data = await withLimit(
    fetchPublicJson<EspnSearch>(
      `https://site.api.espn.com/apis/search/v2?query=${encodeURIComponent(query)}&limit=20`,
      { retries: 1, timeoutMs: 5000 },
    ),
    6000,
    {} as EspnSearch,
  );
  const teams = (data?.results ?? [])
    .filter((group) => group?.type === "team")
    .flatMap((group) => group.contents ?? [])
    .filter((team) => !!espnSearchTeamId(team) && !!team?.displayName && !!espnSearchPath(team));

  const seen = new Set<string>();
  const unique: EspnSearchTeamContent[] = [];
  for (const team of teams) {
    const path = espnSearchPath(team);
    const id = espnSearchTeamId(team);
    const key = `${path}:${id}`;
    if (!path || !id || seen.has(key)) continue;
    seen.add(key);
    unique.push(team);
  }
  return unique.slice(0, 20);
}

function mapEspnSearchTeam(team: EspnSearchTeamContent): SearchResult | null {
  const path = espnSearchPath(team);
  const id = espnSearchTeamId(team);
  if (!id || !team.displayName || !path) return null;
  return {
    entity_type: "team",
    external_id: espnTeamExternalId(path, id),
    name: team.displayName,
    display_subtitle: [team.subtitle, team.sport?.toUpperCase()].filter(Boolean).join(" · "),
    sport: team.sport ?? undefined,
    league: team.subtitle ?? undefined,
    thumb_url: team.image?.default ?? team.image?.defaultDark ?? undefined,
  };
}

export async function searchSportsEntity(query: string): Promise<SearchResult[]> {
  const qLower = query.trim().toLowerCase();
  const [primaryTeams, playerRows, leaguesAll, espnTeams] = await Promise.all([
    searchTeamsByName(query),
    searchPlayers(query),
    // Leagues must never block/starve team & player results
    withLimit(fetchAllLeagues(), 4000, [] as LeagueRow[]),
    query.trim().length >= 3 ? searchEspnTeams(query) : Promise.resolve([] as EspnSearchTeamContent[]),
  ]);

  const teamRows: SdbTeamRow[] = [...primaryTeams];
  const seenTeamIds = new Set(teamRows.map((t) => String(t.idTeam)));
  const espnNames = espnTeams
    .map((team) => (team.displayName ?? "").trim())
    .filter((name) => name.length > 1);
  const extraNames = espnNames.filter(
    (n) => n.toLowerCase() !== qLower && !teamRows.some((t) => (t.strTeam ?? "").toLowerCase() === n.toLowerCase()),
  );
  const extraLists = await Promise.all(extraNames.map((n) => searchTeamsByName(n).catch(() => [])));
  for (const row of extraLists.flat()) {
    const id = String(row.idTeam ?? "");
    if (!id || seenTeamIds.has(id)) continue;
    seenTeamIds.add(id);
    teamRows.push(row);
  }

  const teamsRes = { teams: teamRows };
  const espnResults = espnTeams
    .map(mapEspnSearchTeam)
    .filter((result): result is SearchResult => !!result);


  const results: SearchResult[] = [];

  const leagueMatches = leaguesAll
    .filter((league) => {
      const name = (league.strLeague ?? "").toLowerCase();
      const alt = (league.strLeagueAlternate ?? "").toLowerCase();
      return name.includes(qLower) || alt.includes(qLower);
    })
    .slice(0, 8);

  for (const league of leagueMatches) {
    if (!league.idLeague || !league.strLeague) continue;
    results.push({
      entity_type: "league",
      external_id: `${LEAGUE_PREFIX}${league.idLeague}`,
      name: String(league.strLeague),
      display_subtitle: [league.strSport, league.strCountry].filter(Boolean).join(" · "),
      sport: league.strSport ?? undefined,
      league: league.strLeague ?? undefined,
      country: league.strCountry ?? undefined,
      thumb_url: (league.strBadge || league.strLogo) ?? undefined,
    });
  }

  for (const team of (teamsRes?.teams ?? []) as Array<Record<string, string | null>>) {
    if (!team.idTeam || !team.strTeam) continue;
    results.push({
      entity_type: "team",
      external_id: String(team.idTeam),
      name: String(team.strTeam),
      display_subtitle: [team.strLeague, team.strCountry].filter(Boolean).join(" · "),
      sport: team.strSport ?? undefined,
      league: team.strLeague ?? undefined,
      country: team.strCountry ?? undefined,
      thumb_url: (team.strTeamBadge || team.strTeamLogo || team.strTeamFanart1) ?? undefined,
    });
  }

  const seenResultKeys = new Set(
    results.map((result) =>
      [result.entity_type, comparableName(result.name), comparableName(result.league), comparableName(result.sport)].join("|"),
    ),
  );

  for (const result of espnResults) {
    const key = [result.entity_type, comparableName(result.name), comparableName(result.league), comparableName(result.sport)].join("|");
    if (seenResultKeys.has(key)) continue;
    seenResultKeys.add(key);
    results.push(result);
  }

  for (const player of playerRows) {
    if (!player.idPlayer || !player.strPlayer || !player.idTeam) continue;
    results.push({
      entity_type: "player",
      external_id: String(player.idTeam),
      name: String(player.strPlayer),
      display_subtitle: [player.strTeam, player.strSport].filter(Boolean).join(" · "),
      sport: player.strSport ?? undefined,
      league: player.strTeam ?? undefined,
      country: player.strNationality ?? undefined,
      thumb_url: (player.strThumb || player.strCutout) ?? undefined,
    });
  }

  return results.slice(0, 30);
}


function toScore(v: string | null | undefined): number | null {
  if (v == null || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function mapEvent(event: Record<string, string | null>): UpcomingEvent {
  return {
    external_id: String(event.idEvent),
    event_name: String(event.strEvent ?? ""),
    home: String(event.strHomeTeam ?? ""),
    away: String(event.strAwayTeam ?? ""),
    home_score: toScore(event.intHomeScore),
    away_score: toScore(event.intAwayScore),
    status: event.strStatus ?? undefined,
    league: event.strLeague ?? undefined,
    venue: event.strVenue ?? undefined,
    timestamp: event.strTimestamp
      ? new Date(String(event.strTimestamp).replace(" ", "T") + "Z").toISOString()
      : null,
  };
}

async function fetchUpcomingForTeamLive(teamId: string): Promise<UpcomingEvent[]> {
  const res = await fetchJson<{ events?: Array<Record<string, string | null>> | null }>(
    `${BASE}/eventsnext.php?id=${encodeURIComponent(teamId)}`,
  );
  const events = (res?.events ?? []) as Array<Record<string, string | null>>;
  return events.map(mapEvent);
}

export async function fetchUpcomingForTeam(
  teamId: string,
  hints: { name?: string | null; league?: string | null; sport?: string | null } = {},
): Promise<UpcomingEvent[]> {
  return fetchScheduleForTeam(teamId, hints);
}

async function fetchRecentForTeamLive(teamId: string, hints: TeamHints = {}): Promise<UpcomingEvent[]> {
  const espnTeam = parseEspnTeamExternalId(teamId);
  if (espnTeam) {
    const now = Date.now();
    const events = await fetchEspnTeamScheduleById(espnTeam.path, espnTeam.id).catch(() => [] as UpcomingEvent[]);
    return events
      .filter((event) => event.timestamp && new Date(event.timestamp).getTime() <= now)
      .sort((a, b) => {
        const ta = a.timestamp ? new Date(a.timestamp).getTime() : 0;
        const tb = b.timestamp ? new Date(b.timestamp).getTime() : 0;
        return tb - ta;
      })
      .slice(0, 10);
  }

  const res = await fetchJson<{ results?: Array<Record<string, string | null>> | null }>(
    `${BASE}/eventslast.php?id=${encodeURIComponent(teamId)}`,
  );
  const sportsDbEvents = ((res?.results ?? []) as Array<Record<string, string | null>>).map(mapEvent);
  const team = await lookupTeam(teamId).catch(() => null);
  const displayTeamName = team?.strTeam ?? hints.name ?? "";
  const leagueIds = [team?.idLeague, team?.idLeague2, team?.idLeague3, team?.idLeague4]
    .filter((id): id is string => !!id && id !== "0");
  const espnEvents = displayTeamName
    ? await fetchEspnTeamSchedule(
        displayTeamName,
        leagueIds,
        team?.strLeague ?? hints.league,
        team?.strSport ?? hints.sport,
      ).catch(() => [] as UpcomingEvent[])
    : [];
  const now = Date.now();
  const collected = new Map<string, UpcomingEvent>();
  for (const event of [...sportsDbEvents, ...espnEvents]) {
    if (!event.timestamp || new Date(event.timestamp).getTime() > now) continue;
    addUniqueEvent(collected, event);
  }
  return Array.from(collected.values())
    .sort((a, b) => Date.parse(b.timestamp ?? "") - Date.parse(a.timestamp ?? ""))
    .slice(0, 20);
}

export async function fetchRecentForTeam(teamId: string, hints: TeamHints = {}): Promise<UpcomingEvent[]> {
  return withEventCache(
    { provider: "results-v2", entityType: "team", entityId: teamId, dataKind: "recent" },
    () => fetchRecentForTeamLive(teamId, hints),
    { ttlMs: 5 * 60_000 },
  );
}

function currentSeasons(sport: string | null | undefined): string[] {
  const y = new Date().getUTCFullYear();
  const s = (sport ?? "").toLowerCase();
  const dashed = [`${y - 1}-${y}`, `${y}-${y + 1}`];
  const single = [String(y - 1), String(y), String(y + 1)];
  if (
    s.includes("soccer") ||
    s.includes("football") ||
    s.includes("hockey") ||
    s.includes("basketball") ||
    s.includes("rugby")
  ) {
    return [...dashed, ...single];
  }
  return [...single, ...dashed];
}

type LeagueEventLoadOptions = {
  includeRounds?: boolean;
  maxRoundEvents?: number;
  sportHint?: string | null;
};

function maxRoundsForSport(sport: string | null | undefined): number {
  const key = (sport ?? "").toLowerCase();
  if (key.includes("baseball")) return 80;
  if (key.includes("basket")) return 45;
  if (key.includes("rugby")) return 35;
  if (key.includes("fighting")) return 25;
  return 50;
}

function futureEventCount(events: Iterable<UpcomingEvent>): number {
  const now = Date.now();
  let count = 0;
  for (const event of events) {
    if (!event.timestamp || new Date(event.timestamp).getTime() > now) count += 1;
  }
  return count;
}

async function fetchLeagueRoundEventsLive(
  leagueId: string,
  sport: string | null | undefined,
  maxEvents: number,
): Promise<UpcomingEvent[]> {
  const collected = new Map<string, UpcomingEvent>();
  const seasons = currentSeasons(sport);
  const maxRounds = maxRoundsForSport(sport);

  for (const season of seasons) {
    let seasonHadEvents = false;
    let consecutiveEmpty = 0;
    for (let round = 1; round <= maxRounds; round += 1) {
      const res = await fetchJson<{ events?: Array<Record<string, string | null>> | null }>(
        `${BASE}/eventsround.php?id=${encodeURIComponent(leagueId)}&r=${round}&s=${encodeURIComponent(season)}`,
        { retries: 0, timeoutMs: 4500 },
      );
      const events = (res?.events ?? []) as Array<Record<string, string | null>>;
      if (events.length === 0) {
        consecutiveEmpty += 1;
        if (seasonHadEvents && consecutiveEmpty >= 8) break;
        if (!seasonHadEvents && round >= 10) break;
        continue;
      }

      seasonHadEvents = true;
      consecutiveEmpty = 0;
      for (const event of events) {
        const mapped = mapEvent(event);
        if (mapped.external_id) collected.set(mapped.external_id, mapped);
      }
      if (collected.size >= maxEvents) break;
    }
    if (collected.size >= maxEvents) break;
  }

  return Array.from(collected.values());
}

async function fetchLeagueEventsLive(
  leagueId: string,
  options: LeagueEventLoadOptions = {},
): Promise<UpcomingEvent[]> {
  const collected = new Map<string, UpcomingEvent>();
  let nextEvents: Array<Record<string, string | null>> = [];
  try {
    const next = await fetchJson<{ events?: Array<Record<string, string | null>> | null }>(
      `${BASE}/eventsnextleague.php?id=${encodeURIComponent(leagueId)}`,
    );
    nextEvents = (next?.events ?? []) as Array<Record<string, string | null>>;
  } catch {
    nextEvents = [];
  }
  for (const event of nextEvents) {
    const mapped = mapEvent(event);
    if (mapped.external_id) collected.set(mapped.external_id, mapped);
  }

  const info = await lookupLeague(leagueId);

  if (options.includeRounds) {
    const roundEvents = await fetchLeagueRoundEventsLive(
      leagueId,
      info?.strSport ?? options.sportHint,
      options.maxRoundEvents ?? 120,
    ).catch(() => [] as UpcomingEvent[]);
    for (const event of roundEvents) {
      if (event.external_id) collected.set(event.external_id, event);
    }
    if (futureEventCount(collected.values()) >= 5) return Array.from(collected.values());
  }

  const seasons = currentSeasons(info?.strSport);
  for (const season of seasons) {
    let events: Array<Record<string, string | null>> = [];
    try {
      const res = await fetchJson<{ events?: Array<Record<string, string | null>> | null }>(
        `${BASE}/eventsseason.php?id=${encodeURIComponent(leagueId)}&s=${encodeURIComponent(season)}`,
      );
      events = (res?.events ?? []) as Array<Record<string, string | null>>;
    } catch {
      events = [];
    }
    for (const event of events) {
      const mapped = mapEvent(event);
      if (mapped.external_id) collected.set(mapped.external_id, mapped);
    }
    if (collected.size >= 200) break;
  }

  return Array.from(collected.values());
}

async function fetchUpcomingForLeagueLive(leagueId: string): Promise<UpcomingEvent[]> {
  const events = await fetchLeagueEventsLive(leagueId);
  const now = Date.now();
  return events
    .filter((event) => event.timestamp && new Date(event.timestamp).getTime() > now)
    .sort((a, b) => {
      const ta = a.timestamp ? new Date(a.timestamp).getTime() : Infinity;
      const tb = b.timestamp ? new Date(b.timestamp).getTime() : Infinity;
      return ta - tb;
    })
    .slice(0, 25);
}

export async function fetchUpcomingForLeague(
  leagueId: string,
  hints: LeagueHints = {},
): Promise<UpcomingEvent[]> {
  return fetchScheduleForLeague(leagueId, hints);
}

async function fetchRecentForLeagueLive(leagueId: string, hints: LeagueHints = {}): Promise<UpcomingEvent[]> {
  const events = await fetchLeagueEventsLive(leagueId, {
    includeRounds: true,
    maxRoundEvents: 140,
    sportHint: hints.sport,
  });
  const espnEvents = await fetchEspnLeagueRecentSchedule(leagueId, hints.name, hints.sport).catch(
    () => [] as UpcomingEvent[],
  );
  const now = Date.now();
  const collected = new Map<string, UpcomingEvent>();
  for (const event of [...events, ...espnEvents]) addUniqueEvent(collected, event);
  return Array.from(collected.values())
    .filter((event) => event.timestamp && new Date(event.timestamp).getTime() <= now)
    .sort((a, b) => {
      const ta = a.timestamp ? new Date(a.timestamp).getTime() : 0;
      const tb = b.timestamp ? new Date(b.timestamp).getTime() : 0;
      return tb - ta;
    })
    .slice(0, 10);
}

export async function fetchRecentForLeague(leagueId: string, hints: LeagueHints = {}): Promise<UpcomingEvent[]> {
  return withEventCache(
    { provider: "results-v2", entityType: "league", entityId: leagueId, dataKind: "recent" },
    () => fetchRecentForLeagueLive(leagueId, hints),
    { ttlMs: 5 * 60_000 },
  );
}
type TeamRow = Record<string, string | null>;

async function lookupTeam(teamId: string): Promise<TeamRow | null> {
  const res = await fetchJson<{ teams?: TeamRow[] | null }>(
    `${BASE}/lookupteam.php?id=${encodeURIComponent(teamId)}`,
  );
  return ((res?.teams ?? [])[0] as TeamRow | undefined) ?? null;
}

function sortByTime(events: UpcomingEvent[]): UpcomingEvent[] {
  return events.sort((a, b) => {
    const ta = a.timestamp ? new Date(a.timestamp).getTime() : Infinity;
    const tb = b.timestamp ? new Date(b.timestamp).getTime() : Infinity;
    return ta - tb;
  });
}

function comparableName(value: string | null | undefined): string {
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

function isSameEntityName(a: string | null | undefined, b: string | null | undefined): boolean {
  const left = comparableName(a);
  const right = comparableName(b);
  if (!left || !right) return false;
  if (left === right) return true;
  if ((left.length >= 5 && right.includes(left)) || (right.length >= 5 && left.includes(right))) {
    return true;
  }
  const leftTokens = left.split(" ").filter((token) => token.length > 1);
  const rightTokens = new Set(right.split(" ").filter((token) => token.length > 1));
  return leftTokens.length > 0 && leftTokens.every((token) => rightTokens.has(token));
}

function eventKey(event: UpcomingEvent): string {
  const date = event.timestamp ? event.timestamp.slice(0, 10) : "no-date";
  return [date, comparableName(event.home), comparableName(event.away)].join(":");
}

function addUniqueEvent(target: Map<string, UpcomingEvent>, event: UpcomingEvent) {
  const key = eventKey(event);
  const eventTime = event.timestamp ? new Date(event.timestamp).getTime() : null;
  if (eventTime != null && Number.isFinite(eventTime)) {
    for (const [existingKey, existing] of target.entries()) {
      const existingTime = existing.timestamp ? new Date(existing.timestamp).getTime() : null;
      if (existingTime == null || !Number.isFinite(existingTime)) continue;
      if (Math.abs(existingTime - eventTime) > 2 * 60_000) continue;
      const sameSides = isSameEntityName(existing.home, event.home) && isSameEntityName(existing.away, event.away);
      const reversedSides = isSameEntityName(existing.home, event.away) && isSameEntityName(existing.away, event.home);
      if (!sameSides && !reversedSides) continue;

      const existingLength = `${existing.home} ${existing.away}`.length;
      const eventLength = `${event.home} ${event.away}`.length;
      const richerNames = eventLength > existingLength ? event : existing;
      const other = richerNames === event ? existing : event;
      target.set(existingKey, mergeEvents(richerNames, other));
      return;
    }
  }
  if (!target.has(key)) target.set(key, event);
}

function seasonYearsForEspn(): number[] {
  const y = new Date().getUTCFullYear();
  return [y, y + 1, y - 1];
}

function inferEspnPathFromLeagueName(leagueName: string | null | undefined): string | null {
  const name = comparableName(leagueName);
  if (!name) return null;
  // Country-specific checks first: "Ecuadorian Serie A" must not resolve to Italy's Serie A.
  if (name.includes("ecuador")) return "soccer/ecu.1";
  if (name.includes("brazil") || name.includes("brasil")) return "soccer/bra.1";
  if (name.includes("argentin")) return "soccer/arg.1";
  if (name.includes("mexic") || name.includes("liga mx")) return "soccer/mex.1";
  if (name.includes("colombian")) return "soccer/col.1";
  if (name.includes("chilean")) return "soccer/chi.1";
  if (name.includes("saudi") || name.includes("ksa")) return "soccer/ksa.1";
  if (name.includes("la liga") || name.includes("spanish")) return "soccer/esp.1";
  if (name.includes("premier league") || name.includes("english")) return "soccer/eng.1";
  if (name.includes("bundesliga") || name.includes("german")) return "soccer/ger.1";
  if (name.includes("serie a") || name.includes("italian")) return "soccer/ita.1";
  if (name.includes("ligue 1") || name.includes("french")) return "soccer/fra.1";
  if (name.includes("primeira") || name.includes("portug")) return "soccer/por.1";
  if (name.includes("eredivisie") || name.includes("dutch")) return "soccer/ned.1";
  if (name.includes("super lig") || name.includes("turkish")) return "soccer/tur.1";
  if (name.includes("champions league")) return "soccer/uefa.champions";
  if (name.includes("europa league")) return "soccer/uefa.europa";
  if (name.includes("conference league")) return "soccer/uefa.europa.conf";
  if (name.includes("j1") || name.includes("j league") || name.includes("japanese")) return "soccer/jpn.1";
  if (name.includes("major league soccer") || name === "mls") return "soccer/usa.1";
  if (name.includes("nba")) return "basketball/nba";
  if (name.includes("wnba")) return "basketball/wnba";
  if (name.includes("mlb") || name.includes("major league baseball")) return "baseball/mlb";
  if (name.includes("nhl") || name.includes("national hockey")) return "hockey/nhl";
  if (name.includes("nfl") || name.includes("national football league")) return "football/nfl";
  return null;
}


function dedupeStrings(values: Array<string | null | undefined>): string[] {
  return Array.from(new Set(values.filter((value): value is string => !!value && value.length > 0)));
}

function espnSportKey(sport: string | null | undefined): string {
  return (sport ?? "").toLowerCase().trim();
}

function espnPathsForTeam(
  leagueIds: string[],
  leagueName?: string | null,
  sport?: string | null,
): string[] {
  const key = espnSportKey(sport);
  const fallback =
    ESPN_FALLBACK_PATHS_BY_SPORT[key] ??
    (key.includes("soccer") || key.includes("football") && !key.includes("american")
      ? ESPN_FALLBACK_PATHS_BY_SPORT.soccer
      : key.includes("basket")
        ? ESPN_FALLBACK_PATHS_BY_SPORT.basketball
        : key.includes("baseball")
          ? ESPN_FALLBACK_PATHS_BY_SPORT.baseball
          : key.includes("hockey")
            ? ESPN_FALLBACK_PATHS_BY_SPORT.hockey
            : ESPN_FALLBACK_PATHS_BY_SPORT.soccer);
  const specific = dedupeStrings([
    ...leagueIds.map((id) => ESPN_PATH_BY_SPORTSDB_LEAGUE_ID[id]),
    inferEspnPathFromLeagueName(leagueName),
  ]);
  // When we know the team's actual competition, never widen to generic league guesses:
  // otherwise e.g. "Barcelona SC" (Ecuador) would match FC Barcelona in LaLiga.
  if (specific.length > 0) return specific.slice(0, 10);
  return dedupeStrings([...fallback]).slice(0, 10);
}




type EspnTeam = {
  id?: string;
  name?: string;
  displayName?: string;
  location?: string;
  shortDisplayName?: string;
};

type EspnTeamsResponse = {
  sports?: Array<{
    leagues?: Array<{
      name?: string;
      teams?: Array<{ team?: EspnTeam }>;
    }>;
  }>;
};

async function fetchEspnLeagueTeams(path: string) {
  const data = await fetchPublicJson<EspnTeamsResponse>(`${ESPN_SITE_BASE}/${path}/teams`);
  const league = data.sports?.[0]?.leagues?.[0];
  const teams = (league?.teams ?? []).map((row) => row.team).filter((team): team is EspnTeam => !!team?.id);
  return { leagueName: league?.name ?? path, teams };
}

function findEspnTeamId(teams: EspnTeam[], teamName: string): string | null {
  const match = teams.find((team) =>
    [team.displayName, team.name, team.location, team.shortDisplayName].some((name) =>
      isSameEntityName(name, teamName),
    ),
  );
  return match?.id ?? null;
}

function scoreToNumber(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "string") {
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
  }
  if (value && typeof value === "object") {
    const record = value as { value?: unknown; displayValue?: unknown };
    return scoreToNumber(record.value ?? record.displayValue);
  }
  return null;
}

type EspnCompetitor = {
  id?: string;
  homeAway?: string;
  score?: unknown;
};

type EspnCoreEvent = {
  id?: string;
  date?: string;
  name?: string;
  competitions?: Array<{
    competitors?: EspnCompetitor[];
    venue?: { fullName?: string; name?: string };
    status?: { type?: { description?: string; name?: string } };
  }>;
  venues?: Array<{ fullName?: string; name?: string }>;
};

type EspnSiteCompetitor = EspnCompetitor & {
  team?: { displayName?: string; name?: string };
};

type EspnSiteEvent = {
  id?: string;
  date?: string;
  name?: string;
  competitions?: Array<{
    competitors?: EspnSiteCompetitor[];
    venue?: { fullName?: string; name?: string };
    status?: { type?: { description?: string; name?: string } };
  }>;
  venues?: Array<{ fullName?: string; name?: string }>;
};

function parseEspnEventName(name: string | undefined) {
  if (!name) return { home: "", away: "" };
  if (name.includes(" at ")) {
    const [away, home] = name.split(" at ");
    return { home: home?.trim() ?? "", away: away?.trim() ?? "" };
  }
  if (name.includes(" vs ")) {
    const [home, away] = name.split(" vs ");
    return { home: home?.trim() ?? "", away: away?.trim() ?? "" };
  }
  return { home: "", away: "" };
}

function mapEspnCoreEvent(
  event: EspnCoreEvent,
  teamNames: Map<string, string>,
  leagueName: string,
  slug: string,
): UpcomingEvent | null {
  const competition = event.competitions?.[0];
  const competitors = competition?.competitors ?? [];
  const parsed = parseEspnEventName(event.name);
  const home = competitors.find((competitor) => competitor.homeAway === "home");
  const away = competitors.find((competitor) => competitor.homeAway === "away");
  const homeName = (home?.id ? teamNames.get(home.id) : undefined) ?? parsed.home;
  const awayName = (away?.id ? teamNames.get(away.id) : undefined) ?? parsed.away;
  const date = event.date ? new Date(event.date) : null;
  const timestamp = date && Number.isFinite(date.getTime()) ? date.toISOString() : null;
  if (!event.id || !homeName || !awayName || !timestamp) return null;
  return {
    external_id: `espn:${slug}:${event.id}`,
    event_name: `${homeName} vs ${awayName}`,
    home: homeName,
    away: awayName,
    home_score: scoreToNumber(home?.score),
    away_score: scoreToNumber(away?.score),
    status: competition?.status?.type?.description ?? competition?.status?.type?.name,
    league: leagueName,
    venue: competition?.venue?.fullName ?? competition?.venue?.name ?? event.venues?.[0]?.fullName ?? event.venues?.[0]?.name,
    timestamp,
  };
}

function mapEspnSiteEvent(event: EspnSiteEvent, leagueName: string, slug: string): UpcomingEvent | null {
  const competition = event.competitions?.[0];
  const competitors = competition?.competitors ?? [];
  const parsed = parseEspnEventName(event.name);
  const home = competitors.find((competitor) => competitor.homeAway === "home");
  const away = competitors.find((competitor) => competitor.homeAway === "away");
  const homeName = home?.team?.displayName ?? home?.team?.name ?? parsed.home;
  const awayName = away?.team?.displayName ?? away?.team?.name ?? parsed.away;
  const date = event.date ? new Date(event.date) : null;
  const timestamp = date && Number.isFinite(date.getTime()) ? date.toISOString() : null;
  if (!event.id || !homeName || !awayName || !timestamp) return null;
  return {
    external_id: `espn:${slug}:${event.id}`,
    event_name: `${homeName} vs ${awayName}`,
    home: homeName,
    away: awayName,
    home_score: scoreToNumber(home?.score),
    away_score: scoreToNumber(away?.score),
    status: competition?.status?.type?.description ?? competition?.status?.type?.name,
    league: leagueName,
    venue: competition?.venue?.fullName ?? competition?.venue?.name ?? event.venues?.[0]?.fullName ?? event.venues?.[0]?.name,
    timestamp,
  };
}

async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  mapper: (item: T) => Promise<R>,
): Promise<R[]> {
  const results: R[] = [];
  let index = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (index < items.length) {
      const current = items[index];
      index += 1;
      results.push(await mapper(current));
    }
  });
  await Promise.all(workers);
  return results;
}

type EspnCoreRefsResponse = {
  items?: Array<{ $ref?: string }>;
};

async function fetchEspnTeamSchedule(
  teamName: string,
  leagueIds: string[],
  leagueName?: string | null,
  sport?: string | null,
): Promise<UpcomingEvent[]> {
  const collected = new Map<string, UpcomingEvent>();
  const paths = espnPathsForTeam(leagueIds, leagueName, sport);
  for (const path of paths) {
    const { leagueName: espnLeagueName, teams } = await fetchEspnLeagueTeams(path).catch(() => ({
      leagueName: path,
      teams: [] as EspnTeam[],
    }));
    const espnTeamId = findEspnTeamId(teams, teamName);
    if (!espnTeamId) continue;
    const teamNames = new Map<string, string>();
    for (const team of teams) {
      const id = team.id;
      const name = team.displayName ?? team.name ?? team.location;
      if (id && name) teamNames.set(id, name);
    }

    const siteEvents = await fetchEspnTeamScheduleFromSite(path, espnTeamId, espnLeagueName).catch(
      () => [] as UpcomingEvent[],
    );
    for (const event of siteEvents) {
      addUniqueEvent(collected, event);
    }

    const [sportPart, leaguePart] = path.split("/");
    for (const seasonYear of seasonYearsForEspn()) {
      const refs = await fetchPublicJson<EspnCoreRefsResponse>(
        `${ESPN_CORE_BASE}/${sportPart}/leagues/${leaguePart}/seasons/${seasonYear}/teams/${espnTeamId}/events?limit=100`,
      ).catch(() => ({}) as EspnCoreRefsResponse);
      const eventRefs = (refs.items ?? [])
        .map((item) => item.$ref?.replace("http://", "https://"))
        .filter((url): url is string => !!url);
      const events = await mapWithConcurrency(eventRefs, 6, async (url) => {
        const event = await fetchPublicJson<EspnCoreEvent>(url, { retries: 0, timeoutMs: 5000 }).catch(
          () => ({}) as EspnCoreEvent,
        );
        return mapEspnCoreEvent(event, teamNames, espnLeagueName, path);
      });
      for (const event of events) {
        if (event) addUniqueEvent(collected, event);
      }
    }
    // Found the team in this league; that schedule is authoritative.
    if (collected.size > 0) break;
  }
  return Array.from(collected.values());
}

async function fetchEspnTeamScheduleById(path: string, espnTeamId: string): Promise<UpcomingEvent[]> {
  const collected = new Map<string, UpcomingEvent>();
  const { leagueName: espnLeagueName, teams } = await fetchEspnLeagueTeams(path).catch(() => ({
    leagueName: path,
    teams: [] as EspnTeam[],
  }));
  const teamNames = new Map<string, string>();
  for (const team of teams) {
    const id = team.id;
    const name = team.displayName ?? team.name ?? team.location;
    if (id && name) teamNames.set(id, name);
  }

  const siteEvents = await fetchEspnTeamScheduleFromSite(path, espnTeamId, espnLeagueName).catch(
    () => [] as UpcomingEvent[],
  );
  for (const event of siteEvents) addUniqueEvent(collected, event);

  const [sportPart, leaguePart] = path.split("/");
  if (sportPart && leaguePart) {
    for (const seasonYear of seasonYearsForEspn()) {
      const refs = await fetchPublicJson<EspnCoreRefsResponse>(
        `${ESPN_CORE_BASE}/${sportPart}/leagues/${leaguePart}/seasons/${seasonYear}/teams/${espnTeamId}/events?limit=100`,
      ).catch(() => ({}) as EspnCoreRefsResponse);
      const eventRefs = (refs.items ?? [])
        .map((item) => item.$ref?.replace("http://", "https://"))
        .filter((url): url is string => !!url);
      const events = await mapWithConcurrency(eventRefs, 6, async (url) => {
        const event = await fetchPublicJson<EspnCoreEvent>(url, { retries: 0, timeoutMs: 5000 }).catch(
          () => ({}) as EspnCoreEvent,
        );
        return mapEspnCoreEvent(event, teamNames, espnLeagueName, path);
      });
      for (const event of events) {
        if (event) addUniqueEvent(collected, event);
      }
    }
  }

  return Array.from(collected.values());
}

type EspnScoreboardResponse = {
  leagues?: Array<{ name?: string }>;
  events?: EspnSiteEvent[];
};

type EspnTeamScheduleResponse = EspnScoreboardResponse & {
  season?: { displayName?: string; name?: string };
};

async function fetchEspnTeamScheduleFromSite(
  path: string,
  espnTeamId: string,
  fallbackLeagueName: string,
): Promise<UpcomingEvent[]> {
  const data = await fetchPublicJson<EspnTeamScheduleResponse>(
    `${ESPN_SITE_BASE}/${path}/teams/${encodeURIComponent(espnTeamId)}/schedule`,
    { retries: 1, timeoutMs: 8000 },
  );
  const leagueName = data.leagues?.[0]?.name ?? data.season?.displayName ?? data.season?.name ?? fallbackLeagueName;
  return (data.events ?? [])
    .map((event) => mapEspnSiteEvent(event, leagueName, path))
    .filter((event): event is UpcomingEvent => !!event);
}

function dateRangeForNextYear(): string {
  const now = new Date();
  // ESPN's public scoreboard endpoint returns empty when the date window is too wide.
  // Keep the range safely under one year so league tables stay complete instead of collapsing to one match.
  const end = new Date(now.getTime() + 360 * 24 * 60 * 60 * 1000);
  const fmt = (date: Date) => date.toISOString().slice(0, 10).replace(/-/g, "");
  return `${fmt(now)}-${fmt(end)}`;
}

function dateRangeForRecentResults(): string {
  const now = new Date();
  const start = new Date(now.getTime() - 14 * 24 * 60 * 60 * 1000);
  const fmt = (date: Date) => date.toISOString().slice(0, 10).replace(/-/g, "");
  return `${fmt(start)}-${fmt(now)}`;
}

async function fetchEspnLeagueRecentSchedule(
  leagueId: string,
  leagueName?: string | null,
  sport?: string | null,
): Promise<UpcomingEvent[]> {
  const path = ESPN_PATH_BY_SPORTSDB_LEAGUE_ID[leagueId] ?? inferEspnPathFromLeagueName(leagueName);
  if (!path) return [];
  void sport;
  const data = await fetchPublicJson<EspnScoreboardResponse>(
    `${ESPN_SITE_BASE}/${path}/scoreboard?dates=${dateRangeForRecentResults()}&limit=500`,
  );
  const resolvedLeagueName = data.leagues?.[0]?.name ?? leagueName ?? path;
  return (data.events ?? [])
    .map((event) => mapEspnSiteEvent(event, resolvedLeagueName, path))
    .filter((event): event is UpcomingEvent => !!event);
}

async function fetchEspnLeagueSchedule(
  leagueId: string,
  leagueName?: string | null,
  sport?: string | null,
): Promise<UpcomingEvent[]> {
  const path =
    ESPN_PATH_BY_SPORTSDB_LEAGUE_ID[leagueId] ?? inferEspnPathFromLeagueName(leagueName) ?? null;
  if (!path) return [];
  void sport;
  const data = await fetchPublicJson<EspnScoreboardResponse>(
    `${ESPN_SITE_BASE}/${path}/scoreboard?dates=${dateRangeForNextYear()}&limit=500`,
  );
  const espnLeagueName = data.leagues?.[0]?.name ?? leagueName ?? path;
  return (data.events ?? [])
    .map((event) => mapEspnSiteEvent(event, espnLeagueName, path))
    .filter((event): event is UpcomingEvent => !!event);
}


export type LeagueHints = { name?: string | null; sport?: string | null };
export type TeamHints = { name?: string | null; league?: string | null; sport?: string | null };

/** Full future schedule for a team: next-events + all league season fixtures involving the team. */
async function fetchScheduleForTeamLive(
  teamId: string,
  hints: TeamHints = {},
): Promise<UpcomingEvent[]> {
  const now = Date.now();
  const espnTeam = parseEspnTeamExternalId(teamId);
  if (espnTeam) {
    const events = await fetchEspnTeamScheduleById(espnTeam.path, espnTeam.id).catch(() => [] as UpcomingEvent[]);
    return sortByTime(
      events.filter((event) => !event.timestamp || new Date(event.timestamp).getTime() > now),
    ).slice(0, 60);
  }

  const collected = new Map<string, UpcomingEvent>();

  const next = await fetchUpcomingForTeamLive(teamId).catch(() => [] as UpcomingEvent[]);
  for (const event of next) addUniqueEvent(collected, event);

  const team = await lookupTeam(teamId).catch(() => null);
  // Hints from the stored watchlist row keep this working when TheSportsDB rate-limits us.
  const displayTeamName = team?.strTeam ?? hints.name ?? "";
  const teamName = displayTeamName.toLowerCase();
  const hintLeague = team?.strLeague ?? hints.league ?? null;
  const hintSport = team?.strSport ?? hints.sport ?? null;
  const leagueIds = [team?.idLeague, team?.idLeague2, team?.idLeague3, team?.idLeague4]
    .filter((id): id is string => !!id && id !== "0");

  for (const leagueId of leagueIds) {
    const events = await fetchLeagueEventsLive(leagueId, {
      includeRounds: true,
      maxRoundEvents: 80,
      sportHint: hintSport,
    }).catch(() => [] as UpcomingEvent[]);
    for (const event of events) {
      const involves =
        !teamName ||
        isSameEntityName(event.home, teamName) ||
        isSameEntityName(event.away, teamName);
      if (!involves) continue;
      if (event.timestamp && new Date(event.timestamp).getTime() <= now) continue;
      addUniqueEvent(collected, event);
    }
  }

  const espnEvents = displayTeamName
    ? await fetchEspnTeamSchedule(displayTeamName, leagueIds, hintLeague, hintSport).catch(
        () => [] as UpcomingEvent[],
      )
    : [];
  for (const event of espnEvents) {
    if (event.timestamp && new Date(event.timestamp).getTime() <= now) continue;
    addUniqueEvent(collected, event);
  }

  return sortByTime(
    Array.from(collected.values()).filter(
      (e) => !e.timestamp || new Date(e.timestamp).getTime() > now,
    ),
  ).slice(0, 60);
}

export async function fetchScheduleForTeam(
  teamId: string,
  hints: TeamHints = {},
): Promise<UpcomingEvent[]> {
  return withEventCache(
    { provider: "schedule-v9", entityType: "team", entityId: teamId, dataKind: "upcoming" },
    () => fetchScheduleForTeamLive(teamId, hints),
    { ttlMs: 20 * 60_000, minFreshEvents: 1 },
  );
}

/** Full future schedule for a league. */
async function fetchScheduleForLeagueLive(
  leagueId: string,
  hints: LeagueHints = {},
): Promise<UpcomingEvent[]> {
  const now = Date.now();
  const events = await fetchLeagueEventsLive(leagueId, {
    includeRounds: true,
    maxRoundEvents: 140,
    sportHint: hints.sport,
  }).catch(() => [] as UpcomingEvent[]);
  const info = await lookupLeague(leagueId).catch(() => null);
  const espnEvents = await fetchEspnLeagueSchedule(
    leagueId,
    info?.strLeague ?? hints.name,
    info?.strSport ?? hints.sport,
  ).catch(() => [] as UpcomingEvent[]);
  const collected = new Map<string, UpcomingEvent>();
  for (const event of [...events, ...espnEvents]) addUniqueEvent(collected, event);
  return sortByTime(
    Array.from(collected.values()).filter((e) => e.timestamp && new Date(e.timestamp).getTime() > now),
  ).slice(0, 100);
}

export async function fetchScheduleForLeague(
  leagueId: string,
  hints: LeagueHints = {},
): Promise<UpcomingEvent[]> {
  return withEventCache(
    { provider: "schedule-v9", entityType: "league", entityId: leagueId, dataKind: "upcoming" },
    () => fetchScheduleForLeagueLive(leagueId, hints),
    { ttlMs: 20 * 60_000, minFreshEvents: 1 },
  );
}
