import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/public/betmgm-check")({
  server: {
    handlers: {
      GET: async () => {
        const { fetchBetmgmScheduleForWatch } = await import("@/lib/betmgm.server");
        const events = await fetchBetmgmScheduleForWatch({
          entityType: "league",
          name: "UEFA Champions League",
          sport: "Soccer",
          limit: 3,
        });
        return Response.json({ count: events.length, events });
      },
    },
  },
});
