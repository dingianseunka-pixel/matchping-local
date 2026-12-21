import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { decryptWatchRow } from "./watch-crypto.server";
import { fetchReliableSchedule, readRememberedSchedule } from "./reliable-schedule.server";
import { buildFeedIcs, type FeedGroup } from "./calendar-ics";
import { watchAnchorId } from "./watch-anchor";

/** Korten ligger på dashboarden och markeras med #watch-<external_id>. */
const CARD_BASE_URL = "https://ndsnotify.com/dashboard";

const MAX_WATCHES = 2000;
// Kortet visar exakt en kommande match – kalendern ska spegla kortet.
const MAX_EVENTS_PER_WATCH = 1;
// Kalenderappar (iOS/Google) ger upp om svaret dröjer. Håll hela svaret
// under ~20 s och nöj dig med de källor som hinner svara.
const TOTAL_BUDGET_MS = 22_000;
const PER_WATCH_TIMEOUT_MS = 6_000;
const CHUNK = 16;

function withTimeout<T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> {
  return new Promise<T>((resolve) => {
    const timer = setTimeout(() => resolve(fallback), ms);
    promise
      .then((value) => {
        clearTimeout(timer);
        resolve(value);
      })
      .catch(() => {
        clearTimeout(timer);
        resolve(fallback);
      });
  });
}

/**
 * Bygger en ICS-feed för en användares samtliga bevakningar.
 * Anropas av den publika prenumerationsrutten – token är hemligheten.
 */
export async function buildFeedForToken(token: string): Promise<string | null> {
  const { encryptFeedToken } = await import("./calendar-feed-secret.server");
  const lookup = await encryptFeedToken(token);
  const candidates = Array.from(new Set([lookup, token]));

  let feed: { user_id: string } | null = null;
  let matched = "";
  for (const candidate of candidates) {
    const { data } = await supabaseAdmin
      .from("calendar_feed")
      .select("user_id")
      .eq("token", candidate)
      .maybeSingle();
    if (data) {
      feed = data;
      matched = candidate;
      break;
    }
  }
  if (!feed) return null;

  await supabaseAdmin
    .from("calendar_feed")
    .update({ last_accessed_at: new Date().toISOString() })
    .eq("token", matched);


  const { data: rows } = await supabaseAdmin
    .from("watchlist")
    .select("id,external_id,name,entity_type,league,country,sport,calendar_alarm_minutes")
    .eq("user_id", feed.user_id)
    .eq("calendar_sync", true)
    .limit(MAX_WATCHES);


  const watches = await Promise.all((rows ?? []).map((row) => decryptWatchRow(row)));

  const groups: FeedGroup[] = [];
  const now = Date.now();
  const deadline = now + TOTAL_BUDGET_MS;

  // Kör bevakningarna i små grupper så att en långsam källa inte
  // gör att hela feeden tar för lång tid.
  // 1) Snabbt: senast kända scheman från cache för ALLA bevakningar.
  const remembered = await Promise.all(
    watches.map(async (watch) => {
      const base = {
        watchId: watch.id,
        entityType: watch.entity_type as "team" | "player" | "league",
        name: watch.name,
        league: watch.league,
        country: watch.country,
        sport: watch.sport,
      };
      for (const limit of [1, 5, 20]) {
        const ev = await readRememberedSchedule({ ...base, limit }).catch(() => []);
        const up = ev.filter((e) => e.timestamp && new Date(e.timestamp).getTime() > now);
        if (up.length) return up.slice(0, MAX_EVENTS_PER_WATCH);
      }
      return [];
    }),
  );

  // 2) Live-hämtning (i grupper) så länge tiden räcker; cache är reserv.
  const live: (typeof remembered[number] | null)[] = watches.map(() => null);
  for (let i = 0; i < watches.length; i += CHUNK) {
    if (Date.now() >= deadline) break;
    const budget = Math.max(1_000, Math.min(PER_WATCH_TIMEOUT_MS, deadline - Date.now()));
    await Promise.all(
      watches.slice(i, i + CHUNK).map(async (watch, j) => {
        const events = await withTimeout(
          fetchReliableSchedule({
            watchId: watch.id,
            entityType: watch.entity_type as "team" | "player" | "league",
            name: watch.name,
            league: watch.league,
            country: watch.country,
            sport: watch.sport,
            limit: MAX_EVENTS_PER_WATCH,
          }),
          budget,
          [],
        );
        const up = events.filter((e) => e.timestamp && new Date(e.timestamp).getTime() > now);
        if (up.length) live[i + j] = up.slice(0, MAX_EVENTS_PER_WATCH);
      }),
    );
  }

  // Alla synkade matcher får alltid en påminnelse 2 timmar före start.
  watches.forEach((watch, idx) => {
    groups.push({
      watchName: watch.name,
      events: live[idx] ?? remembered[idx],
      alarmMinutesBefore: 120,
      cardUrl: watch.external_id ? `${CARD_BASE_URL}#${watchAnchorId(watch.external_id)}` : undefined,
    });
  });

  return buildFeedIcs(groups, {
    calendarName: "MatchPing – mina bevakningar",
    alarmMinutesBefore: 120,
  });
}
