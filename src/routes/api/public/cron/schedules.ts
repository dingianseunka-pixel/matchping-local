import { createFileRoute } from "@tanstack/react-router";

/**
 * Cron-endpoint som kontinuerligt går igenom alla bevakade kort och fyller på
 * matcher för de kort som saknar kommande match, med samtliga svenska
 * spelsidor som källa. Anropas med header `x-cron-secret`.
 */

async function authorize(header: string | null): Promise<boolean> {
  if (!header) return false;
  const envSecret = process.env["CRON_SECRET"];
  if (envSecret && header === envSecret) return true;
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data } = await (supabaseAdmin as never as {
      rpc: (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown }>;
    }).rpc("verify_cron_token", { token: header });
    return data === true;
  } catch {
    return false;
  }
}

async function run(request: Request) {
  if (!(await authorize(request.headers.get("x-cron-secret")))) {
    return new Response("Unauthorized", { status: 401 });
  }
  const url = new URL(request.url);
  const maxRefills = Number(url.searchParams.get("max") ?? "10");
  try {
    const { sweepEmptySchedules } = await import("@/lib/schedule-sweep.server");
    const result = await sweepEmptySchedules({
      maxRefills: Number.isFinite(maxRefills) ? maxRefills : 10,
      budgetMs: 50_000,
    });
    return new Response(JSON.stringify({ ok: true, ...result }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  } catch (error) {
    return new Response(
      JSON.stringify({ ok: false, error: error instanceof Error ? error.message : String(error) }),
      { status: 500, headers: { "content-type": "application/json" } },
    );
  }
}

export const Route = createFileRoute("/api/public/cron/schedules")({
  server: {
    handlers: {
      GET: ({ request }) => run(request),
      POST: ({ request }) => run(request),
    },
  },
});
