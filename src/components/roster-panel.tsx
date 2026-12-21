import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { LeagueToggleDialog } from "@/components/league-toggle-dialog";
import {
  clearSharedBet,
  hasSharedBetStateAny,
  matchBetKey,
  matchBetSlotKeys,
  readSharedBetAny,
  writeSharedBetAll,
  clearSharedBetAll,
  readSharedBet,
  resolveSharedSide,
  subscribeSharedBets,
  writeSharedBet,
} from "@/lib/bet-sync";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { listSportRoster, syncSportRoster, type RosterRow, type RosterSyncResult } from "@/lib/roster.functions";
import { useRosterSyncState, primeSyncResult, startRosterSync, getSyncState } from "@/lib/roster-sync-store";
import { dedupeByName, dedupeByUpcomingMatch } from "@/lib/roster-dedupe";
import { addWatch } from "@/lib/watchlist.functions";
import { getRecentForTeam, type UpcomingEvent } from "@/lib/sportsdb.functions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { CalendarClock, Check, CornerDownRight, Copy, CopyCheck, EyeOff, Instagram, Palette, Plus, RefreshCw, Search, Sparkles, Ticket, Bookmark, X } from "lucide-react";
import { ClearMarkX } from "@/components/clear-mark-x";

export const COLOR_MARKS = [
  { id: "blue", label: "Blå", card: "border-sky-400/70 bg-sky-400/10 ring-1 ring-sky-400/40", dot: "bg-sky-400", text: "text-sky-400" },
  { id: "violet", label: "Lila", card: "border-violet-400/70 bg-violet-400/10 ring-1 ring-violet-400/40", dot: "bg-violet-400", text: "text-violet-400" },
  { id: "rose", label: "Röd", card: "border-rose-400/70 bg-rose-400/10 ring-1 ring-rose-400/40", dot: "bg-rose-400", text: "text-rose-400" },
] as const;

export type ColorMarkId = (typeof COLOR_MARKS)[number]["id"];
import { watchAnchorId, saveRosterScroll, restoreRosterScroll } from "@/lib/watch-anchor";
import { matchJumpAttrs, MATCH_LIST_ANCHOR_ID } from "@/lib/match-jump";

import { getHajperEventUrl } from "@/lib/hajper.functions";
import { getStakeEventUrl } from "@/lib/stake.functions";
import { openInstagramFor } from "@/lib/instagram-open";
import { toast } from "sonner";
import { CopyableName } from "@/components/copyable-name";
import { MarkedText, NameBlockButton, NameColorButton } from "@/components/name-color-button";
import { useRiskNames } from "@/hooks/use-risk-names";

import { LongPressInstagramButton } from "@/components/long-press-instagram";
import { openPendingTab } from "@/lib/open-tab";

import { resolveMatchLink, prefetchMatchLink, type MatchLinkRequest, type UrlResolver } from "@/lib/match-link";
import { checkBookmakerAvailability, type BookmakerAvailability } from "@/lib/bookmaker.functions";
import { clearRosterBet, recordRosterBet, settleRosterBet } from "@/lib/roster-bets.functions";
import { rosterContentMatchesSport } from "@/lib/sport-league-filter";
import { LeagueGroupBar } from "@/components/league-group-bar";
import { useAutoClearFinishedBlueMarks, type BlueMarkRow } from "@/lib/auto-clear-blue-marks";
import { isWatchedRow, watchedNameClass } from "@/lib/watched-filter";
import { isWithinTimeWindow, parseTimeWindow } from "@/lib/time-window";
import { leagueTier, compareLeagueTier } from "@/lib/league-tier";
import {
  LEAGUE_MEMBER_NAME_CLASS,
  isLeagueMemberHighlighted,
  type LeagueHighlight,
} from "@/lib/card-settings";

const EMPTY_BLUE_ROWS: BlueMarkRow[] = [];

function isFutureTimestamp(ts: string | null | undefined): boolean {
  if (!ts) return false;
  const t = new Date(ts).getTime();
  return Number.isFinite(t) && t > Date.now();
}

/** Delar upp "A vs B" i två deltagare för Instagram-knapparna. */
function eventSideNames(eventName?: string | null): string[] {
  const title = (eventName ?? "").trim();
  if (!title) return [];
  const split = title
    .split(/\s+(?:@|vs\.?|v|—|-|–)\s+/i)
    .map((s) => s.trim())
    .filter(Boolean);
  return split.length === 2 ? split : [];
}

/**
 * Bett1/Bett2 per deltagare. Knappen öppnas och man väljer favorit och
 * vinnare för just det bettet. Efter matchens slut räknar systemet själv ut
 * vem som vann och markerar bettet gult (rätt) eller rött (fel).
 * Valen sparas lokalt i webbläsaren, aldrig i databasen.
 */
type BetSlotValue = { winner: string | null; favorite: string | null };

