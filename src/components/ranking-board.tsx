import { GuessRanking } from "@/components/guess-ranking";
import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Trophy, TrendingDown, TrendingUp, Percent, RotateCcw, Eye, Check, Loader2, Search, X } from "lucide-react";
import { toast } from "sonner";
import { addWatch, listMyWatches } from "@/lib/watchlist.functions";
import { listAllMyBets, resetAllBets } from "@/lib/bets.functions";
import { decryptBetRows } from "@/lib/bet-crypto";
import {
  clearRankingCache,
  loadRankingCache,
  saveRankingCache,
} from "@/lib/secure-ranking-cache";

import {
  displayName,
  loadNameOverrides,
  type NameOverrides,
} from "@/lib/watch-display-name";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { favoriteOutcome, lossTitleStyle, matchIdentity, riskKey } from "@/lib/win-rank";
import { useAutoSettle } from "@/lib/use-auto-settle";



type Watch = {
  id: string;
  name: string;
  entity_type?: string | null;
  league?: string | null;
  country?: string | null;
  sport?: string | null;
};

type BetRow = {
  id: string;
  watchlist_id: string;
  outcome: "win" | "loss" | "void" | "pending";
  event_time: string | null;
  home: string | null;
  away: string | null;
  league: string | null;
  pick_side: "home" | "away" | null;
  favorite_side: "home" | "away" | null;
  pick_side_3?: "home" | "away" | null;
  favorite_side_3?: "home" | "away" | null;
};

type RankRow = {
  id: string;
  name: string;
  league: string | null;
  via: string[];
  wins: number;
  losses: number;
  pending: number;
  settled: number;
  rate: number;
};

type SortMode = "wins" | "losses" | "rate";

