import { createFileRoute } from "@tanstack/react-router";

// Engångsjobb: krypterar namn, ligor, undertexter och matchtitlar i
// sportkatalogen som fortfarande ligger i klartext. Krypteringen är
// deterministisk, så upsert på external_id fortsätter fungera.
async function run(request: Request) {
  const header = request.headers.get("x-cron-secret");
  if (!header || header !== process.env["CRON_SECRET"]) {
    return new Response("Unauthorized", { status: 401 });
  }
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { encryptRosterRow, ROSTER_SECRET_FIELDS } = await import("@/lib/roster-crypto.server");
  const { isEncryptedName } = await import("@/lib/watch-crypto.server");

  let scanned = 0;
  let encrypted = 0;
  const errors: string[] = [];
  const pageSize = 500;

  for (let from = 0; from < 50_000; from += pageSize) {
    const { data: page, error } = await supabaseAdmin
      .from("sport_roster")
      .select("external_id,name,league,subtitle,next_event_name")
      .order("external_id", { ascending: true })
      .range(from, from + pageSize - 1);
    if (error) return Response.json({ error: error.message }, { status: 500 });

    for (const row of page ?? []) {
      scanned += 1;
      const needs = ROSTER_SECRET_FIELDS.some((field) => {
        const value = (row as Record<string, unknown>)[field];
        return typeof value === "string" && value !== "" && !isEncryptedName(value);
      });
      if (!needs) continue;
      const enc = await encryptRosterRow({
        name: row.name,
        league: row.league,
        subtitle: row.subtitle,
        next_event_name: row.next_event_name,
      });
      const { error: updateError } = await supabaseAdmin
        .from("sport_roster")
        .update(enc as never)
        .eq("external_id", row.external_id);
      if (updateError) errors.push(updateError.message);
      else encrypted += 1;
    }

    if (!page || page.length < pageSize) break;
  }

  return Response.json({ scanned, encrypted, errors: errors.slice(0, 5) });
}

export const Route = createFileRoute("/api/public/cron/encrypt-roster")({
  server: { handlers: { GET: ({ request }) => run(request), POST: ({ request }) => run(request) } },
});