export function BetSlotButton({
  eventKey,
  slot,
  sideName,
  sides,
  startedAt,
  teamId,
  rosterName,
  league,
  sport,
}: {
  eventKey: string;
  slot: 1 | 2;
  sideName: string;
  sides: string[];
  startedAt: string | null;
  teamId: string;
  rosterName: string;
  league: string | null;
  sport: "mma" | "tennis" | "football" | "nba" | "boxing";
}) {
  const key = `mp:rosterBet:${eventKey}:${slot}`;
  // Varje synlig Bett-knapp är ett eget bett. Tidigare använde båda knapparna
  // samma match-id i databasen och den andra gissningen skrev därför över den
  // första innan resultatet hann avräknas.
  const databaseEventKey = `${eventKey}:bet-${slot}`;
  // Nyckel som är gemensam för samma match oavsett vilken sida den visas på.
  const sharedKey = useMemo(
    () => matchBetSlotKeys(sides[0], sides[1], startedAt, slot)[0] ?? null,
    [sides, startedAt, slot],
  );
  // Källorna kan ha olika klockslag för samma match — spegla på alla varianter.
  const sharedKeys = useMemo(
    () => matchBetSlotKeys(sides[0], sides[1], startedAt, slot),
    [sides, startedAt, slot],
  );
  const [value, setValue] = useState<BetSlotValue>({ winner: null, favorite: null });
  const [open, setOpen] = useState(false);
  const qc = useQueryClient();
  const recordFn = useServerFn(recordRosterBet);
  const settleFn = useServerFn(settleRosterBet);
  const clearFn = useServerFn(clearRosterBet);
  const settledRef = useRef<string | null>(null);

  useEffect(() => {
    try {
      // En rensningsmarkör från en annan vy vinner över äldre lokala kopior.
      // Annars kunde sportsidan läsa sin gamla eventnyckel och skapa bettet igen.
      if (hasSharedBetStateAny(sharedKeys) && !readSharedBetAny(sharedKeys)) {
        window.localStorage.removeItem(key);
        setValue({ winner: null, favorite: null });
        return;
      }
      const raw = window.localStorage.getItem(key);
      if (!raw) {
        setValue({ winner: null, favorite: null });
        return;
      }
      if (raw === "picked" || raw === "correct") {
        setValue({ winner: sideName, favorite: null });
        return;
      }
      const parsed = JSON.parse(raw) as Partial<BetSlotValue>;
      const restored = { winner: parsed.winner ?? null, favorite: parsed.favorite ?? null };
      setValue(restored);
      // Äldre lokala val fanns innan den gemensamma synken infördes. Publicera
      // dem vid öppning så samma match omedelbart kan fyllas i i övriga vyer.
      if (!hasSharedBetStateAny(sharedKeys) && (restored.winner || restored.favorite)) {
        writeSharedBetAll(sharedKeys, restored);
      }
    } catch {
      setValue({ winner: null, favorite: null });
    }
    // sideName är stabil för denna knapp
  }, [key, sideName, sharedKeys]);

  // Bettet sparas både lokalt (snabb återritning) och i databasen så att det
  // räknas i vinster/förluster och i rankingen precis som bett på korten.
  const syncToDatabase = async (next: BetSlotValue) => {
    const [home, away] = sides;
    try {
      if (!next.winner) {
        await clearFn({ data: { external_id: teamId, event_external_id: databaseEventKey } });
        qc.invalidateQueries({ queryKey: ["all-bets"] });
        qc.invalidateQueries({ queryKey: ["ranking"] });
        return;
      }
      const sideOf = (name: string) =>
        normalizeName(name) === normalizeName(home ?? "") ? ("home" as const) : ("away" as const);
      const pickSide = sideOf(next.winner);
      await recordFn({
        data: {
          external_id: teamId,
          name: rosterName,
          entity_type: sideEntityType(sport),
          sport:
            sport === "mma" ? "MMA" : sport === "tennis" ? "Tennis" : sport === "nba" ? "Basket" : sport === "boxing" ? "Boxning" : "Fotboll",
          league: league ?? null,
          event_external_id: databaseEventKey,
          event_time: startedAt,
          home: home ?? null,
          away: away ?? null,
          pick_side: pickSide,
          favorite_side: next.favorite ? sideOf(next.favorite) : pickSide,
        },
      });
      settledRef.current = null;
      qc.invalidateQueries({ queryKey: ["watches"] });
      qc.invalidateQueries({ queryKey: ["all-bets"] });
      qc.invalidateQueries({ queryKey: ["ranking"] });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Kunde inte spara bettet");
    }
  };

  const save = (next: BetSlotValue) => {
    setValue(next);
    try {
      if (!next.winner && !next.favorite) window.localStorage.removeItem(key);
      else window.localStorage.setItem(key, JSON.stringify(next));
    } catch {
      /* ignore */
    }
    if (next.winner || next.favorite) writeSharedBetAll(sharedKeys, next);
    else clearSharedBetAll(sharedKeys);
    void syncToDatabase(next);
  };

  // Samma match kan visas på flera sidor. Har man redan lagt bettet någon
  // annanstans fylls den tomma knappen i här — ett befintligt val rörs aldrig.
  const sharedSnapshot = useSyncExternalStore(
    subscribeSharedBets,
    () =>
      typeof window === "undefined"
        ? null
        : sharedKeys.map((k) => window.localStorage.getItem(k) ?? "").join("|") || null,
    () => null,
  );
  const adoptedRef = useRef<string | null>(null);
  useEffect(() => {
    if (!sharedKey) return;
    if (adoptedRef.current === sharedKey) return;
    let own: string | null = null;
    try {
      own = window.localStorage.getItem(key);
    } catch {
      return;
    }
    if (own) return;
    const shared = readSharedBetAny(sharedKeys);
    if (!shared) return;
    const winner = resolveSharedSide(shared.winner, sides);
    const favorite = resolveSharedSide(shared.favorite, sides);
    if (!winner && !favorite) return;
    adoptedRef.current = sharedKey;
    save({ winner, favorite });
    // save är stabil nog för detta engångsövertag
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sharedSnapshot, sharedKey, key, slot]);


  // Vinnare och favorit väljs var för sig. Endast X-knappen stänger fönstret.
  const pick = (field: keyof BetSlotValue, name: string) => {
    if (field === "favorite") {
      save({ ...value, favorite: value.favorite === name ? null : name });
      return;
    }
    const next = value.winner === name ? null : name;
    save({ winner: next, favorite: value.favorite });
  };


  const hasPick = Boolean(value.winner || value.favorite);
  const started = startedAt ? new Date(startedAt).getTime() <= Date.now() : false;
  const recentFn = useServerFn(getRecentForTeam);

  // Hämtar resultatet först när matchen har startat.
  const { data: recent } = useQuery({
    queryKey: ["roster-result", teamId],
    queryFn: () => recentFn({ data: { teamId, name: sideName } }),
    enabled: started && Boolean(value.winner),
    staleTime: 5 * 60 * 1000,
    refetchInterval: 5 * 60 * 1000,
  });

  const actualWinner = useMemo(() => {
    if (!recent || !startedAt) return null;
    const target = new Date(startedAt).getTime();
    const match = (recent as UpcomingEvent[]).find((e) => {
      const t = e.timestamp ? new Date(e.timestamp).getTime() : NaN;
      return Number.isFinite(t) && Math.abs(t - target) <= 12 * 60 * 60 * 1000;
    });
    if (!match || match.home_score == null || match.away_score == null) return null;
    if (match.home_score === match.away_score) return "draw";
    return match.home_score > match.away_score ? match.home : match.away;
  }, [recent, startedAt]);

  const decided = actualWinner != null && Boolean(value.winner);
  const correct =
    decided && actualWinner !== "draw" && normalizeName(actualWinner!) === normalizeName(value.winner!);
  const wrong = decided && !correct;

  // Så fort matchen är avgjord skrivs vinst/förlust till databasen, så att
  // bett från sportsidorna hamnar i vinst-/förlustrutorna och i rankingen.
  useEffect(() => {
    if (!decided || !value.winner) return;
    // Oavgjort räknas som förlust (valet var home/away, inte draw no bet).
    const outcome = correct ? "win" : "loss";

    const marker = `${databaseEventKey}:${outcome}`;
    if (settledRef.current === marker) return;
    settledRef.current = marker;
    settleFn({ data: { external_id: teamId, event_external_id: databaseEventKey, outcome } })
      .then(() => {
        qc.invalidateQueries({ queryKey: ["all-bets"] });
        qc.invalidateQueries({ queryKey: ["ranking"] });
      })
      .catch(() => {
        settledRef.current = null;
      });
  }, [decided, correct, actualWinner, value.winner, databaseEventKey, teamId, settleFn, qc]);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          title={
            decided
              ? correct
                ? `Bett hade rätt (${value.winner})`
                : `Bett hade fel (${value.winner})`
              : `Bett – välj favorit och vinnare`
          }
          aria-label={`Bett för ${sideName}`}
          className={`flex h-10 shrink-0 items-center rounded-md border px-2 text-xs font-semibold transition active:scale-95 ${
            correct
              ? "border-amber-400 bg-amber-400/20 text-amber-300"
              : wrong
                ? "border-rose-400/60 bg-rose-400/10 text-rose-300"
                : hasPick
                  ? "border-primary/60 bg-primary/10 text-foreground"
                  : "border-border bg-background/60 text-muted-foreground hover:text-foreground"
          }`}
        >
          Bett
          {value.favorite ? (
            <span className="ml-1 text-sky-300" title={`Favorit: ${value.favorite}`} aria-hidden>
              ★
            </span>
          ) : null}

        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="relative w-64 space-y-3 p-3">
        <button
          type="button"
          onClick={() => setOpen(false)}
          aria-label="Stäng"
          className="absolute right-1.5 top-1.5 inline-flex h-6 w-6 items-center justify-center rounded-md text-muted-foreground transition hover:bg-surface hover:text-foreground"
        >
          <X className="h-4 w-4" />
        </button>
        <div>
          <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Vinnare</p>
          <div className="grid gap-1">
            {sides.map((s) => (
              <button
                key={`w-${s}`}
                type="button"
                onClick={() => pick("winner", s)}
                className={`break-words rounded-md border px-2 py-1.5 text-left text-sm transition ${
                  value.winner === s
                    ? "border-amber-400/70 bg-amber-400/15 text-amber-300"
                    : "border-border bg-background/60 text-foreground hover:bg-primary/10"
                }`}
              >
                {s}
              </button>
            ))}
          </div>
        </div>
        <div>
          <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Favorit</p>
          <div className="grid gap-1">
            {sides.map((s) => (
              <button
                key={`f-${s}`}
                type="button"
                onClick={() => pick("favorite", s)}
                className={`break-words rounded-md border px-2 py-1.5 text-left text-sm transition ${
                  value.favorite === s
                    ? "border-sky-400/70 bg-sky-400/15 text-sky-300"
                    : "border-border bg-background/60 text-foreground hover:bg-primary/10"
                }`}
              >
                {s}
              </button>
            ))}
          </div>
        </div>

        {decided && (
          <p className={`text-xs font-medium ${correct ? "text-amber-300" : "text-rose-300"}`}>
            {actualWinner === "draw" ? "Matchen slutade oavgjord" : `Vann: ${actualWinner}`}
          </p>
        )}
        {hasPick && (
          <button
            type="button"
            onClick={() => save({ winner: null, favorite: null })}
            className="w-full rounded-md border border-border px-2 py-1.5 text-xs text-muted-foreground transition hover:text-foreground"
          >
            Rensa bettet
          </button>
        )}
      </PopoverContent>
    </Popover>
  );
}