export function RankingBoard() {
  const list = useServerFn(listMyWatches);
  const allBetsFn = useServerFn(listAllMyBets);
  const resetFn = useServerFn(resetAllBets);
  const queryClient = useQueryClient();
  useAutoSettle();
  const reset = useMutation({
    mutationFn: () => resetFn({} as never),
    onSuccess: async () => {
      // Återställ allt: ranking + vinster/förluster på alla sportsidor och
      // i mina bevakningar. Cachen töms först så inga gamla bett ligger kvar.
      for (const key of [
        "ranking",
        "bets",
        "all-bets",
        "roster-result",
        "resolved-match-results",
      ]) {
        queryClient.removeQueries({ queryKey: [key] });
      }
      queryClient.removeQueries({ queryKey: ["watches"] });
      clearRankingCache();
      setCachedRows(null);
      await queryClient.invalidateQueries({ refetchType: "all" });
      toast.success("Rankningen och alla vinster/förluster är återställda");
    },
    onError: (e: unknown) =>
      toast.error(e instanceof Error ? e.message : "Kunde inte återställa"),
  });

  const [sortMode, setSortMode] = useState<SortMode>("wins");
  const [search, setSearch] = useState("");
  const [overrides, setOverrides] = useState<NameOverrides>({});
  useEffect(() => setOverrides(loadNameOverrides()), []);

  const { data: watches } = useQuery({
    queryKey: ["watches"],
    queryFn: () => list({ data: { include_bet_only: true } }),
    staleTime: 60_000,
    placeholderData: (prev) => prev,
  });

  const watchList = (watches ?? []) as Watch[];

  // Synliga bevakningar (utan bett-rader) används för att visa vilka namn i
  // listan som redan bevakas.
  const { data: visibleWatches } = useQuery({
    queryKey: ["watches", "visible"],
    queryFn: () => list({ data: {} }),
    staleTime: 30_000,
    placeholderData: (prev) => prev,
  });
  const watchedNames = useMemo(
    () =>
      new Set(
        ((visibleWatches ?? []) as Watch[]).map((w) =>
          (w.name ?? "").trim().toLowerCase(),
        ),
      ),
    [visibleWatches],
  );


  const { data: liveRows, isLoading } = useQuery({
    queryKey: ["ranking", "teams", watchList.map((w) => w.id).join(",")],
    enabled: watchList.length > 0,
    // Rankingen ska alltid spegla senaste vinster/förluster: hämta om vid
    // fokus, återbesök och löpande i bakgrunden.
    staleTime: 0,
    refetchOnMount: "always",
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
    refetchInterval: 60_000,
    refetchIntervalInBackground: false,
    placeholderData: (prev) => prev,

    queryFn: async () => {
      // Rankingen gäller lag/spelare per match – aldrig ligor. Laget hämtas
      // i första hand från favoriten i bettet (faller tillbaka på vinnaren),
      // saknas båda används bevakningen om den är ett lag eller en spelare.
      // Läs samtliga bett i samma hämtning. Den gamla kort-för-kort-hämtningen
      // dolde enstaka serverfel och kunde därför utelämna ett avgjort bett ur
      // rankningen trots att det fanns korrekt sparat i databasen.
      const allBets = (await decryptBetRows(
        (await allBetsFn()) as never[],
      )) as unknown as BetRow[];
      const watchById = new Map(watchList.map((watch) => [watch.id, watch]));
      const perWatch = allBets.map((bet) => ({
        watch:
          watchById.get(bet.watchlist_id) ??
          ({ id: bet.watchlist_id, name: "", league: bet.league } satisfies Watch),
        bet,
      }));

      const acc = new Map<
        string,
        {
          id: string;
          name: string;
          league: string | null;
          via: string[];
          wins: number;
          losses: number;
          pending: number;
        }
      >();

      // En match får bara ge en poäng, även om samma match ligger som bett på
      // flera bevakningar/sidor. Nyckeln är matchens identitet (lagen + dagen)
      // kombinerad med den rankade posten.
      const counted = new Set<string>();

      // Avgjorda bett först, så att en dubblett som fortfarande står som
      // "pending" aldrig hinner ta platsen för matchens riktiga utfall.
      const flat = perWatch
        .sort((a, b) => {
          const rank = (o: BetRow["outcome"]) => (o === "win" || o === "loss" ? 0 : 1);
          return rank(a.bet.outcome) - rank(b.bet.outcome);
        });

      {
        for (const { watch, bet } of flat) {
          const matchKey = matchIdentity(bet);
          // Endast laget som markerats som favorit får det sparade utfallet.
          // Vinnarvalets sida får aldrig flytta eller vända poängen.
          const side = bet.favorite_side ?? null;
          if (side) {
            const team = (side === "home" ? bet.home : bet.away)?.trim();
            if (team) {
              const key = riskKey(team);
              if (!counted.has(`${key}@${matchKey}`)) {
                counted.add(`${key}@${matchKey}`);
              const entry =
                acc.get(key) ??
                {
                  id: key,
                  name: team,
                  league: bet.league ?? watch.league ?? null,
                  via: [],
                  wins: 0,
                  losses: 0,
                  pending: 0,
                };
              const outcome = favoriteOutcome(bet);
              if (outcome === "win") entry.wins += 1;
              else if (outcome === "loss") entry.losses += 1;
              else entry.pending += 1;
              acc.set(key, entry);
              }
            }
          }

          // Liga-bettet (bett 3) rankar själva ligan. Laget man gissat på
          // följer med som undertext så att man ser vilken match det gäller.
          const leagueSide = bet.pick_side_3 ?? bet.favorite_side_3 ?? null;
          const leagueName = (bet.league ?? watch.league ?? "").trim();
          if (leagueSide && leagueName && !counted.has(`liga:${leagueName.toLowerCase()}@${matchKey}`)) {
            const team = (leagueSide === "home" ? bet.home : bet.away)?.trim() ?? "";
            const key = `liga:${leagueName.toLowerCase()}`;
            counted.add(`${key}@${matchKey}`);
            const entry =
              acc.get(key) ??
              {
                id: key,
                name: leagueName,
                league: null,
                via: [],
                wins: 0,
                losses: 0,
                pending: 0,
              };
            if (team && !entry.via.includes(team)) entry.via.push(team);
            // Är matchen avräknad räknas liga-bettet mot samma resultat —
            // gissade man motsatt lag mot bett 1 blir utfallet omvänt.
            const settled = bet.outcome === "win" || bet.outcome === "loss";
            if (settled && bet.pick_side) {
              const same = bet.pick_side === leagueSide;
              const win = same ? bet.outcome === "win" : bet.outcome === "loss";
              if (win) entry.wins += 1;
              else entry.losses += 1;
            } else if (settled) {
              if (bet.outcome === "win") entry.wins += 1;
              else entry.losses += 1;
            } else {
              entry.pending += 1;
            }
            acc.set(key, entry);
          }
        }
      }


      const result = [...acc.values()].map((e) => {
        const settled = e.wins + e.losses;
        return { ...e, settled, rate: settled ? e.wins / settled : 0 };
      });
      // Spara enbart en AES-GCM-krypterad kopia på enheten.
      void saveRankingCache(result);
      return result;
    },
  });

  // Krypterad snabbstart: visa senast beräknade ranking direkt, men bara om
  // enhetens nyckel finns (dvs. rätt inloggat konto har låst upp sidan).
  const [cachedRows, setCachedRows] = useState<RankRow[] | null>(null);
  useEffect(() => {
    let alive = true;
    void loadRankingCache<RankRow[]>().then((r) => {
      if (alive && r) setCachedRows(r);
    });
    return () => {
      alive = false;
    };
  }, []);
  const rows = liveRows ?? cachedRows ?? undefined;

  const ranked = useMemo(() => {
    const q = search.trim().toLowerCase();
    const data = (rows ?? [])
      .filter((r) => r.settled + r.pending > 0)
      .filter((r) => {
        if (!q) return true;
        return (
          r.name.toLowerCase().includes(q) ||
          (r.league ?? "").toLowerCase().includes(q) ||
          r.via.some((v) => v.toLowerCase().includes(q))
        );
      });
    const sorted = [...data].sort((a, b) => {
      if (sortMode === "wins") return b.wins - a.wins || b.rate - a.rate;
      if (sortMode === "losses") return b.losses - a.losses || a.rate - b.rate;
      return b.rate - a.rate || b.wins - a.wins;
    });
    return sorted;
  }, [rows, sortMode, search]);


  const totals = useMemo(() => {
    const wins = (rows ?? []).reduce((s, r) => s + r.wins, 0);
    const losses = (rows ?? []).reduce((s, r) => s + r.losses, 0);
    return { wins, losses, rate: wins + losses ? wins / (wins + losses) : 0 };
  }, [rows]);

  return (
    <div className="space-y-6">
      <header className="space-y-2">
        <h1 className="font-display text-2xl font-bold sm:text-3xl">Ranking</h1>
        <p className="text-sm text-muted-foreground">
          Spelare och lag rankade efter hur många vinster och förluster dina bett
          gett.
        </p>
      </header>

      <div className="grid grid-cols-3 gap-2">
        <StatCard icon={TrendingUp} label="Vinster" value={String(totals.wins)} />
        <StatCard icon={TrendingDown} label="Förluster" value={String(totals.losses)} />
        <StatCard
          icon={Percent}
          label="Träffsäkerhet"
          value={`${Math.round(totals.rate * 100)}%`}
        />
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[160px]">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Sök spelare, lag eller liga…"
            className="w-full rounded-lg border border-border bg-surface py-1.5 pl-8 pr-8 text-sm outline-none ring-primary/40 focus:ring-2"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch("")}
              aria-label="Rensa sökning"
              className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
        <span className="text-xs text-muted-foreground">Sortera:</span>
        {(
          [
            ["wins", "Flest vinster"],
            ["losses", "Flest förluster"],
            ["rate", "Bäst träffsäkerhet"],
          ] as const
        ).map(([mode, label]) => (
          <Button
            key={mode}
            size="sm"
            variant={sortMode === mode ? "default" : "outline"}
            onClick={() => setSortMode(mode)}
          >
            {label}
          </Button>
        ))}
        <AlertDialog>
          <AlertDialogTrigger asChild>
            <Button size="sm" variant="outline" className="ml-auto gap-1">
              <RotateCcw className="h-3.5 w-3.5" />
              Återställ
            </Button>
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Återställ hela rankningen?</AlertDialogTitle>
              <AlertDialogDescription>
                Alla dina bett tas bort och rankningen samt vinst-/förlustrutorna
                nollställs. Detta går inte att ångra.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Avbryt</AlertDialogCancel>
              <AlertDialogAction
                disabled={reset.isPending}
                onClick={() => reset.mutate()}
              >
                {reset.isPending ? "Återställer…" : "Återställ"}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>


      {isLoading && !rows ? (
        <div className="space-y-2">
          {Array.from({ length: 5 }).map((_, i) => (
            <Skeleton key={i} className="h-16 w-full rounded-xl" />
          ))}
        </div>
      ) : ranked.length === 0 ? (
        <Card className="p-6 text-center text-sm text-muted-foreground">
          Inga bett registrerade än. Lägg bett på matcher så byggs rankingen upp
          automatiskt.
        </Card>
      ) : (
        <ol className="space-y-2">
          {ranked.map((r, index) => (
            <li key={r.id}>
              <Card className="flex items-center gap-3 p-3">
                <div
                  className={`grid h-9 w-9 shrink-0 place-items-center rounded-lg text-sm font-bold ${
                    index === 0
                      ? "bg-primary text-primary-foreground"
                      : "bg-surface text-muted-foreground"
                  }`}
                >
                  {index === 0 ? <Trophy className="h-4 w-4" /> : index + 1}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-start gap-1.5">
                    <p
                      className="min-w-0 break-words text-sm font-semibold"
                      style={
                        !r.id.startsWith("liga:") && r.losses > r.wins
                          ? lossTitleStyle(r.losses, r.wins)
                          : undefined
                      }
                    >
                      {r.name}
                    </p>
                    <WatchNameButton
                      name={r.name}
                      league={r.league}
                      isLeague={r.id.startsWith("liga:")}
                      alreadyWatched={watchedNames.has(r.name.trim().toLowerCase())}
                    />
                  </div>


                  {r.league || r.via.length ? (
                    <p className="break-words text-xs text-muted-foreground">
                      {r.league ?? `Liga-bett: ${r.via.join(", ")}`}
                    </p>
                  ) : null}
                </div>
                <div className="flex shrink-0 items-center gap-2 text-xs font-medium">
                  <span className="rounded-md bg-emerald-500/15 px-2 py-1 text-emerald-500">
                    {r.wins} V
                  </span>
                  <span className="rounded-md bg-destructive/15 px-2 py-1 text-destructive">
                    {r.losses} F
                  </span>
                  {r.pending > 0 ? (
                    <span className="rounded-md bg-surface px-2 py-1 text-muted-foreground">
                      {r.pending} P
                    </span>
                  ) : null}
                  <span className="w-10 text-right text-muted-foreground">
                    {r.settled ? `${Math.round(r.rate * 100)}%` : "–"}
                  </span>
                </div>
              </Card>
            </li>
          ))}
        </ol>
      )}
      <GuessRanking search={search} />
    </div>
  );
}

