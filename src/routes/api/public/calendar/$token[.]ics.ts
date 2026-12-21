import { createFileRoute } from "@tanstack/react-router";
import { serveCalendarFeed } from "@/lib/calendar-feed-response";

export const Route = createFileRoute("/api/public/calendar/$token.ics")({
  server: {
    handlers: {
      GET: async ({ params }) => serveCalendarFeed((params as Record<string, string>)["token.ics"]),
    },
  },
});