function leagueExternalId(sport: string, league: string) {
  const slug = league
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  return `${sport}:league-${slug}`;
}

function normalizeName(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function djb2(str: string): string {
  let h = 5381;
  for (let i = 0; i < str.length; i++) {
    h = ((h << 5) + h + str.charCodeAt(i)) >>> 0;
  }
  return h.toString(36);
}

export function sideExternalId(r: RosterRow, sport: string, sideName: string): string {
  if (normalizeName(sideName) === normalizeName(r.name)) return r.external_id;
  return `${sport}:side:${djb2(sideName)}:${djb2(r.league ?? "")}`;
}

function sideEntityType(sport: "mma" | "tennis" | "football" | "nba" | "boxing"): "team" | "player" {
  return sport === "football" || sport === "nba" ? "team" : "player";
}

const EMPTY_WATCHED_NAMES: Set<string> = new Set();


export function RosterPanel({
  sport,
  watchedIds,
  watchedNames = EMPTY_WATCHED_NAMES,
  leagueHighlights = [],
  title,
  filterLabel,
  withinDays = "all",
  withinHours = "all",
}: {
  sport: "mma" | "tennis" | "football" | "nba" | "boxing";
  watchedIds: Set<string>;
  watchedNames?: Set<string>;
  leagueHighlights?: readonly LeagueHighlight[];
  title: string;
  filterLabel: string;
  withinDays?: string;
  withinHours?: string;
}) {
  const listFn = useServerFn(listSportRoster);
  const addFn = useServerFn(addWatch);
  const syncFn = useServerFn(syncSportRoster);
  const hajperFn = useServerFn(getHajperEventUrl);
  const stakeFn = useServerFn(getStakeEventUrl) as unknown as UrlResolver;
  const qc = useQueryClient();
  const rosterCacheKey = `matchping-roster-v2-${sport}`;
  const cachedRows = useMemo(() => {
    try {
      const raw = localStorage.getItem(rosterCacheKey);
      return raw ? (JSON.parse(raw) as RosterRow[]) : undefined;
    } catch {
      return undefined;
    }
  }, [rosterCacheKey]);

  const syncKey = `roster-sync-${sport}`;
  const syncState = useRosterSyncState(sport);
  useEffect(() => {
    try {
      const raw = localStorage.getItem(syncKey);
      if (raw) primeSyncResult(sport, JSON.parse(raw) as RosterSyncResult);
    } catch { /* ignore */ }
  }, [syncKey, sport]);

  const syncInfo = syncState.result;
  const syncPending = syncState.pending;

  const startSync = () =>
    startRosterSync(sport, () => syncFn({ data: { sport } }) as Promise<RosterSyncResult>, {
      onSuccess: (res) => {
        try { localStorage.setItem(syncKey, JSON.stringify(res)); } catch { /* ignore */ }
        void qc.invalidateQueries({ queryKey: ["roster", sport], refetchType: "all" });
        toast.success(
          res.added > 0
            ? `${res.added} nya tillagda (${res.total} aktiva, ${res.leagues} ligor)`
            : `Katalogen är uppdaterad – ${res.total} aktiva i ${res.leagues} ligor`,
        );
      },
      onError: (message) => {
        try {
          localStorage.setItem(
            syncKey,
            JSON.stringify(getSyncState(sport).result ?? {}),
          );
        } catch { /* ignore */ }
        toast.error(message);
      },
    });




  const { data, isLoading, isError, error, refetch, isFetching } = useQuery({
    queryKey: ["roster", sport],
    queryFn: () => listFn({ data: { sport } }) as Promise<RosterRow[]>,
    initialData: cachedRows,
    staleTime: 10 * 60_000,
    refetchOnWindowFocus: false,
    placeholderData: (prev) => prev,
    retry: 4,
    retryDelay: (attempt) => Math.min(1000 * 2 ** attempt, 10_000),
  });

  useEffect(() => {
    if (!data?.length) return;
    try {
      localStorage.setItem(rosterCacheKey, JSON.stringify(data));
    } catch {
      // The database remains the source of truth if browser storage is full.
    }
  }, [data, rosterCacheKey]);

  // Tickar varje minut så att matcher som just passerat försvinner direkt.
  const [nowTick, setNowTick] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNowTick(Date.now()), 60_000);
    return () => clearInterval(id);
  }, []);


  // Samma spelare/lag kan finnas från flera källor (ESPN, Hajper, Stake).
  // Slå ihop dubbletter på namn (även varianter med initialer/mellannamn).
  const rows = useMemo(() => {
    const cleaned = (data ?? [])
      // Filtrera även i webbläsaren. Det stoppar gamla cache-rader direkt och
      // skyddar sidan om en källa placerar sportnamnet i undertiteln.
      .filter((row) =>
        rosterContentMatchesSport(sport, [row.league, row.subtitle, row.next_event_name]),
      )
      .map((row) =>
        // På alla sportsidor: matcher som redan har passerat ska inte visas.
        isFutureTimestamp(row.next_event_at)
          ? row
          : { ...row, next_event_at: null as string | null, next_event_name: null as string | null },
      );

    const uniqueNames = dedupeByName<RosterRow>(
      cleaned,
      // Fotbollslag kan samtidigt spela liga, cup och internationellt. Slå
      // bara ihop samma lag inom samma tävling så ligorna finns kvar i filtret.
      (r) => sport === "football" ? `${r.name} ${r.league ?? ""}` : r.name,
      (r) => (r.next_event_at ? 4 : 0) + (r.thumb_url ? 2 : 0) + (r.subtitle ? 1 : 0) + r.name.length / 100,
      (best, other) => ({
        ...best,
        next_event_at: best.next_event_at ?? other.next_event_at,
        next_event_name: best.next_event_name ?? other.next_event_name,
        thumb_url: best.thumb_url ?? other.thumb_url,
        subtitle: best.subtitle ?? other.subtitle,
        league: best.league ?? other.league,
        is_new: best.is_new || other.is_new,
      }),
    );
    return dedupeByUpcomingMatch<RosterRow>(
      uniqueNames,
      (r) => (r.next_event_at ? 4 : 0) + (r.subtitle ? 1 : 0) + r.name.length / 100,
      (best, other) => ({
        ...best,
        next_event_at: best.next_event_at ?? other.next_event_at,
        next_event_name: best.next_event_name ?? other.next_event_name,
        thumb_url: best.thumb_url ?? other.thumb_url,
        subtitle: best.subtitle ?? other.subtitle,
        league: best.league ?? other.league,
        is_new: best.is_new || other.is_new,
      }),
    );
  }, [data, sport, nowTick]);


  const [query, setQuery] = useState("");

  // Flera ligor kan vara valda samtidigt; tom mängd = alla ligor.
  const [selectedLeagues, setSelectedLeagues] = useState<Set<string>>(new Set());
  // Aktiv ligagrupp (sparad kombination av ligor) – null = ingen grupp.
  const [groupLeagues, setGroupLeagues] = useState<Set<string> | null>(null);

  // Dubbelklick döljer en liga helt från listan.
  const hiddenKey = `roster-hidden-leagues-${sport}`;
  const [hiddenLeagues, setHiddenLeagues] = useState<Set<string>>(new Set());
  useEffect(() => {
    try {
      const raw = localStorage.getItem(hiddenKey);
      if (raw) setHiddenLeagues(new Set(JSON.parse(raw) as string[]));
    } catch { /* ignore */ }
  }, [hiddenKey]);
  const clickTimer = useRef<number | null>(null);
  const toggleLeague = (name: string) =>
    setSelectedLeagues((prev) => {
      const next = new Set(prev);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });
  const persistHidden = (next: Set<string>) => {
    setHiddenLeagues(next);
    try { localStorage.setItem(hiddenKey, JSON.stringify([...next])); } catch { /* ignore */ }
  };
  const onLeagueClick = (name: string) => {
    if (clickTimer.current) window.clearTimeout(clickTimer.current);
    clickTimer.current = window.setTimeout(() => {
      clickTimer.current = null;
      if (hiddenLeagues.has(name)) {
        const next = new Set(hiddenLeagues);
        next.delete(name);
        persistHidden(next);
        return;
      }
      toggleLeague(name);
    }, 220);
  };
  const onLeagueDoubleClick = (name: string) => {
    if (clickTimer.current) {
      window.clearTimeout(clickTimer.current);
      clickTimer.current = null;
    }
    const next = new Set(hiddenLeagues);
    if (next.has(name)) next.delete(name);
    else {
      next.add(name);
      setSelectedLeagues((prev) => {
        const sel = new Set(prev);
        sel.delete(name);
        return sel;
      });
    }
    persistHidden(next);
  };

  const [onlyNew, setOnlyNew] = useState(false);
  const [leagueDialogOpen, setLeagueDialogOpen] = useState(false);
  const [expanded, setExpanded] = useState(false);
  // Sortering av ligachips: "popular" = flest matcher först, "tier" = toppnivå neråt.
  const leagueSortKey = `roster-league-sort-${sport}`;
  const [leagueSort, setLeagueSort] = useState<"popular" | "tier">(() => {
    try {
      const v = localStorage.getItem(leagueSortKey);
      return v === "tier" ? "tier" : "popular";
    } catch {
      return "popular";
    }
  });
  const setLeagueSortMode = (mode: "popular" | "tier") => {
    setLeagueSort(mode);
    try { localStorage.setItem(leagueSortKey, mode); } catch { /* ignore */ }
  };
  const markKey = `roster-marked-${sport}`;
  const colorKey = `roster-colors-${sport}`;
  const [marked, setMarked] = useState<Set<string>>(new Set());
  const [colorMarks, setColorMarks] = useState<Record<string, ColorMarkId>>({});
  const [markFilter, setMarkFilter] = useState<"all" | "any" | "none" | "amber" | ColorMarkId>("all");
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const { riskStyle } = useRiskNames();


  useEffect(() => {
    try {
      const raw = localStorage.getItem(markKey);
      if (raw) setMarked(new Set(JSON.parse(raw) as string[]));
      const rawColors = localStorage.getItem(colorKey);
      if (rawColors) setColorMarks(JSON.parse(rawColors) as Record<string, ColorMarkId>);
    } catch { /* ignore */ }
  }, [markKey, colorKey]);

  // Tillbaka-knappen i webbläsaren ska landa på exakt samma plats i listan.
  useEffect(() => {
    const onPop = () => {
      if (window.location.hash.startsWith("#watch-")) return;
      requestAnimationFrame(() => restoreRosterScroll(sport));
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [sport]);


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
      const current = prev[id];
      const index = COLOR_MARKS.findIndex((c) => c.id === current);
      const next = { ...prev };
      if (index === COLOR_MARKS.length - 1) delete next[id];
      else next[id] = COLOR_MARKS[index + 1].id;
      try { localStorage.setItem(colorKey, JSON.stringify(next)); } catch { /* ignore */ }
      return next;
    });
  };

  // Blå markering på en avslutad match utan bett tas bort automatiskt.
  useAutoClearFinishedBlueMarks(data ?? EMPTY_BLUE_ROWS, colorMarks, setColorMarks, colorKey);

  /** Rensar en hel markeringsgrupp (gul eller en färg). */
  const clearMarkGroup = (group: "amber" | ColorMarkId) => {
    if (group === "amber") {
      setMarked(() => {
        try { localStorage.setItem(markKey, JSON.stringify([])); } catch { /* ignore */ }
        return new Set<string>();
      });
      toast.success("Gula markeringar rensade");
    } else {
      setColorMarks((prev) => {
        const next: Record<string, ColorMarkId> = {};
        for (const [id, value] of Object.entries(prev)) if (value !== group) next[id] = value;
        try { localStorage.setItem(colorKey, JSON.stringify(next)); } catch { /* ignore */ }
        return next;
      });
      toast.success("Markeringar rensade");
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

  const leagues = useMemo(() => {
    const counts = new Map<string, number>();
    for (const r of rows) {
      const key = r.league || "Övrigt";
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    const entries = [...counts.entries()];
    if (leagueSort === "tier") {
      return entries.sort(compareLeagueTier);
    }
    return entries.sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  }, [rows, leagueSort]);

  // Ligachipsen filtreras live medan man skriver: bara ligor vars namn (eller
  // vars lag/spelare) matchar söktexten visas.
  const visibleLeagues = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return leagues;
    const nameMatch = leagues.filter(([name]) => name.toLowerCase().includes(q));
    if (nameMatch.length) return nameMatch;
    const viaRows = new Set(
      rows
        .filter((r) =>
          [r.name, r.subtitle].filter(Boolean).join(" ").toLowerCase().includes(q),
        )
        .map((r) => r.league || "Övrigt"),
    );
    return leagues.filter(([name]) => viaRows.has(name));
  }, [leagues, rows, query]);


  const newCount = rows.filter((r) => r.is_new).length;

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    // Exakt samma tidsregler som i "Mina bevakningar" och "Allt i en lista".
    const timeWindow = parseTimeWindow(withinDays, withinHours);
    const now = Date.now();
    return rows.filter((r) => {
      // Matcher som redan har startat ska aldrig ligga kvar i listan.
      // Bevakade lag/spelare/ligor visas bara i "Mina bevakningar".
      if (isWatchedRow(r, watchedIds, watchedNames)) return false;
      // Kort utan kommande match döljs på sportsidorna – samma regel som i
      // "Allt i en lista". Markeringsfilter visar dock alla markerade kort,
      // även de som just nu saknar match.
      if (markFilter === "all" && !r.next_event_at) return false;
      if (r.next_event_at) {
        const started = Date.parse(r.next_event_at);
        if (Number.isFinite(started) && started <= now - 2 * 60_000) return false;
      }
      const league = r.league || "Övrigt";
      if (hiddenLeagues.has(league)) return false;
      if (groupLeagues && !groupLeagues.has(league)) return false;
      if (selectedLeagues.size && !selectedLeagues.has(league)) return false;
      if (onlyNew && !r.is_new) return false;
      if (markFilter === "none" && (marked.has(r.external_id) || colorMarks[r.external_id])) return false;
      if (markFilter === "any" && !marked.has(r.external_id) && !colorMarks[r.external_id]) return false;
      if (markFilter === "amber" && !marked.has(r.external_id)) return false;
      if (markFilter !== "all" && markFilter !== "any" && markFilter !== "none" && markFilter !== "amber" && colorMarks[r.external_id] !== markFilter) return false;
      if (!isWithinTimeWindow(r.next_event_at, timeWindow, now)) return false;
      if (q) {
        const haystack = [r.name, league, r.subtitle]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    }).sort((a, b) => {
      if (a.next_event_at && b.next_event_at) return a.next_event_at.localeCompare(b.next_event_at);
      if (a.next_event_at) return -1;
      if (b.next_event_at) return 1;
      return a.name.localeCompare(b.name);
    });
  }, [rows, query, selectedLeagues, groupLeagues, hiddenLeagues, onlyNew, markFilter, marked, colorMarks, withinDays, withinHours]);

  const shown = expanded ? filtered : filtered.slice(0, 24);

  // Kolla vilka av de synliga matcherna som faktiskt finns hos Hajper,
  // så att spel-knappen bara visas när matchen går att spela på.
  const availabilityFn = useServerFn(checkBookmakerAvailability);
  const candidates = useMemo(
    () => shown.filter((r) => r.next_event_at),
    [shown],
  );
  const availabilityKey = candidates
    .map((r) => `${r.external_id}:${r.next_event_at ?? ""}:${r.next_event_name ?? ""}`)
    .join(",");
  const { data: availability } = useQuery({
    queryKey: ["bookmaker-availability-v6", sport, availabilityKey],
    enabled: candidates.length > 0,
    staleTime: 10 * 60_000,
    refetchOnWindowFocus: false,
    queryFn: async () => {
      const chunks: RosterRow[][] = [];
      for (let index = 0; index < candidates.length; index += 40) {
        chunks.push(candidates.slice(index, index + 40));
      }
      const results = await Promise.all(
        chunks.map((chunk) => availabilityFn({
          data: {
            sport,
            items: chunk.map((r) => {
            const parts = (r.next_event_name ?? "").split(/\s+vs\.?\s+/i);
            return {
              external_id: r.external_id,
              name: r.name,
              home: parts.length === 2 ? parts[0].trim() : null,
              away: parts.length === 2 ? parts[1].trim() : null,
              timestamp: r.next_event_at,
              league: r.league,
            };
            }),
          },
        }) as Promise<Record<string, BookmakerAvailability>>),
      );
      return Object.assign({}, ...results) as Record<string, BookmakerAvailability>;
    },
  });



  const addMut = useMutation({
    mutationFn: (r: RosterRow) =>
      addFn({
        data: {
          entity_type: sideEntityType(sport),
          external_id: r.external_id,
          name: r.name,
          sport: sport === "mma" ? "MMA" : sport === "tennis" ? "Tennis" : sport === "nba" ? "Basket" : sport === "boxing" ? "Boxning" : "Fotboll",
          league: r.league ?? undefined,
        },
      }),
    onSuccess: (_d, r) => {
      toast.success(`${r.name} bevakas nu`);
      qc.invalidateQueries({ queryKey: ["watches"] });
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Kunde inte lägga till"),
  });

  const addSideMut = useMutation({
    mutationFn: ({ r, sideName }: { r: RosterRow; sideName: string }) =>
      addFn({
        data: {
          entity_type: sideEntityType(sport),
          external_id: sideExternalId(r, sport, sideName),
          name: sideName,
          sport: sport === "mma" ? "MMA" : sport === "tennis" ? "Tennis" : sport === "nba" ? "Basket" : sport === "boxing" ? "Boxning" : "Fotboll",
          league: r.league ?? undefined,
        },
      }),
    onSuccess: (_d, { sideName }) => {
      toast.success(`${sideName} bevakas nu`);
      qc.invalidateQueries({ queryKey: ["watches"] });
    },
    onError: (e) =>
      toast.error(
        e instanceof Error && e.message.toLowerCase().includes("duplicate")
          ? "Redan i din lista"
          : e instanceof Error
            ? e.message
            : "Kunde inte lägga till",
      ),
  });

  // Hela ligan kan bevakas med ett klick direkt från ligachipsen.
  const addLeagueMut = useMutation({
    mutationFn: (league: string) =>
      addFn({
        data: {
          entity_type: "league" as const,
          external_id: leagueExternalId(sport, league),
          name: league,
          sport: sport === "mma" ? "MMA" : sport === "tennis" ? "Tennis" : sport === "nba" ? "Basket" : sport === "boxing" ? "Boxning" : "Fotboll",
          league,
        },
      }),
    onSuccess: (_d, league) => {
      toast.success(`Hela ${league} bevakas nu`);
      qc.invalidateQueries({ queryKey: ["watches"] });
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Kunde inte bevaka ligan"),
  });

  return (
    <section className="mb-8 min-w-0 rounded-2xl border border-border bg-surface/60 p-4">
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <h2 className="font-display text-lg font-semibold">{title}</h2>
        <span className="rounded-full border border-border px-2 py-0.5 text-xs text-muted-foreground">
          {rows.length}
        </span>
        {newCount > 0 && (
          <span className="flex items-center gap-1 rounded-full border border-primary/40 bg-primary/10 px-2 py-0.5 text-xs text-primary">
            <Sparkles className="h-3 w-3" /> {newCount} nya
          </span>
        )}
        <Button
          size="sm"
          className="ml-auto"
          disabled={syncPending}
          onClick={() => startSync()}
        >
          <RefreshCw className={`mr-2 h-4 w-4 ${syncPending ? "animate-spin" : ""}`} />
          {syncPending ? "Synkar ligor..." : "Synka ligor"}
        </Button>
      </div>

      {(syncPending || syncInfo) && (
        <div className="mb-4 rounded-xl border border-border bg-surface/60 p-3 text-xs">
          <div className="mb-1 flex flex-wrap items-center gap-2">
            <span className="font-semibold uppercase tracking-wider text-muted-foreground">
              Synkstatus
            </span>
            {syncPending ? (
              <span className="text-primary">Hämtar från Hajper...</span>
            ) : (
              syncInfo && (
                <span className="text-muted-foreground">
                  {new Date(syncInfo.syncedAt).toLocaleString("sv-SE", {
                    dateStyle: "short",
                    timeStyle: "short",
                  })}
                </span>
              )
            )}
          </div>
          {syncInfo && !syncPending && (
            <>
              <div className="flex flex-wrap gap-x-4 gap-y-1 text-muted-foreground">
                <span>
                  Hajper: <strong className="text-foreground">{syncInfo.hajperEvents}</strong> matcher
                  i <strong className="text-foreground">{syncInfo.hajperLeagues}</strong> ligor
                </span>
                <span>
                  Katalog: <strong className="text-foreground">{syncInfo.total}</strong> rader
                  i <strong className="text-foreground">{syncInfo.leagues}</strong> ligor
                </span>
                <span>
                  Nya: <strong className="text-foreground">{syncInfo.added}</strong>
                </span>
              </div>
              {syncInfo.errors.length > 0 && (
                <ul className="mt-2 space-y-1 text-rose-400">
                  {syncInfo.errors.map((err) => (
                    <li key={err}>• {err}</li>
                  ))}
                </ul>
              )}
            </>
          )}
        </div>
      )}



      <div className="relative mb-3">
        <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={sport === "football" || sport === "nba" ? "Sök lag eller liga..." : "Sök spelare eller liga..."}
          className="pl-9"
        />
      </div>

      <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
        Markeringar
      </p>
      <div className="mb-4 flex flex-wrap gap-2">
        <Chip active={markFilter === "any"} onClick={() => setMarkFilter(markFilter === "any" ? "all" : "any")}>
          Alla markeringar
        </Chip>
        <Chip active={markFilter === "none"} onClick={() => setMarkFilter(markFilter === "none" ? "all" : "none")}>
          Dölj alla markeringar
        </Chip>
        <Chip active={markFilter === "amber"} onClick={() => setMarkFilter(markFilter === "amber" ? "all" : "amber")}>
          <span className="mr-1 inline-block h-2 w-2 rounded-full bg-amber-400 align-middle" />
          Gul ({marked.size})
          {marked.size > 0 && <ClearMarkX label="gula markeringar" onClear={() => clearMarkGroup("amber")} />}
        </Chip>
        {COLOR_MARKS.map((c) => {
          const count = Object.values(colorMarks).filter((v) => v === c.id).length;
          return (
            <Chip key={c.id} active={markFilter === c.id} onClick={() => setMarkFilter(markFilter === c.id ? "all" : c.id)}>
              <span className={`mr-1 inline-block h-2 w-2 rounded-full align-middle ${c.dot}`} />
              {c.label} ({count})
              {count > 0 && <ClearMarkX label={`${c.label.toLowerCase()} markeringar`} onClear={() => clearMarkGroup(c.id)} />}
            </Chip>
          );
        })}
      </div>

      <LeagueGroupBar scope={sport} leagues={leagues} onChange={setGroupLeagues} />

      <div className="mb-3 flex items-center gap-2">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
          Sortera ligor:
        </span>
        <Chip active={leagueSort === "popular"} onClick={() => setLeagueSortMode("popular")}>
          Popularitet
        </Chip>
        <Chip active={leagueSort === "tier"} onClick={() => setLeagueSortMode("tier")}>
          Nivå (topp → lägre)
        </Chip>
      </div>

      <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
        {filterLabel}
      </p>
      <div className="mb-4 flex flex-wrap gap-2">
        <Chip
          active={selectedLeagues.size === 0 && !onlyNew}
          onClick={() => { setSelectedLeagues(new Set()); setOnlyNew(false); }}
        >
          Alla ({rows.length})
        </Chip>
        <Chip active={leagueDialogOpen} onClick={() => setLeagueDialogOpen(true)}>
          Ligor ({leagues.length})
        </Chip>
        {visibleLeagues.filter(([name]) => selectedLeagues.has(name)).map(([name, count]) => {
          const hidden = hiddenLeagues.has(name);
          const leagueId = leagueExternalId(sport, name);
          const leagueWatched = watchedIds.has(leagueId);
          return (
            <span key={name} className="inline-flex items-center gap-1">
              <Chip
                active={selectedLeagues.has(name)}
                dimmed={hidden}
                title={hidden ? "Dold – klicka en gång för att visa igen" : "Dubbelklicka för att dölja ligan"}
                onClick={() => onLeagueClick(name)}
                onDoubleClick={() => onLeagueDoubleClick(name)}
              >
                {hidden ? (
                  <EyeOff className="mr-1 inline h-3 w-3 align-middle" />
                ) : (
                  selectedLeagues.has(name) && <Check className="mr-1 inline h-3 w-3 align-middle" />
                )}
                {name} ({count})
              </Chip>
              {leagueWatched ? (
                <a
                  href={`#${watchAnchorId(leagueId)}`}
                  onClick={() => saveRosterScroll(sport)}
                  title={`${name} bevakas – gå till kortet`}
                  aria-label={`${name} bevakas`}
                  className="flex h-6 w-6 items-center justify-center rounded-full border border-emerald-400/50 bg-emerald-400/10 text-emerald-400"
                >
                  <Check className="h-3 w-3" />
                </a>
              ) : (
                <button
                  type="button"
                  title={`Bevaka hela ${name}`}
                  aria-label={`Bevaka hela ${name}`}
                  disabled={addLeagueMut.isPending}
                  onClick={() => addLeagueMut.mutate(name)}
                  className="flex h-6 w-6 items-center justify-center rounded-full border border-border text-muted-foreground transition hover:border-primary hover:text-primary disabled:opacity-50"
                >
                  <Plus className="h-3 w-3" />
                </button>
              )}
            </span>
          );
        })}


        {newCount > 0 && (
          <Chip active={onlyNew} onClick={() => setOnlyNew((v) => !v)}>
            Nya ({newCount})
          </Chip>
        )}
        {hiddenLeagues.size > 0 && (
          <Chip active={false} onClick={() => persistHidden(new Set())}>
            Visa alla dolda ({hiddenLeagues.size})
          </Chip>
        )}

      </div>

      <LeagueToggleDialog
        open={leagueDialogOpen}
        onOpenChange={setLeagueDialogOpen}
        leagues={leagues}
        disabled={hiddenLeagues}
        onChange={persistHidden}
        watched={new Set(leagues.map(([name]) => name).filter((name) => watchedIds.has(leagueExternalId(sport, name))))}
        onWatch={(league) => addLeagueMut.mutate(league)}
        watchPending={addLeagueMut.isPending}
      />


      {isLoading ? (
        <div className="grid gap-2 sm:grid-cols-2">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-12 animate-pulse rounded-xl bg-surface" />
          ))}
        </div>
      ) : isError ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-destructive/40 bg-destructive/10 p-3">
          <p className="text-sm text-destructive-foreground">
            {error instanceof Error ? error.message : "Kunde inte hämta listan."}
          </p>
          <Button size="sm" variant="outline" disabled={isFetching} onClick={() => void refetch()}>
            <RefreshCw className={`mr-2 h-4 w-4 ${isFetching ? "animate-spin" : ""}`} />
            Försök igen
          </Button>
        </div>
      ) : filtered.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          {sport === "football" || sport === "nba" ? "Inga lag matchar filtret just nu." : "Inga spelare matchar filtret just nu."}
        </p>
      ) : (
        <>
          <div id={MATCH_LIST_ANCHOR_ID} className="grid gap-2 sm:grid-cols-2">
            {shown.map((r) => {
              const watched = watchedIds.has(r.external_id);
              const isMarked = marked.has(r.external_id);
              const color = COLOR_MARKS.find((c) => c.id === colorMarks[r.external_id]);
              const leagueMembersGreen = isLeagueMemberHighlighted(r.league, sport, leagueHighlights, {
                home: r.name,
                event_name: r.next_event_name,
              });
              return (
                <div
                  key={r.external_id}
                  {...matchJumpAttrs(
                    eventSideNames(r.next_event_name)[0],
                    eventSideNames(r.next_event_name)[1],
                    r.next_event_at,
                    colorMarks[r.external_id] === "blue",
                  )}
                  className={`flex min-w-0 flex-col gap-2 rounded-xl border px-3 py-2.5 shadow-card transition hover:shadow-glow ${
                    color
                      ? color.card
                      : isMarked
                        ? "border-amber-400/70 bg-amber-400/10 ring-1 ring-amber-400/40"
                        : "border-border/70 bg-background/40"
                  }`}
                >
                  {/* Rad 1: namn + snabbmarkeringar */}
                  <div className="flex min-w-0 items-start gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-base font-semibold">
                        <span
                          className={`min-w-0 break-words leading-tight ${leagueMembersGreen ? LEAGUE_MEMBER_NAME_CLASS : watchedNameClass(r.name, watchedNames)}`}
                          style={riskStyle(r.name)}
                          title={watchedNameClass(r.name, watchedNames) ? "Du bevakar redan detta lag/spelare" : undefined}
                        >
                          {r.name}
                        </span>
                        <button
                          type="button"
                          onClick={() => copyName(r.external_id, r.name)}
                          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-muted-foreground transition hover:bg-primary/10 hover:text-primary"
                          title="Kopiera namn"
                          aria-label={`Kopiera ${r.name}`}
                        >
                          {copiedId === r.external_id ? (
                            <CopyCheck className="h-4 w-4 text-emerald-400" />
                          ) : (
                            <Copy className="h-4 w-4" />
                          )}
                        </button>
                        {r.is_new && (
                          <span className="shrink-0 rounded-full bg-primary/15 px-2 py-0.5 text-[11px] font-semibold uppercase text-primary">
                            Ny
                          </span>
                        )}
                      </div>
                      <p className="break-words text-sm text-muted-foreground">
                        {[r.league, r.subtitle]
                          .filter((v) => Boolean(v) && v !== r.next_event_name)
                          .join(" · ")}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-0.5">
                      <Button
                        size="icon"
                        variant="ghost"
                        className={`h-7 w-7 ${isMarked ? "text-amber-400" : "text-muted-foreground hover:text-amber-400"}`}
                        title={isMarked ? "Ta bort markering" : "Markera kortet"}
                        aria-pressed={isMarked}
                        aria-label={`Markera ${r.name}`}
                        onClick={() => toggleMark(r.external_id)}
                      >
                        <Bookmark className={`h-4 w-4 ${isMarked ? "fill-current" : ""}`} />
                      </Button>
                      <Button
                        size="icon"
                        variant="ghost"
                        className={`h-7 w-7 ${color ? color.text : "text-muted-foreground hover:text-sky-400"}`}
                        title={color ? `Färgmarkering: ${color.label} (klicka för nästa)` : "Färgmarkera kortet"}
                        aria-label={`Färgmarkera ${r.name}`}
                        onClick={() => cycleColor(r.external_id)}
                      >
                        {color ? (
                          <span className={`h-3.5 w-3.5 rounded-full ${color.dot}`} />
                        ) : (
                          <Palette className="h-4 w-4" />
                        )}
                      </Button>
                    </div>
                  </div>

                  {/* Rad 2: kommande match */}
                  {r.next_event_at ? (
                    <div className="min-w-0 rounded-lg border border-border/50 bg-surface/40 px-2 py-2">
                      <p className="flex min-w-0 items-center gap-1 text-sm font-medium text-primary">
                        <CalendarClock className="h-3.5 w-3.5 shrink-0" />
                        <span className="break-words">{formatMatchDate(r.next_event_at)}</span>
                      </p>
                      {eventSideNames(r.next_event_name).length === 2 ? (
                        <div className="mt-1.5 space-y-1.5">
                          {eventSideNames(r.next_event_name).map((side, sideIndex) => {
                            const sideId = sideExternalId(r, sport, side);
                            const sideWatched = watchedIds.has(sideId);
                            return (
                              <div
                                key={`${side}:${sideIndex}`}
                                className="min-w-0 rounded-md border border-border/60 bg-background/35 px-2 py-1.5"
                              >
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
                                  <LongPressInstagramButton
                                    subject={side}
                                    size="md"
                                    title="Öppna Instagram"
                                    ariaLabel={`Öppna ${side} på Instagram`}
                                    onClick={() => openInstagramFor(side, r.league)}
                                  />
                                  <BetSlotButton
                                    eventKey={`${r.external_id}:${r.next_event_at ?? ""}`}
                                    slot={(sideIndex + 1) as 1 | 2}
                                    sideName={side}
                                    sides={eventSideNames(r.next_event_name)}
                                    startedAt={r.next_event_at ?? null}
                                    teamId={r.external_id}
                                    rosterName={r.name}
                                    league={r.league ?? null}
                                    sport={sport}
                                  />
                                  {sideWatched ? (
                                    <a
                                      href={`#${watchAnchorId(sideId)}`}
                                      onClick={() => saveRosterScroll(sport)}
                                      title="Gå till bevakningen"
                                      aria-label={`Gå till ${side} i bevakningen`}
                                      className="flex h-9 shrink-0 items-center gap-1 rounded-lg border border-emerald-400/40 bg-emerald-400/10 px-2 text-sm font-medium text-emerald-400 transition hover:bg-emerald-400/20"
                                    >
                                      <Check className="h-4 w-4" /> Bevakas
                                    </a>
                                  ) : (
                                    <Button
                                      size="sm"
                                      variant="outline"
                                      disabled={addSideMut.isPending}
                                      onClick={() => addSideMut.mutate({ r, sideName: side })}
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
                      ) : r.next_event_name ? (
                        <p className="mt-1 break-words text-sm text-foreground">
                          <CopyableName name={r.next_event_name} className="text-sm text-foreground" />
                        </p>
                      ) : null}

                      <BookmakerTag value={availability?.[r.external_id]} />
                    </div>
                  ) : (
                    <p className="text-sm text-muted-foreground/70">Ingen kommande match</p>
                  )}

                  {/* Rad 3: åtgärder */}
                  <div className="flex flex-wrap items-center justify-end gap-1.5">
                    {r.next_event_at && availability?.[r.external_id] !== "none" && (
                      <Button
                        size="icon"
                        variant="ghost"
                        className="h-8 w-8 shrink-0 text-muted-foreground hover:text-amber-400"
                        title="Spela på matchen hos Hajper"
                        aria-label={`Öppna ${r.name} hos Hajper`}
                        onPointerEnter={() => prefetchMatchLink(rosterLinkRequest(r, sport, hajperFn, stakeFn))}
                        onTouchStart={() => prefetchMatchLink(rosterLinkRequest(r, sport, hajperFn, stakeFn))}
                        onClick={() => openHajperForRoster(r, sport, hajperFn, stakeFn)}
                      >
                        <Ticket className="h-4 w-4" />
                      </Button>
                    )}
                  </div>
                </div>

              );
            })}
          </div>
          {filtered.length > shown.length && (
            <button
              className="mt-3 text-sm text-primary underline-offset-2 hover:underline"
              onClick={() => setExpanded(true)}
            >
              Visa alla {filtered.length}
            </button>
          )}
          {expanded && filtered.length > 24 && (
            <button
              className="mt-3 text-sm text-muted-foreground underline-offset-2 hover:underline"
              onClick={() => setExpanded(false)}
            >
              Visa färre
            </button>
          )}
        </>
      )}
    </section>
  );
}

const HAJPER_SPORTSBOOK = "https://www.hajper.com/sv/sportsbook";

export function rosterLinkRequest(
  r: RosterRow,
  sport: "mma" | "tennis" | "football" | "nba" | "boxing",
  resolve: UrlResolver,
  resolveStake?: UrlResolver,
): MatchLinkRequest {
  const parts = (r.next_event_name ?? "").split(/\s+(?:vs\.?|-|–|—|v)\s+/i);
  const home = parts.length === 2 ? parts[0].trim() : null;
  const away = parts.length === 2 ? parts[1].trim() : null;
  let stakeEventUrl: string | null = null;
  if (r.external_id.startsWith("stake-url:")) {
    try {
      const encoded = r.external_id
        .slice("stake-url:".length)
        .replace(/-/g, "+")
        .replace(/_/g, "/");
      stakeEventUrl = atob(encoded.padEnd(Math.ceil(encoded.length / 4) * 4, "="));
    } catch {
      stakeEventUrl = null;
    }
  }
  return {
    key: `roster:${sport}:${r.external_id}:${r.next_event_at ?? ""}`,
    fallbackUrl: HAJPER_SPORTSBOOK,
    stakeFallbackUrl: stakeEventUrl ?? undefined,
    preferStake: false,
    hajper: {
      fn: resolve,
      payload: {
        eventId: null,
        entityType: (sport === "football" || sport === "nba" ? "team" : "player") as "team" | "player",
        name: r.name,
        home,
        away,
        timestamp: r.next_event_at ?? null,
        league: r.league ?? null,
        country: null,
        sport: sport === "mma" ? "MMA" : sport === "tennis" ? "Tennis" : sport === "nba" ? "Basket" : sport === "boxing" ? "Boxning" : "Fotboll",
      },
    },
    stake: resolveStake
      ? {
          fn: resolveStake,
          payload: {
            name: r.name,
            sport,
            home,
            away,
            timestamp: r.next_event_at ?? null,
            league: r.league ?? null,
            eventUrl: stakeEventUrl,
          },
        }
      : null,
  };
}

export async function openHajperForRoster(
  r: RosterRow,
  sport: "mma" | "tennis" | "football" | "nba" | "boxing",
  resolve: UrlResolver,
  resolveStake?: UrlResolver,
) {
  const req = rosterLinkRequest(r, sport, resolve, resolveStake);
  const tab = openPendingTab();
  // Hajper är alltid förstahandsval: gör alltid ett färskt Hajper-uppslag
  // innan en känd Stake-länk används som reserv.

  const result = await resolveMatchLink(req).catch(() => null);
  if (!result) {
    toast.error("Kunde inte hitta matchen just nu.");
    tab.navigate(HAJPER_SPORTSBOOK);
    return;
  }
  if (!result.matched) {
    toast.info("Matchen kunde inte hittas hos Hajper eller Stake – öppnar Hajpers sportsbook.");
  }
  tab.navigate(result.url);
}


function BookmakerTag({ value }: { value?: BookmakerAvailability }) {
  if (!value || value === "unknown") return null;
  const map: Record<BookmakerAvailability, { label: string; className: string }> = {
    hajper: { label: "Hajper", className: "border-emerald-500/40 bg-emerald-500/10 text-emerald-400" },
    stake: { label: "Stake", className: "border-sky-500/40 bg-sky-500/10 text-sky-400" },
    none: { label: "Ej hos Hajper/Stake", className: "border-border bg-muted/40 text-muted-foreground" },
    unknown: { label: "Kontrollerar länk…", className: "border-border bg-muted/40 text-muted-foreground" },
  };
  const item = map[value];
  if (!item) return null;
  return (
    <span
      className={`mt-1 inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider ${item.className}`}
    >
      <Ticket className="h-3 w-3" /> {item.label}
    </span>
  );
}

function formatMatchDate(iso: string) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return new Intl.DateTimeFormat("sv-SE", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).format(d);
}

function Chip({
  active,
  onClick,
  onDoubleClick,
  dimmed,
  title,
  children,
}: {
  active: boolean;
  onClick: () => void;
  onDoubleClick?: () => void;
  dimmed?: boolean;
  title?: string;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      onDoubleClick={onDoubleClick}
      title={title}
      className={`rounded-full border px-3 py-1 text-xs transition ${
        dimmed
          ? "border-dashed border-border/60 text-muted-foreground/50 line-through hover:text-muted-foreground"
          : active
            ? "border-primary bg-primary/15 text-primary"
            : "border-border text-muted-foreground hover:text-foreground"
      }`}
    >
      {children}
    </button>
  );

}
