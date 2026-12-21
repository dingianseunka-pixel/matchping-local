import type { SearchResult, UpcomingEvent } from "./sports-types";
import { MMA_PREFIX } from "./sports-providers";
import { withEventCache } from "./sports-cache.server";
import {
  ESPN_MMA_ID_PREFIX,
  getRecentEspnMmaFights,
  getUpcomingEspnMmaFights,
  searchEspnMmaFighters,
} from "./espn-mma.server";


const MMA_BASE = "https://v1.mma.api-sports.io";

type ApiSportsListResponse<T> = {
  response?: T[];
  errors?: unknown;
};

type MmaFighter = {
  id: number;
  name: string;
  nickname?: string | null;
  photo?: string | null;
  category?: string | null;
  team?: { id?: number | null; name?: string | null } | null;
  country?: { name?: string | null; flag?: string | null } | null;
};

type MmaFight = {
  id: number;
  slug?: string | null;
  date: string;
  status?: { short?: string | null; long?: string | null } | null;
  is_main?: boolean | null;
  category?: string | null;
  fighters?: {
    first?: { id?: number; name?: string; winner?: boolean | null } | null;
    second?: { id?: number; name?: string; winner?: boolean | null } | null;
  } | null;
  slug_league?: string | null;
};

function apiSportsHeaders() {
  const key = process.env.API_SPORTS_KEY;
  if (!key) throw new Error("API_SPORTS_KEY saknas");
  return { "x-apisports-key": key };
}

async function apiSportsGet<T>(path: string, params: Record<string, string | number>) {
  const url = new URL(`${MMA_BASE}${path}`);
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, String(value));
  const retries = 3;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const ctl = new AbortController();
    const to = setTimeout(() => ctl.abort(), 8000);
    try {
      const res = await fetch(url, { headers: apiSportsHeaders(), signal: ctl.signal });
      clearTimeout(to);
      if (!res.ok) {
        if ((res.status === 429 || res.status >= 500) && attempt < retries) {
          await new Promise((r) => setTimeout(r, 300 * 2 ** attempt + Math.random() * 200));
          continue;
        }
        return null;
      }
      return (await res.json().catch(() => null)) as T | null;
    } catch {
      clearTimeout(to);
      if (attempt < retries) {
        await new Promise((r) => setTimeout(r, 300 * 2 ** attempt + Math.random() * 200));
        continue;
      }
      return null;
    }
  }
  return null;
}

function normalizeName(value: string) {
  return value.trim().replace(/\s+/g, " ");
}

function searchTerms(query: string) {
  const parts = normalizeName(query).split(" ").filter((part) => part.length >= 3);
  return Array.from(new Set([query, parts.at(-1), parts[0]].filter(Boolean) as string[])).slice(0, 3);
}

function matchesQuery(fighterName: string, query: string) {
  const haystack = fighterName.toLowerCase();
  const tokens = normalizeName(query).toLowerCase().split(" ").filter((part) => part.length >= 2);
  return tokens.length === 0 || tokens.every((token) => haystack.includes(token));
}

function mapFighter(fighter: MmaFighter): SearchResult {
  return {
    entity_type: "player",
    external_id: `${MMA_PREFIX}${fighter.id}`,
    name: fighter.name,
    display_subtitle: [fighter.category, fighter.country?.name].filter(Boolean).join(" · "),
    sport: "MMA",
    league: fighter.team?.name ?? fighter.category ?? undefined,
    country: fighter.country?.name ?? undefined,
    thumb_url: fighter.photo ?? undefined,
  };
}

function mapFight(fight: MmaFight): UpcomingEvent {
  const home = fight.fighters?.first?.name ?? "";
  const away = fight.fighters?.second?.name ?? "";
  const finished =
    fight.status?.short === "FT" ||
    fight.status?.long?.toLowerCase().includes("finished") ||
    fight.fighters?.first?.winner === true ||
    fight.fighters?.second?.winner === true;
  return {
    external_id: `${MMA_PREFIX}${fight.id}`,
    event_name: `${home} vs ${away}`,
    home,
    away,
    home_score: finished ? (fight.fighters?.first?.winner ? 1 : 0) : null,
    away_score: finished ? (fight.fighters?.second?.winner ? 1 : 0) : null,
    status: fight.status?.long ?? undefined,
    league: fight.category ?? undefined,
    venue: undefined,
    timestamp: fight.date ? new Date(fight.date).toISOString() : null,
  };
}

