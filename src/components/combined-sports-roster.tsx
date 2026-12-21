import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  Bookmark,
  Dumbbell,
  CalendarClock,
  Check,
  Copy,
  CopyCheck,
  Palette,
  Plus,
  Search,
  Sparkles,
  Clock,
  RefreshCw,
  Ticket,
  TrendingDown,
  TrendingUp,
  X,
} from "lucide-react";
import { ClearMarkX } from "@/components/clear-mark-x";
import { LeagueGroupBar } from "@/components/league-group-bar";
import { LeagueToggleDialog } from "@/components/league-toggle-dialog";
import { FinishedBetsPanel } from "@/components/finished-bets-panel";
import { countVisibleFinishedBets, isLiveBet, readHiddenIds } from "@/lib/finished-bets";
import { addWatch, removeWatch, listMyWatches } from "@/lib/watchlist.functions";
import { listAllMyBets } from "@/lib/bets.functions";
import { decryptBetRows } from "@/lib/bet-crypto";
import { listAllSportRoster, listAllSportLeagues, syncSportRoster, type CombinedRosterRow, type RosterSyncResult } from "@/lib/roster.functions";
import { useBackgroundTaskPending, startBackgroundTask } from "@/lib/roster-sync-store";
import type { RosterRow } from "@/lib/roster.functions";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  BetSlotButton,
  COLOR_MARKS,
  openHajperForRoster,
  rosterLinkRequest,
  sideExternalId,
  type ColorMarkId,
} from "@/components/roster-panel";
import { GuessDialog, SPORT_PATTERNS, type Bet, type GuessMatch } from "@/components/watch-board";
import { CopyableName } from "@/components/copyable-name";
import { MarkedText, NameBlockButton, NameColorButton } from "@/components/name-color-button";
import { useAutoClearFinishedBlueMarks } from "@/lib/auto-clear-blue-marks";
import { buildWatchedNameSet, isWatchedRow, watchedNameClass } from "@/lib/watched-filter";
import { matchIdentity } from "@/lib/win-rank";
import { isWithinTimeWindow, parseTimeWindow } from "@/lib/time-window";
import { useRiskNames } from "@/hooks/use-risk-names";
import { getHajperEventUrl } from "@/lib/hajper.functions";
import { getStakeEventUrl } from "@/lib/stake.functions";
import { prefetchMatchLink, type UrlResolver } from "@/lib/match-link";
import { watchAnchorId } from "@/lib/watch-anchor";
import { matchJumpAttrs, MATCH_LIST_ANCHOR_ID } from "@/lib/match-jump";
import { openInstagramFor } from "@/lib/instagram-open";
import { LongPressInstagramButton } from "@/components/long-press-instagram";
import { toast } from "sonner";
import {
  LEAGUE_MEMBER_NAME_CLASS,
  isLeagueMemberHighlighted,
  useLeagueMemberHighlights,
} from "@/lib/card-settings";

const SPORT_LABELS: Record<CombinedRosterRow["sport"], string> = {
  football: "Fotboll",
  mma: "MMA",
  tennis: "Tennis",
  nba: "Basket",
  boxing: "Boxning",
};

