import { createFileRoute } from "@tanstack/react-router";
import { WatchBoard } from "@/components/watch-board";

export const Route = createFileRoute("/_authenticated/mma")({
  ssr: false,
  head: () => ({
    meta: [
      { title: "MMA — MatchPing" },
      { name: "description", content: "Alla dina bevakade MMA-fighters, filtrerbara på liga och event." },
      { property: "og:title", content: "MMA — MatchPing" },
      { property: "og:description", content: "Bevakade MMA-fighters med filter på liga och event." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: MmaPage,
});

function MmaPage() {
  return (
    <WatchBoard
      sport="mma"
      title="MMA"
      description="Alla dina bevakade MMA-fighters. Filtrera på liga eller event."
    />
  );
}
