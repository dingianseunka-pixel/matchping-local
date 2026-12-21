/**
 * Delad hanterare för kalenderprenumerationen. Används av både
 * /api/public/calendar/$token och varianten som slutar på .ics
 * (vissa kalenderappar kräver filändelsen).
 */
export async function serveCalendarFeed(tokenParam: unknown): Promise<Response> {
  const raw = String(tokenParam ?? "").replace(/\.ics$/i, "");
  if (!/^[a-f0-9]{16,64}$/.test(raw)) {
    return new Response("Not found", { status: 404 });
  }
  const { buildFeedForToken } = await import("@/lib/calendar-feed.server");
  const ics = await buildFeedForToken(raw);
  if (ics === null) return new Response("Not found", { status: 404 });
  return new Response(ics, {
    status: 200,
    headers: {
      "content-type": "text/calendar; charset=utf-8",
      "cache-control": "public, max-age=1800",
      "content-disposition": 'inline; filename="matchping.ics"',
    },
  });
}
