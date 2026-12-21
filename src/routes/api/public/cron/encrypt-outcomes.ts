import { createFileRoute } from "@tanstack/react-router";
import { encryptOutcome } from "@/lib/watch-crypto.server";

// Engångsjobb: flyttar klartext-utfall i `bet_result.outcome` till den
// krypterade kolumnen `outcome_enc` och återställer enum-kolumnen till
// "pending", så att värdet inte syns i databasen. Bool-flaggan `settled`
// visar fortfarande om bettet är avräknat. Kan köras upprepade gånger.

async function run(request: Request) {
  const header = request.headers.get("x-cron-secret");
  if (!header || header !== process.env["CRON_SECRET"]) {
    return new Response("Unauthorized", { status: 401 });
  }
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const url = new URL(request.url);
  const limit = Math.min(Number(url.searchParams.get("limit") ?? 200) || 200, 500);

  const { data: rows, error } = await (supabaseAdmin as any)
    .from("bet_result")
    .select("id,outcome")
    .in("outcome", ["win", "loss", "void"])
    .limit(limit);
  if (error) return Response.json({ error: error.message }, { status: 500 });

  let encrypted = 0;
  for (const row of rows ?? []) {
    const enc = await encryptOutcome(row.outcome);
    const { error: updateError } = await (supabaseAdmin as any)
      .from("bet_result")
      .update({ outcome_enc: enc, outcome: "pending", settled: true })
      .eq("id", row.id)
      .in("outcome", ["win", "loss", "void"]);
    if (!updateError) encrypted += 1;
  }
  return Response.json({ scanned: rows?.length ?? 0, encrypted });
}

export const Route = createFileRoute("/api/public/cron/encrypt-outcomes")({
  server: { handlers: { GET: ({ request }) => run(request), POST: ({ request }) => run(request) } },
});
