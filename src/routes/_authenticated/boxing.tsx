import { createFileRoute } from "@tanstack/react-router";
import { WatchBoard } from "@/components/watch-board";

export const Route = createFileRoute("/_authenticated/boxing")({
  ssr: false,
  head: () => ({
    meta: [
      { title: "Boxning — MatchPing" },
      {
        name: "description",
        content:
          "Alla boxare och boxningsgalor från spelsidorna – välj vilka du vill bevaka och få notis inför matcherna.",
      },
      { property: "og:title", content: "Boxning — MatchPing" },
      {
        property: "og:description",
        content: "Bläddra bland boxare och galor, lägg bett och bevaka kommande matcher.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: BoxingPage,
});

function BoxingPage() {
  return (
    <WatchBoard
      sport="boxing"
      title="Boxning"
      description="Alla boxare per gala och titelmatch. Filtrera och välj vilka du vill bevaka."
    />
  );
}
