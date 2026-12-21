import { createFileRoute } from "@tanstack/react-router";

// Engångsjobb: krypterar kalenderfeed-token som fortfarande ligger i klartext.
// Krypteringen är deterministisk så att prenumerationslänken fortsätter fungera.
async function run(request: Request) {
  const header = request.headers.get("x-cron-secret");
  if (!header || header !== process.env["CRON_SECRET"]) {
    return new Response("Unauthorized", { status: 401 });
  }
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { encryptFeedToken } = await import("@/lib/calendar-feed-secret.server");
  const { isEncryptedName } = await import("@/lib/watch-crypto.server");

  const { data: rows, error } = await supabaseAdmin
    .from("calendar_feed")
    .select("user_id,token")
    .limit(1000);
  if (error) return Response.json({ error: error.message }, { status: 500 });

  let encrypted = 0;
  for (const row of rows ?? []) {
    if (!row.token || isEncryptedName(row.token)) continue;
    const enc = await encryptFeedToken(row.token);
    if (enc === row.token) continue;
    const { error: updateError } = await supabaseAdmin
      .from("calendar_feed")
      .update({ token: enc })
      .eq("user_id", row.user_id);
    if (!updateError) encrypted += 1;
  }
  return Response.json({ scanned: rows?.length ?? 0, encrypted });
}

export const Route = createFileRoute("/api/public/cron/encrypt-calendar-tokens")({
  server: { handlers: { GET: ({ request }) => run(request), POST: ({ request }) => run(request) } },
});
