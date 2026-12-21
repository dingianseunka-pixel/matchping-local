import { createFileRoute } from "@tanstack/react-router";
import { WatchBoard } from "@/components/watch-board";

export const Route = createFileRoute("/_authenticated/tennis")({
  ssr: false,
  head: () => ({
    meta: [
      { title: "Tennis — MatchPing" },
      { name: "description", content: "Alla dina bevakade tennisspelare, filtrerbara på tour och turnering." },
      { property: "og:title", content: "Tennis — MatchPing" },
      { property: "og:description", content: "Bevakade tennisspelare med filter på tour och turnering." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: TennisPage,
});

function TennisPage() {
  return (
    <WatchBoard
      sport="tennis"
      title="Tennis"
      description="Alla dina bevakade tennisspelare. Filtrera på tour eller turnering."
    />
  );
}
