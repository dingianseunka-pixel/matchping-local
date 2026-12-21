import { createFileRoute } from "@tanstack/react-router";
import { serveCalendarFeed } from "@/lib/calendar-feed-response";

export const Route = createFileRoute("/api/public/calendar/$token")({
  server: {
    handlers: {
      GET: async ({ params }) => serveCalendarFeed(params.token),
    },
  },
});
