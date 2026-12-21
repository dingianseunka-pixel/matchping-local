import { createFileRoute } from "@tanstack/react-router";
import { MANUAL_MMA_PREFIX, MANUAL_EVENT_PREFIX } from "@/lib/sports-providers";
import { sendTemplateEmail } from "@/lib/email-templates/send-email";
import { fetchHajperScheduleForWatch } from "@/lib/hajper.server";
import type { UpcomingEvent } from "@/lib/sports-types";
import { decryptField, decryptName, decryptWatchNames, maskName } from "@/lib/watch-crypto.server";
import { settleRosterBets } from "@/lib/settle-bets.server";
import { watchAnchorId } from "@/lib/watch-anchor";
import { runSavedMatchPush, pushWatchMatches } from "@/lib/match-push-reminders.server";

// Public cron endpoint. External scheduler posts here regularly
// with header `x-cron-secret: <CRON_SECRET>`. Scans watches, sends reminder
// or new-match emails, and records each send in notification_log so it never
// sends the same one twice.

const DASHBOARD_URL = "https://ndsnotify.com/dashboard";

type WatchRow = {
  id: string;
  user_id: string;
  entity_type: "team" | "player" | "league";
  external_id: string;
  name: string;
  sport: string | null;
  league: string | null;
  country: string | null;
  thumb_url: string | null;
  notify_hours_before: number;
  notify_time_local: string; // "HH:MM:SS"
  timezone: string;
  notify_on_new_match: boolean;
};

type Ev = UpcomingEvent;

function isManualMma(id: string) {
  return id.startsWith(MANUAL_MMA_PREFIX);
}

// Weekday short names (Swedish)
const WEEKDAYS_SV = ["sön", "mån", "tis", "ons", "tor", "fre", "lör"];
const MONTHS_SV = [
  "jan",
  "feb",
  "mar",
  "apr",
  "maj",
  "jun",
  "jul",
  "aug",
  "sep",
  "okt",
  "nov",
  "dec",
];