function StatCard({
  icon: Icon,
  label,
  value,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  value: string;
}) {
  return (
    <Card className="flex flex-col gap-1 p-3">
      <span className="flex items-center gap-1 text-xs text-muted-foreground">
        <Icon className="h-3.5 w-3.5" />
        {label}
      </span>
      <span className="font-display text-xl font-bold">{value}</span>
    </Card>
  );
}

/** Liten bevaka-knapp bredvid varje lag-/spelarnamn i vinst-/förlustlistan. */
function WatchNameButton({
  name,
  league,
  isLeague,
  alreadyWatched,
}: {
  name: string;
  league: string | null;
  isLeague: boolean;
  alreadyWatched: boolean;
}) {
  const addFn = useServerFn(addWatch);
  const queryClient = useQueryClient();
  const mut = useMutation({
    mutationFn: () =>
      addFn({
        data: {
          entity_type: isLeague ? ("league" as const) : ("team" as const),
          external_id: `rank:${name.trim().toLowerCase().replace(/\s+/g, "-")}`.slice(0, 64),
          name: name.trim(),
          ...(league ? { league } : {}),
        },
      }),
    onSuccess: () => {
      toast.success(`${name} bevakas nu`);
      queryClient.invalidateQueries({ queryKey: ["watches"] });
    },
    onError: (e: unknown) =>
      toast.error(
        e instanceof Error && e.message.includes("duplicate")
          ? "Redan i din lista"
          : e instanceof Error
            ? e.message
            : "Kunde inte bevaka",
      ),
  });

  const watched = alreadyWatched || mut.isSuccess;

  return (
    <button
      type="button"
      title={watched ? "Bevakas redan" : "Bevaka"}
      aria-label={watched ? `${name} bevakas redan` : `Bevaka ${name}`}
      disabled={watched || mut.isPending}
      onClick={() => mut.mutate()}
      className={`grid h-7 w-7 shrink-0 place-items-center rounded-md border transition-colors ${
        watched
          ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-500"
          : "border-primary/40 bg-primary/10 text-primary hover:bg-primary/20"
      }`}
    >
      {mut.isPending ? (
        <Loader2 className="h-4 w-4 animate-spin" />
      ) : watched ? (
        <Check className="h-4 w-4" />
      ) : (
        <Eye className="h-4 w-4" />
      )}
    </button>
  );
}

