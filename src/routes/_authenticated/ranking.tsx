import { createFileRoute } from "@tanstack/react-router";
import { RankingBoard } from "@/components/ranking-board";

export const Route = createFileRoute("/_authenticated/ranking")({
  ssr: false,
  head: () => ({
    meta: [
      { title: "Ranking — MatchPing" },
      {
        name: "description",
        content:
          "Ranka dina bevakade spelare och lag efter antal vinster, förluster och träffsäkerhet.",
      },
      { property: "og:title", content: "Ranking — MatchPing" },
      {
        property: "og:description",
        content:
          "Se vilka lag och spelare som ger flest vinster respektive förluster i dina bett.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: RankingPage,
});

function RankingPage() {
  return <RankingBoard />;
}
