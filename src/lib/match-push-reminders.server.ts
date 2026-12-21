import type { UpcomingEvent } from "./sports-types";
import { pushReminderDue } from "./web-push";
import { sendReminderPush } from "./web-push.server";
import { watchAnchorId } from "./watch-anchor";
import { decryptWatchNames } from "./watch-crypto.server";
import { readRememberedSchedule } from "./reliable-schedule.server";

type PushWatch = {
  id: string; user_id: string; name: string; external_id: string;
  entity_type: "team" | "player" | "league";
  sport: string | null; league: string | null; country: string | null;
  notify_hours_before: number; timezone: string;
};

export async function pushWatchMatches(watch: PushWatch, events: UpcomingEvent[], now: Date) {
  let sent = 0;
  for (const event of events) {
    const start = Date.parse(event.timestamp ?? "");
    if (!pushReminderDue(start, watch.notify_hours_before, now.getTime())) continue;
    const time = new Intl.DateTimeFormat("sv-SE", { timeZone: watch.timezone || "Europe/Stockholm", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(start));
    // Stable even when another source changes the event identifier or match time.
    const day = new Date(start).toISOString().slice(0, 10);
    const identity = `${watch.id}:${event.home.toLowerCase().trim()}:${event.away.toLowerCase().trim()}:${day}`;
    sent += await sendReminderPush(watch.user_id, identity, {
      title: `MatchPing – ${watch.name}`,
      body: `${event.event_name} · ${time}`,
      url: `/dashboard#${watchAnchorId(watch.external_id)}`,
      tag: `match-${watch.id}-${day}`,
    });
  }
  return sent;
}

// Check saved schedules before the slow email/source loop. No browser must be open.
export async function runSavedMatchPush(now: Date, onlyUserId?: string) {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  let sent = 0;
  let after = "";
  while (true) {
    let query = supabaseAdmin.from("watchlist").select("*").order("id").limit(100);
    if (after) query = query.gt("id", after);
    if (onlyUserId) query = query.eq("user_id", onlyUserId);
    const { data, error } = await query;
    if (error) throw error;
    if (!data?.length) break;
    after = data[data.length - 1]!.id;
    const watches = (await decryptWatchNames(data)).filter((watch) => !watch.is_done) as PushWatch[];
    let next = 0;
    await Promise.all(Array.from({ length: 6 }, async () => {
      while (next < watches.length) {
        const watch = watches[next++]!;
        try {
          // Skip schedule reads for people who have not enabled push.
          const { count, error: deviceError } = await supabaseAdmin.from("web_push_subscriptions").select("id", { count: "exact", head: true }).eq("user_id", watch.user_id);
          if (deviceError) throw deviceError;
          if (!count) continue;
          const events = await readRememberedSchedule({ watchId: watch.id, entityType: watch.entity_type, name: watch.name, league: watch.league, country: watch.country, sport: watch.sport, limit: 20 });
          sent += await pushWatchMatches(watch, events, now);
        } catch (error) { console.error("Saved match push failed", error); }
      }
    }));
  }
  return sent;
}