import { createFileRoute } from "@tanstack/react-router";
import { decryptField, decryptName, decryptSide } from "@/lib/watch-crypto.server";
import { resolveMatchResults } from "@/lib/match-results.server";

// Tillfällig diagnostik: visar vilka öppna bett som inte kan avräknas och varför.

async function run(request: Request) {
  const header = request.headers.get("x-cron-secret");
  if (!header || header !== process.env["CRON_SECRET"]) {
    return new Response("Unauthorized", { status: 401 });
  }
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data: rows } = await (supabaseAdmin as any)
    .from("bet_result")
    .select("id,watchlist_id,event_time,home,away,league,pick_side,pick_side_2,pick_side_3,favorite_side,enc")
    .eq("settled", false)
    .lte("event_time", new Date().toISOString())
    .order("event_time", { ascending: false })
    .limit(50);
  const { data: watches } = await (supabaseAdmin as any)
    .from("watchlist")
    .select("id,sport");
  const sports = new Map<string, string | null>();
  for (const watch of watches ?? []) sports.set(watch.id, await decryptField(watch.sport));

  const out: any[] = [];
  for (const row of rows ?? []) {
    const home = await decryptName(row.home);
    const away = await decryptName(row.away);
    const lookup = {
      externalId: row.id,
      home: home ?? "",
      away: away ?? "",
      timestamp: row.event_time,
      league: await decryptField(row.league),
      sport: sports.get(row.watchlist_id) ?? null,
    };
    let resolved: any = null;
    try {
      resolved = (await resolveMatchResults([lookup]))[0] ?? null;
    } catch (error: any) {
      resolved = { error: error?.message ?? String(error) };
    }
    out.push({
      id: row.id,
      time: row.event_time,
      home,
      away,
      league: lookup.league,
      sport: lookup.sport,
      hasEnc: row.enc != null,
      side:
        (await decryptSide(row.pick_side)) ??
        (await decryptSide(row.pick_side_2)) ??
        (await decryptSide(row.pick_side_3)) ??
        (await decryptSide(row.favorite_side)),
      resolved,
    });
  }
  return Response.json({ count: out.length, rows: out });
}

export const Route = createFileRoute("/api/public/cron/settle-debug")({
  server: { handlers: { GET: ({ request }) => run(request) } },
});
