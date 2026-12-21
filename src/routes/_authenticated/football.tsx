import { createFileRoute } from "@tanstack/react-router";
import { WatchBoard } from "@/components/watch-board";

export const Route = createFileRoute("/_authenticated/football")({
  ssr: false,
  head: () => ({
    meta: [
      { title: "Fotboll — MatchPing" },
      {
        name: "description",
        content: "Alla fotbollslag samlade per liga – välj vilka du vill bevaka och få notis inför matcherna.",
      },
      { property: "og:title", content: "Fotboll — MatchPing" },
      {
        property: "og:description",
        content: "Bläddra bland fotbollslag per liga och bevaka kommande matcher.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: FootballPage,
});

function FootballPage() {
  return (
    <WatchBoard
      sport="football"
      title="Fotboll"
      description="Alla lag per liga. Filtrera på liga och välj vilka du vill bevaka."
    />
  );
}
