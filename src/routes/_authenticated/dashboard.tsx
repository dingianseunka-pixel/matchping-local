import { createFileRoute } from "@tanstack/react-router";
import { WatchBoard } from "@/components/watch-board";

export const Route = createFileRoute("/_authenticated/dashboard")({
  ssr: false,
  head: () => ({
    meta: [
      { title: "Mina bevakningar — MatchPing" },
      { name: "description", content: "Dina bevakade lag och spelare." },
      { property: "og:title", content: "Mina bevakningar" },
      { property: "og:description", content: "Dina bevakade lag och spelare." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Dashboard,
});

function Dashboard() {
  return <WatchBoard />;
}
