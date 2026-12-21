import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { WatchBoard } from "@/components/watch-board";
import { Button } from "@/components/ui/button";
import { CombinedSportsRoster } from "@/components/combined-sports-roster";
import { listMyWatches } from "@/lib/watchlist.functions";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";


export const Route = createFileRoute("/_authenticated/all-sports")({
  ssr: false,
  validateSearch: (search: Record<string, unknown>) => ({
    sport:
      search.sport === "all" || SPORTS.some((item) => item.sport === search.sport)
        ? (search.sport as SportKey | "all")
        : "football",
  }),

  head: () => ({
    meta: [
      { title: "Alla sporter — MatchPing" },
      {
        name: "description",
        content: "Fotboll, MMA, tennis, basket och boxning samlade på en och samma sida.",
      },
      { property: "og:title", content: "Alla sporter — MatchPing" },
      {
        property: "og:description",
        content: "Alla sportsidor i en vy: fotboll, MMA, tennis, basket och boxning.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: AllSportsPage,
});

const SPORTS = [
  { sport: "football" as const, title: "Fotboll", description: "Alla fotbollsmatcher och bett." },
  { sport: "mma" as const, title: "MMA", description: "Alla MMA-matcher och bett." },
  { sport: "tennis" as const, title: "Tennis", description: "Alla tennismatcher och bett." },
  { sport: "nba" as const, title: "Basket", description: "Alla basketmatcher och bett." },
  { sport: "boxing" as const, title: "Boxning", description: "Alla boxningsmatcher och bett." },
];

type SportKey = (typeof SPORTS)[number]["sport"];

function AllSportsPage() {
  const { sport } = Route.useSearch();
  const navigate = useNavigate({ from: "/all-sports" });
  const selected = SPORTS.find((item) => item.sport === sport);
  const listWatches = useServerFn(listMyWatches);
  const { data: watches = [] } = useQuery({
    queryKey: ["watches", "visible"],
    queryFn: () => listWatches({ data: { include_bet_only: false } }),
    staleTime: 30_000,
  });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold">Alla sporter</h1>
        <p className="text-sm text-muted-foreground">
          Fotboll, MMA, tennis, basket och boxning samlade på en sida.
        </p>
      </div>

      <nav aria-label="Välj sport" className="grid grid-cols-2 gap-2 sm:grid-cols-6">
        <Button
          type="button"
          variant={sport === "all" ? "default" : "outline"}
          className="h-11 w-full"
          onClick={() => navigate({ search: (previous) => ({ ...previous, sport: "all" }) })}
        >
          Allt i en lista
        </Button>
        {SPORTS.map((item) => (
          <Button
            key={item.sport}
            type="button"
            variant={item.sport === sport ? "default" : "outline"}
            className="h-11 w-full"
            onClick={() =>
              navigate({ search: (previous) => ({ ...previous, sport: item.sport }) })
            }
          >
            {item.title}
          </Button>
        ))}
      </nav>

      {sport === "all" || !selected ? (
        <CombinedSportsRoster watchedIds={new Set(watches.map((watch) => watch.external_id))} />
      ) : (
        <section key={selected.sport} className="border-t border-border/60 pt-6">
          <WatchBoard
            sport={selected.sport}
            title={selected.title}
            description={selected.description}
          />
        </section>
      )}
    </div>
  );
}