function eventSides(...names: Array<string | null | undefined>) {
  for (const name of names) {
    const normalized = (name ?? "").replace(/\s+/g, " ").trim();
    if (!normalized) continue;

    const sides = normalized
      .split(/\s+(?:@|vs\.?|versus|v|mot|—|–|-)\s+/i)
      .map((side) => side.trim())
      .filter(Boolean);
    if (sides.length === 2) return sides;
  }
  return [];
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat("sv-SE", {
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(value));
}

function entityType(sport: CombinedRosterRow["sport"]) {
  return sport === "football" || sport === "nba" ? ("team" as const) : ("player" as const);
}

function asRosterRow(row: CombinedRosterRow): RosterRow {
  return row as unknown as RosterRow;
}

export function CombinedSportsRoster({ watchedIds }: { watchedIds: Set<string> }) {
  const listFn = useServerFn(listAllSportRoster);
  const leaguesFn = useServerFn(listAllSportLeagues);
  const addFn = useServerFn(addWatch);
  const removeFn = useServerFn(removeWatch);
  const watchesFn = useServerFn(listMyWatches);
  const allBetsFn = useServerFn(listAllMyBets);
  const syncFn = useServerFn(syncSportRoster);
  const hajperFn = useServerFn(getHajperEventUrl) as unknown as UrlResolver;
  const stakeFn = useServerFn(getStakeEventUrl) as unknown as UrlResolver;
  const queryClient = useQueryClient();
  const [query, setQuery] = useState("");
  const [expanded, setExpanded] = useState(false);
  const { riskStyle } = useRiskNames();

  const markKey = "roster-marked-all";
  const colorKey = "roster-colors-all";
  const [marked, setMarked] = useState<Set<string>>(new Set());
  const [colorMarks, setColorMarks] = useState<Record<string, ColorMarkId>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [sportFilter, setSportFilter] = useState<"all" | CombinedRosterRow["sport"]>("all");
  const [withinDays, setWithinDays] = useState<"all" | number>(3);
  const [onlyNew, setOnlyNew] = useState(false);
  const [markFilter, setMarkFilter] = useState<"all" | "any" | "none" | "amber" | ColorMarkId>("all");
  const [selectedLeagues, setSelectedLeagues] = useState<Set<string>>(new Set());
  const [groupLeagues, setGroupLeagues] = useState<Set<string> | null>(null);
  const [withinHours, setWithinHours] = useState<"all" | number>(3);
  const [guessDialogFilter, setGuessDialogFilter] = useState<"win" | "loss" | null>(null);
  const disabledLeaguesKey = "leagues-disabled-all";
  const [disabledLeagues, setDisabledLeagues] = useState<Set<string>>(() => {
    if (typeof window === "undefined") return new Set();
    try {
      const raw = localStorage.getItem("leagues-disabled-all");
      return new Set(raw ? (JSON.parse(raw) as string[]) : []);
    } catch {
      return new Set();
    }
  });
  const [leagueDialogOpen, setLeagueDialogOpen] = useState(false);
  const [sportDialogOpen, setSportDialogOpen] = useState(false);
  const saveDisabledLeagues = (next: Set<string>) => {
    setDisabledLeagues(next);
    try {
      localStorage.setItem(disabledLeaguesKey, JSON.stringify([...next]));
    } catch {
      /* ignore */
    }
  };

  const { data: myWatches = [] } = useQuery({
    queryKey: ["watches", "all-including-bet-only"],
    queryFn: () => watchesFn({ data: { include_bet_only: true } }),
    staleTime: 30_000,
  });

  const watchedNames = useMemo(() => buildWatchedNameSet(myWatches as { name?: string | null; bet_only?: boolean | null }[]), [myWatches]);
  const leagueHighlights = useLeagueMemberHighlights(
    myWatches as Array<{
      id: string;
      entity_type?: string | null;
      name?: string | null;
      league?: string | null;
      sport?: string | null;
      bet_only?: boolean | null;
    }>,
  );


  const { data: allBets = [] } = useQuery({
    queryKey: ["bets", "all"],
    queryFn: async () => (await decryptBetRows((await allBetsFn()) as unknown as Record<string, unknown>[])) as unknown as Bet[],
    staleTime: 30_000,
  });

  const watchIdByExternalId = useMemo(() => {
    const map = new Map<string, string>();
    for (const watch of myWatches as { id: string; external_id: string }[]) {
      if (!map.has(watch.external_id)) map.set(watch.external_id, watch.id);
    }
    return map;
  }, [myWatches]);

  const guessMatches = useMemo<GuessMatch[]>(() => {
    const watchById = new Map((myWatches as { id: string; external_id: string; name: string; thumb_url?: string | null }[]).map((w) => [w.id, w]));
    // Alla avräknade bett räknas – oavsett om de lades här eller på ett kort
    // i "Mina bevakningar". Samma match får bara en rad/poäng.
    const seen = new Set<string>();
    return (allBets as Bet[])
      .filter((bet) => bet.outcome === "win" || bet.outcome === "loss" || bet.outcome === "void")
      .filter((bet) => {
        const key = matchIdentity(bet as never);
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .map((bet): GuessMatch => {
        const watch = watchById.get(bet.watchlist_id);
        const fallbackName = bet.league || bet.sport || "Sportbett";
        return {
          watchId: bet.watchlist_id,
          watchExternalId: watch?.external_id ?? bet.event_external_id,
          watchName: watch?.name ?? fallbackName,
          watchThumb: watch?.thumb_url ?? null,
          event: {
            external_id: bet.event_external_id,
            event_name: [bet.home, bet.away].filter(Boolean).join(" vs ") || fallbackName,
            home: bet.home ?? "Hemmalag saknas",
            away: bet.away ?? "Bortalag saknas",
            home_score: null,
            away_score: null,
            status: bet.outcome,
            league: bet.league ?? undefined,
            venue: undefined,
            timestamp: bet.event_time,
          } as GuessMatch["event"],
          bet,
          result: bet.outcome === "win" || bet.outcome === "loss" ? bet.outcome : "void",
        };
      })
      .sort((a, b) => {
        const ta = a.event.timestamp ? new Date(a.event.timestamp).getTime() : 0;
        const tb = b.event.timestamp ? new Date(b.event.timestamp).getTime() : 0;
        return tb - ta;
      });
  }, [allBets, myWatches]);

  const guessTotals = useMemo(
    () =>
      guessMatches.reduce(
        (total, m) => {
          if (m.result === "win") total.right += 1;
          else if (m.result === "loss") total.wrong += 1;
          return total;
        },
        { right: 0, wrong: 0 },
      ),
    [guessMatches],
  );


  // Alla spelade matcher som fortfarande har ett aktivt bett-val.
  const [showFinishedBets, setShowFinishedBets] = useState(false);
  const [finishedBetsCount, setFinishedBetsCount] = useState(0);
  const finishedBets = useMemo(() => {
    const now = Date.now();
    const watchById = new Map(
      (myWatches as { id: string; external_id: string; name: string }[]).map((w) => [w.id, w]),
    );
    return (allBets as Bet[])
      .filter((bet) => {
        const t = bet.event_time ? Date.parse(bet.event_time) : Number.NaN;
        if (!Number.isFinite(t) || t > now) return false;
        return Boolean(
          bet.pick_side ||
            bet.pick_side_2 ||
            bet.pick_side_3 ||
            bet.favorite_side ||
            bet.favorite_side_2 ||
            bet.favorite_side_3,
        );
      })
      .map((bet) => {
        const watch = watchById.get(bet.watchlist_id);
        return {
          bet,
          watchName: watch?.name ?? bet.league ?? bet.sport ?? "Bevakning",
          watchExternalId: watch?.external_id ?? bet.event_external_id,
        };
      })
      .sort((a, b) => Date.parse(b.bet.event_time ?? "") - Date.parse(a.bet.event_time ?? ""));
  }, [allBets, myWatches]);

  useEffect(() => {
    setFinishedBetsCount(
      countVisibleFinishedBets(finishedBets, { hiddenIds: readHiddenIds("finished-bets-hidden-all") }),
    );
  }, [finishedBets]);

  // Pågående matcher (med stjärna/aktivt val, ej avräknade) som har ett aktivt bett-val.
  const [showLiveBets, setShowLiveBets] = useState(false);
  const [liveBetsCount, setLiveBetsCount] = useState(0);
  const liveBets = useMemo(() => {
    const now = Date.now();
    const watchById = new Map(
      (myWatches as { id: string; external_id: string; name: string; sport?: string | null }[]).map((w) => [w.id, w]),
    );
    return (allBets as Bet[])
      .filter((bet) => isLiveBet(bet, now))
      .map((bet) => {
        const watch = watchById.get(bet.watchlist_id);
        return {
          bet,
          watchName: watch?.name ?? bet.league ?? bet.sport ?? "Bevakning",
          watchExternalId: watch?.external_id ?? bet.event_external_id,
          watchSport: watch?.sport ?? null,
        };
      })
      // När "Välj sport" är aktiv filtreras listan till den valda sporten.
      .filter(({ bet, watchSport }) => {
        if (sportFilter === "all") return true;
        const haystack = [watchSport, bet.sport, bet.league]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        return SPORT_PATTERNS[sportFilter].test(haystack);
      })
      .sort((a, b) => Date.parse(a.bet.event_time ?? "") - Date.parse(b.bet.event_time ?? ""));
  }, [allBets, myWatches, sportFilter]);

  useEffect(() => {
    setLiveBetsCount(
      countVisibleFinishedBets(liveBets, { hiddenIds: readHiddenIds("live-bets-hidden-all") }),
    );
  }, [liveBets]);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(markKey);
      if (raw) setMarked(new Set(JSON.parse(raw) as string[]));
      const rawColors = localStorage.getItem(colorKey);
      if (rawColors) setColorMarks(JSON.parse(rawColors) as Record<string, ColorMarkId>);
    } catch {
      /* ignore */
    }
  }, []);

  const toggleMark = (id: string) => {
    setMarked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      try { localStorage.setItem(markKey, JSON.stringify([...next])); } catch { /* ignore */ }
      return next;
    });
  };

  const cycleColor = (id: string) => {
    setColorMarks((prev) => {
      const index = COLOR_MARKS.findIndex((c) => c.id === prev[id]);
      const next = { ...prev };
      if (index === COLOR_MARKS.length - 1) delete next[id];
      else next[id] = COLOR_MARKS[index + 1].id;
      try { localStorage.setItem(colorKey, JSON.stringify(next)); } catch { /* ignore */ }
      return next;
    });
  };

  /** Rensar all markering (gul + färg) för ett enskilt kort. */
  const clearCardMark = (id: string) => {
    setMarked((prev) => {
      if (!prev.has(id)) return prev;
      const next = new Set(prev);
      next.delete(id);
      try { localStorage.setItem(markKey, JSON.stringify([...next])); } catch { /* ignore */ }
      return next;
    });
    setColorMarks((prev) => {
      if (!prev[id]) return prev;
      const next = { ...prev };
      delete next[id];
      try { localStorage.setItem(colorKey, JSON.stringify(next)); } catch { /* ignore */ }
      return next;
    });
  };

  /** Rensar en hel markeringsgrupp (gul eller en färg). */
  const clearMarkGroup = (group: "amber" | ColorMarkId) => {
    if (group === "amber") {
      setMarked(() => {
        try { localStorage.setItem(markKey, JSON.stringify([])); } catch { /* ignore */ }
        return new Set<string>();
      });
    } else {
      setColorMarks((prev) => {
        const next: Record<string, ColorMarkId> = {};
        for (const [id, value] of Object.entries(prev)) if (value !== group) next[id] = value;
        try { localStorage.setItem(colorKey, JSON.stringify(next)); } catch { /* ignore */ }
        return next;
      });
    }
    setMarkFilter((current) => (current === group ? "all" : current));
  };

  const copyName = async (id: string, name: string) => {
    try {
      await navigator.clipboard.writeText(name);
      setCopiedId(id);
      toast.success(`Kopierade "${name}"`);
      window.setTimeout(() => setCopiedId((current) => (current === id ? null : current)), 1500);
    } catch {
      toast.error("Kunde inte kopiera namnet");
    }
  };

  const { data = [], isLoading, isError, error, refetch } = useQuery({
    queryKey: ["roster", "all-sports-combined"],
    queryFn: () => listFn(),
    staleTime: 5 * 60_000,
    retry: 3,
  });

  // Blå markering på en avslutad match utan bett tas bort automatiskt.
  useAutoClearFinishedBlueMarks(data, colorMarks, setColorMarks, colorKey);



  const baseRows = useMemo(() => {
    const unique = new Map<string, CombinedRosterRow>();
    const markedIds = new Set([...marked, ...Object.keys(colorMarks)]);
    for (const row of data) {
      const timestamp = row.next_event_at ? Date.parse(row.next_event_at) : NaN;
      const hasMark = markedIds.has(row.external_id);
      if ((!Number.isFinite(timestamp) || timestamp <= Date.now()) && !hasMark) continue;
      // Markerade kort representerar användarens egna val och får därför inte
      // slås ihop bara för att flera kort råkar peka på samma match.
      const key = hasMark
        ? `${row.sport}:marked:${row.external_id}`
        : `${row.sport}:${row.next_event_name ?? row.name}:${row.next_event_at}`.toLocaleLowerCase("sv-SE");
      if (!unique.has(key)) unique.set(key, row);
    }
    return [...unique.values()].sort((a, b) => {
      const aTime = a.next_event_at ? Date.parse(a.next_event_at) : Number.POSITIVE_INFINITY;
      const bTime = b.next_event_at ? Date.parse(b.next_event_at) : Number.POSITIVE_INFINITY;
      return aTime - bTime;
    });
  }, [data, marked, colorMarks]);

  const sportCounts = useMemo(() => {
    const counts = new Map<CombinedRosterRow["sport"], number>();
    for (const row of baseRows) counts.set(row.sport, (counts.get(row.sport) ?? 0) + 1);
    return counts;
  }, [baseRows]);

  // Hela katalogens ligor, även de utan match just nu, så att listan matchar
  // sportsidornas antal.
  const { data: allLeagues = [] } = useQuery({
    queryKey: ["roster", "all-sports-leagues"],
    queryFn: () => leaguesFn(),
    staleTime: 10 * 60_000,
  });

  const leagues = useMemo(() => {
    const counts = new Map<string, number>();
    for (const row of baseRows) {
      if (sportFilter !== "all" && row.sport !== sportFilter) continue;
      const key = row.league || "Övrigt";
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    for (const option of allLeagues) {
      if (sportFilter !== "all" && option.sport !== sportFilter) continue;
      if (!counts.has(option.league)) counts.set(option.league, 0);
    }
    return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  }, [baseRows, sportFilter, allLeagues]);




  const markMode =
    markFilter === "any" || markFilter === "amber" || (markFilter !== "all" && markFilter !== "none");

  const rows = useMemo(() => {
    const search = query.trim().toLocaleLowerCase("sv-SE");
    // Samma tidsregler som på sportsidorna och i "Mina bevakningar".
    const timeWindow = parseTimeWindow(withinDays, withinHours);
    const now = Date.now();
    const matchesSearch = (row: CombinedRosterRow) =>
      !search ||
      [row.name, row.league, row.subtitle, row.next_event_name, SPORT_LABELS[row.sport]]
        .filter(Boolean)
        .join(" ")
        .toLocaleLowerCase("sv-SE")
        .includes(search);

    return baseRows.filter((row) => {
      // Bevakade lag/spelare/ligor visas bara i "Mina bevakningar".
      if (isWatchedRow(row, watchedIds, watchedNames)) return false;
      // Avstängda ligor visas aldrig, oavsett övriga filter.
      if (disabledLeagues.has(row.league || "Övrigt")) return false;
      // Markeringsfiltren visar alla markerade kort, oberoende av tids-,
      // sport- och ligafiltren. Annars göms merparten av markeringarna bort.
      if (markMode) {
        const color = colorMarks[row.external_id];
        const isMarked = marked.has(row.external_id);
        if (markFilter === "any" && !isMarked && !color) return false;
        if (markFilter === "amber" && !isMarked) return false;
        if (markFilter !== "any" && markFilter !== "amber" && color !== markFilter) return false;
        return true;
      }
      if (sportFilter !== "all" && row.sport !== sportFilter) return false;
      if (onlyNew && !row.is_new) return false;
      if (groupLeagues && !groupLeagues.has(row.league || "Övrigt")) return false;
      if (selectedLeagues.size > 0 && !selectedLeagues.has(row.league || "Övrigt")) return false;
      if (!isWithinTimeWindow(row.next_event_at, timeWindow, now)) return false;
      if (markFilter === "none" && (marked.has(row.external_id) || colorMarks[row.external_id])) return false;
      return matchesSearch(row);
    });
  }, [baseRows, query, sportFilter, onlyNew, selectedLeagues, groupLeagues, disabledLeagues, withinDays, withinHours, markFilter, markMode, marked, colorMarks, watchedIds, watchedNames]);


  // Förhandslistan innehåller matcher från varje sport. En ren tids-slice kan
  // annars fyllas helt av fotboll trots att övriga sporter är hämtade.
  const previewRows = useMemo(() => {
    if (markMode) return rows;
    const perSport = new Map<CombinedRosterRow["sport"], number>();
    return rows.filter((row) => {
      const count = perSport.get(row.sport) ?? 0;
      if (count >= 12) return false;
      perSport.set(row.sport, count + 1);
      return true;
    });
  }, [rows, markMode]);
  const shown = expanded ? rows : previewRows;


  // Hela ligor kan bevakas direkt från ligalistan.
  const leagueSport = useMemo(() => {
    const map = new Map<string, CombinedRosterRow["sport"]>();
    for (const row of baseRows) if (row.league && !map.has(row.league)) map.set(row.league, row.sport);
    for (const option of allLeagues) {
      if (!map.has(option.league)) map.set(option.league, option.sport as CombinedRosterRow["sport"]);
    }
    return map;
  }, [baseRows, allLeagues]);

  const leagueIdOf = (league: string) => {
    const sport = leagueSport.get(league) ?? "football";
    const slug = league
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "");
    return `${sport}:league-${slug}`;
  };

  const addLeagueMutation = useMutation({
    mutationFn: (league: string) =>
      addFn({
        data: {
          entity_type: "league" as const,
          external_id: leagueIdOf(league),
          name: league,
          sport: SPORT_LABELS[leagueSport.get(league) ?? "football"],
          league,
        },
      }),
    onSuccess: (_result, league) => {
      toast.success(`Hela ${league} bevakas nu`);
      void queryClient.invalidateQueries({ queryKey: ["watches"] });
    },
    onError: (reason) => toast.error(reason instanceof Error ? reason.message : "Kunde inte bevaka ligan"),
  });

  const addMutation = useMutation({
    mutationFn: (row: CombinedRosterRow) => addFn({ data: {
      entity_type: entityType(row.sport),
      external_id: row.external_id,
      name: row.name,
      sport: SPORT_LABELS[row.sport],
      league: row.league ?? undefined,
    } }),
    onSuccess: (_result, row) => {
      toast.success(`${row.name} bevakas nu`);
      void queryClient.invalidateQueries({ queryKey: ["watches"] });
    },
    onError: (reason) => toast.error(reason instanceof Error ? reason.message : "Kunde inte lägga till bevakningen"),
  });

  const removeMutation = useMutation({
    mutationFn: ({ watchId }: { watchId: string; name: string; readd?: () => void }) => removeFn({ data: { id: watchId } }),
    onSuccess: (_result, variables) => {
      void queryClient.invalidateQueries({ queryKey: ["watches"] });
      toast.success(`${variables.name} bevakas inte längre`, {
        action: variables.readd
          ? { label: "Ångra", onClick: () => variables.readd?.() }
          : undefined,
      });
    },
    onError: (reason) => toast.error(reason instanceof Error ? reason.message : "Kunde inte ta bort bevakningen"),
  });

  const unwatch = (externalId: string, name: string, readd: () => void) => {
    const watchId = watchIdByExternalId.get(externalId);
    if (!watchId) {
      toast.error("Hittade inte bevakningen");
      return;
    }
    removeMutation.mutate({ watchId, name, readd });
  };

  // Synken körs i en modul-global store så att den fortsätter i bakgrunden
  // även om man byter sida mitt under körningen.
  const syncPending = useBackgroundTaskPending("roster-sync-all");
  const startSyncAll = () =>
    startBackgroundTask(
      "roster-sync-all",
      async () => {
        const sports = Object.keys(SPORT_LABELS) as CombinedRosterRow["sport"][];
        const results = await Promise.all(
          sports.map((sport) => syncFn({ data: { sport } }) as Promise<RosterSyncResult>),
        );
        return results.reduce(
          (total, item) => ({ added: total.added + item.added, total: total.total + item.total }),
          { added: 0, total: 0 },
        );
      },
      {
        onSuccess: (result) => {
          void queryClient.invalidateQueries({ queryKey: ["roster"], refetchType: "all" });
          toast.success(
            result.added > 0
              ? `${result.added} nya matcher tillagda (${result.total} aktiva)`
              : `Allt är uppdaterat – ${result.total} aktiva`,
          );
        },
        onError: (message) => toast.error(message),
      },
    );

  const addSideMutation = useMutation({
    mutationFn: ({ row, sideName }: { row: CombinedRosterRow; sideName: string }) => addFn({ data: {
      entity_type: entityType(row.sport),
      external_id: sideExternalId(asRosterRow(row), row.sport, sideName),
      name: sideName,
      sport: SPORT_LABELS[row.sport],
      league: row.league ?? undefined,
    } }),
    onSuccess: (_result, { sideName }) => {
      toast.success(`${sideName} bevakas nu`);
      void queryClient.invalidateQueries({ queryKey: ["watches"] });
    },
    onError: (reason) => toast.error(
      reason instanceof Error && reason.message.toLowerCase().includes("duplicate")
        ? "Redan i din lista"
        : reason instanceof Error ? reason.message : "Kunde inte lägga till",
    ),
  });

  return (
    <section className="min-w-0 space-y-4 border-t border-border/60 pt-6">
      <div>
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="font-display text-xl font-semibold">Alla matcher</h2>
          <span className="rounded-full border border-border px-2 py-0.5 text-xs text-muted-foreground">{rows.length}</span>
        </div>
        <p className="mt-1 text-sm text-muted-foreground">Alla sporter blandade och sorterade efter nästa match.</p>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setGuessDialogFilter("win")}
          className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-xs font-semibold text-emerald-400 transition hover:border-emerald-500/60"
        >
          <TrendingUp className="h-3.5 w-3.5" /> Vinster ({guessTotals.right})
        </button>
        <button
          type="button"
          onClick={() => setGuessDialogFilter("loss")}
          className="inline-flex items-center gap-1.5 rounded-full border border-rose-500/30 bg-rose-500/10 px-3 py-1.5 text-xs font-semibold text-rose-400 transition hover:border-rose-500/60"
        >
          <TrendingDown className="h-3.5 w-3.5" /> Förluster ({guessTotals.wrong})
        </button>
        <Button
          size="sm"
          className="ml-auto"
          disabled={syncPending}
          onClick={() => startSyncAll()}
        >
          <RefreshCw className={`mr-2 h-4 w-4 ${syncPending ? "animate-spin" : ""}`} />
          {syncPending ? "Synkroniserar..." : "Synkronisera"}
        </Button>
      </div>

      <LeagueToggleDialog
        open={leagueDialogOpen}
        onOpenChange={setLeagueDialogOpen}
        leagues={leagues}
        disabled={disabledLeagues}
        onChange={saveDisabledLeagues}
        watched={new Set(leagues.map(([name]) => name).filter((name) => watchedIds.has(leagueIdOf(name))))}
        onWatch={(league) => addLeagueMutation.mutate(league)}
        watchPending={addLeagueMutation.isPending}
      />

      <Dialog open={sportDialogOpen} onOpenChange={setSportDialogOpen}>
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Välj sport</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            Listan och ligorna anpassas efter vald sport – som en egen sportsida.
          </p>
          <div className="mt-2 space-y-2">
            <button
              type="button"
              onClick={() => {
                setSportFilter("all");
                setSportDialogOpen(false);
              }}
              className={`flex w-full items-center justify-between rounded-lg border px-4 py-3 text-left text-sm font-semibold transition ${
                sportFilter === "all"
                  ? "border-primary/60 bg-primary/10 text-primary"
                  : "border-border bg-surface hover:border-border/80 hover:bg-surface/80"
              }`}
            >
              <span>Alla sporter</span>
              <span className="text-xs font-normal text-muted-foreground">{baseRows.length} matcher</span>
            </button>
            {(Object.keys(SPORT_LABELS) as CombinedRosterRow["sport"][]).map((sport) => (
              <button
                key={sport}
                type="button"
                onClick={() => {
                  setSportFilter(sport);
                  setSportDialogOpen(false);
                }}
                className={`flex w-full items-center justify-between rounded-lg border px-4 py-3 text-left text-sm font-semibold transition ${
                  sportFilter === sport
                    ? "border-primary/60 bg-primary/10 text-primary"
                    : "border-border bg-surface hover:border-border/80 hover:bg-surface/80"
                }`}
              >
                <span>{SPORT_LABELS[sport]}</span>
                <span className="text-xs font-normal text-muted-foreground">{sportCounts.get(sport) ?? 0} matcher</span>
              </button>
            ))}
          </div>
        </DialogContent>
      </Dialog>

      <GuessDialog filter={guessDialogFilter} onClose={() => setGuessDialogFilter(null)} matches={guessMatches} />

      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Sök sport, lag, spelare eller liga..." className="h-11 pl-9" />
      </div>

      <div className="flex flex-col gap-2 sm:flex-row">
        <Select value={String(withinDays)} onValueChange={(value) => setWithinDays(value === "all" ? "all" : Number(value))}>
          <SelectTrigger className="h-11 w-full bg-surface">
            <Clock className="mr-2 h-4 w-4 text-muted-foreground" />
            <SelectValue placeholder="Visa: dagar" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Visa alla</SelectItem>
            <SelectItem value="1">Visa inom 1 dag</SelectItem>
            <SelectItem value="2">Visa inom 2 dagar</SelectItem>
            <SelectItem value="3">Visa inom 3 dagar</SelectItem>
            <SelectItem value="7">Visa inom 7 dagar</SelectItem>
            <SelectItem value="14">Visa inom 14 dagar</SelectItem>
            <SelectItem value="30">Visa inom 30 dagar</SelectItem>
          </SelectContent>
        </Select>
        <Select value={String(withinHours)} onValueChange={(value) => setWithinHours(value === "all" ? "all" : Number(value))}>
          <SelectTrigger className="h-11 w-full bg-surface">
            <Clock className="mr-2 h-4 w-4 text-muted-foreground" />
            <SelectValue placeholder="Dölj: timmar" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Visa alla</SelectItem>
            <SelectItem value="1">Dölj inom 1 timme</SelectItem>
            <SelectItem value="2">Dölj inom 2 timmar</SelectItem>
            <SelectItem value="3">Dölj inom 3 timmar</SelectItem>
            <SelectItem value="6">Dölj inom 6 timmar</SelectItem>
            <SelectItem value="12">Dölj inom 12 timmar</SelectItem>
            <SelectItem value="16">Dölj inom 16 timmar</SelectItem>
            <SelectItem value="18">Dölj inom 18 timmar</SelectItem>
            <SelectItem value="24">Dölj inom 24 timmar</SelectItem>
            <SelectItem value="30">Dölj inom 30 timmar</SelectItem>
            <SelectItem value="36">Dölj inom 36 timmar</SelectItem>
            <SelectItem value="48">Dölj inom 2 dagar</SelectItem>

          </SelectContent>
        </Select>
      </div>

      <div className="space-y-3">
        <LeagueGroupBar scope="all" leagues={leagues} onChange={setGroupLeagues} />

        {marked.size > 0 || Object.keys(colorMarks).length > 0 ? (
          <div>
            <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Markeringar</p>
            <div className="flex flex-wrap gap-2">
              <Chip active={markFilter === "any"} onClick={() => setMarkFilter(markFilter === "any" ? "all" : "any")}>Alla markeringar</Chip>
              <Chip active={markFilter === "none"} onClick={() => setMarkFilter(markFilter === "none" ? "all" : "none")}>Dölj alla markeringar</Chip>
              {marked.size > 0 ? (
                <Chip active={markFilter === "amber"} onClick={() => setMarkFilter(markFilter === "amber" ? "all" : "amber")}>
                  <span className="mr-1 inline-block h-2 w-2 rounded-full bg-amber-400 align-middle" />
                  Gul ({marked.size})
                  <ClearMarkX label="gula markeringar" onClear={() => clearMarkGroup("amber")} />
                </Chip>
              ) : null}
              {COLOR_MARKS.map((item) => {
                const count = Object.values(colorMarks).filter((value) => value === item.id).length;
                if (count === 0) return null;
                return (
                  <Chip key={item.id} active={markFilter === item.id} onClick={() => setMarkFilter(markFilter === item.id ? "all" : item.id)}>
                    <span className={`mr-1 inline-block h-2 w-2 rounded-full align-middle ${item.dot}`} />
                    {item.label} ({count})
                    <ClearMarkX label={`${item.label.toLowerCase()} markeringar`} onClear={() => clearMarkGroup(item.id)} />
                  </Chip>
                );
              })}
            </div>
          </div>
        ) : null}

        <div>
          <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
            Sport
          </p>
          <div className="flex flex-wrap gap-2">
            <Chip active={sportFilter !== "all"} onClick={() => setSportDialogOpen(true)}>
              <Dumbbell className="mr-1 inline h-3 w-3 align-middle" />
              {sportFilter === "all" ? "Välj sport" : `Sport: ${SPORT_LABELS[sportFilter]}`}
              {sportFilter !== "all" ? (
                <ClearMarkX label="sportfilter" onClear={() => setSportFilter("all")} />
              ) : null}
            </Chip>
          </div>
        </div>

        <div>
          <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
            Ligor
          </p>
          <div className="flex flex-wrap gap-2">
            <Chip active={disabledLeagues.size > 0} onClick={() => setLeagueDialogOpen(true)}>
              Alla ligor ({leagues.length})
              {disabledLeagues.size > 0 ? ` – ${disabledLeagues.size} av` : ""}
            </Chip>
          </div>
        </div>

        <div>
          <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
            Bett
          </p>
          <div className="flex flex-wrap gap-2">
            <Chip
              active={showFinishedBets}
              onClick={() => setShowFinishedBets((current) => !current)}
            >
              <span className="mr-1 inline-block h-2 w-2 rounded-full bg-emerald-400 align-middle" />
              Avslutade med aktivt bett ({finishedBetsCount})
            </Chip>
            <Chip
              active={showLiveBets}
              onClick={() => setShowLiveBets((current) => !current)}
            >
              <span className="mr-1 inline-block h-2 w-2 animate-pulse rounded-full bg-sky-400 align-middle" />
              Pågående med aktivt bett ({liveBetsCount})
            </Chip>
          </div>
        </div>
      </div>

      {showFinishedBets ? (
        <FinishedBetsPanel
          items={finishedBets}
          watchedNames={watchedNames}
          onClose={() => setShowFinishedBets(false)}
          storageKey="finished-bets-hidden-all"
          onVisibleCountChange={setFinishedBetsCount}
        />
      ) : null}

      {showLiveBets ? (
        <FinishedBetsPanel
          items={liveBets}
          watchedNames={watchedNames}
          onClose={() => setShowLiveBets(false)}
          storageKey="live-bets-hidden-all"
          onVisibleCountChange={setLiveBetsCount}
          title="Pågående med aktivt bett"
          live
        />
      ) : null}




      {isLoading ? (
        <div className="grid gap-2 sm:grid-cols-2">{[0, 1, 2, 3, 4, 5].map((item) => <div key={item} className="h-36 animate-pulse rounded-lg bg-surface" />)}</div>
      ) : isError ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-destructive/40 bg-destructive/10 p-4">
          <p className="text-sm text-destructive-foreground">{error instanceof Error ? error.message : "Kunde inte hämta matcherna."}</p>
          <Button variant="outline" onClick={() => void refetch()}>Försök igen</Button>
        </div>
      ) : rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">Inga kommande matcher matchar sökningen.</p>
      ) : (
        <>
          <div id={MATCH_LIST_ANCHOR_ID} className="grid gap-2 sm:grid-cols-2">
            {shown.map((row) => {
              const sides = eventSides(row.next_event_name, row.subtitle);
              const watched = watchedIds.has(row.external_id);
              const isMarked = marked.has(row.external_id);
              const color = COLOR_MARKS.find((item) => item.id === colorMarks[row.external_id]);
              const leagueMembersGreen = isLeagueMemberHighlighted(row.league, row.sport, leagueHighlights, {
                home: row.name,
                event_name: row.next_event_name,
              });
              return (
                <article
                  key={`${row.sport}:${row.external_id}:${row.next_event_at}`}
                  {...matchJumpAttrs(sides[0], sides[1], row.next_event_at, colorMarks[row.external_id] === "blue")}
                  className={`flex min-w-0 flex-col gap-2 rounded-xl border px-3 py-2.5 shadow-card transition hover:shadow-glow ${
                    color
                      ? color.card
                      : isMarked
                        ? "border-amber-400/70 bg-amber-400/10 ring-1 ring-amber-400/40"
                        : "border-border/70 bg-surface/50"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded-md border border-primary/40 bg-primary/10 px-2 py-0.5 text-xs font-semibold text-primary">{SPORT_LABELS[row.sport]}</span>
                        {row.is_new ? <span className="inline-flex items-center gap-1 text-xs text-primary"><Sparkles className="h-3 w-3" /> Ny</span> : null}
                      </div>
                      <div className="mt-2 flex min-w-0 items-center gap-1.5">
                        <h3 className="min-w-0 break-words text-base font-semibold" style={riskStyle(row.next_event_name ?? row.name)}>
                          {row.next_event_name ?? row.name}
                        </h3>
                        <button
                          type="button"
                          onClick={() => copyName(row.external_id, row.next_event_name ?? row.name)}
                          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-muted-foreground transition hover:bg-primary/10 hover:text-primary"
                          title="Kopiera namn"
                          aria-label={`Kopiera ${row.next_event_name ?? row.name}`}
                        >
                          {copiedId === row.external_id ? <CopyCheck className="h-4 w-4 text-emerald-400" /> : <Copy className="h-4 w-4" />}
                        </button>
                      </div>
                      <p className="mt-1 break-words text-sm text-muted-foreground">{[row.league, row.subtitle].filter(Boolean).join(" · ")}</p>
                    </div>
                    <div className="flex shrink-0 items-center gap-0.5">
                      <Button
                        size="icon"
                        variant="ghost"
                        className={`h-7 w-7 ${isMarked ? "text-amber-400" : "text-muted-foreground hover:text-amber-400"}`}
                        title={isMarked ? "Ta bort markering" : "Markera kortet"}
                        aria-pressed={isMarked}
                        aria-label={`Markera ${row.name}`}
                        onClick={() => toggleMark(row.external_id)}
                      >
                        <Bookmark className={`h-4 w-4 ${isMarked ? "fill-current" : ""}`} />
                      </Button>
                      <Button
                        size="icon"
                        variant="ghost"
                        className={`h-7 w-7 ${color ? color.text : "text-muted-foreground hover:text-sky-400"}`}
                        title={color ? `Färgmarkering: ${color.label} (klicka för nästa)` : "Färgmarkera kortet"}
                        aria-label={`Färgmarkera ${row.name}`}
                        onClick={() => cycleColor(row.external_id)}
                      >
                        {color ? <span className={`h-3.5 w-3.5 rounded-full ${color.dot}`} /> : <Palette className="h-4 w-4" />}
                      </Button>
                      {(color || isMarked) ? (
                        <Button
                          size="icon"
                          variant="ghost"
                          className="h-7 w-7 text-muted-foreground hover:text-red-400"
                          title="Ta bort markering på kortet"
                          aria-label={`Rensa markering ${row.name}`}
                          onClick={() => clearCardMark(row.external_id)}
                        >
                          <X className="h-4 w-4" />
                        </Button>
                      ) : null}
                    </div>
                  </div>

                  {row.next_event_at ? <p className="mt-1 flex items-center gap-1.5 text-sm font-medium text-primary"><CalendarClock className="h-4 w-4" /> {formatDate(row.next_event_at)}</p> : null}

                  {sides.length === 2 ? (
                    <div className="mt-1 space-y-1.5">
                      {sides.map((side, index) => {
                        const sideId = sideExternalId(asRosterRow(row), row.sport, side);
                        const sideWatched = watchedIds.has(sideId);
                        return (
                          <div key={`${side}:${index}`} className="min-w-0 rounded-md border border-border/60 bg-background/35 px-2 py-1.5">
                            <div className="flex min-w-0 items-center gap-2">
                              <MarkedText name={side} className="flex min-w-0 flex-1">
                                <CopyableName
                                  name={side}
                                  nameStyle={riskStyle(side)}
                                  className={`min-w-0 flex-1 text-sm ${
                                    leagueMembersGreen
                                      ? LEAGUE_MEMBER_NAME_CLASS
                                      : sideWatched || watchedNameClass(side, watchedNames)
                                      ? "text-sky-400"
                                      : "text-foreground"
                                  }`}
                                />
                              </MarkedText>
                              <NameColorButton name={side} className="h-10 w-10 border border-border/70 bg-surface hover:bg-sky-500/15" />
                              <NameBlockButton name={side} className="h-10 w-10 border border-border/70 bg-surface hover:bg-red-500/15" />

                            </div>
                            <div className="mt-1.5 flex flex-wrap items-center justify-end gap-2">
                              <LongPressInstagramButton subject={side} size="md" title="Öppna Instagram" ariaLabel={`Öppna ${side} på Instagram`} onClick={() => openInstagramFor(side, row.league)} />
                              <BetSlotButton
                                eventKey={`${row.external_id}:${row.next_event_at ?? ""}`}
                                slot={(index + 1) as 1 | 2}
                                sideName={side}
                                sides={sides}
                                startedAt={row.next_event_at}
                                teamId={row.external_id}
                                rosterName={row.name}
                                league={row.league}
                                sport={row.sport}
                              />
                              {sideWatched ? (
                              <Button
                                size="sm"
                                variant="outline"
                                title={`Ta bort bevakningen av ${side}`}
                                aria-label={`Ta bort bevakningen av ${side}`}
                                disabled={removeMutation.isPending}
                                onClick={() => unwatch(sideId, side, () => addSideMutation.mutate({ row, sideName: side }))}
                                className="group h-9 shrink-0 gap-1 border-emerald-400/40 bg-emerald-400/10 px-2 text-sm font-medium text-emerald-400 hover:border-destructive/60 hover:bg-destructive/10 hover:text-destructive"
                              >
                                <Check className="h-4 w-4 group-hover:hidden" />
                                <X className="hidden h-4 w-4 group-hover:block" />
                                <span className="group-hover:hidden">Bevakas</span>
                                <span className="hidden group-hover:inline">Ta bort</span>
                              </Button>
                              ) : (
                              <Button
                                size="sm"
                                variant="outline"
                                disabled={addSideMutation.isPending}
                                onClick={() => addSideMutation.mutate({ row, sideName: side })}
                                title={`Bevaka ${side}`}
                                aria-label={`Bevaka ${side}`}
                                className="h-9 shrink-0 gap-1 px-2 text-sm"
                              >
                                <Plus className="h-4 w-4" /> Bevaka
                              </Button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  ) : null}

                  <div className="flex flex-wrap items-center justify-end gap-1.5">
                    {row.next_event_at ? (
                      <Button
                        size="icon"
                        variant="ghost"
                        className="h-8 w-8 shrink-0 text-muted-foreground hover:text-amber-400"
                        title="Spela på matchen hos Hajper"
                        aria-label={`Öppna ${row.name} hos Hajper`}
                        onPointerEnter={() => prefetchMatchLink(rosterLinkRequest(asRosterRow(row), row.sport, hajperFn, stakeFn))}
                        onTouchStart={() => prefetchMatchLink(rosterLinkRequest(asRosterRow(row), row.sport, hajperFn, stakeFn))}
                        onClick={() => void openHajperForRoster(asRosterRow(row), row.sport, hajperFn, stakeFn)}
                      >
                        <Ticket className="h-4 w-4" />
                      </Button>
                    ) : null}
                  </div>
                </article>
              );
            })}
          </div>
          {rows.length > shown.length ? <Button variant="outline" className="w-full" onClick={() => setExpanded(true)}>Visa alla {rows.length} matcher</Button> : null}
          {expanded && rows.length > 48 ? <Button variant="ghost" className="w-full" onClick={() => setExpanded(false)}>Visa färre</Button> : null}
        </>
      )}
    </section>
  );
}

function Chip({
  active,
  onClick,
  children,
}: {
  active?: boolean;
  onClick?: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`rounded-full border px-3 py-1 text-xs font-medium transition ${
        active
          ? "border-primary/60 bg-primary/15 text-primary"
          : "border-border bg-background/60 text-muted-foreground hover:text-foreground"
      }`}
    >
      {children}
    </button>
  );
}
