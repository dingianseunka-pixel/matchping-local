import { createFileRoute } from "@tanstack/react-router";
import { WatchBoard } from "@/components/watch-board";

export const Route = createFileRoute("/_authenticated/nba")({
  ssr: false,
  head: () => ({
    meta: [
      { title: "Basket — MatchPing" },
      {
        name: "description",
        content:
          "Alla basketlag och basketligor från Hajper – välj vilka du vill bevaka och få notis inför matcherna.",
      },
      { property: "og:title", content: "Basket — MatchPing" },
      {
        property: "og:description",
        content: "Bläddra bland basketlag och basketligor och bevaka kommande matcher.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: NbaPage,
});

function NbaPage() {
  return (
    <WatchBoard
      sport="nba"
      title="Basket"
      description="Alla basketlag per liga. Filtrera på liga och välj vilka du vill bevaka."
    />
  );
}
