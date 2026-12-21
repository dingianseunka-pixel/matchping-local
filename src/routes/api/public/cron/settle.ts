import { createFileRoute } from "@tanstack/react-router";
import { settleRosterBets } from "@/lib/settle-bets.server";

// Dedikerad, lättviktig cron-endpoint som bara avräknar avslutade matcher till
// vinst/förlust. Separerad från notify-jobbet eftersom e-postloopen kan äta
// hela tidsbudgeten och då hann avräkningen aldrig bli klar.

async function authorize(header: string | null): Promise<boolean> {
  if (!header) return false;
  const envSecret = process.env['CRON_SECRET'];
  if (envSecret && header === envSecret) return true;
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data } = await (supabaseAdmin as any).rpc("verify_cron_token", { token: header });
    return data === true;
  } catch {
    return false;
  }
}

async function run(request: Request) {
  if (!(await authorize(request.headers.get("x-cron-secret")))) {
    return new Response("Unauthorized", { status: 401 });
  }
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const params = new URL(request.url).searchParams;
    const rawLimit = Number(params.get("limit") ?? 100);
    const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(rawLimit, 2), 100) : 100;

    // Dagligt svep: gå igenom alla kvarvarande "ej avgjorda" bett i flera pass
    // (inte bara de senaste 100) så att gamla matcher inte fastnar som pending.
    const sweep = params.get("sweep") === "1";
    if (!sweep) {
      const result = await settleRosterBets(supabaseAdmin, limit);
      return Response.json({ ok: true, ...result });
    }

    const deadline = Date.now() + 110_000;
    let settled = 0;
    let checked = 0;
    let passes = 0;
    for (let offset = 0; offset < 5000 && Date.now() < deadline; offset += limit) {
      const result = await settleRosterBets(supabaseAdmin, limit, offset);
      settled += result.settled;
      checked += result.checked;
      passes += 1;
      if (result.checked === 0) break;
    }
    return Response.json({ ok: true, settled, checked, passes, sweep: true });
  } catch (error: any) {
    return Response.json({ ok: false, error: error?.message ?? String(error) }, { status: 500 });
  }
}

export const Route = createFileRoute("/api/public/cron/settle")({
  server: {
    handlers: {
      GET: ({ request }) => run(request),
      POST: ({ request }) => run(request),
    },
  },
});