function formatLocal(dt: Date, timezone: string): string {
  const parts = new Intl.DateTimeFormat("sv-SE", {
    timeZone: timezone,
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(dt);
  return `${parts} (${timezone})`;
}

// Compute wall-clock parts in a given IANA tz
function wallParts(dt: Date, tz: string) {
  const fmt = new Intl.DateTimeFormat("en-CA", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });
  const parts = fmt.formatToParts(dt).reduce<Record<string, string>>((acc, p) => {
    if (p.type !== "literal") acc[p.type] = p.value;
    return acc;
  }, {});
  return {
    year: Number(parts.year),
    month: Number(parts.month),
    day: Number(parts.day),
    hour: Number(parts.hour === "24" ? "0" : parts.hour),
    minute: Number(parts.minute),
    second: Number(parts.second),
  };
}

// Convert local wall time (yyyy-mm-dd HH:MM) in given tz to an absolute Date.
// Uses two-step approximation: build UTC candidate, measure tz offset there,
// adjust once. Accurate outside DST boundaries and close enough at them.
function zonedTimeToUtc(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  tz: string,
): Date {
  const guess = Date.UTC(year, month - 1, day, hour, minute, 0);
  const asWall = wallParts(new Date(guess), tz);
  const wallGuess = Date.UTC(
    asWall.year,
    asWall.month - 1,
    asWall.day,
    asWall.hour,
    asWall.minute,
    asWall.second,
  );
  const offset = wallGuess - guess;
  return new Date(guess - offset);
}

function relativeSv(target: Date, now: Date): string {
  const diffMs = target.getTime() - now.getTime();
  const diffH = diffMs / 3_600_000;
  const timeStr = new Intl.DateTimeFormat("sv-SE", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(target);
  if (diffH < 1) return `om mindre än en timme (${timeStr})`;
  if (diffH < 22) return `om ${Math.round(diffH)} timmar (${timeStr})`;
  if (diffH < 46) return `imorgon ${timeStr}`;
  const days = Math.round(diffH / 24);
  return `om ${days} dagar (${timeStr})`;
}

async function fetchUpcomingForWatch(watch: WatchRow, supabaseAdmin: any): Promise<Ev[]> {
  // Manual MMA watches: matches live only in bet_result rows.
  if (isManualMma(watch.external_id)) {
    const { data } = await supabaseAdmin
      .from("bet_result")
      .select("event_external_id,event_time,home,away,league")
      .eq("watchlist_id", watch.id)
      .like("event_external_id", `${MANUAL_EVENT_PREFIX}%`);
    const { decryptName, decryptField } = await import("@/lib/watch-crypto.server");
    return Promise.all(
      ((data ?? []) as any[]).map(async (b) => {
        const home = b.home ? (await decryptName(b.home)) || "" : "";
        const away = b.away ? (await decryptName(b.away)) || "" : "";
        return {
          external_id: b.event_external_id,
          event_name: [home, away].filter(Boolean).join(" vs "),
          home: home || watch.name,
          away,
          home_score: null,
          away_score: null,
          league: (await decryptField(b.league)) ?? undefined,
          timestamp: b.event_time,
        };
      }),
    );
  }

  const input = {
    entityType: watch.entity_type,
    name: watch.name,
    league: watch.league,
    country: watch.country,
    sport: watch.sport,
    limit: 20,
  };
  const withTimeout = <T,>(p: Promise<T>, ms: number, fallback: T) =>
    Promise.race([p.catch(() => fallback), new Promise<T>((r) => setTimeout(() => r(fallback), ms))]);
  // Flera källor (Hajper, Stake, BetMGM, svenska spelbolag m.fl.) så ingen
  // kommande match missas; faller tillbaka till senast kända schema.
  const { fetchReliableSchedule, readRememberedSchedule } = await import(
    "@/lib/reliable-schedule.server"
  );
  const rInput = { ...input, watchId: watch.id };
  let events = await withTimeout(fetchReliableSchedule(rInput), 20_000, [] as Ev[]);
  if (!events.length) events = await withTimeout(readRememberedSchedule(rInput), 5_000, [] as Ev[]);
  if (!events.length)
    events = await withTimeout(fetchHajperScheduleForWatch(input), 10_000, [] as Ev[]);
  return events;
}

function reminderAt(eventUtc: Date, watch: WatchRow): Date {
  const [hh, mm] = watch.notify_time_local.split(":").map(Number);
  const target = new Date(eventUtc.getTime() - watch.notify_hours_before * 3600_000);
  const wp = wallParts(target, watch.timezone);
  let candidate = zonedTimeToUtc(wp.year, wp.month, wp.day, hh || 0, mm || 0, watch.timezone);
  // Never after the event itself.
  if (candidate.getTime() > eventUtc.getTime()) {
    candidate = new Date(eventUtc.getTime() - 3600_000); // 1h before as fallback
  }
  // Never earlier than (event - hours_before) window (avoid jumping too early).
  if (candidate.getTime() < target.getTime() - 12 * 3600_000) {
    candidate = target;
  }
  return candidate;
}

async function processWatch(
  watch: WatchRow,
  userEmail: string,
  supabaseAdmin: any,
  now: Date,
  logDetail: string[],
): Promise<{ sent: number; skipped: number }> {
  let sent = 0;
  let skipped = 0;

  const events = await fetchUpcomingForWatch(watch, supabaseAdmin);
  // Push has its own per-device delivery log and is never gated by email delivery.
  await pushWatchMatches(watch, events, now).catch((error) => console.error("Match push failed", error));
  const futureEvents = events
    .filter((e) => e.timestamp && new Date(e.timestamp).getTime() > now.getTime())
    .sort((a, b) => Date.parse(a.timestamp ?? "") - Date.parse(b.timestamp ?? ""))
    .slice(0, 1);

  const { data: logRows } = await supabaseAdmin
    .from("notification_log")
    .select("event_external_id")
    .eq("watchlist_id", watch.id);
  const sentIds = new Set<string>(((logRows ?? []) as any[]).map((r) => r.event_external_id));
  // Notisloggen får inte avslöja vilken match det gäller: id:t lagras som en
  // envägs-hash (samma match ger samma hash, så dubbletter stoppas ändå).
  const { hashToken } = await import("@/lib/watch-crypto.server");
  const logId = (id: string) => hashToken("notify-log", id);
  const alreadySent = async (id: string) => sentIds.has(id) || sentIds.has(await logId(id));

  const subtitle = [watch.league, watch.country].filter(Boolean).join(" · ");
  // Direktlänk som scrollar fram just detta kort på dashboarden.
  const cardUrl = `${DASHBOARD_URL}#${watchAnchorId(watch.external_id)}`;

  for (const ev of futureEvents) {
    const eventUtc = new Date(ev.timestamp!);

    // 1) "new match" notification (independent id in log)
    if (watch.notify_on_new_match) {
      const newId = `${ev.external_id}:new`;
      if (!(await alreadySent(newId))) {
        try {
          await sendTemplateEmail("match-reminder", userEmail, {
            idempotencyKey: `${watch.id}:${newId}`,
            templateData: {
              watchName: watch.name,
              watchSubtitle: subtitle,
              eventName: ev.event_name,
              home: ev.home,
              away: ev.away,
              league: ev.league,
              venue: ev.venue,
              whenLocal: formatLocal(eventUtc, watch.timezone),
              whenRelative: relativeSv(eventUtc, now),
              thumbUrl: watch.thumb_url ?? undefined,
              reason: "new_match",
              dashboardUrl: DASHBOARD_URL,
              cardUrl,
            },
          });
          await supabaseAdmin.from("notification_log").insert({
            user_id: watch.user_id,
            watchlist_id: watch.id,
            event_external_id: await logId(newId),
            event_time: eventUtc.toISOString(),
          });
          sent++;
          logDetail.push(`new_match sent ${maskName(watch.name)} ${ev.event_name}`);
        } catch (e: any) {
          logDetail.push(`ERR new_match ${maskName(watch.name)}: ${e?.message ?? e}`);
        }
      }
    }

    // 2) Time-based reminder
    if (await alreadySent(ev.external_id)) {
      skipped++;
      continue;
    }
    const remindAt = reminderAt(eventUtc, watch);
    if (now.getTime() < remindAt.getTime()) {
      skipped++;
      continue;
    }
    try {
      await sendTemplateEmail("match-reminder", userEmail, {
        idempotencyKey: `${watch.id}:${ev.external_id}`,
        templateData: {
          watchName: watch.name,
          watchSubtitle: subtitle,
          eventName: ev.event_name,
          home: ev.home,
          away: ev.away,
          league: ev.league,
          venue: ev.venue,
          whenLocal: formatLocal(eventUtc, watch.timezone),
          whenRelative: relativeSv(eventUtc, now),
          thumbUrl: watch.thumb_url ?? undefined,
          reason: "reminder",
          dashboardUrl: DASHBOARD_URL,
          cardUrl,
        },
      });
      await supabaseAdmin.from("notification_log").insert({
        user_id: watch.user_id,
        watchlist_id: watch.id,
        event_external_id: await logId(ev.external_id),
        event_time: eventUtc.toISOString(),
      });
      sent++;
      logDetail.push(`reminder sent ${maskName(watch.name)} ${ev.event_name}`);
    } catch (e: any) {
      logDetail.push(`ERR reminder ${maskName(watch.name)}: ${e?.message ?? e}`);
    }
  }

  return { sent, skipped };
}

async function runNotify(dryRun: boolean, onlyUserId?: string) {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const now = new Date();
  const pushSent = dryRun ? 0 : await runSavedMatchPush(now, onlyUserId);

  // Avräkning är tidskritisk och måste ske innan e-postloopen. Den loopen kan
  // ta hela anropets tidsbudget när många bevakningar finns, vilket tidigare
  // gjorde att resultatkontrollen längst ned aldrig hann starta.
  // Avräkning sköts av ett eget schemalagt jobb var tredje minut, så den tar
  // inte längre tid från e-postaviseringarna (som tidigare tog för lång tid).
  const settled = 0;
  const deadline = Date.now() + 45_000;

  let q = supabaseAdmin.from("watchlist").select("*");
  if (onlyUserId) q = q.eq("user_id", onlyUserId);
  const { data: watches, error } = await q;
  if (error) throw new Error(error.message);

  const details: string[] = [];
  let totalSent = 0;
  let totalSkipped = 0;

  // Cache user emails
  const emailCache = new Map<string, string | null>();
  async function emailFor(userId: string) {
    if (emailCache.has(userId)) return emailCache.get(userId)!;
    const { data } = await supabaseAdmin.auth.admin.getUserById(userId);
    const em = data.user?.email ?? null;
    emailCache.set(userId, em);
    return em;
  }

  const decrypted = (await decryptWatchNames((watches ?? []) as WatchRow[])).filter(
    (w: any) => !w.is_done,
  );
  // Kort med aktiv notis om ny match först, övriga i slumpad ordning så att
  // alla kort hinner kontrolleras över några körningar.
  const shuffle = <T,>(a: T[]) => {
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  };
  const ordered = [
    ...shuffle(decrypted.filter((w) => w.notify_on_new_match)),
    ...shuffle(decrypted.filter((w) => !w.notify_on_new_match)),
  ];
  let cursor = 0;
  let unchecked = 0;

  async function handle(w: WatchRow) {
    const email = await emailFor(w.user_id);
    if (!email) {
      details.push(`skip ${maskName(w.name)}: no email`);
      return;
    }
    if (dryRun) {
      details.push(`dry ${maskName(w.name)} (${email})`);
      return;
    }
    try {
      const { sent, skipped } = await processWatch(w, email, supabaseAdmin, now, details);
      totalSent += sent;
      totalSkipped += skipped;
    } catch (e: any) {
      details.push(`ERR ${maskName(w.name)}: ${e?.message ?? e}`);
    }
  }

  async function worker() {
    while (cursor < ordered.length) {
      if (Date.now() > deadline) {
        unchecked = ordered.length - cursor;
        return;
      }
      const w = ordered[cursor++];
      await handle(w);
    }
  }
  await Promise.all(Array.from({ length: 6 }, worker));

  return {
    ok: true,
    sent: totalSent,
    pushSent,
    skipped: totalSkipped,
    settled,
    watches: watches?.length ?? 0,
    unchecked,
    details,
  };
}

async function authorize(header: string | null): Promise<boolean> {
  if (!header) return false;
  const envSecret = process.env.CRON_SECRET;
  if (envSecret && header === envSecret) return true;
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data } = await (supabaseAdmin as any).rpc("verify_cron_token", { token: header });
    return data === true;
  } catch {
    return false;
  }
}

