import type { SearchResult, UpcomingEvent } from "./sports-types";
import { MMA_PREFIX } from "./sports-providers";

/**
 * ESPN fallback for MMA fighters. API-Sports has a daily request quota and a
 * limited fighter database, so fighters like "Daniel Rodriguez" can be missing.
 * ESPN's public search/core APIs cover them and need no API key.
 */
export const ESPN_MMA_ID_PREFIX = "espn-";

const CORE = "https://sports.core.api.espn.com/v2";

async function getJson<T>(url: string): Promise<T | null> {
  const ctl = new AbortController();
  const to = setTimeout(() => ctl.abort(), 8000);
  try {
    const res = await fetch(url, { signal: ctl.signal });
    clearTimeout(to);
    if (!res.ok) return null;
    return (await res.json().catch(() => null)) as T | null;
  } catch {
    clearTimeout(to);
    return null;
  }
}

type EspnSearchResponse = {
  results?: {
    type?: string;
    contents?: {
      uid?: string;
      displayName?: string;
      description?: string;
      subtitle?: string;
      sport?: string;
      image?: { default?: string };
    }[];
  }[];
};

function athleteIdFromUid(uid?: string) {
  const match = /a:(\d+)/.exec(uid ?? "");
  return match?.[1] ?? null;
}

export async function searchEspnMmaFighters(query: string): Promise<SearchResult[]> {
  const url = `https://site.web.api.espn.com/apis/search/v2?query=${encodeURIComponent(query)}&limit=25`;
  const json = await getJson<EspnSearchResponse>(url);
  const players = json?.results?.find((r) => r.type === "player")?.contents ?? [];
  const out: SearchResult[] = [];
  for (const player of players) {
    if (player.sport !== "mma") continue;
    const id = athleteIdFromUid(player.uid);
    if (!id || !player.displayName) continue;
    out.push({
      entity_type: "player",
      external_id: `${MMA_PREFIX}${ESPN_MMA_ID_PREFIX}${id}`,
      name: player.displayName,
      display_subtitle: [player.description ?? "MMA", player.subtitle].filter(Boolean).join(" · "),
      sport: "MMA",
      league: player.subtitle ?? "MMA",
      thumb_url: player.image?.default ?? undefined,
    });
  }
  return out.slice(0, 15);
}

type EventLog = {
  events?: { items?: { competition?: { $ref?: string }; played?: boolean }[] };
};

type Competition = {
  id?: string;
  date?: string;
  competitors?: { id?: string; order?: number; winner?: boolean; athlete?: { $ref?: string } }[];
};

const nameCache = new Map<string, string>();

async function athleteName(ref?: string): Promise<string> {
  if (!ref) return "";
  const url = ref.replace(/^http:/, "https:");
  const cached = nameCache.get(url);
  if (cached) return cached;
  const json = await getJson<{ displayName?: string; fullName?: string }>(url);
  const name = json?.displayName ?? json?.fullName ?? "";
  if (name) nameCache.set(url, name);
  return name;
}

async function fighterCompetitions(fighterId: string): Promise<Competition[]> {
  const log = await getJson<EventLog>(
    `${CORE}/sports/mma/athletes/${fighterId}/eventlog?limit=25`,
  );
  const refs = (log?.events?.items ?? [])
    .map((item) => item.competition?.$ref?.replace(/^http:/, "https:"))
    .filter(Boolean) as string[];
  const comps = await Promise.all(refs.slice(0, 25).map((ref) => getJson<Competition>(ref)));
  return comps.filter(Boolean) as Competition[];
}

async function mapCompetition(comp: Competition): Promise<UpcomingEvent | null> {
  if (!comp.date) return null;
  const sorted = [...(comp.competitors ?? [])].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  const [first, second] = sorted;
  const [home, away] = await Promise.all([
    athleteName(first?.athlete?.$ref),
    athleteName(second?.athlete?.$ref),
  ]);
  const past = new Date(comp.date).getTime() <= Date.now();
  const decided = past && (first?.winner === true || second?.winner === true);
  return {
    external_id: `${MMA_PREFIX}${ESPN_MMA_ID_PREFIX}fight-${comp.id ?? comp.date}`,
    event_name: `${home} vs ${away}`,
    home,
    away,
    home_score: decided ? (first?.winner ? 1 : 0) : null,
    away_score: decided ? (second?.winner ? 1 : 0) : null,
    status: past ? "Finished" : "Scheduled",
    league: "MMA",
    venue: undefined,
    timestamp: new Date(comp.date).toISOString(),
  };
}

async function espnFights(fighterId: string): Promise<UpcomingEvent[]> {
  const comps = await fighterCompetitions(fighterId);
  const mapped = await Promise.all(comps.map(mapCompetition));
  return mapped.filter(Boolean) as UpcomingEvent[];
}

export async function getUpcomingEspnMmaFights(fighterId: string): Promise<UpcomingEvent[]> {
  const now = Date.now();
  return (await espnFights(fighterId))
    .filter((e) => e.timestamp && new Date(e.timestamp).getTime() > now)
    .sort((a, b) => new Date(a.timestamp!).getTime() - new Date(b.timestamp!).getTime());
}

export async function getRecentEspnMmaFights(fighterId: string): Promise<UpcomingEvent[]> {
  const now = Date.now();
  return (await espnFights(fighterId))
    .filter((e) => e.timestamp && new Date(e.timestamp).getTime() <= now)
    .sort((a, b) => new Date(b.timestamp!).getTime() - new Date(a.timestamp!).getTime())
    .slice(0, 10);
}