async function fetchFightsForFighter(fighterId: string, season: number): Promise<MmaFight[]> {
  const json = await apiSportsGet<ApiSportsListResponse<MmaFight>>("/fights", { fighter: fighterId, season });
  return json?.response ?? [];
}

async function allFightsForFighter(fighterId: string): Promise<MmaFight[]> {
  const year = new Date().getUTCFullYear();
  const seasons = [year - 1, year, year + 1];
  const results = await Promise.all(seasons.map((season) => fetchFightsForFighter(fighterId, season)));
  const merged = new Map<number, MmaFight>();
  for (const group of results) for (const fight of group) merged.set(fight.id, fight);
  return Array.from(merged.values());
}

export async function searchMmaFighters(query: string): Promise<SearchResult[]> {
  const cleanQuery = normalizeName(query);
  const found = new Map<number, MmaFighter>();
  for (const term of searchTerms(cleanQuery)) {
    const json = await apiSportsGet<ApiSportsListResponse<MmaFighter>>("/fighters", { search: term });
    for (const fighter of json?.response ?? []) found.set(fighter.id, fighter);
  }

  const primary = Array.from(found.values())
    .filter((fighter) => matchesQuery(fighter.name, cleanQuery))
    .slice(0, 20)
    .map(mapFighter);

  // ESPN fallback: API-Sports has a daily quota and misses many fighters.
  const espn = await searchEspnMmaFighters(cleanQuery).catch(() => [] as SearchResult[]);
  const seen = new Set(primary.map((r) => normalizeName(r.name).toLowerCase()));
  for (const hit of espn) {
    const key = normalizeName(hit.name).toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    primary.push(hit);
  }
  return primary.slice(0, 25);
}

async function getUpcomingMmaFightsForFighterLive(fighterId: string): Promise<UpcomingEvent[]> {
  const fights = await allFightsForFighter(fighterId);
  const now = Date.now();
  return fights
    .filter((fight) => fight.date && new Date(fight.date).getTime() > now)
    .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime())
    .map(mapFight);
}

export async function getUpcomingMmaFightsForFighter(fighterId: string): Promise<UpcomingEvent[]> {
  if (fighterId.startsWith(ESPN_MMA_ID_PREFIX)) {
    const espnId = fighterId.slice(ESPN_MMA_ID_PREFIX.length);
    return withEventCache(
      { provider: "espn-mma", entityType: "fighter", entityId: espnId, dataKind: "upcoming" },
      () => getUpcomingEspnMmaFights(espnId),
    );
  }
  return withEventCache(
    { provider: "api-sports-mma", entityType: "fighter", entityId: fighterId, dataKind: "upcoming" },
    () => getUpcomingMmaFightsForFighterLive(fighterId),
  );
}

async function getRecentMmaFightsForFighterLive(fighterId: string): Promise<UpcomingEvent[]> {
  const fights = await allFightsForFighter(fighterId);
  const now = Date.now();
  return fights
    .filter((fight) => fight.date && new Date(fight.date).getTime() <= now)
    .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
    .slice(0, 10)
    .map(mapFight);
}

export async function getRecentMmaFightsForFighter(fighterId: string): Promise<UpcomingEvent[]> {
  if (fighterId.startsWith(ESPN_MMA_ID_PREFIX)) {
    const espnId = fighterId.slice(ESPN_MMA_ID_PREFIX.length);
    return withEventCache(
      { provider: "espn-mma", entityType: "fighter", entityId: espnId, dataKind: "recent" },
      () => getRecentEspnMmaFights(espnId),
    );
  }
  return withEventCache(
    { provider: "api-sports-mma", entityType: "fighter", entityId: fighterId, dataKind: "recent" },
    () => getRecentMmaFightsForFighterLive(fighterId),
  );
}