export const Route = createFileRoute("/api/public/cron/notify")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const auth = request.headers.get("x-cron-secret");
        if (!(await authorize(auth))) {
          return new Response("Unauthorized", { status: 401 });
        }
        const url = new URL(request.url);
        const dryRun = url.searchParams.get("dry") === "1";
        const settleOnly = url.searchParams.get("settle_only") === "1";
        const onlyUserId = url.searchParams.get("user_id") ?? undefined;
        try {
          const result = settleOnly
            ? {
                ok: true,
                settled: (
                  await settleRosterBets(
                    (await import("@/integrations/supabase/client.server")).supabaseAdmin,
                  )
                ).settled,
              }
            : await runNotify(dryRun, onlyUserId);
          return new Response(JSON.stringify(result), {
            status: 200,
            headers: { "content-type": "application/json" },
          });
        } catch (e: any) {
          return new Response(JSON.stringify({ ok: false, error: e?.message ?? String(e) }), {
            status: 500,
            headers: { "content-type": "application/json" },
          });
        }
      },
      POST: async ({ request }) => {
        const auth = request.headers.get("x-cron-secret");
        if (!(await authorize(auth))) {
          return new Response("Unauthorized", { status: 401 });
        }
        try {
          const result = await runNotify(false);
          return new Response(JSON.stringify(result), {
            status: 200,
            headers: { "content-type": "application/json" },
          });
        } catch (e: any) {
          return new Response(JSON.stringify({ ok: false, error: e?.message ?? String(e) }), {
            status: 500,
            headers: { "content-type": "application/json" },
          });
        }
      },
    },
  },
});
