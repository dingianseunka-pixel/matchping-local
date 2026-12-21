import { GuessBetButton } from "@/components/guess-bet-button";
import { WebPushControls } from "@/components/web-push-controls";
import { Link, useNavigate } from "@tanstack/react-router";
import { lockSchedule, readLockedSchedule, LOCKED_SCHEDULE_EVENT } from "@/lib/locked-schedule";
import { eventMatchesWatchContext } from "@/lib/watch-event-context";
import {
  CARD_COLOR_EVENT,
  CARD_COLOR_TTL_MS,
  MATCH_COLOR_EVENT,
  MATCH_COLOR_TTL_MS,
  matchColorKey,
  findStoredMatchColorKey,
  readMatchColorMarkedWatchIds,
  rememberUpcomingColorEvent,
  type ColorEvent,
} from "@/lib/card-colors";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { addWatch, listMyWatches, removeWatch, updateWatchNotify, updateAllWatchNotify, setWatchDone, clearAllWatchDone } from "@/lib/watchlist.functions";
import { setWatchCalendarSync, setWatchCalendarAlarm } from "@/lib/calendar-feed.functions";

import {
  getRecentForTeam,
  getRecentForLeague,
  type UpcomingEvent,
} from "@/lib/sportsdb.functions";
import { getRecentForFighterMma, getUpcomingForFighterMma } from "@/lib/apisports.functions";
import { reconcileManualWatches } from "@/lib/reconcile.functions";
import { getMyProfile } from "@/lib/watchlist.functions";
import {
  useMatchAlarm,
  alarmEnabled,
  setAlarmEnabled,
  playAlarmSound,
  type AlarmItem,
} from "@/lib/use-match-alarm";
import { supabase } from "@/integrations/supabase/client";
import { useEffect, useRef, useSyncExternalStore } from "react";
import {
  clearSharedBet,
  hasSharedBetStateAny,
  matchBetKey,
  matchBetKeys,
  matchBetSlotKeys,
  normalizeBetName,
  readSharedBetAny,
  writeSharedBetAll,
  clearSharedBetAll,
  readSharedBet,
  resolveSharedSide,
  subscribeSharedBets,
  writeSharedBet,
} from "@/lib/bet-sync";
import {
  isTimeWindowActive,
  isWithinTimeWindow,
  parseTimeWindow,
  toTimestamp,
} from "@/lib/time-window";
import {
  LEAGUE_PREFIX,
  MANUAL_EVENT_PREFIX,
  MANUAL_MMA_PREFIX,
  MMA_PREFIX,
  makeManualEventId,
} from "@/lib/sports-providers";
import { listBetsForWatch, listAllMyBets, upsertBet, deleteBet } from "@/lib/bets.functions";
import { purgeBetLocal } from "@/lib/purge-bet";
import { decryptBetRows, encryptSecret } from "@/lib/bet-crypto";
import {
  dedupeEvents,
  eventIdentity,
  eventParticipantsIdentity,
  hasFinalScore,
  mergeEvents,
} from "@/lib/event-dedupe";
import {
  loadNameOverrides,
  persistNameOverrides,
  withDisplayNames,
  type NameOverrides,
} from "@/lib/watch-display-name";
import {
  cardStatsByWatch,
  maxWins,
  winTitleStyle,
  lossTitleStyle,

  glowingWatchIds,
  type WinStats,
  type BetLike,
} from "@/lib/win-rank";
import {
  getReliableSchedule,
  getRememberedSchedules,
  getQuickSchedules,
} from "@/lib/reliable-schedule.functions";

import { markQuickSweepDone, waitForQuickSweep } from "@/lib/quick-sweep";
import { getMatchResults } from "@/lib/match-results.functions";

import { openInstagramFor } from "@/lib/instagram-open";
import { getHajperEventUrl, getHajperSchedule } from "@/lib/hajper.functions";
import { getSwedishBooksSchedule } from "@/lib/swedish-books.functions";
import { getStakeEventUrl, getStakeSchedule } from "@/lib/stake.functions";
import {
  getSourcePageData,
  setWatchSourceUrl,
  type SourceStandingRow,
} from "@/lib/source-page.functions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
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
import {
  Trash2,
  Palette,
  Bell,
  BellOff,
  Calendar,
  Plus,
  Trophy,
  TrendingUp,
  TrendingDown,
  Minus,
  Clock,
  Instagram,
  Check,
  CheckCircle2,
  RotateCcw,
  CalendarDays,
  CalendarClock,
  Eye,
  EyeOff,
  Ticket,
  Search as SearchIcon,
  Link2,
  ExternalLink,
  X,
  Copy,
  CheckCheck,
  CopyCheck,
  ArrowUpDown,
  History,
  Pencil,
  Settings2,
  CalendarPlus,
  RefreshCw,
} from "lucide-react";
import { buildIcs, downloadIcs } from "@/lib/calendar-ics";

import { useCallback, useMemo, useState } from "react";
import { toast } from "sonner";
import { CopyableName } from "@/components/copyable-name";
import { BlockedName, MarkableName, MarkedText, NameBlockButton, NameColorButton } from "@/components/name-color-button";
import { useRiskNames } from "@/hooks/use-risk-names";

import { LongPressInstagramButton } from "@/components/long-press-instagram";
import {
  LEAGUE_MEMBER_NAME_CLASS,
  isLeagueMemberHighlighted,
  useCardSettings,
  useLeagueMemberHighlights,
  type LeagueHighlight,
} from "@/lib/card-settings";
import { useBonusPoints } from "@/lib/bonus-points";
import { clearAllSkips, useSkipMap, useSkipUntil } from "@/lib/skip-until";


import { RosterPanel } from "@/components/roster-panel";
import { buildWatchedNameSet, normalizeWatchName, watchedNameClass } from "@/lib/watched-filter";
import {
  watchAnchorId,
  requestWatchJump,
  WATCH_JUMP_EVENT,
  type WatchJumpDetail,
} from "@/lib/watch-anchor";
import { jumpToBlueMatchCard, jumpToMatchList } from "@/lib/match-jump";
import { FinishedBetsPanel } from "@/components/finished-bets-panel";
import { countVisibleFinishedBets, isLiveBet, readHiddenIds } from "@/lib/finished-bets";
import { openPendingTab } from "@/lib/open-tab";
import { checkBookmakerAvailability, type BookmakerAvailability } from "@/lib/bookmaker.functions";
import { resolveMatchLink, prefetchMatchLink, type MatchLinkRequest, type UrlResolver } from "@/lib/match-link";
import { leagueEventMatches, leagueIdentityMatches } from "@/lib/league-identity";
import { PdfImportButton } from "@/components/pdf-import-button";


type Watch = {
  id: string;
  entity_type: "team" | "player" | "league";
  external_id: string;
  name: string;
  sport: string | null;
  league: string | null;
  country: string | null;
  thumb_url: string | null;
  notify_hours_before: number;
  notify_time_local: string;
  notify_on_new_match?: boolean | null;
  is_done?: boolean | null;
  source_url?: string | null;
  roster_event_external_id?: string | null;
  roster_event_name?: string | null;
  roster_event_at?: string | null;
  roster_event_league?: string | null;
  created_at?: string | null;
  calendar_sync?: boolean | null;
  calendar_alarm_minutes?: number | null;

};

/** Tidigaste framtida låsta matchtid för ett kort (från webbläsaren). */
function lockedNextTime(watchId: string): number | null {
  const now = Date.now();
  let best: number | null = null;
  for (const e of readLockedSchedule(watchId)) {
    const t = e.timestamp ? Date.parse(e.timestamp) : NaN;
    if (Number.isFinite(t) && t > now && (best === null || t < best)) best = t;
  }
  return best;
}

function rosterSnapshotEvent(watch: Watch): UpcomingEvent | null {
  if (!watch.roster_event_name || !watch.roster_event_at) return null;
  const sides = watch.roster_event_name.split(/\s+vs\s+/i).map((side) => side.trim());
  if (sides.length !== 2 || !sides[0] || !sides[1]) return null;
  const timestamp = Date.parse(watch.roster_event_at);
  if (!Number.isFinite(timestamp)) return null;
  return {
    external_id: `roster:${watch.roster_event_external_id ?? watch.id}:${watch.roster_event_at}`,
    event_name: watch.roster_event_name,
    home: sides[0],
    away: sides[1],
    home_score: null,
    away_score: null,
    status: "Kommande",
    league: watch.roster_event_league ?? watch.league ?? undefined,
    venue: undefined,
    timestamp: watch.roster_event_at,
  };
}

function eventMatchesWatchLeague(event: UpcomingEvent, watch: Watch) {
  return eventMatchesWatchContext(event, watch);
}

async function openInstagram(watch: Pick<Watch, "name" | "entity_type" | "league">) {
  await openInstagramFor(watch.name, watch.league);
}

/** Plockar ut de två lagen/spelarna i en match för Instagram-knapparna. */
function eventSides(e: {
  home?: string | null;
  away?: string | null;
  event_name?: string | null;
}): string[] {
  const parts = [e.home, e.away]
    .map((v) => (typeof v === "string" ? v.trim() : ""))
    .filter(Boolean);
  if (parts.length === 2) return parts as string[];
  const split = (e.event_name ?? "").split(/\s+(?:vs\.?|v|—|-|–)\s+/i);
  if (split.length === 2) return split.map((s) => s.trim()).filter(Boolean);
  return parts as string[];
}

/** Behåller ordningen som visas i spelbolagets matchnamn. */
function eventDisplaySides(e: {
  home?: string | null;
  away?: string | null;
  event_name?: string | null;
}): string[] {
  const title = e.event_name?.trim() ?? "";
  const split = title.split(/\s+(?:@|vs\.?|v|—|-|–)\s+/i).map((side) => side.trim()).filter(Boolean);
  return split.length === 2 ? split : eventSides(e);
}

const HAJPER_SPORTSBOOK = "https://www.hajper.com/sv/sportsbook";

type HajperEvent = {
  external_id?: string | null;
  home?: string | null;
  away?: string | null;
  event_name?: string | null;
  timestamp?: string | null;
  league?: string | null;
} | null;

type HajperEventUrlResolver = (args: {
  data: {
    eventId: number | null;
    entityType: "team" | "player" | "league";
    name: string;
    home: string | null;
    away: string | null;
    timestamp: string | null;
    league: string | null;
    country: string | null;
    sport: string | null;
  };
}) => Promise<{ url: string; matched: boolean }>;

function stakeUrlFromExternalId(externalId?: string | null): string | null {
  if (!externalId?.startsWith("stake-url:")) return null;
  try {
    const encoded = externalId
      .slice("stake-url:".length)
      .replace(/-/g, "+")
      .replace(/_/g, "/");
    const url = atob(encoded.padEnd(Math.ceil(encoded.length / 4) * 4, "="));
    return /^https:\/\/(?:www\.)?stake\.com\/(?:[a-z]{2}\/)?sports\/[^/]+\/[^/]+\/[^/]+\/[^/?#]+/i.test(url)
      ? url
      : null;
  } catch {
    return null;
  }
}

function hajperLinkRequest(
  watch: Pick<Watch, "name" | "entity_type" | "league" | "country" | "sport">,
  event: HajperEvent,
  resolveEventUrl: HajperEventUrlResolver,
  resolveStake?: UrlResolver,
  preferStake?: boolean,
  preferredStakeUrl?: string | null,
): MatchLinkRequest {
  const payload = {
    eventId: event?.external_id?.startsWith("hajper:") ? Number(event.external_id.slice("hajper:".length)) : null,
    entityType: watch.entity_type,
    name: watch.name,
    home: event?.home ?? null,
    away: event?.away ?? null,
    timestamp: event?.timestamp ?? null,
    league: event?.league ?? watch.league ?? null,
    country: watch.country ?? null,
    sport: watch.sport ?? null,
  };
  const stakeSearchTerm = payload.home && payload.away
    ? `${payload.home} ${payload.away}`
    : watch.name;
  const stakeEventUrl = stakeUrlFromExternalId(event?.external_id) ?? preferredStakeUrl ?? null;

  return {
    key: `watch:${watch.name}:${event?.external_id ?? ""}:${payload.timestamp ?? ""}:${preferStake ? "stake" : "auto"}`,
    fallbackUrl: HAJPER_SPORTSBOOK,
    stakeFallbackUrl: `https://stake.com/sports/search?query=${encodeURIComponent(stakeSearchTerm)}`,
    preferStake: false,
    hajper: { fn: resolveEventUrl as unknown as UrlResolver, payload },
    stake: resolveStake
      ? {
          fn: resolveStake,
          payload: {
            name: watch.name,
            sport: stakeSportFor(watch),
            home: payload.home,
            away: payload.away,
            timestamp: payload.timestamp,
            league: payload.league,
            eventUrl: stakeEventUrl,
          },
        }
      : null,
  };
}

function stakeSportFor(
  watch: Pick<Watch, "sport" | "league">,
): "mma" | "tennis" | "football" | "nba" | "boxing" {
  const s = `${watch.sport ?? ""} ${watch.league ?? ""}`.toLowerCase();
  if (/boxning|boxing|boxe|wbc|wba|ibf|wbo/.test(s)) return "boxing";
  if (/mma|ufc|bellator|pfl|rizin|kampsport/.test(s)) return "mma";
  if (/tennis|atp|wta/.test(s)) return "tennis";
  if (/nba|wnba|basket|euroleague|eurocup/.test(s)) return "nba";
  return "football";
}


/**
 * Stake-läget: biljetten går direkt till matchen på stake.com. Hittas inte den
 * exakta matchsidan öppnas Stakes sökning på lagen i stället.
 */
async function openStake(
  watch: Pick<Watch, "name" | "entity_type" | "league" | "country" | "sport">,
  event: HajperEvent,
  resolveStake: UrlResolver,
) {
  const tab = openPendingTab();
  const term = event?.home && event?.away ? `${event.home} ${event.away}` : watch.name;
  const search = `https://stake.com/sports/search?query=${encodeURIComponent(term)}`;
  try {
    const result = await resolveStake({
      data: {
        name: watch.name,
        sport: stakeSportFor(watch),
        home: event?.home ?? null,
        away: event?.away ?? null,
        timestamp: event?.timestamp ?? null,
        league: event?.league ?? watch.league ?? null,
        eventUrl: stakeUrlFromExternalId(event?.external_id),
      } as never,
    });
    if (!result?.matched) toast.info("Matchen kunde inte hittas – öppnar Stakes sökning.");
    tab.navigate(result?.url || search);
  } catch {
    tab.navigate(search);
  }
}

async function openHajper(
  watch: Pick<Watch, "name" | "entity_type" | "league" | "country" | "sport">,
  event: HajperEvent,
  resolveEventUrl: HajperEventUrlResolver,
  resolveStake?: UrlResolver,
  preferStake?: boolean,
  preferredStakeUrl?: string | null,
) {
  const tab = openPendingTab();
  // Hajper är alltid förstahandsval. Kända Stake-länkar används först när
  // Hajper-uppslaget inte hittar matchen.

  const result = await resolveMatchLink(
    hajperLinkRequest(watch, event, resolveEventUrl, resolveStake, preferStake, preferredStakeUrl),
  ).catch(() => null);
  if (!result) {
    toast.error("Kunde inte hitta matchen hos någon bookmaker just nu.");
    tab.navigate(HAJPER_SPORTSBOOK);
    return;
  }
  if (!result.matched) {
    toast.info("Matchen kunde inte hittas – öppnar sportsbokens sökning.");
  }
  tab.navigate(result.url);
}




export type Bet = {
  id: string;
  watchlist_id: string;
  event_external_id: string;
  event_time: string | null;
  home: string | null;
  away: string | null;
  league: string | null;
  outcome: "win" | "loss" | "void" | "pending";
  stake: number | null;
  payout: number | null;
  note: string | null;
  pick_side: "home" | "away" | null;
  favorite_side: "home" | "away" | null;
  pick_side_2?: "home" | "away" | null;
  favorite_side_2?: "home" | "away" | null;
  /** Liga-bettet: gissningen som rankar själva ligan. */
  pick_side_3?: "home" | "away" | null;
  favorite_side_3?: "home" | "away" | null;
  enc?: string | null;
  sport?: string | null;
  bet_only?: boolean;
};

export type GuessMatch = {
  watchId: string;
  watchExternalId: string;
  watchName: string;
  watchThumb: string | null;
  event: UpcomingEvent;
  bet: Bet;
  result: "win" | "loss" | "void";
};

async function mapWithLimit<T, R>(items: T[], limit: number, mapper: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = [];
  let index = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (index < items.length) {
      const current = items[index];
      index += 1;
      results.push(await mapper(current));
    }
  });
  await Promise.all(workers);
  return results;
}

export type SportKey = "mma" | "tennis" | "football" | "nba" | "boxing";

export const SPORT_PATTERNS: Record<SportKey, RegExp> = {
  mma: /mma|ufc|bellator|pfl|rizin|kampsport|mixed martial/,
  tennis: /tennis|atp|wta|grand slam|wimbledon|roland garros|us open|australian open/,
  football: /fotboll|football|soccer|premier league|laliga|la liga|serie a|bundesliga|ligue 1|allsvenskan|superettan|eredivisie|primeira|champions league|europa league|conference league|mls/,
  nba: /nba|wnba|basket|basketball|euroleague|eurocup|ncaa|acb/,
  boxing: /box|boxning|boxing|wbc|wba|ibf|wbo|heavyweight|tungvikt/,
};

export const SPORT_LABELS: Record<SportKey, string> = {
  mma: "MMA",
  tennis: "Tennis",
  football: "Fotboll",
  nba: "Basket",
  boxing: "Boxning",
};

function betBelongsToBoard(
  bet: Bet,
  sport?: SportKey,
  watchSportOf?: (watchId: string) => SportKey | null,
): boolean {
  if (!sport) return bet.bet_only !== true;
  // Sportsidorna visar allt som hör till sporten: både dolda bett-rader och
  // bett gjorda på en vanlig bevakning. Sport-texten kan saknas, därför
  // används även ligan och bevakningens egen sport.
  if (watchSportOf?.(bet.watchlist_id) === sport) return true;
  const haystack = [bet.sport, bet.league].filter(Boolean).join(" ").toLowerCase();
  if (!haystack) return false;
  return SPORT_PATTERNS[sport].test(haystack);
}


function watchHaystack(w: Watch) {
  return [w.sport, w.league, w.external_id].filter(Boolean).join(" ").toLowerCase();
}

export function watchSport(w: Watch): SportKey | null {
  const hay = watchHaystack(w);
  if (SPORT_PATTERNS.mma.test(hay)) return "mma";
  if (SPORT_PATTERNS.tennis.test(hay)) return "tennis";
  if (SPORT_PATTERNS.nba.test(hay)) return "nba";
  if (SPORT_PATTERNS.boxing.test(hay)) return "boxing";
  if (SPORT_PATTERNS.football.test(hay)) return "football";
  return null;
}

function watchTour(w: Watch) {
  return (w.league || w.sport || "Övrigt").trim();
}

export function WatchBoard({
  sport,
  title = "Mina bevakningar",
  description,
  settled,
}: {
  sport?: SportKey;
  title?: string;
  description?: string;
  /** Visa endast kort vars gissningar avgjorts till vinst/förlust. */
  settled?: "win" | "loss";
} = {}) {

  const list = useServerFn(listMyWatches);
  const reconcile = useServerFn(reconcileManualWatches);
  const qc = useQueryClient();

  const { data, isLoading, isError: watchesFailed, error: watchesError, refetch: refetchWatches } = useQuery({
    // Vinst-/förlustsidorna tar även med de dolda bett-raderna från
    // sportsidorna (MMA, tennis, fotboll, basket) så att alla bett bokförs.
    queryKey: ["watches", settled ? "with-bet-only" : "visible"],
    queryFn: () => list({ data: { include_bet_only: Boolean(settled) } }),

    // Behåll listan i minnet mellan sidbyten och visa alltid föregående data
    // under omhämtning, så att korten inte blinkar bort.
    staleTime: 60_000,
    gcTime: 60 * 60_000,
    retry: 3,
    retryDelay: (i) => Math.min(1000 * 2 ** i, 8000),
    placeholderData: (prev) => prev,
  });


  useEffect(() => {
    let cancelled = false;
    reconcile()
      .then((r) => {
        if (!cancelled && r?.upgraded > 0) {
          toast.success(
            `${r.upgraded} manuell bevakning kopplades till live-data`,
          );
          qc.invalidateQueries({ queryKey: ["watches"] });
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [reconcile, qc]);

  // Realtime: reflect changes to my own watchlist and bets instantly.
  useEffect(() => {
    let channel: ReturnType<typeof supabase.channel> | null = null;
    let cancelled = false;
    (async () => {
      const { data: userRes } = await supabase.auth.getUser();
      const uid = userRes.user?.id;
      if (!uid || cancelled) return;
      channel = supabase
        .channel(`dash:${uid}`)
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "watchlist", filter: `user_id=eq.${uid}` },
          () => {
            qc.invalidateQueries({ queryKey: ["watches"] });
            qc.invalidateQueries({ queryKey: ["watch-next-times"] });
          },
        )
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "bet_result", filter: `user_id=eq.${uid}` },
          () => {
            qc.invalidateQueries({ queryKey: ["bets"] });
            qc.invalidateQueries({ queryKey: ["all-bets"] });
            qc.invalidateQueries({ queryKey: ["ranking"] });
            qc.invalidateQueries({ queryKey: ["watch-next-times"] });
          },
        )
        .subscribe();
    })();
    return () => {
      cancelled = true;
      if (channel) supabase.removeChannel(channel);
    };
  }, [qc]);

  const removeFn = useServerFn(removeWatch);
  const removeMut = useMutation({
    mutationFn: (id: string) => removeFn({ data: { id } }),
    // Ta bort kortet direkt i vyn så att det aldrig ser ut som att inget händer.
    onMutate: (id: string) => {
      qc.setQueriesData<Watch[]>({ queryKey: ["watches"] }, (old) =>
        (old ?? []).filter((w) => w.id !== id),
      );
    },
    onSuccess: () => {
      toast.success("Borttagen");
      qc.invalidateQueries({ queryKey: ["watches"] });
      qc.invalidateQueries({ queryKey: ["watch-next-times"] });
      qc.refetchQueries({ queryKey: ["watches"], type: "active" });
    },
    onError: (e) => {
      qc.invalidateQueries({ queryKey: ["watches"] });
      toast.error(e instanceof Error ? e.message : "Kunde inte ta bort bevakningen");
    },
  });

  const reliableScheduleFn = useServerFn(getReliableSchedule);
  const betsFn = useServerFn(listBetsForWatch);

  // Namnen är krypterade i databasen. Kan servern inte läsa tillbaka ett namn
  // visar vi ett läsbart reservnamn – eller användarens egen rättning, som
  // bara sparas lokalt i webbläsaren och aldrig skickas till databasen.
  const [nameOverrides, setNameOverrides] = useState<NameOverrides>({});
  useEffect(() => setNameOverrides(loadNameOverrides()), []);
  const [renameTarget, setRenameTarget] = useState<{ id: string; name: string } | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const saveRename = (id: string, value: string) => {
    setNameOverrides((prev) => {
      const next = { ...prev };
      if (value.trim()) next[id] = value.trim();
      else delete next[id];
      persistNameOverrides(next);
      return next;
    });
  };

  const allWatches = useMemo(
    () => withDisplayNames((data ?? []) as Watch[], nameOverrides),
    [data, nameOverrides],
  );
  const watchedNames = useMemo(() => buildWatchedNameSet(allWatches), [allWatches]);
  const leagueHighlights = useLeagueMemberHighlights(allWatches);
  const watches = useMemo(
    () => (sport ? allWatches.filter((w) => watchSport(w) === sport) : allWatches),
    [allWatches, sport],
  );

  // Hämta alla korts sparade matcher samtidigt direkt vid sidstart, så att
  // varje kort visar sin kommande match utan att vänta på spelsidorna.
  const rememberedFn = useServerFn(getRememberedSchedules);
  const quickManyFn = useServerFn(getQuickSchedules);
  const rememberedLoadedFor = useRef<string>("");
  useEffect(() => {
    if (!allWatches.length) return;
    const ids = allWatches.map((w) => w.id).sort().join(",");
    if (rememberedLoadedFor.current === ids) return;
    rememberedLoadedFor.current = ids;
    const items = allWatches
      .filter((w) => !w.external_id?.startsWith(MANUAL_MMA_PREFIX))
      .map((w) => ({
        watchId: w.id,
        entityType: w.entity_type,
        name: w.name,
        league: w.league,
        country: w.country,
        sport: w.sport,
        limit: 20,
      }));
    (async () => {
      const chunks: (typeof items)[] = [];
      for (let i = 0; i < items.length; i += 300) chunks.push(items.slice(i, i + 300));
      await Promise.all(
        chunks.map(async (chunk) => {
          const res = (await rememberedFn({ data: { items: chunk } }).catch(() => ({}))) as Record<
            string,
            UpcomingEvent[]
          >;
          for (const [id, events] of Object.entries(res)) lockSchedule(id, events);
        }),
      );
      // Därefter: snabbhämtning för ALLA kort samtidigt (även de som inte
      // syns ännu), i små grupper så ett långsamt kort inte håller inne
      // svaren för 39 andra kort.
      const groups: (typeof items)[] = [];
      for (let i = 0; i < items.length; i += 6) groups.push(items.slice(i, i + 6));
      let g = 0;
      const run = async () => {
        while (g < groups.length) {
          const group = groups[g++];
          const res = (await quickManyFn({ data: { items: group } }).catch(() => ({}))) as Record<
            string,
            UpcomingEvent[]
          >;
          for (const [id, events] of Object.entries(res)) lockSchedule(id, events);
        }
      };
      await Promise.all([run(), run(), run()]);
    })().finally(markQuickSweepDone);
  }, [allWatches, rememberedFn, quickManyFn]);

  const watchSportById = useMemo(() => {
    const map = new Map<string, SportKey | null>();
    for (const w of allWatches) map.set(w.id, watchSport(w));
    return map;
  }, [allWatches]);
  const watchSportOf = useCallback(
    (watchId: string) => watchSportById.get(watchId) ?? null,
    [watchSportById],
  );

  const allBetsFn = useServerFn(listAllMyBets);
  const { data: allBets, isSuccess: allBetsLoaded } = useQuery({
    queryKey: ["all-bets"],
    // Valen (vinnare/favorit) ligger krypterade i bettet. Utan avkodning
    // saknar kortet favoritsidan och missar matcher som rankningen räknar.
    queryFn: async () => decryptBetRows((await allBetsFn()) as never[]),
    staleTime: 60_000,
    gcTime: 60 * 60_000,
    retry: 3,
    retryDelay: (i) => Math.min(1000 * 2 ** i, 8000),
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
    placeholderData: (prev) => prev,
  });

  const winStatsByWatch = useMemo(() => {
    // Behåller kortets tidigare betthistorik och kompletterar med alla matcher
    // som rankningen kopplar till samma lag, deduplicerat per match.
    return cardStatsByWatch((allBets ?? []) as never[], allWatches);
  }, [allBets, allWatches]);


  const globalMaxWins = useMemo(() => maxWins(winStatsByWatch), [winStatsByWatch]);

  // Endast lag och spelare kan lysa – aldrig ligor.
  const glowIds = useMemo(() => {
    const nonLeague = new Set(
      allWatches.filter((w) => w.entity_type !== "league").map((w) => w.id),
    );
    return glowingWatchIds(winStatsByWatch, (id) => nonLeague.has(id));
  }, [winStatsByWatch, allWatches]);

  // Vinst-/förlustsidorna ska styras av de sparade betten, inte av rapporter
  // från barnkorten. Barnkorten avmonteras när de filtreras bort och kan då
  // aldrig rapportera tillbaka igen, vilket tidigare kunde tömma hela sidan.
  const settledWatchIds = useMemo(() => {
    if (!settled || !allBetsLoaded) return null;
    return new Set(
      ((allBets ?? []) as Bet[])
        .filter((bet) => bet.outcome === settled && betBelongsToBoard(bet, sport, watchSportOf))
        .map((bet) => bet.watchlist_id),
    );
  }, [allBets, allBetsLoaded, settled, sport, watchSportOf]);

  const { data: nextTimes } = useQuery({
    queryKey: ["watch-next-times", "reliable-v4", watches.map((w) => w.id).join(",")],
    queryFn: async () => {
      const now = Date.now();
      const entries = await mapWithLimit(
        watches,
        3,
        async (w) => {
          try {
            const isManualMma = w.external_id.startsWith(MANUAL_MMA_PREFIX);

            let upcoming: UpcomingEvent[] = [];
            if (!isManualMma) {
              const payload = {
                watchId: w.id,
                entityType: w.entity_type,
                name: w.name,
                league: w.league,
                country: w.country,
                sport: w.sport,
                limit: 20,
              };
              upcoming = dedupeEvents(await reliableScheduleFn({ data: payload }));
            }

            const bets = await decryptBetRows(
              (await betsFn({ data: { watchlist_id: w.id } })) as Bet[],
            );
            const manualEvents = bets
              .filter(
                (b) =>
                  b.event_external_id.startsWith(MANUAL_EVENT_PREFIX) &&
                  (!b.event_time || new Date(b.event_time).getTime() > now),
              )
              .map((b) => ({
                external_id: b.event_external_id,
                event_name: [b.home, b.away].filter(Boolean).join(" vs ") || w.name,
                home: b.home ?? w.name,
                away: b.away ?? "Motståndare saknas",
                home_score: null,
                away_score: null,
                status: b.outcome === "pending" ? "Planerad" : b.outcome,
                league: b.league ?? w.league ?? undefined,
                venue: undefined,
                timestamp: b.event_time,
              }));

            const snapshot = w.entity_type === "league" ? null : rosterSnapshotEvent(w);
            // Använd exakt samma ligakontroll som kortet. Annars kan en träff
            // från en närliggande liga hålla kvar ett kort vars egen vy säger
            // "Inga kommande matcher".
            const all = [...upcoming, ...(snapshot ? [snapshot] : []), ...manualEvents]
              .filter((event) => eventMatchesWatchLeague(event, w));
            const next = all
              .filter((e) => !e.timestamp || new Date(e.timestamp).getTime() > now)
              .sort((a, b) => {
                const ta = a.timestamp ? new Date(a.timestamp).getTime() : Infinity;
                const tb = b.timestamp ? new Date(b.timestamp).getTime() : Infinity;
                return ta - tb;
              })[0];
            return { id: w.id, next: next?.timestamp ? new Date(next.timestamp).getTime() : null };
          } catch {
            // Ett enskilt kort får aldrig slå ut sortering eller filtrering för
            // samtliga bevakningar. undefined betyder okänd, inte tom.
            return { id: w.id, next: undefined };
          }
        },
      );
      return new Map(entries.map((e) => [e.id, e.next]));
    },
    // Each visible card already reports its verified next match. Running the
    // same multi-source lookup for every watch up front created hundreds of
    // requests and blocked navigation on mobile.
    enabled: false,
    staleTime: 60_000,
    gcTime: 60 * 60_000,
    retry: 3,
    retryDelay: (i) => Math.min(1000 * 2 ** i, 8000),
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
    refetchInterval: 2 * 60_000,
    placeholderData: (prev) => prev,
  });

  type SortMode = "next-asc" | "next-desc" | "name-asc" | "name-desc" | "added-desc";
  // Läs sparade val redan i första renderingen. Tidigare lästes de i en effekt,
  // vilket gjorde att en omladdning kunde visa standardvärdena och skriva över
  // användarens val innan effekten hann köra.
  const [sortMode, setSortMode] = useState<SortMode>(() => {
    try {
      const v = localStorage.getItem("mp:sortMode") as SortMode | null;
      if (v && ["next-asc", "next-desc", "name-asc", "name-desc", "added-desc"].includes(v)) {
        return v;
      }
    } catch {}
    return "next-asc";
  });


  const changeSortMode = useCallback((value: string) => {
    const next = value as SortMode;
    if (!["next-asc", "next-desc", "name-asc", "name-desc", "added-desc"].includes(next)) return;
    // Spara i samma händelse som valet görs. Då kan en eventuell navigering
    // eller omladdning inte återställa sorteringen innan effekten har körts.
    try {
      localStorage.setItem("mp:sortMode", next);
    } catch {}
    setSortMode(next);
  }, []);

  // sortedWatches definieras längre ned (behöver scheduleByWatch som fallback).


  // Standard: visa matcher inom 3 dagar och dölj de som startar inom 3 timmar.
  // Viktigt: valen skrivs till localStorage direkt i händelsehanteraren (inte
  // bara i en effekt), så att inställningen överlever även om sidan skulle
  // laddas om innan effekten hinner köra.
  const persistFilter = useCallback((key: string, value: string) => {
    try {
      localStorage.setItem(key, value);
    } catch {}
  }, []);

  const readStored = (key: string): string | null => {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  };
  const readWindow = (key: string, fallback: string): string => {
    try {
      if (!localStorage.getItem("mp:filterDefaults:v2")) {
        localStorage.setItem("mp:filterDefaults:v2", "1");
        localStorage.setItem("mp:withinDays", "3");
        localStorage.setItem("mp:withinHours", "3");
        return "3";
      }
    } catch {}
    return readStored(key) ?? fallback;
  };

  const [withinDays, setWithinDays] = useState<string>(() => readWindow("mp:withinDays", "3"));
  const [withinHours, setWithinHours] = useState<string>(() => readWindow("mp:withinHours", "3"));

  const changeWithinDays = useCallback(
    (value: string) => {
      persistFilter("mp:withinDays", value);
      setWithinDays(value);
    },
    [persistFilter],
  );
  const changeWithinHours = useCallback(
    (value: string) => {
      persistFilter("mp:withinHours", value);
      setWithinHours(value);
    },
    [persistFilter],
  );

  const [hideEmpty, setHideEmpty] = useState(() => readStored("mp:hideEmpty") !== "0");
  const [hideDone, setHideDone] = useState(() => readStored("mp:hideDone") === "1");
  const [onlyEmpty, setOnlyEmpty] = useState(() => readStored("mp:onlyEmpty") === "1");
  const [onlyDone, setOnlyDone] = useState(() => readStored("mp:onlyDone") === "1");
  const [onlyWithBet, setOnlyWithBet] = useState(() => readStored("mp:onlyWithBet") === "1");
  const changeOnlyWithBet = useCallback(
    (v: boolean) => {
      persistFilter("mp:onlyWithBet", v ? "1" : "0");
      setOnlyWithBet(v);
    },
    [persistFilter],
  );


  const changeHideEmpty = useCallback(
    (v: boolean) => {
      persistFilter("mp:hideEmpty", v ? "1" : "0");
      setHideEmpty(v);
      if (v) {
        persistFilter("mp:onlyEmpty", "0");
        setOnlyEmpty(false);
      }
    },
    [persistFilter],
  );
  const changeHideDone = useCallback(
    (v: boolean) => {
      persistFilter("mp:hideDone", v ? "1" : "0");
      setHideDone(v);
      if (v) {
        persistFilter("mp:onlyDone", "0");
        setOnlyDone(false);
      }
    },
    [persistFilter],
  );
  const changeOnlyDone = useCallback(
    (v: boolean) => {
      persistFilter("mp:onlyDone", v ? "1" : "0");
      setOnlyDone(v);
      if (v) {
        persistFilter("mp:hideDone", "0");
        setHideDone(false);
      }
    },
    [persistFilter],
  );
  // När reglaget "Endast matcher från Stake" är på hämtar varje kort sitt
  // schema uteslutande från stake.com, och kort utan match där döljs.
  const [stakeOnly, setStakeOnly] = useState(() => readStored("mp:stakeOnly") === "1");
  const changeStakeOnly = useCallback(
    (v: boolean) => {
      persistFilter("mp:stakeOnly", v ? "1" : "0");
      setStakeOnly(v);
    },
    [persistFilter],
  );
  // Endast kort vars färgknapp i Kommande match är aktiv.
  const [onlyColorMarked, setOnlyColorMarked] = useState(
    () => readStored("mp:onlyColorMarked") === "1",
  );
  const changeOnlyColorMarked = useCallback(
    (v: boolean) => {
      persistFilter("mp:onlyColorMarked", v ? "1" : "0");
      setOnlyColorMarked(v);
    },
    [persistFilter],
  );

  const changeOnlyEmpty = useCallback(
    (v: boolean) => {
      persistFilter("mp:onlyEmpty", v ? "1" : "0");
      setOnlyEmpty(v);
      if (v) {
        persistFilter("mp:hideEmpty", "0");
        setHideEmpty(false);
      }
    },
    [persistFilter],
  );


  const doneFn = useServerFn(setWatchDone);
  const doneMut = useMutation({
    mutationFn: (v: { id: string; is_done: boolean }) => doneFn({ data: v }),
    onSuccess: (_r, v) => {
      toast.success(v.is_done ? "Markerad som klar" : "Klarmarkering borttagen");
      qc.invalidateQueries({ queryKey: ["watches"] });
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Fel"),
  });

  const clearDoneFn = useServerFn(clearAllWatchDone);
  const clearDoneMut = useMutation({
    mutationFn: () => clearDoneFn(),
    onSuccess: () => {
      toast.success("Alla klarmarkeringar borttagna");
      qc.invalidateQueries({ queryKey: ["watches"] });
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Fel"),
  });

  const [tour, setTour] = useState<string>("all");
  const [query, setQuery] = useState("");
  // Filter för liga respektive typ (lag/spelare/liga) i Mina bevakningar.
  const [leagueFilter, setLeagueFilter] = useState("all");
  const [typeFilter, setTypeFilter] = useState("all");

  // Härledda gissningsresultat rapporteras upp från varje synligt kort.
  const [guessTallies, setGuessTallies] = useState<
    Record<string, { right: number; wrong: number }>
  >({});
  const handleGuessTally = useCallback(
    (id: string, t: { right: number; wrong: number }) =>
      setGuessTallies((prev) =>
        prev[id]?.right === t.right && prev[id]?.wrong === t.wrong
          ? prev
          : { ...prev, [id]: t },
      ),
    [],
  );
  const [guessMatches, setGuessMatches] = useState<Record<string, GuessMatch[]>>({});
  const handleGuessMatches = useCallback(
    (id: string, matches: GuessMatch[]) =>
      setGuessMatches((prev) => {
        const prevJson = JSON.stringify(prev[id] ?? []);
        const nextJson = JSON.stringify(matches);
        return prevJson === nextJson ? prev : { ...prev, [id]: matches };
      }),
    [],
  );
  const [guessDialogFilter, setGuessDialogFilter] = useState<"win" | "loss" | null>(null);
  // null = alla bevakningar (toppknapparna), annars bara det kortets matcher.
  const [guessDialogWatch, setGuessDialogWatch] = useState<string | null>(null);
  // Topp-rutorna måste räknas direkt från alla sparade bett. Bett som skapas
  // på sportsidorna har en dold bet_only-bevakning och saknar därför ett
  // synligt kort som kan rapportera guessTallies.
  const guessTotals = useMemo(() => {
    const rows = ((allBets ?? []) as Bet[]).filter((bet) => betBelongsToBoard(bet, sport, watchSportOf));
    return rows.reduce(
      (total, bet) => {
        if (bet.outcome === "win") total.right += 1;
        else if (bet.outcome === "loss") total.wrong += 1;
        return total;
      },
      { right: 0, wrong: 0 },
    );
  }, [allBets, sport, watchSportOf]);
  // Dialogen måste byggas från samma globala bettlista som siffrorna ovan.
  // Sportsidor skapar dolda bet_only-bevakningar utan synliga WatchCard-
  // komponenter, så deras matcher finns inte alltid i guessMatches.
  const allGuessMatches = useMemo(() => {
    const reportedByBetId = new Map<string, GuessMatch>();
    for (const matches of Object.values(guessMatches)) {
      for (const match of matches) reportedByBetId.set(match.bet.id, match);
    }

    const watchesById = new Map(allWatches.map((watch) => [watch.id, watch]));
    const list = ((allBets ?? []) as Bet[])
      .filter((bet) => {
        if (bet.outcome !== "win" && bet.outcome !== "loss" && bet.outcome !== "void") return false;
        return betBelongsToBoard(bet, sport, watchSportOf);
      })
      .map((bet): GuessMatch => {
        const reported = reportedByBetId.get(bet.id);
        if (reported) return reported;

        const watch = watchesById.get(bet.watchlist_id);
        const fallbackName = bet.league || bet.sport || "Sportbett";
        const result: GuessMatch["result"] =
          bet.outcome === "win" || bet.outcome === "loss" ? bet.outcome : "void";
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
          },
          bet,
          result,
        };
      });

    return list.sort((a, b) => {
      const ta = a.event.timestamp ? new Date(a.event.timestamp).getTime() : 0;
      const tb = b.event.timestamp ? new Date(b.event.timestamp).getTime() : 0;
      return tb - ta;
    });
  }, [allBets, allWatches, guessMatches, sport, watchSportOf]);

  // Samlad matchtabell: alla kommande matcher plus de senaste 3 dagarna bakåt.
  const [scheduleByWatch, setScheduleByWatch] = useState<Record<string, UpcomingEvent[]>>({});
  const [upcomingStatusByWatch, setUpcomingStatusByWatch] = useState<
    Record<string, number | null>
  >({});
  // Separat tidskarta för själva kortordningen. Kortens livehämtningar får
  // uppdatera innehåll och filter utan att flytta ett kort som användaren
  // redan tittar på. Kartan uppdateras samlat av bakgrundssvepet, eller när
  // den låsta matchtiden faktiskt har passerat och nästa match blir aktuell.
  const [sortingTimes, setSortingTimes] = useState<Map<string, number | null>>(
    () => new Map(),
  );
  // Korten kan tillfälligt rapportera "inga matcher" medan en källa laddar om.
  // Vi låter därför en tom rapport vänta en stund innan den slår igenom, så att
  // kort inte hoppar bort och tillbaka i listan.
  const emptyReportTimers = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  const EMPTY_GRACE_MS = 25_000;
  const clearEmptyTimer = useCallback((key: string) => {
    const t = emptyReportTimers.current[key];
    if (t) {
      clearTimeout(t);
      delete emptyReportTimers.current[key];
    }
  }, []);
  useEffect(() => {
    const timers = emptyReportTimers.current;
    return () => {
      for (const t of Object.values(timers)) clearTimeout(t);
    };
  }, []);

  const handleSchedule = useCallback(
    (id: string, events: UpcomingEvent[]) => {
      const key = `sched:${id}`;
      const apply = () =>
        setScheduleByWatch((prev) => {
          const prevJson = JSON.stringify(prev[id] ?? []);
          const nextJson = JSON.stringify(events);
          return prevJson === nextJson ? prev : { ...prev, [id]: events };
        });

      clearEmptyTimer(key);
      if (events.length === 0) {
        setScheduleByWatch((prev) => {
          const had = (prev[id] ?? []).length > 0;
          if (had) {
            emptyReportTimers.current[key] = setTimeout(() => {
              delete emptyReportTimers.current[key];
              apply();
            }, EMPTY_GRACE_MS);
            return prev;
          }
          return prev[id] !== undefined ? prev : { ...prev, [id]: events };
        });
        return;
      }
      apply();
    },
    [clearEmptyTimer],
  );
  const handleUpcomingStatus = useCallback(
    (id: string, nextTime: number | null) => {
      const key = `next:${id}`;
      clearEmptyTimer(key);
      if (nextTime === null) {
        setUpcomingStatusByWatch((prev) => {
          if (typeof prev[id] === "number") {
            emptyReportTimers.current[key] = setTimeout(() => {
              delete emptyReportTimers.current[key];
              setUpcomingStatusByWatch((cur) => (cur[id] === null ? cur : { ...cur, [id]: null }));
            }, EMPTY_GRACE_MS);
            return prev;
          }
          return Object.prototype.hasOwnProperty.call(prev, id) ? prev : { ...prev, [id]: null };
        });
        return;
      }
      setUpcomingStatusByWatch((prev) => (prev[id] === nextTime ? prev : { ...prev, [id]: nextTime }));
    },
    [clearEmptyTimer],
  );

  // Populate board state for every saved card, even when a league filter
  // prevents mounting it. Filters must never control schedule discovery.
  useEffect(() => {
    const ids = new Set(allWatches.map((watch) => watch.id));
    const apply = (id: string) => {
      const events = readLockedSchedule(id);
      if (!events.length) return;
      handleSchedule(id, events);
      handleUpcomingStatus(id, lockedNextTime(id));
    };
    for (const id of ids) apply(id);
    const onLocked = (event: Event) => {
      const id = (event as CustomEvent<{ watchId: string }>).detail?.watchId;
      if (id && ids.has(id)) apply(id);
    };
    window.addEventListener(LOCKED_SCHEDULE_EVENT, onLocked);
    return () => window.removeEventListener(LOCKED_SCHEDULE_EVENT, onLocked);
  }, [allWatches, handleSchedule, handleUpcomingStatus]);

  // Antal obekräftade (pending) bett per kort, rapporterat från korten.
  const [pendingByWatch, setPendingByWatch] = useState<Record<string, number>>({});
  const handlePendingCount = useCallback((id: string, pending: number) => {
    setPendingByWatch((prev) => (prev[id] === pending ? prev : { ...prev, [id]: pending }));
  }, []);
  // Antal kort med minst ett aktivt bett (valt lag/favorit/stake/anteckning),
  // oavsett om bettet är pending eller redan avräknat.
  const [betCountByWatch, setBetCountByWatch] = useState<Record<string, number>>({});
  const handleBetCount = useCallback((id: string, count: number) => {
    setBetCountByWatch((prev) => (prev[id] === count ? prev : { ...prev, [id]: count }));
  }, []);
  const [hidePending, setHidePending] = useState(() => readStored("mp:hidePending") === "1");

  const changeHidePending = useCallback(
    (v: boolean) => {
      persistFilter("mp:hidePending", v ? "1" : "0");
      setHidePending(v);
    },
    [persistFilter],
  );

  // Tickar varje halvminut så att sortering/filter räknas om när matcher
  // passerar sin starttid, utan att tvinga fram en full omladdning.
  const [clockTick, setClockTick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setClockTick((n) => n + 1), 30_000);
    return () => clearInterval(id);
  }, []);

  // Läs matchfärger samlat även för kort som inte är monterade.
  const [colorMarkTick, setColorMarkTick] = useState(0);
  useEffect(() => {
    if (!onlyColorMarked) return;
    const bump = () => setColorMarkTick((n) => n + 1);
    window.addEventListener(MATCH_COLOR_EVENT, bump);
    window.addEventListener("storage", bump);
    return () => {
      window.removeEventListener(MATCH_COLOR_EVENT, bump);
      window.removeEventListener("storage", bump);
    };
  }, [onlyColorMarked]);
  const colorMarkedIds = useMemo(
    () => (onlyColorMarked ? readMatchColorMarkedWatchIds(watches.map((w) => {
      const snapshot = w.entity_type === "league" ? null : rosterSnapshotEvent(w);
      return { id: w.id, events: [...(scheduleByWatch[w.id] ?? []), ...(snapshot ? [snapshot] : [])] };
    })) : null),
    [onlyColorMarked, colorMarkTick, clockTick, watches, scheduleByWatch],
  );

  const [scheduleOpen, setScheduleOpen] = useState(false);

  const scheduleRows = useMemo(() => {
    const now = Date.now();
    const timeWindow = parseTimeWindow(withinDays, withinHours);
    const rows: { watch: Watch; event: UpcomingEvent; time: number | null }[] = [];
    for (const w of watches) {
      for (const e of scheduleByWatch[w.id] ?? []) {
        const time = e.timestamp ? new Date(e.timestamp).getTime() : null;
        if (time == null || !Number.isFinite(time) || time <= now) continue;
        if (!isWithinTimeWindow(time, timeWindow, now)) continue;
        rows.push({ watch: w, event: e, time });
      }
    }
    return rows.sort((a, b) => (a.time ?? Infinity) - (b.time ?? Infinity));
  }, [watches, scheduleByWatch, withinDays, withinHours]);

  const nextTimeFor = useCallback(
    (w: Watch): number | null => {
      // Kortets egen rapport motsvarar matchen som faktiskt visas. Den måste
      // därför vara auktoritativ; en gammal reservtid från katalogen eller en
      // parallell källa får inte flytta kortet till fel plats i sorteringen.
      if (Object.prototype.hasOwnProperty.call(upcomingStatusByWatch, w.id)) {
        const reportedTime = upcomingStatusByWatch[w.id] ?? null;
        if (reportedTime === null || reportedTime > Date.now()) return reportedTime;
      }
      const reported = scheduleByWatch[w.id];
      if (reported !== undefined) {
        const now = Date.now();
        const times = reported
          .map((event) => toTimestamp(event.timestamp))
          .filter((time): time is number => time !== null && time > now)
          .sort((a, b) => a - b);
        return times[0] ?? null;
      }
      const fetched = nextTimes?.get(w.id);
      if (fetched !== undefined && fetched !== null) return fetched;
      const lockedTime = lockedNextTime(w.id);
      if (lockedTime !== null) return lockedTime;
      if (fetched !== undefined) return fetched;
      const fallback = toTimestamp(w.roster_event_at);
      return fallback !== null && fallback > Date.now() ? fallback : null;
    },
    [nextTimes, scheduleByWatch, upcomingStatusByWatch, clockTick],
  );

  // Lägg till och ta bort bevakningar utan att skriva över låsta tider för
  // befintliga kort. Katalogtiden ger nya kort en stabil första placering.
  useEffect(() => {
    setSortingTimes((previous) => {
      const ids = new Set(watches.map((watch) => watch.id));
      const next = new Map<string, number | null>();
      let changed = previous.size !== ids.size;
      for (const watch of watches) {
        if (previous.has(watch.id)) {
          next.set(watch.id, previous.get(watch.id) ?? null);
          continue;
        }
        // Sparade (låsta) matcher ger kortet rätt plats direkt efter omladdning.
        const lockedTime = lockedNextTime(watch.id);
        const rosterTime = toTimestamp(watch.roster_event_at);
        next.set(
          watch.id,
          lockedTime ?? (rosterTime !== null && rosterTime > Date.now() ? rosterTime : null),
        );
        changed = true;
      }
      return changed ? next : previous;
    });
  }, [watches]);

  // Samlad avstämning: när kortens visade matchtider har legat stilla en
  // stund jämförs hela den låsta kartan mot vad korten faktiskt visar, och
  // alla avvikelser rättas i EN omsortering. Passerade matcher släpps direkt.
  useEffect(() => {
    const reconcile = () => {
      const now = Date.now();
      setSortingTimes((previous) => {
        let changed = false;
        const next = new Map(previous);
        for (const watch of watches) {
          const locked = previous.has(watch.id) ? (previous.get(watch.id) ?? null) : null;
          const current = nextTimeFor(watch);
          const lockedPassed = typeof locked === "number" && locked <= now;
          if (current !== locked || lockedPassed) {
            const value = current !== null && current > now ? current : null;
            if (value !== locked) {
              next.set(watch.id, value);
              changed = true;
            }
          }
        }
        return changed ? next : previous;
      });
    };
    const id = setTimeout(reconcile, 3000);
    return () => clearTimeout(id);
  }, [clockTick, nextTimeFor, watches]);

  const timeOf = useCallback(
    (w: Watch): number | null => sortingTimes.get(w.id) ?? null,
    [sortingTimes],
  );

  const sortedWatches = useMemo(() => {
    // Stabil sekundärordning: namn, därefter id — annars kan två kort med
    // exakt samma starttid byta plats mellan renderingar.
    const tie = (a: Watch, b: Watch) =>
      a.name.localeCompare(b.name, "sv") || a.id.localeCompare(b.id);
    const byTime = (a: Watch, b: Watch, desc: boolean) => {
      const ta = timeOf(a);
      const tb = timeOf(b);
      // Kort utan känd kommande match hamnar alltid sist, i båda riktningarna.
      if (ta == null && tb == null) return desc ? -tie(a, b) : tie(a, b);
      if (ta == null) return 1;
      if (tb == null) return -1;
      if (ta !== tb) return desc ? tb - ta : ta - tb;
      return tie(a, b);
    };
    return [...watches].sort((a, b) => {
      switch (sortMode) {
        case "next-desc":
          return byTime(a, b, true);
        case "name-asc":
          return tie(a, b);
        case "name-desc":
          return b.name.localeCompare(a.name, "sv") || b.id.localeCompare(a.id);
        case "added-desc": {
          const va = toTimestamp(a.created_at) ?? 0;
          const vb = toTimestamp(b.created_at) ?? 0;
          return vb - va || tie(a, b);
        }
        case "next-asc":
        default:
          return byTime(a, b, false);
      }
    });
  }, [watches, timeOf, sortMode]);






  // Hopp från katalogen: rulla till rätt bevakningskort, även om filtren döljer det.
  // Effekten körs bara vid montering och när hashen faktiskt ändras – tidigare
  // kördes den efter varje rendering, vilket gjorde att ett kvarvarande
  // "#watch-..." i adressfältet nollställde alla filter så fort man ändrade
  // dag-/timfiltret.
  const jumpedRef = useRef<string | null>(null);
  const resetForHashRef = useRef<string | null>(null);
  useEffect(() => {
    const jump = () => {
      const hash = window.location.hash;
      if (!hash.startsWith("#watch-")) return;
      const el = document.getElementById(hash.slice(1));
      if (el) {
        if (jumpedRef.current === hash) return;
        jumpedRef.current = hash;
        el.scrollIntoView({ behavior: "smooth", block: "center" });
        return;
      }
      // Kortet är bortfiltrerat – öppna upp filtren en gång per hash.
      if (resetForHashRef.current === hash) return;
      resetForHashRef.current = hash;
      setHideEmpty(false);
      setHideDone(false);
      setOnlyEmpty(false);
      setOnlyDone(false);
      setTour("all");
      setQuery("");
      setLeagueFilter("all");
      setTypeFilter("all");
      setWithinDays("all");
      setWithinHours("all");
    };
    // Korten laddas in asynkront – en enda försenad jump räcker inte när
    // man öppnar länken kallt (t.ex. från kalendern). Polla tills kortet
    // finns (eller filtren öppnats och kortet renderats), max ~10 s.
    let timer: ReturnType<typeof setTimeout> | null = null;
    let attempts = 0;
    const poll = () => {
      const hash = window.location.hash;
      if (!hash.startsWith("#watch-")) return;
      if (jumpedRef.current === hash) return;
      jump();
      attempts += 1;
      if (jumpedRef.current !== hash && attempts < 25) {
        timer = setTimeout(poll, 400);
      }
    };
    poll();
    const onHash = () => {
      jumpedRef.current = null;
      resetForHashRef.current = null;
      attempts = 0;
      if (timer) clearTimeout(timer);
      poll();
    };
    window.addEventListener("hashchange", onHash);
    window.addEventListener("popstate", onHash);
    return () => {
      if (timer) clearTimeout(timer);
      window.removeEventListener("hashchange", onHash);
      window.removeEventListener("popstate", onHash);
    };
  }, []);


  const tourOptions = useMemo(() => {
    const counts = new Map<string, number>();
    for (const w of watches) {
      const key = watchTour(w);
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  }, [watches]);

  // Ligorna som finns bland bevakningarna, flest kort först.
  const leagueOptions = useMemo(() => {
    const counts = new Map<string, number>();
    for (const w of watches) {
      const league = w.league?.trim();
      if (league) counts.set(league, (counts.get(league) ?? 0) + 1);
    }
    return [...counts.entries()].sort(
      (a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "sv"),
    );
  }, [watches]);

  const skipMap = useSkipMap();
  // Antal kort som dolts med "hoppa över till nästa match" just nu.
  const skippedCount = useMemo(() => {
    const now = Date.now();
    return Object.values(skipMap).filter((t) => t > now).length;
  }, [skipMap]);

  const visibleWatches = useMemo(() => {
    // Matchfärgswitchen har företräde framför samtliga övriga filter.
    // Utgå från hela den låsta ordningen, även för tillfälligt dolda kort.
    if (onlyColorMarked) {
      return sortedWatches.filter((w) => colorMarkedIds?.has(w.id));
    }
    const nowSkip = Date.now();
    const notSkipped = (w: Watch) => !((skipMap[w.id] ?? 0) > nowSkip);
    let out = sortedWatches.filter(notSkipped);
    if (onlyDone) out = out.filter((w) => w.is_done);
    else if (hideDone) out = out.filter((w) => !w.is_done);
    // Känd status = antingen färdig hämtning (null/number) eller att kortet
    // själv rapporterat sina matcher. Annars räknas kortet som "okänt".
    const known = (w: Watch) =>
      Object.prototype.hasOwnProperty.call(upcomingStatusByWatch, w.id) ||
      nextTimes?.get(w.id) !== undefined || scheduleByWatch[w.id] !== undefined;
    if (onlyEmpty) {
      out = out.filter((w) => known(w) && timeOf(w) === null);
    } else if (hideEmpty || stakeOnly) {
      // Med Stake-läget på ska kort som saknar match hos Stake inte visas.
      out = out.filter((w) => !known(w) || timeOf(w) !== null);
    }
    const timeWindow = parseTimeWindow(withinDays, withinHours);
    if (!onlyEmpty && isTimeWindowActive(timeWindow)) {
      const now = Date.now();
      out = out.filter((w) => {
        // Filtret gäller matchen som faktiskt visas på kortet.
        const t = timeOf(w);
        if (t !== null) return isWithinTimeWindow(t, timeWindow, now);
        // Kort som ännu inte hämtat sitt schema göms inte — annars försvinner
        // matcher inom intervallet medan källorna laddar. De filtreras så snart
        // en verifierad starttid finns.
        return !known(w);
      });
    }





    if (sport && tour !== "all") out = out.filter((w) => watchTour(w) === tour);
    // Ligafilter: matchar bevakningens eget ligafält, eller lagets/spelarens
    // liga. Namnsökningen (query) täcker fritext; här krävs exakt ligaval.
    if (leagueFilter !== "all") {
      out = out.filter((w) => (w.league?.trim() ?? "") === leagueFilter);
    }
    // Typfilter: lag, spelare eller liga.
    if (typeFilter !== "all") {
      out = out.filter((w) => w.entity_type === typeFilter);
    }
    const norm = (s: string) =>
      s.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
    const q = norm(query);
    if (q) {
      const terms = q.split(/\s+/);
      out = out.filter((w) => {
        const hay = norm(
          [w.name, w.sport, w.league, w.country, w.entity_type].filter(Boolean).join(" "),
        );
        return terms.every((t) => hay.includes(t));
      });
    }
    // Dölj kort som har obekräftade (pending) bett.
    if (hidePending) out = out.filter((w) => (pendingByWatch[w.id] ?? 0) === 0);
    // På Mina bevakningar och sportsidorna ska en bevakning aldrig försvinna
    // bara för att ett av dess bett blir avgjort. Barnkorten rapporterar sina
    // resultat asynkront; den tidigare filtreringen gjorde därför att kortet
    // först syntes och sedan plötsligt försvann när rapporten kom. Filtrera
    // enbart på de uttryckliga vinst-/förlustsidorna.
    if (settled && settledWatchIds) {
      out = out.filter((w) => settledWatchIds.has(w.id));
    }
    // Visa endast kort som har minst ett aktivt bett (valt lag/favorit/stake).
    if (onlyWithBet) out = out.filter((w) => (betCountByWatch[w.id] ?? 0) > 0);
    return out;
  }, [sortedWatches, nextTimes, timeOf, scheduleByWatch, upcomingStatusByWatch, hideEmpty, hideDone, onlyEmpty, onlyDone, onlyWithBet, betCountByWatch, sport, tour, query, leagueFilter, typeFilter, settled, settledWatchIds, withinDays, withinHours, hidePending, pendingByWatch, skipMap, stakeOnly, onlyColorMarked, colorMarkedIds]);

  // Mount cards progressively. A card starts several live data queries, so
  // mounting hundreds in one frame made both navigation and taps unresponsive.
  const PAGE_SIZE = 16;
  const [visibleLimit, setVisibleLimit] = useState(PAGE_SIZE);
  const loadMoreRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    setVisibleLimit(PAGE_SIZE);
  }, [sport, tour, query, leagueFilter, typeFilter, settled, withinDays, withinHours, hideEmpty, hideDone, onlyEmpty, onlyDone, onlyWithBet, hidePending, stakeOnly, onlyColorMarked]);
  useEffect(() => {
    if (typeof window === "undefined" || visibleLimit >= visibleWatches.length) return;
    const target = loadMoreRef.current;
    if (!target) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisibleLimit((current) => Math.min(current + PAGE_SIZE, visibleWatches.length));
        }
      },
      { rootMargin: "600px 0px" },
    );
    observer.observe(target);
    return () => observer.disconnect();
  }, [visibleLimit, visibleWatches.length]);
  useEffect(() => {
    if (typeof window !== "undefined" && window.location.hash.startsWith("#watch-")) {
      setVisibleLimit(visibleWatches.length);
    }
  }, [visibleWatches.length]);
  const renderedWatches = useMemo(
    () => visibleWatches.slice(0, visibleLimit),
    [visibleWatches, visibleLimit],
  );

  // Bakgrundskontroll: kort som ännu inte är utritade (längre ner i listan)
  // hämtar sin kommande match i förväg med exakt samma cachenyckel som kortet.
  // Då sorteras de rätt direkt och matchen finns redan när man scrollar dit.
  const bgHajperFn = useServerFn(getHajperSchedule);
  const bgDoneRef = useRef<Set<string>>(new Set());
  const watchIdsKey = watches.map((w) => w.id).join(",");
  useEffect(() => {
    if (stakeOnly || typeof window === "undefined") return;
    // Svepet startas inte om vid scroll/omsortering – bara nya kort läggs till.
    const pending = watches.filter(
      (w) => !bgDoneRef.current.has(w.id) && !w.external_id.startsWith(MANUAL_MMA_PREFIX),
    );
    if (!pending.length) return;
    let cancelled = false;
    const nextFrom = (w: Watch, events: UpcomingEvent[]) => {
      const snapshot = w.entity_type === "league" ? null : rosterSnapshotEvent(w);
      const nowMs = Date.now();
      return [...events, ...(snapshot ? [snapshot] : [])]
        .filter(
          (e) =>
            (w.entity_type !== "league" && e.external_id.startsWith("roster:")) ||
            eventMatchesWatchLeague(e, w),
        )
        .map((e) => (e.timestamp ? Date.parse(e.timestamp) : NaN))
        .filter((t) => Number.isFinite(t) && t > nowMs)
        .sort((a, b) => a - b)[0];
    };
    const payloadOf = (w: Watch) => ({
      watchId: w.id,
      entityType: w.entity_type,
      name: w.name,
      league: w.league,
      country: w.country,
      sport: w.sport,
      limit: 20,
    });
    void (async () => {
      const backgroundTimes = new Map<string, number | null>();
      await waitForQuickSweep();
      // Snabbt första pass: svenska spelsidan (Hajper) för alla kort, många
      // parallellt. Resultaten samlas utan att flytta korten ett i taget.
      await mapWithLimit(pending, 8, async (w) => {
        if (cancelled) return;
        try {
          const direct = (await bgHajperFn({ data: payloadOf(w) })) as UpcomingEvent[];
          if (cancelled) return;
          const next = nextFrom(w, direct ?? []);
          if (next !== undefined) backgroundTimes.set(w.id, next);
        } catch {
          // Andra passet tar över.
        }
      });
      // Grundligt andra pass med alla källor och samma cachenyckel som kortet.
      await mapWithLimit(pending, 4, async (w) => {
        if (cancelled) return;
        const payload = payloadOf(w);
        try {
          const events = await qc.fetchQuery({
            queryKey: ["upcoming", "reliable-v5", w.id, w.name, w.league, w.country, w.sport, "all-sources"],
            staleTime: 2 * 60_000,
            queryFn: async () => {
              const [reliable, direct] = await Promise.all([
                reliableScheduleFn({ data: payload }).catch(() => [] as UpcomingEvent[]),
                (bgHajperFn({ data: payload }) as Promise<UpcomingEvent[]>).catch(
                  () => [] as UpcomingEvent[],
                ),
              ]);
              return lockSchedule(w.id, [...(reliable ?? []), ...((direct ?? []) as UpcomingEvent[])]);
            },
          });
          if (cancelled) return;
          bgDoneRef.current.add(w.id);
          const next = nextFrom(w, events ?? []);
          backgroundTimes.set(w.id, next ?? null);
        } catch {
          // Kortet gör ett eget försök när det ritas ut.
        }
      });
      if (!cancelled && backgroundTimes.size > 0) {
        // En enda samlad omsortering efter att samtliga kort har kontrollerats.
        setSortingTimes((previous) => {
          const next = new Map(previous);
          for (const [id, time] of backgroundTimes) next.set(id, time);
          return next;
        });
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [watchIdsKey, stakeOnly]);

  // Manuellt svep: genomsök alla kort mot samtliga svenska spelsidor och
  // sortera om listan direkt efter matchtid när en match hittas.
  const swedishBooksFn = useServerFn(getSwedishBooksSchedule);
  const [seSweep, setSeSweep] = useState<{ done: number; total: number } | null>(null);
  const runSwedishSweep = useCallback(async () => {
    if (seSweep) return;
    const targets = watches.filter((w) => !w.external_id.startsWith(MANUAL_MMA_PREFIX));
    if (!targets.length) return;
    setSeSweep({ done: 0, total: targets.length });
    let found = 0;
    const sweptTimes = new Map<string, number>();
    await mapWithLimit(targets, 6, async (w) => {
      try {
        const events = (await swedishBooksFn({
          data: {
            entityType: w.entity_type,
            name: w.name,
            league: w.league,
            country: w.country,
            sport: w.sport,
            limit: 20,
          },
        })) as UpcomingEvent[];
        const snapshot = w.entity_type === "league" ? null : rosterSnapshotEvent(w);
        const nowMs = Date.now();
        const next = [...(events ?? []), ...(snapshot ? [snapshot] : [])]
          .filter(
            (e) =>
              (w.entity_type !== "league" && e.external_id.startsWith("roster:")) ||
              eventMatchesWatchLeague(e, w),
          )
          .map((e) => (e.timestamp ? Date.parse(e.timestamp) : NaN))
          .filter((t) => Number.isFinite(t) && t > nowMs)
          .sort((a, b) => a - b)[0];
        if (next !== undefined) {
          found += 1;
          handleUpcomingStatus(w.id, next);
          sweptTimes.set(w.id, next);
        }
      } catch {
        // Kortet behåller sin befintliga match.
      }
      setSeSweep((cur) => (cur ? { ...cur, done: cur.done + 1 } : cur));
    });
    if (sweptTimes.size > 0) {
      setSortingTimes((previous) => {
        const next = new Map(previous);
        for (const [id, time] of sweptTimes) next.set(id, time);
        return next;
      });
    }
    setSeSweep(null);
    toast.success(
      found > 0
        ? `Svenska spelsidor genomsökta – ${found} kort fick en kommande match`
        : "Svenska spelsidor genomsökta – inga nya matcher hittades",
    );
  }, [seSweep, watches, swedishBooksFn, handleUpcomingStatus]);






  const hiddenCount = sortedWatches.length - visibleWatches.length;
  const doneCount = watches.filter((w) => w.is_done).length;

  const groupedWatches = useMemo(() => {
    if (sport) {
      return [{ key: sport, title: SPORT_LABELS[sport], items: renderedWatches }];
    }
    // På den samlade sidan måste korten ligga i en enda lista. Om de delas upp
    // i fasta sportgrupper här skrivs den valda globala sorteringsordningen över.
    return [{ key: "all", title: null, items: renderedWatches }];
  }, [renderedWatches, sport]);

  const resetAllFilters = useCallback(() => {
    changeHideEmpty(false);
    changeHideDone(false);
    changeHidePending(false);
    changeOnlyEmpty(false);
    changeOnlyDone(false);
    changeOnlyWithBet(false);
    changeOnlyColorMarked(false);
    setTour("all");
    setQuery("");
    setLeagueFilter("all");
    setTypeFilter("all");
    changeWithinDays("all");
    changeWithinHours("all");
  }, [
    changeHideEmpty,
    changeHideDone,
    changeHidePending,
    changeOnlyEmpty,
    changeOnlyDone,
    changeOnlyWithBet,
    changeOnlyColorMarked,
    changeWithinDays,
    changeWithinHours,
  ]);


  const [confirmDelete, setConfirmDelete] = useState<{ id: string; name: string } | null>(null);

  // Samlar alla avslutade matcher som fortfarande har ett aktivt bett.
  const [showFinishedBets, setShowFinishedBets] = useState(false);
  const finishedBets = useMemo(() => {
    const now = Date.now();
    const names = new Map(allWatches.map((w) => [w.id, w.name] as const));
    const extIds = new Map(allWatches.map((w) => [w.id, w.external_id] as const));
    return ((allBets ?? []) as Bet[])
      .filter((b) => {
        if (!betBelongsToBoard(b, sport, watchSportOf)) return false;
        const t = b.event_time ? Date.parse(b.event_time) : Number.NaN;
        if (!Number.isFinite(t) || t > now) return false;
        return Boolean(
          b.pick_side ||
            b.pick_side_2 ||
            b.pick_side_3 ||
            b.favorite_side ||
            b.favorite_side_2 ||
            b.favorite_side_3,
        );
      })
      .map((b) => ({
        bet: b,
        watchName: names.get(b.watchlist_id) ?? b.league ?? b.sport ?? "Bevakning",
        watchExternalId: extIds.get(b.watchlist_id) ?? b.event_external_id,
      }))
      .sort((a, b) => Date.parse(b.bet.event_time ?? "") - Date.parse(a.bet.event_time ?? ""));
  }, [allBets, allWatches, sport, watchSportOf]);

  // Sportsidorna gömmer sina rader i en egen nyckel, precis som "Allt i en lista".
  const finishedBetsStorageKey = sport ? `finished-bets-hidden-${sport}` : "finished-bets-hidden";
  const [finishedBetsCount, setFinishedBetsCount] = useState(0);
  useEffect(() => {
    setFinishedBetsCount(
      countVisibleFinishedBets(finishedBets, { hiddenIds: readHiddenIds(finishedBetsStorageKey) }),
    );
  }, [finishedBets, finishedBetsStorageKey]);

  // Pågående matcher (startat inom 3 h) som har ett aktivt bett-val.
  const [showLiveBets, setShowLiveBets] = useState(false);
  const liveBets = useMemo(() => {
    const now = Date.now();
    const names = new Map(allWatches.map((w) => [w.id, w.name] as const));
    const extIds = new Map(allWatches.map((w) => [w.id, w.external_id] as const));
    return ((allBets ?? []) as Bet[])
      .filter((b) => betBelongsToBoard(b, sport, watchSportOf) && isLiveBet(b, now))
      .map((b) => ({
        bet: b,
        watchName: names.get(b.watchlist_id) ?? b.league ?? b.sport ?? "Bevakning",
        watchExternalId: extIds.get(b.watchlist_id) ?? b.event_external_id,
      }))
      .sort((a, b) => Date.parse(a.bet.event_time ?? "") - Date.parse(b.bet.event_time ?? ""));
  }, [allBets, allWatches, sport, watchSportOf]);
  const liveBetsStorageKey = sport ? `live-bets-hidden-${sport}` : "live-bets-hidden";
  const [liveBetsCount, setLiveBetsCount] = useState(0);
  useEffect(() => {
    setLiveBetsCount(
      countVisibleFinishedBets(liveBets, { hiddenIds: readHiddenIds(liveBetsStorageKey) }),
    );
  }, [liveBets, liveBetsStorageKey]);


  // Ringklockan: larmar lika lång tid innan matchstart som inställningen
  // "Standard: timmar innan match" i Inställningar.
  const profileFn = useServerFn(getMyProfile);
  const { data: alarmProfile } = useQuery({
    queryKey: ["profile"],
    queryFn: () => profileFn(),
    staleTime: 5 * 60_000,
  });
  const [soundOn, setSoundOn] = useState(true);
  useEffect(() => setSoundOn(alarmEnabled()), []);
  const alarmItems = useMemo<AlarmItem[]>(
    () =>
      watches
        .map((w) => {
          const at = nextTimes?.get(w.id);
          return at ? { id: w.id, name: w.name, at } : null;
        })
        .filter((v): v is AlarmItem => v !== null),
    [watches, nextTimes],
  );
  useMatchAlarm(alarmItems, alarmProfile?.default_notify_hours_before ?? 24, soundOn && !sport);


  return (
    <div className="w-full min-w-0">
      <div className="mb-8 flex w-full flex-col gap-4 sm:flex-row sm:flex-wrap sm:items-end sm:justify-between">
        <div className="min-w-0">
          <h1 className="truncate font-display text-3xl font-bold md:text-4xl">
            {title}
          </h1>
          {description ? (
            <p className="mt-1 text-sm text-muted-foreground">{description}</p>
          ) : null}
          {!sport ? (
            <p className="mt-1 truncate text-muted-foreground">
              {watches.length} {watches.length === 1 ? "bevakning" : "bevakningar"} aktiva
              {doneCount > 0 ? ` · ${doneCount} klarmarkerade` : ""}
              {hiddenCount > 0 ? ` · ${hiddenCount} dolda` : ""}
            </p>
          ) : null}
          {!sport ? (
            <div className="mt-3 flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="gap-2"
              disabled={seSweep !== null}
              onClick={() => void runSwedishSweep()}
            >
              <RefreshCw className={`h-4 w-4 ${seSweep ? "animate-spin" : ""}`} />
              {seSweep
                ? `Söker svenska spelsidor ${seSweep.done}/${seSweep.total}`
                : "Sök svenska spelsidor"}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="gap-2"
              disabled={skippedCount === 0}
              onClick={() => {
                clearAllSkips();
                toast.success(
                  skippedCount === 1
                    ? "Det dolda kortet visas igen"
                    : `${skippedCount} dolda kort visas igen`,
                );
              }}
              title={
                skippedCount > 0
                  ? `Visar ${skippedCount} kort som dolts till nästa match`
                  : "Inga kort är dolda just nu"
              }
            >
              <Eye className="h-4 w-4" />
              {skippedCount > 0
                ? `Visa dolda kort igen (${skippedCount})`
                : "Visa dolda kort igen"}
            </Button>
            <Button
              type="button"
              size="sm"
              variant={soundOn ? "default" : "outline"}
              className="gap-2"
              onClick={() => {
                const next = !soundOn;
                setSoundOn(next);
                setAlarmEnabled(next);
                if (next) playAlarmSound();
                toast.success(
                  next
                    ? `Ringklockan på – larmar ${alarmProfile?.default_notify_hours_before ?? 24} h innan matchstart`
                    : "Ringklockan av",
                );
              }}
            >
              {soundOn ? <Bell className="h-4 w-4" /> : <BellOff className="h-4 w-4" />}
              {soundOn ? "Ringklocka på" : "Ringklocka av"}
            </Button>
            </div>
          ) : null}
        </div>
        <div className="flex w-full min-w-0 flex-col items-stretch gap-3 sm:w-auto sm:flex-row sm:items-end sm:justify-end">
          {!sport && watches.length > 0 && (
            <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="min-w-0 rounded-2xl border border-border bg-surface/60 p-3">
                <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                  Dölj
                </p>
                <div className="flex flex-col gap-2">
                  <label className="flex min-w-0 items-center gap-2 text-sm">
                    <Switch checked={hideEmpty} onCheckedChange={changeHideEmpty} />
                    <span className="min-w-0 truncate text-muted-foreground">Utan kommande match</span>
                  </label>
                  <label className="flex min-w-0 items-center gap-2 text-sm">
                    <Switch checked={hideDone} onCheckedChange={changeHideDone} />
                    <span className="min-w-0 truncate text-muted-foreground">Klarmarkerade</span>
                  </label>
                  <label className="flex min-w-0 items-center gap-2 text-sm">
                    <Switch checked={hidePending} onCheckedChange={changeHidePending} />
                    <span className="min-w-0 truncate text-muted-foreground">Pending bett</span>
                  </label>

                </div>
              </div>


              <div className="min-w-0 rounded-2xl border border-border bg-surface/60 p-3">
                <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                  Visa endast
                </p>
                <div className="flex flex-col gap-2">
                  <label className="flex min-w-0 items-center gap-2 text-sm">
                    <Switch checked={onlyDone} onCheckedChange={changeOnlyDone} />

                    <span className="min-w-0 truncate text-muted-foreground">Klarmarkerade</span>
                  </label>
                  <label className="flex min-w-0 items-center gap-2 text-sm">
                    <Switch checked={onlyEmpty} onCheckedChange={changeOnlyEmpty} />
                    <span className="min-w-0 truncate text-muted-foreground">Utan kommande match</span>
                  </label>
                  <label className="flex min-w-0 items-center gap-2 text-sm">
                    <Switch checked={stakeOnly} onCheckedChange={changeStakeOnly} />
                    <span className="min-w-0 truncate text-muted-foreground">Matcher från Stake</span>
                  </label>
                  <label className="flex min-w-0 items-center gap-2 text-sm">
                    <Switch checked={showFinishedBets} onCheckedChange={setShowFinishedBets} />
                    <span className="min-w-0 truncate text-muted-foreground">
                      Avslutade med aktivt bett
                    </span>
                  </label>
                  <label className="flex min-w-0 items-center gap-2 text-sm">
                    <Switch checked={showLiveBets} onCheckedChange={setShowLiveBets} />
                    <span className="min-w-0 truncate text-muted-foreground">
                      Pågående med aktivt bett
                    </span>
                  </label>
                  <label className="flex min-w-0 items-center gap-2 text-sm">
                    <Switch checked={onlyWithBet} onCheckedChange={changeOnlyWithBet} />
                    <span className="min-w-0 truncate text-muted-foreground">
                      Endast kort med aktivt bett
                    </span>
                  </label>
                  <label className="flex min-w-0 items-center gap-2 text-sm">
                    <Switch
                      checked={onlyColorMarked}
                      onCheckedChange={changeOnlyColorMarked}
                    />
                    <span className="min-w-0 text-muted-foreground">
                      Endast färgmarkerade kommande matcher
                    </span>
                  </label>
                </div>
              </div>
            </div>
          )}

          {!sport && (
            <>
              <BulkNotifyDialog count={watches.length} />

              {doneCount > 0 && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="shrink-0 gap-2"
                  disabled={clearDoneMut.isPending}
                  onClick={() => clearDoneMut.mutate()}
                >
                  <CheckCheck className="h-4 w-4" />
                  Rensa alla klarmarkeringar
                </Button>
              )}

              <PdfImportButton className="shrink-0" />
              <Link to="/search" className="shrink-0">
                <Button className="w-full bg-primary text-primary-foreground shadow-glow hover:bg-primary/90 sm:w-auto">
                  <Plus className="mr-2 h-4 w-4" /> Lägg till
                </Button>
              </Link>
            </>
          )}
        </div>

      </div>

      {(watches.length > 0 || !!sport) && (
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setGuessDialogWatch(null);
              setGuessDialogFilter("win");
            }}
            className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition ${
              guessDialogFilter === "win"
                ? "border-emerald-500 bg-emerald-500/20 text-emerald-300"
                : "border-emerald-500/30 bg-emerald-500/10 text-emerald-400 hover:border-emerald-500/60"
            }`}
          >
            <TrendingUp className="h-3.5 w-3.5" /> Vinster ({guessTotals.right})
          </button>
          <button
            type="button"
            onClick={() => {
              setGuessDialogWatch(null);
              setGuessDialogFilter("loss");
            }}
            className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition ${
              guessDialogFilter === "loss"
                ? "border-rose-500 bg-rose-500/20 text-rose-300"
                : "border-rose-500/30 bg-rose-500/10 text-rose-400 hover:border-rose-500/60"
            }`}
          >
            <TrendingDown className="h-3.5 w-3.5" /> Förluster ({guessTotals.wrong})
          </button>
          <button
            type="button"
            onClick={() => setScheduleOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-full border border-primary/40 bg-primary/10 px-3 py-1.5 text-xs font-semibold text-primary transition hover:border-primary"
          >
            <Calendar className="h-3.5 w-3.5" /> Matchtabell ({scheduleRows.length})
          </button>
          {sport ? (
            <button
              type="button"
              onClick={() => setShowFinishedBets((current) => !current)}
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition ${
                showFinishedBets
                  ? "border-primary/60 bg-primary/15 text-primary"
                  : "border-border bg-background/60 text-muted-foreground hover:text-foreground"
              }`}
            >
              <span className="inline-block h-2 w-2 rounded-full bg-emerald-400" />
              Avslutade med aktivt bett ({finishedBetsCount})
            </button>
          ) : null}
          {sport ? (
            <button
              type="button"
              onClick={() => setShowLiveBets((current) => !current)}
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition ${
                showLiveBets
                  ? "border-sky-400/60 bg-sky-400/15 text-sky-300"
                  : "border-border bg-background/60 text-muted-foreground hover:text-foreground"
              }`}
            >
              <span className="inline-block h-2 w-2 animate-pulse rounded-full bg-sky-400" />
              Pågående med aktivt bett ({liveBetsCount})
            </button>
          ) : null}
        </div>
      )}

      {showFinishedBets && sport ? (
        <FinishedBetsPanel
          items={finishedBets}
          watchedNames={buildWatchedNameSet(allWatches)}
          onClose={() => setShowFinishedBets(false)}
          storageKey={finishedBetsStorageKey}
          onVisibleCountChange={setFinishedBetsCount}
        />
      ) : null}

      {showLiveBets && sport ? (
        <FinishedBetsPanel
          items={liveBets}
          watchedNames={buildWatchedNameSet(allWatches)}
          onClose={() => setShowLiveBets(false)}
          storageKey={liveBetsStorageKey}
          onVisibleCountChange={setLiveBetsCount}
          title="Pågående med aktivt bett"
          live
        />
      ) : null}



      <ScheduleTableDialog
        open={scheduleOpen}
        onClose={() => setScheduleOpen(false)}
        rows={scheduleRows}
      />

      <GuessDialog
        filter={guessDialogFilter}
        onClose={() => {
          setGuessDialogFilter(null);
          setGuessDialogWatch(null);
        }}
        matches={
          guessDialogWatch
            ? allGuessMatches.filter((m) => m.watchId === guessDialogWatch)
            : allGuessMatches
        }
      />



      {(watches.length > 0 || Boolean(sport)) && (
        <div className="mb-6 min-w-0">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
            {!sport && (
            <>
            <div className="relative flex-1">
              <SearchIcon className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Sök i mina bevakningar (namn, liga, sport…)"
                aria-label="Sök i mina bevakningar"
                className="h-11 bg-surface pl-11 pr-10 text-base"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery("")}
                  aria-label="Rensa sökning"
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>
            <Select
              value={sortMode}
              onValueChange={changeSortMode}
              aria-label="Sortera bevakningar"
            >
              <SelectTrigger className="h-11 w-full shrink-0 bg-surface sm:w-56">
                <ArrowUpDown className="mr-2 h-4 w-4 text-muted-foreground" />
                <SelectValue placeholder="Sortera" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="next-asc">Tid: kommande match (tidigast)</SelectItem>
                <SelectItem value="next-desc">Tid: kommande match (senast)</SelectItem>
                <SelectItem value="name-asc">Namn A–Ö</SelectItem>
                <SelectItem value="name-desc">Namn Ö–A</SelectItem>
                <SelectItem value="added-desc">Senast tillagd</SelectItem>
              </SelectContent>
            </Select>
            <Select
              value={leagueFilter}
              onValueChange={setLeagueFilter}
              aria-label="Filtrera på liga"
            >
              <SelectTrigger className="h-11 w-full shrink-0 bg-surface sm:w-56">
                <Trophy className="mr-2 h-4 w-4 text-muted-foreground" />
                <SelectValue placeholder="Filtrera liga" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Alla ligor</SelectItem>
                {leagueOptions.map(([league, count]) => (
                  <SelectItem key={league} value={league}>
                    {league} ({count})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select
              value={typeFilter}
              onValueChange={setTypeFilter}
              aria-label="Filtrera på lag eller spelare"
            >
              <SelectTrigger className="h-11 w-full shrink-0 bg-surface sm:w-44">
                <SelectValue placeholder="Lag/Spelare" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Lag & spelare</SelectItem>
                <SelectItem value="team">Endast lag</SelectItem>
                <SelectItem value="player">Endast spelare</SelectItem>
                <SelectItem value="league">Endast ligor</SelectItem>
              </SelectContent>
            </Select>
            </>
            )}
            <Select
              value={withinDays}
              onValueChange={changeWithinDays}
              aria-label="Visa matcher inom angivet antal dagar"
            >
              <SelectTrigger className="h-11 w-full shrink-0 bg-surface sm:w-52">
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
            <Select
              value={withinHours}
              onValueChange={changeWithinHours}
              aria-label="Dölj matcher inom angivet antal timmar"
            >
              <SelectTrigger className="h-11 w-full shrink-0 bg-surface sm:w-52">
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
          {query ? (
            <p className="mt-2 text-xs text-muted-foreground">
              {visibleWatches.length} träff{visibleWatches.length === 1 ? "" : "ar"} för "{query}"
            </p>
          ) : null}
        </div>
      )}




      {sport && (
        <RosterPanel
          sport={sport}
          watchedIds={new Set(allWatches.map((w) => w.external_id))}
          watchedNames={buildWatchedNameSet(allWatches)}
          leagueHighlights={leagueHighlights}
          title={
            sport === "mma"
              ? "Alla MMA-spelare"
              : sport === "tennis"
                ? "Alla tennisspelare"
                : sport === "nba"
                  ? "Alla basketlag"
                  : sport === "boxing"
                    ? "Alla boxare"
                    : "Alla fotbollslag"
          }
          filterLabel={
            sport === "tennis"
              ? "Tour / turnering"
              : sport === "nba"
                ? "Liga / konferens"
                : "Liga / event"
          }
          withinDays={withinDays}
          withinHours={withinHours}
        />
      )}

      {false && sport && tourOptions.length > 0 && (
        <div className="mb-6 min-w-0 rounded-2xl border border-border bg-surface/60 p-3">
          <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
            {sport === "tennis" ? "Tour / turnering" : sport === "nba" ? "Liga / konferens" : "Liga / event"}
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setTour("all")}
              className={`rounded-full border px-3 py-1 text-xs transition ${
                tour === "all"
                  ? "border-primary bg-primary/15 text-primary"
                  : "border-border text-muted-foreground hover:text-foreground"
              }`}
            >
              Alla ({watches.length})
            </button>
            {tourOptions.map(([name, count]) => (
              <button
                key={name}
                type="button"
                onClick={() => setTour(name)}
                className={`rounded-full border px-3 py-1 text-xs transition ${
                  tour === name
                    ? "border-primary bg-primary/15 text-primary"
                    : "border-border text-muted-foreground hover:text-foreground"
                }`}
              >
                {name} ({count})
              </button>
            ))}
          </div>
        </div>
      )}

      {showFinishedBets && !sport && (
        <FinishedBetsPanel
          items={finishedBets}
          watchedNames={buildWatchedNameSet(allWatches)}
          onClose={() => setShowFinishedBets(false)}
          storageKey={finishedBetsStorageKey}
          onVisibleCountChange={setFinishedBetsCount}
        />
      )}

      {showLiveBets && !sport && (
        <FinishedBetsPanel
          items={liveBets}
          watchedNames={buildWatchedNameSet(allWatches)}
          onClose={() => setShowLiveBets(false)}
          storageKey={liveBetsStorageKey}
          onVisibleCountChange={setLiveBetsCount}
          title="Pågående med aktivt bett"
          live
        />
      )}

      {sport ? null : isLoading ? (
        <div className="grid min-w-0 gap-4 md:grid-cols-2">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-40 animate-pulse rounded-2xl bg-surface" />
          ))}
        </div>
      ) : watchesFailed && watches.length === 0 ? (
        <div role="alert" className="rounded-2xl border border-destructive/40 bg-destructive/10 p-6 text-center">
          <p className="font-semibold text-foreground">Bevakningarna kunde inte hämtas</p>
          <p className="mt-1 text-sm text-muted-foreground">
            {watchesError instanceof Error ? watchesError.message : "Ett tillfälligt fel uppstod."}
          </p>
          <Button className="mt-4" variant="outline" onClick={() => void refetchWatches()}>
            Försök igen
          </Button>
        </div>
      ) : watches.length === 0 ? (
        <EmptyState />
      ) : visibleWatches.length === 0 ? (
        <div className="rounded-3xl border border-dashed border-border bg-surface/40 p-8 text-center text-muted-foreground">
          {query
            ? `Inga bevakningar matchar "${query}".`
            : "Alla dina bevakningar är dolda av filtren just nu."}{" "}
          <button
            className="text-primary underline-offset-2 hover:underline"
            onClick={resetAllFilters}
          >
            Visa alla
          </button>
        </div>
      ) : (
        <div className="flex min-w-0 flex-col gap-8">
          {groupedWatches.map((group) => (
            <section key={group.key} className="min-w-0">
              {group.title ? (
                <div className="mb-3 flex items-center gap-3">
                  <h2 className="font-display text-lg font-semibold">{group.title}</h2>
                  <span className="rounded-full border border-border bg-surface/60 px-2 py-0.5 text-xs text-muted-foreground">
                    {group.items.length}
                  </span>
                  <div className="h-px flex-1 bg-border" />
                </div>
              ) : null}
              <div className="grid min-w-0 gap-4 md:grid-cols-2">
                {group.items.map((w) => (
                  <WatchCard
                    key={w.id}
                    watch={w}
                    watchedNames={watchedNames}
                    leagueHighlights={leagueHighlights}
                    onDelete={() => setConfirmDelete({ id: w.id, name: w.name })}
                    onRename={() => {
                      setRenameTarget({ id: w.id, name: w.name });
                      setRenameValue(nameOverrides[w.id] ?? "");
                    }}
                    onToggleDone={() => doneMut.mutate({ id: w.id, is_done: !w.is_done })}
                    togglingDone={doneMut.isPending}
                    onGuessTally={handleGuessTally}
                    onGuessMatches={handleGuessMatches}
                    onOpenGuessDialog={(f) => {
                      setGuessDialogWatch(w.id);
                      setGuessDialogFilter(f);
                    }}
                    onSchedule={handleSchedule}
                    stakeOnly={stakeOnly}
                    onUpcomingStatus={handleUpcomingStatus}
                    onPendingCount={handlePendingCount}
                    onBetCount={handleBetCount}


                    settledView={settled}
                    withinDays={withinDays}
                    withinHours={withinHours}
                    winCount={winStatsByWatch.get(w.id)?.wins ?? 0}
                    maxWinCount={globalMaxWins}
                    winGlow={glowIds.has(w.id)}
                    lossCount={winStatsByWatch.get(w.id)?.losses ?? 0}

                  />
                ))}
              </div>
            </section>
          ))}
          {visibleLimit < visibleWatches.length ? (
            <div ref={loadMoreRef} className="h-8" aria-hidden="true" />
          ) : null}
        </div>
      )}

      <Dialog open={!!renameTarget} onOpenChange={(open) => !open && setRenameTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Ändra visningsnamn</DialogTitle>
            <DialogDescription>
              Namnet visas bara för dig och sparas lokalt i din webbläsare — det
              skickas aldrig till databasen, så krypteringen påverkas inte.
            </DialogDescription>
          </DialogHeader>
          <Input
            value={renameValue}
            onChange={(e) => setRenameValue(e.target.value)}
            placeholder={renameTarget?.name ?? "Namn"}
          />
          <DialogFooter className="gap-2">
            <Button
              variant="outline"
              onClick={() => {
                if (renameTarget) saveRename(renameTarget.id, "");
                setRenameTarget(null);
              }}
            >
              Återställ
            </Button>
            <Button
              onClick={() => {
                if (renameTarget) saveRename(renameTarget.id, renameValue);
                setRenameTarget(null);
              }}
            >
              Spara
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>



      <Dialog open={!!confirmDelete} onOpenChange={(open) => !open && setConfirmDelete(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Ta bort bevakning?</DialogTitle>
            <DialogDescription>
              Är du säker på att du vill ta bort <span className="font-semibold text-foreground">{confirmDelete?.name}</span>?
              Detta går inte att ångra.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setConfirmDelete(null)}>
              Avbryt
            </Button>
            <Button
              variant="destructive"
              disabled={removeMut.isPending}
              onClick={() => {
                if (!confirmDelete) return;
                removeMut.mutate(confirmDelete.id);
                setConfirmDelete(null);
              }}
            >
              {removeMut.isPending ? "Tar bort..." : "Ta bort"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function EmptyState() {
  return (
    <div className="rounded-3xl border border-dashed border-border bg-surface/40 p-12 text-center">
      <Trophy className="mx-auto h-10 w-10 text-muted-foreground" />
      <h2 className="mt-4 font-display text-xl font-semibold">
        Inga bevakningar än
      </h2>
      <p className="mx-auto mt-2 max-w-md text-muted-foreground">
        Sök efter ditt lag eller din favoritspelare och lägg till dem. Du får mail
        automatiskt innan varje match.
      </p>
      <Link to="/search" className="mt-6 inline-block">
        <Button className="bg-primary text-primary-foreground hover:bg-primary/90">
          <Plus className="mr-2 h-4 w-4" /> Hitta lag & spelare
        </Button>
      </Link>
    </div>
  );
}

function formatDate(ts: string | null) {
  if (!ts) return "Datum ej bekräftat";
  return new Date(ts).toLocaleString("sv-SE", { dateStyle: "medium", timeStyle: "short" });
}

/** Kompakt datumrad för kommande match-rutan – lika sportsidornas kort. */
function formatMatchDate(ts: string | null) {
  if (!ts) return "";
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return "";
  return new Intl.DateTimeFormat("sv-SE", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).format(d);
}

const CARD_COLORS: { id: string; label: string; swatch: string; card: string }[] = [
  { id: "amber", label: "Gul", swatch: "bg-amber-400", card: "border-amber-400/60 bg-amber-400/10 ring-1 ring-amber-400/30" },
  { id: "sky", label: "Blå", swatch: "bg-sky-400", card: "border-sky-400/60 bg-sky-400/10 ring-1 ring-sky-400/30" },
  { id: "violet", label: "Lila", swatch: "bg-violet-400", card: "border-violet-400/60 bg-violet-400/10 ring-1 ring-violet-400/30" },
  { id: "emerald", label: "Grön", swatch: "bg-emerald-400", card: "border-emerald-400/60 bg-emerald-400/10 ring-1 ring-emerald-400/30" },
  { id: "rose", label: "Rosa", swatch: "bg-rose-400", card: "border-rose-400/60 bg-rose-400/10 ring-1 ring-rose-400/30" },
  { id: "orange", label: "Orange", swatch: "bg-orange-400", card: "border-orange-400/60 bg-orange-400/10 ring-1 ring-orange-400/30" },
];


function useCardColor(watchId: string) {
  const key = `mp:cardColor:${watchId}`;
  const [state, setState] = useState<{ value: string | null; setAt: number }>({
    value: null,
    setAt: 0,
  });

  const read = (): { value: string | null; setAt: number } => {
    try {
      const raw = window.localStorage.getItem(key);
      if (!raw) return { value: null, setAt: 0 };
      let value: string | null = null;
      let setAt = 0;
      if (raw.startsWith("{")) {
        const parsed = JSON.parse(raw) as { value?: string; setAt?: number };
        value = parsed.value ?? null;
        setAt = parsed.setAt ?? 0;
      } else {
        // legacy value without timestamp – treat as expired
        window.localStorage.removeItem(key);
        return { value: null, setAt: 0 };
      }
      if (!value || Date.now() - setAt > CARD_COLOR_TTL_MS) {
        window.localStorage.removeItem(key);
        return { value: null, setAt: 0 };
      }
      return { value, setAt };
    } catch {
      return { value: null, setAt: 0 };
    }
  };

  useEffect(() => {
    setState(read());
    const timer = window.setInterval(() => setState(read()), 60_000);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const update = (next: string | null) => {
    const at = next ? Date.now() : 0;
    setState({ value: next, setAt: at });
    try {
      if (next) window.localStorage.setItem(key, JSON.stringify({ value: next, setAt: at }));
      else window.localStorage.removeItem(key);
    } catch {
      /* ignore */
    }
    // Listan läser markeringarna i ett svep och måste veta när något ändras.
    window.dispatchEvent(new CustomEvent(CARD_COLOR_EVENT, { detail: { key, value: next } }));
  };
  return [state.value, update, state.setAt] as const;
}

/** Tickande "nu"-klocka så en nedräkning uppdateras live. Körs bara när aktiv. */
function useNowTick(active: boolean, intervalMs = 30_000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    setNow(Date.now());
    const t = window.setInterval(() => setNow(Date.now()), intervalMs);
    return () => window.clearInterval(t);
  }, [active, intervalMs]);
  return now;
}


function useMatchColor(event: ColorEvent) {
  const key = `mp:matchColor:${matchColorKey(event)}`;
  // Äldre markeringar sparades på match-id — läs dem så att inget val tappas.
  const legacyKey = event.external_id ? `mp:matchColor:${event.external_id}` : null;
  const [color, setColor] = useState<string | null>(null);
  const [setAt, setSetAt] = useState(0);
  const lastSetAtRef = useRef(0);

  const read = () => {
    try {
      let raw = window.localStorage.getItem(key);
      if (!raw) {
        // Matchen kan ha bytt källa (annat lagnamn/tid) — flytta över markeringen.
        const alias = findStoredMatchColorKey(event);
        const aliasRaw = alias ? window.localStorage.getItem(alias) : null;
        if (alias && aliasRaw) {
          window.localStorage.setItem(key, aliasRaw);
          if (alias !== key) window.localStorage.removeItem(alias);
          raw = aliasRaw;
        }
      }
      if (!raw) return null;
      let value: string | null = raw;
      let setAt = 0;
      if (raw.startsWith("{")) {
        const parsed = JSON.parse(raw) as { value?: string; setAt?: number };
        value = parsed.value ?? null;
        setAt = parsed.setAt ?? 0;
      } else {
        window.localStorage.removeItem(key);
        return null;
      }
      if (!value) {
        window.localStorage.removeItem(key);
        return null;
      }
      // Endast blå markering upphör efter 24 timmar — lila består tills den släcks.
      if (value === "blue" && Date.now() - setAt > MATCH_COLOR_TTL_MS) {
        window.localStorage.removeItem(key);
        return null;
      }
      lastSetAtRef.current = setAt;
      return value;
    } catch {
      return null;
    }
  };

  useEffect(() => {
    setColor(read());
    setSetAt(lastSetAtRef.current);
    const sync = (event: Event) => {
      const detail = (event as CustomEvent<{ key: string; value: string | null }>).detail;
      if (detail?.key === key) {
        setColor(detail.value);
        setSetAt(detail.value ? Date.now() : 0);
      }
    };
    window.addEventListener("matchping:match-color", sync);
    const timer = window.setInterval(() => {
      lastSetAtRef.current = 0;
      const next = read();
      setColor(next);
      setSetAt(next ? lastSetAtRef.current : 0);
    }, 30_000);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("matchping:match-color", sync);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const update = (next: string | null) => {
    setColor(next);
    setSetAt(next ? Date.now() : 0);
    try {
      if (next) window.localStorage.setItem(key, JSON.stringify({ value: next, setAt: Date.now() }));
      else window.localStorage.removeItem(key);
      if (legacyKey) window.localStorage.removeItem(legacyKey);
    } catch {
      /* ignore */
    }
    window.dispatchEvent(
      new CustomEvent("matchping:match-color", { detail: { key, value: next } }),
    );
  };
  return [color, update, setAt] as const;
}

const MATCH_BLUE_CLASS = "border-sky-400/60 bg-sky-400/10 ring-1 ring-sky-400/30";
const MATCH_PURPLE_CLASS = "border-purple-400/60 bg-purple-400/10 ring-1 ring-purple-400/30";

/** Ram-klass för en matchfärg (blå/lila), tom sträng när ingen markering finns. */
function matchColorClass(color: string | null): string {
  if (color === "blue") return MATCH_BLUE_CLASS;
  if (color === "purple") return MATCH_PURPLE_CLASS;
  return "";
}

/** Live-nedräkning för den blå/lila markeringen på en matchruta. */
function MatchColorCountdown({
  setAt,
  color,
  className = "",
}: {
  setAt: number;
  color?: string | null;
  className?: string;
}) {
  const [, tick] = useState(0);
  useEffect(() => {
    if (!setAt) return;
    const t = window.setInterval(() => tick((n) => n + 1), 30_000);
    return () => window.clearInterval(t);
  }, [setAt]);
  // Lila markeringen upphör aldrig, så ingen nedräkning visas för den.
  if (!setAt || color === "purple") return null;
  const remaining = MATCH_COLOR_TTL_MS - (Date.now() - setAt);
  if (remaining <= 0) return null;
  const totalMin = Math.floor(remaining / 60_000);
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  const label = h >= 1 ? `${h}t ${m}m` : `${m}m`;
  const purple = color === "purple";
  return (
    <span
      title={`Markeringen på matchen försvinner automatiskt om ${label}`}
      className={`pointer-events-none shrink-0 whitespace-nowrap rounded-full px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider ring-1 ${
        purple
          ? "bg-purple-500/20 text-purple-300 ring-purple-400/40"
          : "bg-sky-500/20 text-sky-300 ring-sky-400/40"
      } ${className}`}
    >
      {label} kvar
    </span>
  );
}

function MatchColorButton({
  event,
  className = "",
}: {
  event: ColorEvent;
  className?: string;
}) {
  const [color, setColor] = useMatchColor(event);

  // Cykeln är: ingen färg → blå → lila → ingen färg.
  const nextColor = color === null ? "blue" : color === "blue" ? "purple" : null;
  const active = color === "blue" || color === "purple";

  return (
    <Button
      size="icon"
      variant="ghost"
      className={`h-9 w-9 transition ${color === "blue" ? "text-sky-400" : color === "purple" ? "text-purple-400" : "text-muted-foreground hover:text-sky-400"} ${className}`}
      title={
        color === "blue"
          ? "Byt till lila markering (klicka)"
          : color === "purple"
            ? "Ta bort markeringen (klicka)"
            : "Markera matchen blå (klicka)"
      }
      aria-label={
        color === "blue"
          ? "Byt till lila markering"
          : color === "purple"
            ? "Ta bort markeringen"
            : "Markera matchen blå"
      }
      onContextMenu={(ev) => ev.preventDefault()}
      onClick={(ev) => {
        ev.stopPropagation();
        setColor(nextColor);
      }}
    >
      <Palette className="h-5 w-5" />
    </Button>
  );
}


function ScheduleListRow({
  event,
  watch,
  isTarget,
  hajperEventUrlFn,
  stakeEventUrlFn,
  leagueHighlights,
}: {
  event: UpcomingEvent;
  watch: Watch;
  isTarget: boolean;
  hajperEventUrlFn: HajperEventUrlResolver;
  stakeEventUrlFn?: UrlResolver;
  leagueHighlights: readonly LeagueHighlight[];
}) {
  const [matchColor, , matchColorSetAt] = useMatchColor(event);
  const [cardSettings] = useCardSettings(watch.id);
  const { data: bets } = useBetsForWatch(watch.id);
  const bet = findBetForEvent(bets as Bet[] | undefined, event);
  const isLeague = watch.entity_type === "league";
  const leagueMembersGreen = isLeagueMemberHighlighted(
    event.league ?? (isLeague ? watch.name : watch.league),
    event.sport ?? watch.sport,
    leagueHighlights,
    { home: event.home, away: event.away, event_name: event.event_name },
  );
  // Slot 1/2 måste alltid följa de riktiga hemma-/bortafälten. Matchrubriken
  // kan visa lagen i motsatt ordning (särskilt vid "@") och får därför inte
  // styra vilken delad bett-slot knappen använder.
  const sides = [
    { key: "home" as const, name: event.home ?? "" },
    { key: "away" as const, name: event.away ?? "" },
  ].filter((side) => side.name);
  return (
    <li
      ref={(el) => {
        if (isTarget && el) {
          window.setTimeout(
            () => el.scrollIntoView({ behavior: "smooth", block: "center" }),
            120,
          );
        }
      }}
      className={`flex flex-wrap items-center justify-between gap-x-3 gap-y-2 px-4 py-3 text-base transition-colors ${
        isTarget ? "bg-primary/20 ring-2 ring-inset ring-primary" : ""
      } ${matchColorClass(matchColor)} relative`}
    >
      {matchColor && (
        <MatchColorCountdown setAt={matchColorSetAt} color={matchColor} className="absolute right-2 top-1 z-20" />
      )}
      {isTarget && (
        <span className="w-full text-xs font-semibold uppercase tracking-wider text-primary">
          Vald match
        </span>
      )}
      <div className="flex min-w-0 w-full flex-col gap-1.5">
        {sides.map((side, index) => (
          <div
            key={`${side.name}-${index}`}
            className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2"
          >
            <MarkedText name={side.name} className="min-w-0">
              <CopyableName
                name={side.name}
                className={`min-w-0 text-lg font-medium ${leagueMembersGreen ? LEAGUE_MEMBER_NAME_CLASS : "text-foreground"}`}
              />
            </MarkedText>
            <span className="flex shrink-0 items-center gap-1">
              {!cardSettings.hideNameColorButtons && <NameColorButton name={side.name} />}
              <NameBlockButton name={side.name} />

              <LongPressInstagramButton
                subject={side.name}
                size="md"
                stopPropagation
                title={`Öppna ${side.name} på Instagram`}
                ariaLabel={`Öppna ${side.name} på Instagram`}
                onClick={() =>
                  openInstagram({
                    name: side.name,
                    entity_type: isLeague ? "team" : watch.entity_type,
                    league: watch.league ?? null,
                  } as Pick<Watch, "name" | "entity_type" | "league">)
                }
              />
              {isLeague && side.name && (
                <SideBetButton
                  watch={watch}
                  event={event}
                  bet={bet}
                  sideName={side.name}
                  slot={side.key === "home" ? 1 : 2}
                  guessOutcome={null}
                />
              )}
            </span>
          </div>
        ))}
      </div>

      <div className="flex flex-wrap items-center justify-end gap-2">
        <span className="font-mono text-sm text-muted-foreground">
          {event.timestamp
            ? new Date(event.timestamp).toLocaleString("sv-SE", {
                day: "2-digit",
                month: "short",
                hour: "2-digit",
                minute: "2-digit",
              })
            : "Tid saknas"}
        </span>
        <Button
          size="icon"
          variant="ghost"
          className="h-9 w-9 shrink-0 text-muted-foreground hover:text-amber-400"
          title="Spela på matchen"
          aria-label={`Öppna ${event.event_name || `${event.home} vs ${event.away}`} hos bookmaker`}
          onPointerEnter={() =>
            prefetchMatchLink(
              hajperLinkRequest(watch, event, hajperEventUrlFn, stakeEventUrlFn),
            )
          }
          onTouchStart={() =>
            prefetchMatchLink(
              hajperLinkRequest(watch, event, hajperEventUrlFn, stakeEventUrlFn),
            )
          }
          onClick={() => openHajper(watch, event, hajperEventUrlFn, stakeEventUrlFn)}
        >
          <Ticket className="h-5 w-5" />
        </Button>
        <MatchColorButton event={event} />
        <MatchNotifyButton watch={watch} event={event} className="h-9 w-9" />
        <LeagueBetCell watch={watch} event={event} bet={bet} />
        {!isLeague && <ScheduleBetCell watch={watch} event={event} bet={bet} />}
      </div>
    </li>
  );
}

/**
 * Hittar bettet för en match. Matchens id kan byta när källan byts eller när
 * matchen flyttas mellan "Kommande match" och matchtabellen — därför faller vi
 * tillbaka på deltagarna + speldagen så att bett-knapparna alltid lyser för den
 * match man redan lagt bett på.
 */
export function findBetForEvent(bets: Bet[] | undefined, event: UpcomingEvent): Bet | undefined {
  const list = bets ?? [];
  const exact = list.find((b) => b.event_external_id === event.external_id);
  if (exact) return exact;
  const identity = eventParticipantsIdentity(event);
  if (!identity.includes("|")) return undefined;
  const target = event.timestamp ? Date.parse(event.timestamp) : NaN;
  return list.find((b) => {
    const betIdentity = eventParticipantsIdentity({
      home: b.home ?? "",
      away: b.away ?? "",
    } as UpcomingEvent);
    if (betIdentity !== identity) return false;
    const betTime = b.event_time ? Date.parse(b.event_time) : NaN;
    if (!Number.isFinite(target) || !Number.isFinite(betTime)) return true;
    return Math.abs(betTime - target) <= 72 * 60 * 60 * 1000;
  });
}

/**
 * Liga-bettet (slot 3) ska följa matchen även när den byts ut ur "Kommande
 * match" och hamnar i matchtabellen — knappen visas därför på varje rad för
 * liga-bevakningar och lyser om bettet redan finns på matchen.
 */
function LeagueBetCell({
  watch,
  event,
  bet,
  compact = false,
  force = false,
}: {
  watch: Watch;
  event: UpcomingEvent;
  bet?: Bet | null;
  compact?: boolean;
  /** Visa liga-bett även på kort som inte är ligor (t.ex. UFC-kortets egen källa). */
  force?: boolean;
}) {
  if (!force && watch.entity_type !== "league") return null;
  if (!event.home && !event.away) return null;
  return (
    <SideBetButton
      watch={watch}
      event={event}
      bet={bet ?? undefined}
      sideName={watch.name}
      slot={3}
      label="Liga-bett"
      compact={compact}
      guessOutcome={
        bet?.outcome === "win" || bet?.outcome === "loss" ? bet.outcome : null
      }
    />
  );
}



function MobileScheduleCard({

  watch,
  event,
  time,
  now,
  onJump,
}: {
  watch: Watch;
  event: UpcomingEvent;
  time: number | null;
  now: number;
  onJump: (w: Watch, e: UpcomingEvent) => void;
}) {
  const [matchColor, , matchColorSetAt] = useMatchColor(event);
  const past = time != null && time <= now;
  const { data: bets } = useBetsForWatch(watch.id);
  const bet = findBetForEvent(bets as Bet[] | undefined, event);
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => onJump(watch, event)}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") onJump(watch, event);
      }}
      className={`cursor-pointer rounded-lg border border-border bg-surface/50 p-3 transition-colors hover:border-primary/50 ${past ? "text-muted-foreground" : ""} ${matchColorClass(matchColor)} relative`}
    >
      {matchColor && (
        <MatchColorCountdown setAt={matchColorSetAt} color={matchColor} className="absolute right-2 top-1 z-20" />
      )}
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-sm text-muted-foreground">
            {event.timestamp ? formatDate(event.timestamp) : "Tid saknas"}
          </p>
          <div className="mt-1">
            <ScheduleMatchSides watch={watch} event={event} bet={bet} size="base" upcoming />
          </div>
          <p className="mt-1 flex flex-wrap items-center gap-1 break-words text-sm text-muted-foreground">
            <CopyableName name={watch.name} className="text-muted-foreground" />
            {event.league ? (
              <>
                <span>·</span>
                <CopyableName name={event.league} className="text-muted-foreground" />
              </>
            ) : null}
          </p>

        </div>
        <div className="flex shrink-0 flex-wrap items-center justify-end gap-1" onClick={(e) => e.stopPropagation()}>
          <MatchColorButton event={event} />
          <MatchNotifyButton watch={watch} event={event} />
          <LeagueBetCell watch={watch} event={event} bet={bet} />
        </div>
      </div>
    </div>
  );
}

function ScheduleTableRow({
  watch,
  event,
  time,
  now,
  onJump,
}: {
  watch: Watch;
  event: UpcomingEvent;
  time: number | null;
  now: number;
  onJump: (w: Watch, e: UpcomingEvent) => void;
}) {
  const [matchColor, , matchColorSetAt] = useMatchColor(event);
  const past = time != null && time <= now;
  const { data: bets } = useBetsForWatch(watch.id);
  const bet = findBetForEvent(bets as Bet[] | undefined, event);
  return (
    <tr
      onClick={() => onJump(watch, event)}
      className={`cursor-pointer border-b border-border/60 align-top transition-colors hover:bg-surface/60 ${past ? "text-muted-foreground" : ""} ${matchColorClass(matchColor)}`}
    >
      <td className="whitespace-nowrap py-2 pr-3 text-sm">
        {event.timestamp ? formatDate(event.timestamp) : "Tid saknas"}
      </td>
      <td className="py-2 pr-3" onClick={(e) => e.stopPropagation()}>
        <span className="flex items-center gap-1">
          <MatchColorButton event={event} />
          {matchColor && <MatchColorCountdown setAt={matchColorSetAt} color={matchColor} />}
          <MatchNotifyButton watch={watch} event={event} />
          <LeagueBetCell watch={watch} event={event} bet={bet} />
        </span>
      </td>
      <td className="py-2 pr-3 text-sm font-semibold text-foreground">
        <CopyableName name={watch.name} className="font-semibold text-foreground" />
      </td>

      <td className="py-2 pr-3">
        <ScheduleMatchSides watch={watch} event={event} bet={bet} upcoming />
        {past &&
        (typeof event.home_score === "number" ||
          typeof event.away_score === "number") ? (
          <span className="ml-2 text-sm">
            ({event.home_score ?? "-"}–{event.away_score ?? "-"})
          </span>
        ) : null}
      </td>
      <td className="py-2 pr-3 text-sm">
        {event.league ? <CopyableName name={event.league} className="text-sm text-foreground" /> : "—"}
      </td>

    </tr>
  );
}


function SkipCardButton({ watch, nextTimestamp }: { watch: Watch; nextTimestamp: string | null }) {
  const { until, skip, clear } = useSkipUntil(watch.id);
  const target = nextTimestamp ? Date.parse(nextTimestamp) : NaN;
  const canSkip = Number.isFinite(target) && target > Date.now();
  const active = until !== null;
  if (active) {
    return (
      <Button
        size="icon"
        variant="ghost"
        title="Visa kortet igen"
        aria-label="Visa kortet igen"
        onClick={() => {
          clear();
          toast.success("Kortet visas igen");
        }}
        className="h-9 w-9 text-amber-400 sm:h-10 sm:w-10"
      >
        <EyeOff className="h-5 w-5" />
      </Button>
    );
  }
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button
          size="icon"
          variant="ghost"
          disabled={!canSkip}
          title={
            canSkip
              ? "Dölj kortet tills kommande match har startat"
              : "Ingen kommande match att hoppa över"
          }
          aria-label="Dölj kortet tills matchen har startat"
          className="h-9 w-9 text-muted-foreground hover:text-amber-400 sm:h-10 sm:w-10"
        >
          <EyeOff className="h-5 w-5" />
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Dölja kortet?</AlertDialogTitle>
          <AlertDialogDescription>
            {Number.isFinite(target)
              ? `Kortet döljs tills kommande matchen har startat (${new Date(target).toLocaleString("sv-SE", { dateStyle: "short", timeStyle: "short" })}). Du kan visa det igen med knappen "Visa dolda kort igen".`
              : "Kortet döljs tills kommande matchen har startat. Du kan visa det igen med knappen \"Visa dolda kort igen\"."}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Avbryt</AlertDialogCancel>
          <AlertDialogAction
            onClick={() => {
              skip(target);
              toast.success(
                `Kortet döljs till ${new Date(target).toLocaleString("sv-SE", { dateStyle: "short", timeStyle: "short" })}`,
              );
            }}
          >
            Dölj kortet
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

function WatchCard({
  watch,
  watchedNames,
  leagueHighlights,
  onDelete,
  onRename,
  onToggleDone,
  togglingDone,
  onGuessTally,
  onGuessMatches,
  onOpenGuessDialog,
  onSchedule,
  stakeOnly = false,
  onUpcomingStatus,
  onPendingCount,
  onBetCount,
  settledView,
  withinDays,
  withinHours,
  winCount,
  maxWinCount,
  winGlow,
  lossCount,
}: {
  settledView?: "win" | "loss";
  withinDays?: string;
  withinHours?: string;
  winCount?: number;
  maxWinCount?: number;
  winGlow?: boolean;
  lossCount?: number;


  watch: Watch;
  watchedNames: Set<string>;
  leagueHighlights: readonly LeagueHighlight[];
  onDelete: () => void;
  onRename?: () => void;
  onToggleDone: () => void;
  togglingDone: boolean;
  onGuessTally?: (id: string, tally: { right: number; wrong: number }) => void;
  onGuessMatches?: (id: string, matches: GuessMatch[]) => void;
  onOpenGuessDialog?: (filter: "win" | "loss") => void;
  onSchedule?: (id: string, events: UpcomingEvent[]) => void;
  /** Endast matcher från stake.com – biljetten pekar också dit. */
  stakeOnly?: boolean;
  onUpcomingStatus?: (id: string, nextTime: number | null) => void;
  onPendingCount?: (id: string, pending: number) => void;
  onBetCount?: (id: string, count: number) => void;

}) {
  const [clockNow, setClockNow] = useState(() => Date.now());
  const [cardColor, setCardColor] = useCardColor(watch.id);
  const [cardSettings, updateCardSettings] = useCardSettings(watch.id);
  const cardQc = useQueryClient();
  const setCalSyncFn = useServerFn(setWatchCalendarSync);
  const calendarSync = watch.calendar_sync !== false;
  const calSyncMut = useMutation({
    mutationFn: (v: boolean) => setCalSyncFn({ data: { id: watch.id, calendar_sync: v } }),
    onSuccess: () => {
      cardQc.invalidateQueries({ queryKey: ["watches"] });
      cardQc.invalidateQueries({ queryKey: ["calendar-watches"] });
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Fel"),
  });
  const setCalAlarmFn = useServerFn(setWatchCalendarAlarm);
  const calendarAlarm =
    typeof watch.calendar_alarm_minutes === "number" ? watch.calendar_alarm_minutes : 360;
  const calAlarmMut = useMutation({
    mutationFn: (minutes: number) => setCalAlarmFn({ data: { id: watch.id, minutes } }),
    onSuccess: (_r, minutes) => {
      cardQc.invalidateQueries({ queryKey: ["watches"] });
      cardQc.invalidateQueries({ queryKey: ["calendar-watches"] });
      toast.success(
        minutes === 0
          ? "Ingen påminnelse i kalendern"
          : `Påminnelse ${minutes >= 60 ? `${minutes / 60} h` : `${minutes} min`} innan matchstart`,
      );
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Fel"),
  });



  const [rememberedEvents, setRememberedEvents] = useState<UpcomingEvent[]>([]);
  const isMma = watch.external_id.startsWith(MMA_PREFIX);
  const isManualMma = watch.external_id.startsWith(MANUAL_MMA_PREFIX);
  // Ligor som läggs till från sportlistorna har lokala sport-prefix medan
  // sökresultat använder `league:`. Typen i bevakningen är den gemensamma och
  // tillförlitliga signalen för samtliga vägar in i Mina bevakningar.
  const isLeague = watch.entity_type === "league";
  const leagueMembersGreen = isLeagueMemberHighlighted(
    isLeague ? watch.name : watch.league,
    watch.sport,
    leagueHighlights,
    { event_name: isLeague ? undefined : watch.name },
  );
  const providerId = isMma
    ? watch.external_id.slice(MMA_PREFIX.length)
    : isLeague
      ? watch.external_id.startsWith(LEAGUE_PREFIX)
        ? watch.external_id.slice(LEAGUE_PREFIX.length)
        : watch.external_id
      : watch.external_id;
  const recFn = useServerFn(getRecentForTeam);
  const recMmaFn = useServerFn(getRecentForFighterMma);
  const upMmaFn = useServerFn(getUpcomingForFighterMma);
  const recLeagueFn = useServerFn(getRecentForLeague);
  const hajperEventUrlFn = useServerFn(getHajperEventUrl);
  const stakeEventUrlFn = useServerFn(getStakeEventUrl) as unknown as UrlResolver;
  const reliableScheduleFn = useServerFn(getReliableSchedule);
  const matchResultsFn = useServerFn(getMatchResults);
  const hajperScheduleFn = useServerFn(getHajperSchedule);
  const stakeScheduleFn = useServerFn(getStakeSchedule);

  const betsFn = useServerFn(listBetsForWatch);

  const upcomingKey = [
    "upcoming",
    "reliable-v5",
    watch.id,
    watch.name,
    watch.league,
    watch.country,
    watch.sport,
    stakeOnly ? "stake-only" : "all-sources",
  ];
  const { data: upcoming, isSuccess: upcomingSucceeded } = useQuery({
    queryKey: upcomingKey,
    queryFn: async () => {
      if (isManualMma) return [] as UpcomingEvent[];
      const schedulePayload = {
        watchId: watch.id,
        entityType: watch.entity_type,
        name: watch.name,
        league: watch.league,
        country: watch.country,
        sport: watch.sport,
        limit: 20,
      };
      if (stakeOnly) {
        // Stake-läget: enbart stake.com. Hittas ingen match där ska kortet
        // rapportera tomt, så inga andra källor eller minnen används.
        const nowTs = Date.now();
        const stake = dedupeEvents(
          (await stakeScheduleFn({ data: schedulePayload })) as UpcomingEvent[],
        );
        return stake.filter((e) => !e.timestamp || Date.parse(e.timestamp) > nowTs);
      }
      // Låt sidans samlade snabbhämtning gå först så att alla kort får
      // sina matcher direkt; de långsamma spelsidorna fyller på efteråt.
      await waitForQuickSweep();
      // Fråga både den samlade källkedjan och Hajper direkt, och slå ihop.
      const [reliable, direct] = await Promise.all([
        reliableScheduleFn({ data: schedulePayload }).catch(() => [] as UpcomingEvent[]),
        (hajperScheduleFn({ data: schedulePayload }) as Promise<UpcomingEvent[]>).catch(
          () => [] as UpcomingEvent[],
        ),
      ]);
      const nowMs = Date.now();
      const hajper = dedupeEvents([...(reliable ?? []), ...((direct ?? []) as UpcomingEvent[])])
        .filter((e) => !e.timestamp || Date.parse(e.timestamp) > nowMs);

      // Ett tomt svar får aldrig radera matcher som kortet redan visar.
      const previous = cardQc.getQueryData<UpcomingEvent[]>(upcomingKey) ?? [];
      let found = hajper;
      if (found.length === 0 && isMma) {
        // MMA fighters are often missing from Hajper — fall back to sports data.
        found = ((await upMmaFn({ data: { fighterId: providerId } }).catch(
          () => [] as UpcomingEvent[],
        )) ?? []) as UpcomingEvent[];
      }
      // Hämtade matcher låses fast tills de har startat.
      return lockSchedule(watch.id, [...found, ...previous]);
    },
    // Visa sparade (låsta) matcher direkt efter omladdning; hämtningen
    // körs ändå direkt i bakgrunden och slår ihop nya matcher.
    initialData: () => {
      if (isManualMma || stakeOnly) return undefined;
      const locked = readLockedSchedule(watch.id);
      return locked.length ? locked : undefined;
    },
    initialDataUpdatedAt: 0,
    staleTime: 30_000,
    gcTime: 60 * 60_000,
    retry: 3,
    retryDelay: (i) => Math.min(1000 * 2 ** i, 8000),
    refetchOnWindowFocus: false,
    refetchOnReconnect: true,
    refetchInterval: 60_000,
    placeholderData: (prev) => prev,
  });
  // Sparade matcher som kommer in från sidans samlade hämtning visas direkt.
  const upcomingKeyRef = useRef(upcomingKey);
  upcomingKeyRef.current = upcomingKey;
  useEffect(() => {
    if (isManualMma || stakeOnly) return;
    const apply = () => {
      const locked = readLockedSchedule(watch.id);
      if (!locked.length) return;
      cardQc.setQueryData<UpcomingEvent[]>(upcomingKeyRef.current, (prev) => {
        const merged = dedupeEvents([...(prev ?? []), ...locked]);
        return JSON.stringify(prev) === JSON.stringify(merged) ? prev : merged;
      });
    };
    const onLocked = (e: Event) => {
      if ((e as CustomEvent<{ watchId: string }>).detail?.watchId === watch.id) apply();
    };
    // Direkt vid montering: en cachepost från serverrenderingen kan annars
    // skugga initialData så att sparade matcher inte visas efter omladdning.
    apply();
    window.addEventListener(LOCKED_SCHEDULE_EVENT, onLocked);
    return () => window.removeEventListener(LOCKED_SCHEDULE_EVENT, onLocked);
  }, [watch.id, isManualMma, stakeOnly, cardQc]);
  const { data: recent } = useQuery({
    queryKey: ["recent", watch.external_id],
    queryFn: () => {
      if (isManualMma) return Promise.resolve([] as UpcomingEvent[]);
      if (isLeague) return recLeagueFn({
        data: { leagueId: providerId, name: watch.name, sport: watch.sport },
      });
      return isMma
        ? recMmaFn({ data: { fighterId: providerId } })
        : recFn({
            data: {
              teamId: providerId,
              name: watch.name,
              league: watch.league,
              sport: watch.sport,
            },
          });
    },
    staleTime: 60_000,
    gcTime: 60 * 60_000,
    retry: 3,
    retryDelay: (i) => Math.min(1000 * 2 ** i, 8000),
    refetchOnWindowFocus: false,
    refetchOnReconnect: true,
    refetchInterval: 5 * 60_000,
    placeholderData: (prev) => prev,
  });
  const upsertForMigration = useServerFn(upsertBet);
  const { data: bets, isSuccess: betsSucceeded } = useQuery({
    queryKey: ["bets", watch.id],
    queryFn: async () => {
      const rows = (await betsFn({ data: { watchlist_id: watch.id } })) as Bet[];
      // One-time upgrade: re-save any legacy plaintext rows as encrypted.
      const legacy = rows.filter(
        (r) =>
          !r.enc &&
          (r.pick_side ||
            r.favorite_side ||
            r.note ||
            r.stake != null ||
            r.payout != null ||
            r.outcome !== "pending"),
      );
      for (const r of legacy) {
        const secret = {
          outcome: r.outcome,
          stake: r.stake,
          payout: r.payout,
          note: r.note,
          pick_side: r.pick_side,
          favorite_side: r.favorite_side,
        };
        const enc = await encryptSecret(secret);
        if (!enc) break;
        await upsertForMigration({
          data: {
            watchlist_id: r.watchlist_id,
            event_external_id: r.event_external_id,
            event_time: r.event_time,
            home: r.home,
            away: r.away,
            league: r.league,
            ...secret,
            enc,
          },
        }).catch(() => undefined);
        r.enc = enc;
      }
      return decryptBetRows(rows);
    },
    staleTime: 30_000,
  });

  const betMap = useMemo(() => {
    const m = new Map<string, Bet>();
    for (const b of (bets ?? []) as Bet[]) m.set(b.event_external_id, b);
    return m;
  }, [bets]);

  // Bett hittas i första hand på match-id. Byter datakällan id (samma match kan
  // komma från flera källor) matchas bettet i stället på lagnamn + datum, så att
  // valen aldrig försvinner från kortet.
  const findBet = useMemo(() => {
    const pairFor = (home?: string | null, away?: string | null) =>
      [normalizeBetName(home ?? ""), normalizeBetName(away ?? "")].sort().join("|");
    const day = (t?: string | null) => {
      if (!t) return "";
      const d = new Date(t);
      return Number.isNaN(d.getTime()) ? "" : d.toISOString().slice(0, 10);
    };
    const byPair = new Map<string, Bet>();
    for (const b of (bets ?? []) as Bet[]) {
      const pair = pairFor(b.home, b.away);
      if (pair === "|") continue;
      byPair.set(`${pair}|${day(b.event_time)}`, b);
      if (!byPair.has(pair)) byPair.set(pair, b);
    }
    return (e: { external_id?: string | null; home?: string | null; away?: string | null; timestamp?: string | null }) => {
      const direct = e.external_id ? betMap.get(e.external_id) : undefined;
      if (direct) return direct;
      const pair = pairFor(e.home, e.away);
      if (pair === "|") return undefined;
      return byPair.get(`${pair}|${day(e.timestamp)}`) ?? byPair.get(pair);
    };
  }, [bets, betMap]);


  const manualEvents = useMemo((): UpcomingEvent[] => {
    return ((bets ?? []) as Bet[])
      .filter((bet) => bet.event_external_id.startsWith(MANUAL_EVENT_PREFIX))
      .map((bet) => ({
        external_id: bet.event_external_id,
        event_name: [bet.home, bet.away].filter(Boolean).join(" vs ") || watch.name,
        home: bet.home ?? watch.name,
        away: bet.away ?? "Motståndare saknas",
        home_score: null,
        away_score: null,
        status: bet.outcome === "pending" ? "Planerad" : bet.outcome,
        league: bet.league ?? watch.league ?? undefined,
        venue: undefined,
        timestamp: bet.event_time,
      }));
  }, [bets, watch.league, watch.name]);

  // Egen informationskälla: kortet hämtar matcher och tabell från den inklistrade sidan.
  const sourceFn = useServerFn(getSourcePageData);
  const sourceUrl = watch.source_url ?? null;
  const { data: sourceData, isFetching: sourceLoading, isSuccess: sourceSucceeded } = useQuery({
    queryKey: ["source-page", watch.id, sourceUrl],
    enabled: !!sourceUrl,
    queryFn: () => sourceFn({ data: { url: sourceUrl!, name: watch.name } }),
    staleTime: 2 * 60_000,
    gcTime: 60 * 60_000,
    retry: 2,
    // Egen källa ska hela tiden ligga i synk med sidan: uppdatera löpande,
    // vid fönsterfokus och när nätet kommer tillbaka.
    refetchInterval: 3 * 60_000,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: true,
    placeholderData: (prev) => prev,
  });
  const sourceEvents = (sourceData?.events ?? []) as UpcomingEvent[];
  const standings = (sourceData?.standings ?? []) as SourceStandingRow[];
  // Rapportera aldrig en tom matchlista medan någon av kortets primära
  // källor fortfarande laddar. Ett sådant mellantillstånd tolkas annars av
  // listfiltren som "inga matcher" och kortet avmonteras innan svaret hinner
  // komma tillbaka.
  const scheduleReady =
    upcomingSucceeded && betsSucceeded && (!sourceUrl || sourceSucceeded);

  const resultLookups = useMemo(() => {
    const now = Date.now();
    const betEvents = ((bets ?? []) as Bet[]).map((bet) => ({
      external_id: bet.event_external_id,
      event_name: [bet.home, bet.away].filter(Boolean).join(" vs ") || watch.name,
      home: bet.home ?? watch.name,
      away: bet.away ?? "Motståndare saknas",
      home_score: null,
      away_score: null,
      status: bet.outcome,
      league: bet.league ?? watch.league ?? undefined,
      sport: watch.sport ?? undefined,
      timestamp: bet.event_time,
    } satisfies UpcomingEvent));
    return dedupeEvents([
      ...((upcoming ?? []) as UpcomingEvent[]),
      ...((recent ?? []) as UpcomingEvent[]),
      ...sourceEvents,
      ...rememberedEvents,
      ...betEvents,
    ])
      .filter((event) => {
        const time = event.timestamp ? Date.parse(event.timestamp) : Number.NaN;
        return !hasFinalScore(event) && Number.isFinite(time) && time <= now && time >= now - 31 * 24 * 60 * 60 * 1000;
      })
      .sort((left, right) => Date.parse(right.timestamp ?? "") - Date.parse(left.timestamp ?? ""))
      .slice(0, 20)
      .map((event) => ({
        externalId: event.external_id,
        home: event.home,
        away: event.away,
        timestamp: new Date(event.timestamp as string).toISOString(),
        league: event.league ?? watch.league,
        sport: event.sport ?? watch.sport,
      }));
  }, [upcoming, recent, sourceEvents, rememberedEvents, bets, watch.league, watch.name, watch.sport]);

  const { data: resolvedResults } = useQuery({
    queryKey: ["resolved-match-results", watch.id, resultLookups],
    queryFn: () => matchResultsFn({ data: { matches: resultLookups } }),
    enabled: resultLookups.length > 0,
    staleTime: 2 * 60_000,
    refetchInterval: 5 * 60_000,
    refetchOnWindowFocus: false,
    retry: 2,
  });

  useEffect(() => {
    const timer = window.setInterval(() => setClockNow(Date.now()), 15_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    const storageKey = `matchping:seen-events:${watch.id}`;
    try {
      const stored = window.localStorage.getItem(storageKey);
      if (!stored) return;
      const parsed = JSON.parse(stored) as unknown;
      if (!Array.isArray(parsed)) return;
      const monthAgo = Date.now() - 3 * 24 * 60 * 60 * 1000;
      setRememberedEvents(
        (parsed as UpcomingEvent[]).filter((event) => {
          const time = event.timestamp ? new Date(event.timestamp).getTime() : Number.NaN;
          return Number.isFinite(time) && time >= monthAgo;
        }),
      );
    } catch {
      window.localStorage.removeItem(storageKey);
    }
  }, [watch.id]);

  const now = clockNow;
  const rosterEvent = rosterSnapshotEvent(watch);
  // Lokalt verifierade matcher ligger kvar även för ligor. Det gör att ett
  // tillfälligt tomt eller blockerat källsvar aldrig tömmer ett klarmarkerat
  // ligakort efter omladdning. Nyare källsvar dedupliceras in i samma lista.
  const rawUpcoming = (
    stakeOnly
      ? // Stake-läget: bara det som Stake själv listar.
        dedupeEvents((upcoming ?? []) as UpcomingEvent[])
      : dedupeEvents([
          ...((upcoming ?? []) as UpcomingEvent[]),
          ...(watch.entity_type !== "league" && rosterEvent ? [rosterEvent] : []),
          ...manualEvents,
          ...sourceEvents,
          ...rememberedEvents,
        ])
  ).filter(
    (event) =>
      // Katalogens match för ett lag/en spelare hör alltid till bevakningen,
      // även när ligan skrivs annorlunda (t.ex. cup eller annan ligabenämning).
      eventMatchesWatchLeague(event, watch),
  );
  // Spelade matcher filtreras inte på liga: cup- och träningsmatcher hör också
  // till bevakningen och är oftast de enda källorna som har slutresultat.
  const rawRecent = dedupeEvents([
    ...((recent ?? []) as UpcomingEvent[]),
    ...sourceEvents,
    ...((resolvedResults ?? []) as UpcomingEvent[]),
  ]);
  // Resultatregister: används för att fylla på matcher från spelbolagskällor
  // (som saknar poäng) med slutresultat från sportdatakällan.
  const scoreIndex = useMemo(() => {
    const m = new Map<string, UpcomingEvent[]>();
    for (const e of rawRecent) {
      if (!hasFinalScore(e)) continue;
      const key = eventParticipantsIdentity(e);
      if (!key) continue;
      m.set(key, [...(m.get(key) ?? []), e]);
    }
    return m;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recent, sourceEvents, resolvedResults]);
  const [fetchedScores, setFetchedScores] = useState<
    Record<string, { home: number | null; away: number | null }>
  >({});
  const [fetchingScores, setFetchingScores] = useState(false);
  const scoreByExternalId = useMemo(() => {

    const index = new Map<string, UpcomingEvent>();
    for (const event of rawRecent) {
      if (hasFinalScore(event) && event.external_id) index.set(event.external_id, event);
    }
    return index;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recent, sourceEvents, resolvedResults]);
  const withScores = (e: UpcomingEvent): UpcomingEvent => {
    const fetched = fetchedScores[e.external_id];
    if (fetched && fetched.home != null && fetched.away != null) {
      return { ...e, home_score: fetched.home, away_score: fetched.away };
    }
    if (hasFinalScore(e)) return e;
    const exactHit = scoreByExternalId.get(e.external_id);
    if (exactHit) return mergeEvents(exactHit, e);

    const candidates = scoreIndex.get(eventParticipantsIdentity(e)) ?? [];
    const eventTime = e.timestamp ? Date.parse(e.timestamp) : Number.NaN;
    const hit = candidates
      .map((candidate) => ({
        candidate,
        distance: Number.isFinite(eventTime) && candidate.timestamp
          ? Math.abs(Date.parse(candidate.timestamp) - eventTime)
          : Number.POSITIVE_INFINITY,
      }))
      .filter(({ distance }) => distance <= 18 * 60 * 60 * 1000)
      .sort((a, b) => a.distance - b.distance)[0]?.candidate;
    return hit ? mergeEvents(hit, e) : e;
  };
  // Egen källa (t.ex. UFC-galor): avslutade matcher utan resultat hämtas
  // automatiskt i bakgrunden, så tabellen aldrig fastnar på "Resultat saknas"
  // och bettet hamnar i vinster/förluster direkt.
  const missingSourceResults = sourceEvents
    .filter((event) => {
      if (hasFinalScore(event)) return false;
      if (!event.timestamp) return false;
      const start = Date.parse(event.timestamp);
      if (!Number.isFinite(start)) return false;
      const age = Date.now() - start;
      if (age <= 0 || age > 30 * 24 * 60 * 60 * 1000) return false;
      return fetchedScores[event.external_id] === undefined;
    })
    .slice(0, 20);
  const missingSourceKey = missingSourceResults.map((event) => event.external_id).join("|");
  useEffect(() => {
    if (!missingSourceKey) return;
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      try {
        const results = (await matchResultsFn({
          data: {
            matches: missingSourceResults.map((event) => ({
              externalId: event.external_id,
              home: event.home,
              away: event.away,
              timestamp: new Date(event.timestamp as string).toISOString(),
              league: event.league ?? watch.league,
              sport: event.sport ?? watch.sport,
            })),
          },
        })) as Array<{
          external_id: string;
          home_score: number | null;
          away_score: number | null;
        }>;
        if (cancelled || !results?.length) return;
        setFetchedScores((prev) => {
          const next = { ...prev };
          let changed = false;
          for (const row of results) {
            if (row.home_score == null || row.away_score == null) continue;
            if (next[row.external_id]) continue;
            next[row.external_id] = { home: row.home_score, away: row.away_score };
            changed = true;
          }
          return changed ? next : prev;
        });
      } catch {
        /* nästa pass försöker igen */
      }
    }, 800);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [missingSourceKey, watch.league, watch.sport]);

  // Har kortet en egen källa styr sidans egen ordning vilken match som är "kommande".
  const sortByTime = (list: UpcomingEvent[]) =>
    [...list].sort((a, b) => {
      const ta = a.timestamp ? new Date(a.timestamp).getTime() : Infinity;
      const tb = b.timestamp ? new Date(b.timestamp).getTime() : Infinity;
      return ta - tb;
    });
  const sourceFuture = sourceEvents.filter(
    (event) => !event.timestamp || new Date(event.timestamp).getTime() > now,
  );
  const sourceLeagueMatched = sourceFuture.filter((event) => eventMatchesWatchLeague(event, watch));
  // Finns det matcher i den egna källans tabell ska kortet aldrig räknas som
  // tomt. Går liganamnet inte att verifiera används tabellen ändå.
  const sourceUpcoming = sortByTime(sourceLeagueMatched);
  const chronoUpcoming = sortByTime(
    rawUpcoming.filter((e) => {
      if (!e.timestamp) return true;
      return new Date(e.timestamp).getTime() > now;
    }),
  );
  // Slå ihop källsidans och alla andra källors matcher så att en redan
  // hämtad match aldrig trängs undan av en annan lista.
  const fullUpcomingList = stakeOnly
    ? chronoUpcoming
    : sortByTime(dedupeEvents([...sourceUpcoming, ...chronoUpcoming]));

  const upcomingList = fullUpcomingList.slice(0, 1);
  const upcomingColorEventKey = JSON.stringify(upcomingList[0] ?? null);
  useEffect(() => {
    if (!scheduleReady) return;
    rememberUpcomingColorEvent(watch.id, JSON.parse(upcomingColorEventKey));
  }, [watch.id, scheduleReady, upcomingColorEventKey]);
  const visibleNextTime = upcomingList[0]?.timestamp
    ? new Date(upcomingList[0].timestamp).getTime()
    : null;

  useEffect(() => {
    const hasTime = typeof visibleNextTime === "number" && Number.isFinite(visibleNextTime);
    // Visar kortet redan en match ska sorteringen använda exakt den tiden
    // direkt, även om andra källor fortfarande laddar (viktigt för ligakort).
    if (!scheduleReady && !hasTime) return;
    onUpcomingStatus?.(watch.id, hasTime ? visibleNextTime : null);
  }, [onUpcomingStatus, scheduleReady, visibleNextTime, watch.id]);

  // Även om någon källa fortfarande laddar visar kortet "Inga kommande matcher
  // hittade" när listan är tom. Rapportera då tomheten efter en kort stund så
  // att filtret "Dölj tomma" verkligen döljer alla sådana kort.
  useEffect(() => {
    if (scheduleReady) return;
    const empty = !(typeof visibleNextTime === "number" && Number.isFinite(visibleNextTime));
    if (!empty) return;
    const t = setTimeout(() => onUpcomingStatus?.(watch.id, null), 8000);
    return () => clearTimeout(t);
  }, [onUpcomingStatus, scheduleReady, visibleNextTime, watch.id]);


  const passedFromUpcoming = rawUpcoming.filter(
    (e) => e.timestamp && new Date(e.timestamp).getTime() <= now,
  );
  const recentMap = new Map<string, UpcomingEvent>();
  for (const raw of [...rawRecent, ...passedFromUpcoming]) {
    const e = withScores(raw);
    const key = eventIdentity(e);
    const prev = recentMap.get(key);
    recentMap.set(key, prev ? mergeEvents(prev, e) : e);
  }
  const recentAllPassed = Array.from(recentMap.values())
    .filter((e) => !e.timestamp || new Date(e.timestamp).getTime() <= now)
    .sort((a, b) => {
      const ta = a.timestamp ? new Date(a.timestamp).getTime() : 0;
      const tb = b.timestamp ? new Date(b.timestamp).getTime() : 0;
      return tb - ta;
    });
  const recentList = recentAllPassed.slice(0, 1);

  // "Senaste match"-panelen: visa senaste matchen plus alla avslutade matcher
  // som har ett aktivt bett, minus de man dolt manuellt.
  const hiddenRecentKey = `matchping:recent-hidden:${watch.id}`;
  const [hiddenRecent, setHiddenRecent] = useState<string[]>(() => {
    if (typeof window === "undefined") return [];
    try {
      const raw = window.localStorage.getItem(`matchping:recent-hidden:${watch.id}`);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? (parsed as string[]) : [];
    } catch {
      return [];
    }
  });
  const hideRecentEvent = (key: string) => {
    setHiddenRecent((prev) => {
      const next = Array.from(new Set([...prev, key]));
      try {
        window.localStorage.setItem(hiddenRecentKey, JSON.stringify(next));
      } catch {
        /* ignore */
      }
      return next;
    });
  };
  const recentPanelList = recentAllPassed.filter((e, i) => {
    const key = eventIdentity(e);
    if (hiddenRecent.includes(key)) return false;
    const b = findBet(e);
    const hasBet = !!(b && (b.pick_side || b.pick_side_2 || b.pick_side_3));
    return hasBet || i === 0;
  });



  useEffect(() => {
    const storageKey = `matchping:seen-events:${watch.id}`;
    const monthAgo = Date.now() - 3 * 24 * 60 * 60 * 1000;
    const currentEvents = dedupeEvents([
      ...((upcoming ?? []) as UpcomingEvent[]),
      ...(watch.entity_type !== "league" && rosterEvent ? [rosterEvent] : []),
      ...manualEvents,
      ...sourceEvents,
      ...rememberedEvents,
    ]).filter((event) => {
      const time = event.timestamp ? new Date(event.timestamp).getTime() : Number.NaN;
      return Number.isFinite(time) && time >= monthAgo;
    });
    if (currentEvents.length === 0) return;

    setRememberedEvents((previous) => {
      // Samma urval som kortet visar, så att en hämtad match (även från
      // sportkatalogen) sparas och ligger kvar tills den är spelad.
      const merged = dedupeEvents([...previous, ...currentEvents]).filter(
        (event) =>
          eventMatchesWatchLeague(event, watch),
      );
      try {
        window.localStorage.setItem(storageKey, JSON.stringify(merged));
      } catch {
        // Historiken visas ändå under den aktuella sessionen om lagringen är full.
      }
      return JSON.stringify(previous) === JSON.stringify(merged) ? previous : merged;
    });
  }, [manualEvents, rememberedEvents, rosterEvent, sourceEvents, upcoming, watch]);

  // Rapportera hela matchfönstret (kommande + senaste 3 dagarna) uppåt till tabellen.
  const scheduleWindowKey = JSON.stringify([
    fullUpcomingList.map((e) => [e.external_id, e.timestamp, e.home, e.away, e.league]),
    Array.from(recentMap.values()).map((e) => [e.external_id, e.timestamp, e.home, e.away, e.league]),
  ]);
  const scheduleReport = useMemo(() => {
    const monthAgo = Date.now() - 3 * 24 * 60 * 60 * 1000;
    const threeDaysForward = Date.now() + 3 * 24 * 60 * 60 * 1000;
    const seen = new Map<string, UpcomingEvent>();
    for (const e of [...fullUpcomingList, ...Array.from(recentMap.values())]) {
      const t = e.timestamp ? new Date(e.timestamp).getTime() : null;
      if (t != null && (t < monthAgo || t > threeDaysForward)) continue;
      seen.set(eventIdentity(e), e);
    }
    return Array.from(seen.values());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scheduleWindowKey]);

  // Rapportering sker längre ned (behöver även källans schemalista).




  const bonus = useBonusPoints(watch.id);

  const stats = useMemo(() => {
    let w = 0, l = 0, pending = 0, net = 0;
    for (const b of (bets ?? []) as Bet[]) {
      if (b.outcome === "win") w++;
      else if (b.outcome === "loss") l++;
      else if (b.outcome === "pending") pending++;
      const stake = b.stake ?? 0;
      const payout = b.payout ?? 0;
      if (b.outcome === "win") net += payout - stake;
      else if (b.outcome === "loss") net -= stake;
    }
    return { w, l, pending, net };
  }, [bets]);

  // Dölj-filtret får inte ta bort kortet medan användaren fortfarande väljer.
  // Ett pending-bett är klart först när både vinnare och favorit är valda
  // (liga-bettet, slot 3, har bara ett vinnarval).
  const completedPendingCount = useMemo(
    () =>
      ((bets ?? []) as Bet[]).filter(
        (bet) =>
          bet.outcome === "pending" &&
          Boolean(
            (bet.pick_side && bet.favorite_side) ||
              (bet.pick_side_2 && bet.favorite_side_2) ||
              bet.pick_side_3,
          ),
      ).length,
    [bets],
  );

  // Öppna bett som fortfarande går att justera — samma urval som dialogen,
  // så att räknaren aldrig visar fler än vad som faktiskt listas.
  // Ett bett utan några val (och utan belopp/anteckning) räknas inte som pending.
  const pendingBets = useMemo(
    () =>
      ((bets ?? []) as Bet[]).filter(
        (bet) =>
          bet.outcome === "pending" &&
          (bet.pick_side ||
            bet.favorite_side ||
            bet.pick_side_2 ||
            bet.favorite_side_2 ||
            bet.pick_side_3 ||
            bet.favorite_side_3 ||
            bet.stake != null ||
            bet.payout != null ||
            (bet.note ?? "").trim().length > 0) &&
          (!bet.event_time || new Date(bet.event_time).getTime() > Date.now() - 3 * 3600_000),
      ),
    [bets],
  );


  // Härledda gissningsresultat. Bettet är sanningen (det ligger sparat),
  // matchdata används bara för att berika och för att räkna ut utfall när
  // bettet ännu inte är avräknat. Därför flimrar listan inte längre när
  // datakällorna tillfälligt saknar matchen.
  const { guessTally, guessMatches } = useMemo(() => {
    let right = 0;
    let wrong = 0;
    const matches: GuessMatch[] = [];
    const nowTs = Date.now();

    const eventById = new Map<string, UpcomingEvent>();
    const resultEvents: UpcomingEvent[] = [];
    for (const raw of [...rawRecent, ...rawUpcoming, ...sourceEvents]) {
      if (!raw?.external_id) continue;
      const e = withScores(raw);
      const prev = eventById.get(raw.external_id);
      eventById.set(raw.external_id, prev ? mergeEvents(prev, e) : e);
      if (hasFinalScore(e)) resultEvents.push(e);
    }

    // Egen källa och sportflödet kan ge samma UFC-fight olika externa id:n.
    // Koppla därför även på deltagarparet och en generös tidsmarginal. Det gör
    // att prelims och fighter med avrundad galatid alltid får sitt resultat.
    const eventForBet = (bet: Bet): UpcomingEvent | undefined => {
      const exact = eventById.get(bet.event_external_id);
      if (exact && hasFinalScore(exact)) return exact;
      const identity = eventParticipantsIdentity({
        home: bet.home ?? "",
        away: bet.away ?? "",
      } as UpcomingEvent);
      const betTime = bet.event_time ? Date.parse(bet.event_time) : Number.NaN;
      const matched = resultEvents
        .filter((event) => eventParticipantsIdentity(event) === identity)
        .map((event) => ({
          event,
          distance:
            Number.isFinite(betTime) && event.timestamp
              ? Math.abs(Date.parse(event.timestamp) - betTime)
              : 0,
        }))
        .filter(({ distance }) => distance <= 72 * 60 * 60 * 1000)
        .sort((a, b2) => a.distance - b2.distance)[0]?.event;
      return matched ?? exact;
    };

    for (const b of (bets ?? []) as Bet[]) {
      // UFC-rader använder ofta slot 2 för den andra fightern. Tidigare lästes
      // bara slot 1 här, vilket gjorde att avslutade fighter aldrig hamnade i
      // vinst/förlust trots ett aktivt val.
      const activePick = b.pick_side ?? b.pick_side_2 ?? b.pick_side_3 ?? null;
      if (!activePick) continue;
      const found = eventForBet(b);
      const event: UpcomingEvent = found ?? {
        external_id: b.event_external_id,
        event_name: [b.home, b.away].filter(Boolean).join(" vs ") || watch.name,
        home: b.home ?? watch.name,
        away: b.away ?? "Motståndare saknas",
        home_score: null,
        away_score: null,
        status: b.outcome,
        league: b.league ?? watch.league ?? undefined,
        venue: undefined,
        timestamp: b.event_time ?? null,
      };
      const startTime = event.timestamp
        ? new Date(event.timestamp).getTime()
        : b.event_time
          ? new Date(b.event_time).getTime()
          : Number.NaN;
      const started = !Number.isFinite(startTime) || startTime <= nowTs;

      let result: "win" | "loss" | "void" | null = null;
      if (b.outcome === "win" || b.outcome === "loss") {
        // Redan avräknat bett: kolumnen är sanningen och får aldrig skrivas
        // över av en härledd tolkning av matchdatan.
        result = b.outcome;
      } else if (event.home_score != null && event.away_score != null && started) {
        // Oavgjort räknas som förlust — användaren har valt home/away, inte
        // en draw-no-bet-marknad. Samma regel som avräkningen på servern.
        const hw = (event.home_score as number) > (event.away_score as number);
        const aw = (event.away_score as number) > (event.home_score as number);
        result = (activePick === "home" ? hw : aw) ? "win" : "loss";
      } else if (b.outcome === "void") {
        result = b.outcome;
      }

      if (!result) continue;

      if (result === "win") right++;
      else if (result === "loss") wrong++;
      matches.push({
        watchId: watch.id,
        watchExternalId: watch.external_id,
        watchName: watch.name,
        watchThumb: watch.thumb_url,
        event,
        bet: b.pick_side
          ? b
          : { ...b, pick_side: activePick, favorite_side: b.favorite_side ?? b.favorite_side_2 ?? b.favorite_side_3 ?? activePick },
        result,
      });
    }

    matches.sort((a, b2) => {
      const ta = a.event.timestamp ? new Date(a.event.timestamp).getTime() : 0;
      const tb = b2.event.timestamp ? new Date(b2.event.timestamp).getTime() : 0;
      return tb - ta;
    });
    return { guessTally: { right, wrong }, guessMatches: matches };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bets, rawUpcoming, rawRecent, sourceEvents, fetchedScores, watch.id, watch.name, watch.thumb_url]);


  // Rutorna på kortet visas bara 24 timmar efter matchslut (start + 2h).
  const freshTally = useMemo(() => {
    let right = 0;
    let wrong = 0;
    for (const m of guessMatches) {
      const ts = m.event.timestamp ? new Date(m.event.timestamp).getTime() : NaN;
      if (!Number.isFinite(ts)) continue;
      const ended = ts + 2 * 60 * 60_000;
      if (clockNow < ended) continue;
      if (clockNow - ended > 24 * 60 * 60_000) continue;
      if (m.result === "win") right++;
      else if (m.result === "loss") wrong++;
    }
    return { right, wrong };
  }, [guessMatches, clockNow]);

  const hasWrongGuess = freshTally.wrong > 0;


  useEffect(() => {
    onGuessTally?.(watch.id, guessTally);
  }, [onGuessTally, watch.id, guessTally.right, guessTally.wrong]);

  // Antal aktiva bett = minst ett val (lag/favorit/stake/anteckning) oavsett utfall.
  const activeBetCount = useMemo(
    () =>
      ((bets ?? []) as Bet[]).filter(
        (bet) =>
          bet.pick_side ||
          bet.favorite_side ||
          bet.pick_side_2 ||
          bet.favorite_side_2 ||
          bet.pick_side_3 ||
          bet.favorite_side_3 ||
          bet.stake != null ||
          bet.payout != null ||
          (bet.note ?? "").trim().length > 0,
      ).length,
    [bets],
  );

  useEffect(() => {
    onPendingCount?.(watch.id, completedPendingCount);
  }, [onPendingCount, watch.id, completedPendingCount]);

  useEffect(() => {
    onBetCount?.(watch.id, activeBetCount);
  }, [onBetCount, watch.id, activeBetCount]);

  useEffect(() => {
    onGuessMatches?.(watch.id, guessMatches);
  }, [onGuessMatches, watch.id, guessMatches]);

  // Auto-avräkning: så snart en spelad match har ett resultat sätts bettets
  // utfall automatiskt till vinst/förlust/void — inget manuellt klick behövs.
  const settleQc = useQueryClient();
  const settledRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    const pendingSettles = guessMatches.filter(
      (m) =>
        m.bet.outcome === "pending" &&
        !String(m.bet.id).endsWith(":liga") &&
        !settledRef.current.has(m.bet.id),
    );
    if (pendingSettles.length === 0) return;
    let cancelled = false;
    (async () => {
      let changed = false;
      for (const m of pendingSettles) {
        settledRef.current.add(m.bet.id);
        const secret = {
          outcome: m.result as Bet["outcome"],
          stake: m.bet.stake ?? null,
          payout: m.bet.payout ?? null,
          note: m.bet.note ?? null,
          pick_side: m.bet.pick_side,
          favorite_side: m.bet.favorite_side,
          pick_side_2: m.bet.pick_side_2 ?? null,
          favorite_side_2: m.bet.favorite_side_2 ?? null,
          pick_side_3: m.bet.pick_side_3 ?? null,
          favorite_side_3: m.bet.favorite_side_3 ?? null,
        };

        const enc = await encryptSecret(secret);
        const ok = await upsertForMigration({
          data: {
            watchlist_id: watch.id,
            event_external_id: m.bet.event_external_id,
            event_time: m.bet.event_time ?? m.event.timestamp ?? null,
            home: m.bet.home ?? m.event.home ?? null,
            away: m.bet.away ?? m.event.away ?? null,
            league: m.bet.league ?? m.event.league ?? null,
            ...secret,
            enc,
          },
        })
          .then(() => true)
          .catch(() => {
            settledRef.current.delete(m.bet.id);
            return false;
          });
        if (ok) changed = true;
      }
      if (changed && !cancelled) {
        settleQc.invalidateQueries({ queryKey: ["bets", watch.id] });
        settleQc.invalidateQueries({ queryKey: ["ranking"] });
        settleQc.invalidateQueries({ queryKey: ["all-bets"] });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [guessMatches, settleQc, upsertForMigration, watch.id]);





  // Visa spel-knappen bara när matchen faktiskt finns hos Hajper.
  const availabilityFn = useServerFn(checkBookmakerAvailability);
  const linkSport = useMemo<"mma" | "tennis" | "football" | "nba" | "boxing" | null>(() => {
    const s = `${watch.sport ?? ""} ${watch.league ?? ""}`.toLowerCase();
    if (/boxning|boxing|boxe|wbc|wba|ibf|wbo/.test(s)) return "boxing";
    if (/mma|ufc|bellator|pfl|rizin|kampsport/.test(s)) return "mma";
    if (/tennis|atp|wta/.test(s)) return "tennis";
    if (/nba|wnba|basket|euroleague|eurocup/.test(s)) return "nba";
    if (/fotboll|soccer|football|liga|league|serie|bundes/.test(s)) return "football";
    return null;
  }, [watch.sport, watch.league]);
  const nextEvent = upcomingList[0] ?? null;
  const { data: hajperAvailability } = useQuery({
    queryKey: [
      "bookmaker-availability-v9",
      "watch",
      watch.id,
      nextEvent?.external_id ?? "",
      nextEvent?.home ?? "",
      nextEvent?.away ?? "",
      nextEvent?.timestamp ?? "",
    ],
    enabled: !!linkSport && !!nextEvent,
    staleTime: 10 * 60_000,
    refetchOnWindowFocus: false,
    queryFn: async () => {
      const res = (await availabilityFn({
        data: {
          sport: linkSport!,
          items: [
            {
              external_id: nextEvent!.external_id ?? `watch-${watch.id}`,
              name: watch.name,
              home: nextEvent!.home ?? null,
              away: nextEvent!.away ?? null,
              timestamp: nextEvent!.timestamp ?? null,
              league: nextEvent!.league ?? watch.league ?? null,
            },
          ],
        },
      })) as Record<string, BookmakerAvailability>;
      return res[nextEvent!.external_id ?? `watch-${watch.id}`] ?? "unknown";
    },
  });
  // Biljetten visas för alla kommande matcher och går alltid till Hajper i
  // första hand. En verifierad Stake-länk används bara som reserv om Hajper
  // inte hittar matchen.
  const eventStakeUrl = stakeUrlFromExternalId(nextEvent?.external_id);
  const showHajperLink = !!nextEvent;
  const prefersStake = false;
  const preferredStakeUrl = eventStakeUrl;

  const isDone = !!watch.is_done;

  const [copiedId, setCopiedId] = useState<string | null>(null);
  const copyName = async () => {
    try {
      await navigator.clipboard.writeText(watch.name);
      setCopiedId(watch.id);
      toast.success(`Kopierade "${watch.name}"`);
      window.setTimeout(() => setCopiedId((current) => (current === watch.id ? null : current)), 1500);
    } catch {
      toast.error("Kunde inte kopiera namnet");
    }
  };

  const [showSchedule, setShowSchedule] = useState(false);
  const [showRecent, setShowRecent] = useState(false);
  const [showLast, setShowLast] = useState(false);
  const [showSource, setShowSource] = useState(true);

  const [showPending, setShowPending] = useState(false);
  const [highlightEventId, setHighlightEventId] = useState<string | null>(null);

  // Hopp från matchtabellen: öppna kortets tabell och markera rätt match.
  useEffect(() => {
    const onJump = (ev: Event) => {
      const detail = (ev as CustomEvent<WatchJumpDetail>).detail;
      if (!detail || detail.watchExternalId !== watch.external_id) return;
      setShowSchedule(true);
      setHighlightEventId(detail.eventExternalId);
    };
    window.addEventListener(WATCH_JUMP_EVENT, onJump);
    return () => window.removeEventListener(WATCH_JUMP_EVENT, onJump);
  }, [watch.external_id]);

  useEffect(() => {
    if (!highlightEventId) return;
    const timer = window.setTimeout(() => setHighlightEventId(null), 6000);
    return () => window.clearTimeout(timer);
  }, [highlightEventId]);

  const scheduleEnabled = (showSchedule || showRecent) && !isManualMma;
  const schedulePayload = {
    entityType: watch.entity_type,
    name: watch.name,
    league: watch.league,
    country: watch.country,
    sport: watch.sport,
    limit: 100,
  };

  const { data: schedule, isFetching: scheduleLoading } = useQuery({
    queryKey: ["schedule", "hajper-v4", watch.id, watch.name, watch.league, watch.country, watch.sport],
    enabled: scheduleEnabled,

    queryFn: () => hajperScheduleFn({ data: schedulePayload }),
    staleTime: 0,
    gcTime: 60 * 60_000,
    retry: 3,
    refetchOnMount: "always",
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
  });

  // Stake körs som egen källa parallellt med Hajper så att matcher som bara
  // finns hos Stake också kommer med i tabellen och historiken.
  const { data: stakeSchedule, isFetching: stakeScheduleLoading } = useQuery({
    queryKey: ["schedule", "stake-v1", watch.id, watch.name, watch.league, watch.country, watch.sport],
    enabled: scheduleEnabled,
    queryFn: () => stakeScheduleFn({ data: schedulePayload }),
    staleTime: 0,
    gcTime: 60 * 60_000,
    retry: 2,
    refetchOnMount: "always",
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
  });

  const sourceSchedule = useMemo(
    () =>
      dedupeEvents([
        ...((schedule ?? []) as UpcomingEvent[]),
        ...((stakeSchedule ?? []) as UpcomingEvent[]),
      ]).filter((event) => eventMatchesWatchLeague(event, watch)),
    [schedule, stakeSchedule, watch],
  );

  useEffect(() => {
    if (sourceSchedule.length === 0) return;
    const storageKey = `matchping:seen-events:${watch.id}`;
    const monthAgo = Date.now() - 3 * 24 * 60 * 60 * 1000;
    setRememberedEvents((previous) => {
      const merged = dedupeEvents([...previous, ...sourceSchedule]).filter((event) => {
        const time = event.timestamp ? new Date(event.timestamp).getTime() : Number.NaN;
        return Number.isFinite(time) && time >= monthAgo;
      });
      try {
        window.localStorage.setItem(storageKey, JSON.stringify(merged));
      } catch {
        // Historiken visas ändå under den aktuella sessionen om lagringen är full.
      }
      return JSON.stringify(previous) === JSON.stringify(merged) ? previous : merged;
    });
  }, [sourceSchedule, watch.id]);

  const scheduleList = useMemo(() => {
    const nowTs = Date.now();
    // Samma tidsfilter som "Visa: dagar" / "Dölj: timmar" i bevakningslistan.
    const timeWindow = parseTimeWindow(withinDays, withinHours);
    // Undvik att den match som redan visas som "Kommande match" även dyker upp
    // igen i ligans/motståndarens matchtabell.
    const firstUpcomingId = upcomingList[0] ? eventIdentity(upcomingList[0]) : null;
    const map = new Map<string, UpcomingEvent>();
    for (const e of dedupeEvents([...sourceSchedule, ...fullUpcomingList])) {
      const t = e.timestamp ? new Date(e.timestamp).getTime() : Number.NaN;
      if (Number.isFinite(t)) {
        if (t <= nowTs) continue;
        if (!isWithinTimeWindow(t, timeWindow, nowTs)) continue;
      }
      if (firstUpcomingId && eventIdentity(e) === firstUpcomingId) continue;
      map.set(eventIdentity(e), e);
    }
    return Array.from(map.values()).sort((a, b) => {
      const ta = a.timestamp ? new Date(a.timestamp).getTime() : Infinity;
      const tb = b.timestamp ? new Date(b.timestamp).getTime() : Infinity;
      return ta - tb;
    });
  }, [sourceSchedule, fullUpcomingList, withinDays, withinHours, upcomingList]);



  // Alla matcher vars starttid redan passerat (även om resultat saknas ännu),
  // från alla källor: senaste-listan, kommande-listan samt Hajper/Stake-schemat.
  const recentMonthList = useMemo(() => {
    const nowTs = clockNow;
    const monthAgo = nowTs - 3 * 24 * 60 * 60 * 1000;
    const map = new Map<string, UpcomingEvent>();
    for (const raw of [
      ...Array.from(recentMap.values()),
      ...sourceSchedule,
      ...fullUpcomingList,
    ]) {
      if (!raw.timestamp) continue;
      const t = new Date(raw.timestamp).getTime();
      if (t > nowTs || t < monthAgo) continue;
      const e = withScores(raw);
      const key = eventIdentity(e);
      const prev = map.get(key);
      map.set(key, prev ? mergeEvents(prev, e) : e);
    }
    return Array.from(map.values()).sort((a, b) => {
      const ta = a.timestamp ? new Date(a.timestamp).getTime() : 0;
      const tb = b.timestamp ? new Date(b.timestamp).getTime() : 0;
      return tb - ta;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recentMap, sourceSchedule, fullUpcomingList, clockNow]);




  // Rapportera hela matchfönstret uppåt: kommande matcher (inkl. källans
  // hela lista) + senaste 3 dagarnas spelade matcher.
  const reportKey = JSON.stringify(
    [...scheduleReport, ...scheduleList].map((e) => [
      e.external_id,
      e.timestamp,
      e.home,
      e.away,
      e.league,
    ]),
  );
  useEffect(() => {
    if (!scheduleReady) return;
    const map = new Map<string, UpcomingEvent>();
    for (const e of [...scheduleReport, ...scheduleList]) map.set(eventIdentity(e), e);
    onSchedule?.(watch.id, Array.from(map.values()));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onSchedule, scheduleReady, watch.id, reportKey]);


  const colorClass = cardColor
    ? (CARD_COLORS.find((c) => c.id === cardColor)?.card ?? null)
    : null;

  return (
    <div
      id={watchAnchorId(watch.external_id)}

      className={`group relative min-w-0 max-w-full scroll-mt-24 overflow-hidden rounded-2xl border p-4 shadow-card transition-all target:border-primary target:ring-2 target:ring-primary/60 sm:p-5 ${
        isDone
          ? "border-emerald-500/50 bg-emerald-500/5 opacity-80"
          : colorClass
            ? colorClass
            : "border-border bg-card-gradient hover:border-primary/30 hover:shadow-glow"
      }`}
    >
      {!isDone && freshTally.right > 0 && (
        <button
          type="button"
          onClick={() => onOpenGuessDialog?.("win")}
          className="mb-3 flex w-full items-center gap-2 rounded-lg bg-emerald-500/15 px-2.5 py-1.5 text-left text-xs font-semibold uppercase tracking-wider text-emerald-400 transition hover:bg-emerald-500/25"
        >
          <TrendingUp className="h-4 w-4" /> Rätt gissning — {freshTally.right} match
          {freshTally.right === 1 ? "" : "er"}
        </button>
      )}
      {!isDone && hasWrongGuess && (
        <button
          type="button"
          onClick={() => onOpenGuessDialog?.("loss")}
          className="mb-3 flex w-full items-center gap-2 rounded-lg bg-rose-500/15 px-2.5 py-1.5 text-left text-xs font-semibold uppercase tracking-wider text-rose-400 transition hover:bg-rose-500/25"
        >
          <TrendingDown className="h-4 w-4" /> Fel gissning — {freshTally.wrong} match
          {freshTally.wrong === 1 ? "" : "er"}
        </button>
      )}
      {isDone && (
        <div className="mb-3 flex items-center gap-2 rounded-lg bg-emerald-500/15 px-2.5 py-1.5 text-xs font-semibold uppercase tracking-wider text-emerald-400">
          <CheckCircle2 className="h-4 w-4" /> Klar — hanterad

        </div>
      )}
      <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-3 sm:flex sm:items-start sm:gap-4">
        {watch.thumb_url ? (
          <img
            src={watch.thumb_url}
            alt={watch.name}
            className="h-14 w-14 shrink-0 rounded-xl border border-border object-cover"
          />
        ) : (
          <div className="grid h-14 w-14 shrink-0 place-items-center rounded-xl border border-border bg-surface">
            <Trophy className="h-6 w-6 text-muted-foreground" />
          </div>
        )}
        <div className="min-w-0 sm:flex-1">
          <div className="min-w-0">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="rounded-md bg-primary/15 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-primary">
                  {watch.entity_type === "team" ? "Lag" : watch.entity_type === "league" ? "Liga" : "Spelare"}
                </span>
                {watch.sport && (
                  <span className="text-[10px] uppercase tracking-wider text-muted-foreground">
                    {watch.sport}
                  </span>
                )}
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-2">
                <h3
                  className={`min-w-0 break-words font-display text-xl font-semibold transition-colors duration-300 ${!isLeague && leagueMembersGreen ? LEAGUE_MEMBER_NAME_CLASS : ""}`}
                  style={
                    watch.entity_type !== "league" && (lossCount ?? 0) > (winCount ?? 0)
                      ? lossTitleStyle(lossCount ?? 0, winCount ?? 0)
                      : winGlow
                        ? winTitleStyle(winCount ?? 0, maxWinCount ?? 0)
                        : {}
                  }


                >
                  {watch.entity_type !== "league" ? <BlockedName name={watch.name} /> : watch.name}
                </h3>
                <Button
                  size="icon"
                  variant="ghost"
                  onClick={copyName}
                  title="Kopiera namn"
                  aria-label={`Kopiera ${watch.name}`}
                  className="h-9 w-9 shrink-0 text-muted-foreground hover:text-primary"
                >
                  {copiedId === watch.id ? (
                    <CopyCheck className="h-5 w-5 text-primary" />
                  ) : (
                    <Copy className="h-5 w-5" />
                  )}
                </Button>
                <span className="inline-flex shrink-0 items-center gap-2">
                {onRename ? (
                  <Button
                    size="icon"
                    variant="ghost"
                    onClick={onRename}
                    title="Ändra visningsnamn (sparas bara i din webbläsare)"
                    aria-label="Ändra visningsnamn"
                    className="h-9 w-9 shrink-0 text-muted-foreground hover:text-primary"
                  >
                    <Pencil className="h-5 w-5" />
                  </Button>
                ) : null}
                {!isLeague && <GuessBetButton watch={watch} event={nextEvent} />}
                </span>
              </div>
              {watch.entity_type === "player" && watch.league ? (
                <p className="text-xs text-muted-foreground break-words">
                  <span className="text-foreground/70">Klubb:</span>{" "}
                  <span className="font-medium text-foreground">{watch.league}</span>
                  {watch.country ? ` · ${watch.country}` : ""}
                </p>
              ) : (
                <p className="text-xs text-muted-foreground break-words">
                  {[watch.league, watch.country].filter(Boolean).join(" · ")}
                </p>

              )}
            </div>
          </div>
        </div>
        <div className="col-span-2 flex min-w-0 flex-wrap justify-end gap-1 sm:col-span-1 sm:ml-auto sm:flex-nowrap">
              <Button
                size="icon"
                variant="ghost"
                disabled={togglingDone}
                onClick={onToggleDone}
                title={isDone ? "Ångra klarmarkering" : "Markera som klar"}
                aria-label={isDone ? "Ångra klarmarkering" : "Markera som klar"}
                className={isDone ? "h-9 w-9 text-emerald-400 sm:h-10 sm:w-10" : "h-9 w-9 text-muted-foreground hover:text-emerald-400 sm:h-10 sm:w-10"}
              >
                {isDone ? <RotateCcw className="h-5 w-5" /> : <Check className="h-5 w-5" />}
              </Button>
              <SourceDialog watch={watch} />
              <NotifyDialog watch={watch} compact events={[...upcomingList, ...scheduleList]} />
              <SkipCardButton watch={watch} nextTimestamp={nextEvent?.timestamp ?? null} />
              {(watch.entity_type === "player" || watch.entity_type === "team") &&
              !cardSettings.showRowInstagram ? null : (
                <LongPressInstagramButton
                  subject={watch.name}
                  size="md"
                  stopPropagation
                  title="Öppna Instagram"
                  ariaLabel={`Öppna ${watch.name} på Instagram`}
                  onClick={() => openInstagram(watch)}
                />
              )}


              <Popover>
                <PopoverTrigger asChild>
                  <Button
                    size="icon"
                    variant="ghost"
                    title="Inställningar för kortet"
                    aria-label="Inställningar för kortet"
                    className="h-9 w-9 text-muted-foreground hover:text-primary sm:h-10 sm:w-10"
                  >
                    <Settings2 className="h-5 w-5" />
                  </Button>
                </PopoverTrigger>
                <PopoverContent align="end" className="w-72 space-y-3 p-3">
                  <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    Kortinställningar
                  </p>
                  <div className="flex items-center justify-between gap-3">
                    {isLeague ? (
                      <>
                        <Label htmlFor={`league-members-${watch.id}`} className="text-sm font-normal">
                          Visa ligans lag/spelare med blå text
                        </Label>
                        <Switch
                          id={`league-members-${watch.id}`}
                          checked={cardSettings.highlightLeagueMembers}
                          onCheckedChange={(v) => updateCardSettings({ highlightLeagueMembers: v })}
                        />
                      </>
                    ) : null}
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <Label htmlFor={`igrow-${watch.id}`} className="text-sm font-normal">
                      Visa Instagram-knapp i knappraden
                    </Label>
                    <Switch
                      id={`igrow-${watch.id}`}
                      checked={cardSettings.showRowInstagram}
                      onCheckedChange={(v) => updateCardSettings({ showRowInstagram: v })}
                    />
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <Label htmlFor={`ig-${watch.id}`} className="text-sm font-normal">
                      Dölj Instagram-knappar vid matcher
                    </Label>
                    <Switch
                      id={`ig-${watch.id}`}
                      checked={cardSettings.hideMatchInstagram}
                      onCheckedChange={(v) => updateCardSettings({ hideMatchInstagram: v })}
                    />
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <Label htmlFor={`ncb-${watch.id}`} className="text-sm font-normal">
                      Dölj färgknappar vid lagnamn (kommande match)
                    </Label>
                    <Switch
                      id={`ncb-${watch.id}`}
                      checked={cardSettings.hideNameColorButtons}
                      onCheckedChange={(v) => updateCardSettings({ hideNameColorButtons: v })}
                    />
                  </div>


                  <div className="flex items-center justify-between gap-3">
                    <Label htmlFor={`bet-${watch.id}`} className="text-sm font-normal">
                      Endast en Bett-knapp per match
                    </Label>
                    <Switch
                      id={`bet-${watch.id}`}
                      checked={cardSettings.singleBetButton}
                      onCheckedChange={(v) => updateCardSettings({ singleBetButton: v })}
                    />
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <Label htmlFor={`cal-${watch.id}`} className="text-sm font-normal">
                      Synka matcher till kalendern
                    </Label>
                    <Switch
                      id={`cal-${watch.id}`}
                      checked={calendarSync}
                      disabled={calSyncMut.isPending}
                      onCheckedChange={(v) => calSyncMut.mutate(v)}
                    />
                  </div>
                  {calendarSync ? (
                    <div className="flex items-center justify-between gap-3">
                      <Label htmlFor={`calarm-${watch.id}`} className="text-sm font-normal">
                        Påminnelse innan matchstart
                      </Label>
                      <select
                        id={`calarm-${watch.id}`}
                        value={String(calendarAlarm)}
                        disabled={calAlarmMut.isPending}
                        onChange={(e) => calAlarmMut.mutate(parseInt(e.target.value, 10))}
                        className="h-8 rounded-md border border-input bg-surface px-2 text-xs text-foreground"
                      >
                        <option value="0">Ingen</option>
                        <option value="15">15 min</option>
                        <option value="30">30 min</option>
                        <option value="60">1 h</option>
                        <option value="120">2 h</option>
                        <option value="180">3 h</option>
                        <option value="360">6 h</option>
                        <option value="720">12 h</option>
                        <option value="1440">1 dygn</option>
                        <option value="2880">2 dygn</option>
                      </select>
                    </div>
                  ) : null}

                </PopoverContent>
              </Popover>

              <Popover>
                <PopoverTrigger asChild>
                  <Button
                    size="icon"
                    variant="ghost"
                    title="Markera kortet med en färg"
                    aria-label="Markera kortet med en färg"
                    className={
                      cardColor
                        ? "h-9 w-9 text-foreground sm:h-10 sm:w-10"
                        : "h-9 w-9 text-muted-foreground hover:text-primary sm:h-10 sm:w-10"
                    }
                  >
                    <Palette className="h-5 w-5" />
                  </Button>
                </PopoverTrigger>
                <PopoverContent align="end" className="w-auto p-2">
                  <div className="flex items-center gap-1.5">
                    {CARD_COLORS.map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        title={c.label}
                        aria-label={c.label}
                        onClick={() => setCardColor(cardColor === c.id ? null : c.id)}
                        className={`h-7 w-7 rounded-full ${c.swatch} transition ${
                          cardColor === c.id ? "ring-2 ring-foreground ring-offset-2 ring-offset-popover" : "hover:scale-110"
                        }`}
                      />
                    ))}
                    <button
                      type="button"
                      title="Ingen färg"
                      aria-label="Ingen färg"
                      onClick={() => setCardColor(null)}
                      className="grid h-7 w-7 place-items-center rounded-full border border-border text-muted-foreground transition hover:text-foreground"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                </PopoverContent>
              </Popover>

              <Button
                type="button"
                size="icon"
                variant="ghost"
                title="Ta bort bevakningen"
                aria-label="Ta bort bevakningen"
                className="relative z-10 h-9 w-9 text-muted-foreground hover:text-destructive sm:h-10 sm:w-10"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  onDelete();
                }}
              >
                <Trash2 className="h-5 w-5" />
              </Button>
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
        <span className="inline-flex items-center overflow-hidden rounded-md bg-emerald-500/10 font-semibold text-emerald-400">
          <button
            type="button"
            onClick={() => onOpenGuessDialog?.("win")}
            className="inline-flex items-center gap-1 px-2 py-1 transition hover:bg-emerald-500/20"
          >
            <TrendingUp className="h-3 w-3" /> {stats.w + bonus.points.win} vinst
            {stats.w + bonus.points.win === 1 ? "" : "er"}
            {bonus.points.win > 0 ? (
              <span className="ml-1 rounded bg-emerald-500/20 px-1">+{bonus.points.win}</span>
            ) : null}
          </button>
          <button
            type="button"
            title="Lägg till pluspoäng (vinst)"
            aria-label="Lägg till pluspoäng på vinster"
            onClick={() => bonus.update("win", 1)}
            className="grid h-7 w-6 place-items-center border-l border-emerald-500/20 transition hover:bg-emerald-500/25"
          >
            <Plus className="h-3 w-3" />
          </button>
          {bonus.points.win > 0 ? (
            <button
              type="button"
              title="Nollställ pluspoäng (vinst)"
              aria-label="Nollställ pluspoäng på vinster"
              onClick={() => bonus.clear("win")}
              className="grid h-7 w-6 place-items-center border-l border-emerald-500/20 transition hover:bg-emerald-500/25"
            >
              <X className="h-3 w-3" />
            </button>
          ) : null}
        </span>
        <span className="inline-flex items-center overflow-hidden rounded-md bg-rose-500/10 font-semibold text-rose-400">
          <button
            type="button"
            onClick={() => onOpenGuessDialog?.("loss")}
            className="inline-flex items-center gap-1 px-2 py-1 transition hover:bg-rose-500/20"
          >
            <TrendingDown className="h-3 w-3" /> {stats.l + bonus.points.loss} förlust
            {stats.l + bonus.points.loss === 1 ? "" : "er"}
            {bonus.points.loss > 0 ? (
              <span className="ml-1 rounded bg-rose-500/20 px-1">+{bonus.points.loss}</span>
            ) : null}
          </button>
          <button
            type="button"
            title="Lägg till pluspoäng (förlust)"
            aria-label="Lägg till pluspoäng på förluster"
            onClick={() => bonus.update("loss", 1)}
            className="grid h-7 w-6 place-items-center border-l border-rose-500/20 transition hover:bg-rose-500/25"
          >
            <Plus className="h-3 w-3" />
          </button>
          {bonus.points.loss > 0 ? (
            <button
              type="button"
              title="Nollställ pluspoäng (förlust)"
              aria-label="Nollställ pluspoäng på förluster"
              onClick={() => bonus.clear("loss")}
              className="grid h-7 w-6 place-items-center border-l border-rose-500/20 transition hover:bg-rose-500/25"
            >
              <X className="h-3 w-3" />
            </button>
          ) : null}
        </span>

        {stats.net !== 0 && (
          <span
            className={`inline-flex items-center gap-1 rounded-md px-2 py-1 font-semibold ${
              stats.net > 0
                ? "bg-emerald-500/10 text-emerald-400"
                : "bg-rose-500/10 text-rose-400"
            }`}
          >
            Netto: {stats.net > 0 ? "+" : ""}
            {stats.net.toFixed(2)}
          </span>
        )}
      </div>


      <div className="mt-4">
        <div className="mb-2 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            <Calendar className="h-3.5 w-3.5 text-primary" /> Kommande match
            {stakeOnly ? (
              <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-semibold normal-case tracking-normal text-emerald-400">
                Matchen är från Stake
              </span>
            ) : null}
          </div>
          {isManualMma && <ManualMatchDialog watch={watch} />}
        </div>
        {upcomingList.length === 0 ? (
          <div className="flex items-center justify-between gap-2 rounded-xl border border-border/60 bg-surface/50 p-3 text-sm text-muted-foreground">
            <span>Inga kommande matcher hittade.</span>
            {recentList.length > 0 && (
              <Button
                size="icon"
                variant="ghost"
                onClick={() => setShowLast((v) => !v)}
                aria-expanded={showLast}
                title={showLast ? "Dölj senaste match" : "Visa senaste match"}
                aria-label={showLast ? "Dölj senaste match" : "Visa senaste match"}
                className={
                  showLast
                    ? "h-9 w-9 bg-amber-500/20 text-amber-400"
                    : "h-9 w-9 text-muted-foreground hover:text-amber-400"
                }
              >
                <History className="h-5 w-5" />
              </Button>
            )}
          </div>
        ) : (
          <ul className="space-y-2">
            {upcomingList.map((e, idx) => (
              <MatchRow
                key={e.external_id}
                event={e}
                watch={watch}
                watchedNames={watchedNames}
                leagueHighlights={leagueHighlights}
                bet={findBet(e)}
                upcoming
                hideInstagram={cardSettings.hideMatchInstagram}
                singleBet={cardSettings.singleBetButton}
                notifies={idx === 0}
                scheduleToggle={idx === 0 ? { show: showSchedule, onToggle: () => setShowSchedule((v) => !v) } : undefined}
                recentToggle={idx === 0 && recentList.length > 0 ? { show: showLast, onToggle: () => setShowLast((v) => !v) } : undefined}

                bookmaker={
                  showHajperLink
                    ? stakeOnly
                      ? {
                          label: "Stake",
                          onOpen: () => void openStake(watch, e, stakeEventUrlFn),
                          onPrefetch: () => undefined,
                        }
                      : {
                          label: "Hajper",
                          onOpen: () => openHajper(watch, e, hajperEventUrlFn, stakeEventUrlFn, prefersStake, preferredStakeUrl),
                          onPrefetch: () => prefetchMatchLink(hajperLinkRequest(watch, e, hajperEventUrlFn, stakeEventUrlFn, prefersStake, preferredStakeUrl)),
                        }
                    : undefined
                }
              />
            ))}
          </ul>
        )}
      </div>

      {sourceUrl && showSource && (
        <div className="mt-4 rounded-xl border border-sky-500/40 bg-sky-500/5 p-3">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-sky-400">
              <Link2 className="h-3.5 w-3.5" /> Egen källa
            </div>
            <div className="flex items-center gap-2">
              <a
                href={sourceUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
              >
                <ExternalLink className="h-3 w-3" />
                <span className="max-w-[180px] truncate">
                  {(() => {
                    try {
                      return new URL(sourceUrl).hostname.replace(/^www\./, "");
                    } catch {
                      return sourceUrl;
                    }
                  })()}
                </span>
              </a>
              <Button
                size="sm"
                variant="ghost"
                className="h-7 px-2 text-xs text-muted-foreground hover:text-foreground"
                onClick={() => setShowSource(false)}
              >
                Dölj
              </Button>
            </div>
          </div>

          {sourceLoading && sourceEvents.length === 0 && standings.length === 0 ? (
            <p className="text-sm text-muted-foreground">Läser sidan…</p>
          ) : sourceData?.error && sourceEvents.length === 0 && standings.length === 0 ? (
            <p className="text-sm text-muted-foreground">{sourceData.error}</p>
          ) : (
            <div className="space-y-3">
              {sourceEvents.length > 0 && (
                <ul className="divide-y divide-border/60 overflow-hidden rounded-lg border border-border/60 bg-background/40">
                  {sourceEvents
                    .slice(0, 12)

                    .map((rawEvent) => {
                      // Egen källa innehåller normalt bara fight card och starttid.
                      // Koppla in det officiella UFC-resultatet innan raden visas.
                      const e = withScores(rawEvent);
                      // Ett officiellt resultat betyder att matchen är avslutad även
                      // om källsidan återanvänder galans kommande/avrundade starttid.
                      // Annars renderades färdiga UFC-fighter som "kommande" och
                      // rätt/fel-statusen doldes trots att poängen redan fanns.
                      const eFuture =
                        !hasFinalScore(e) &&
                        (!e.timestamp || new Date(e.timestamp).getTime() > Date.now());

                      return (
                        <MatchRow
                          key={e.external_id}
                          event={e}
                          watch={watch}
                          watchedNames={watchedNames}
                          leagueHighlights={leagueHighlights}
                          bet={findBet(e)}
                          upcoming={eFuture}
                          hideInstagram={cardSettings.hideMatchInstagram}
                          singleBet={cardSettings.singleBetButton}
                          leagueBet
                          notifies
                          bookmaker={{
                            label: "Hajper",
                            onOpen: () => openHajper(watch, e, hajperEventUrlFn, stakeEventUrlFn),
                            onPrefetch: () =>
                              prefetchMatchLink(
                                hajperLinkRequest(watch, e, hajperEventUrlFn, stakeEventUrlFn),
                              ),
                          }}
                        />
                      );
                    })}


                </ul>
              )}

              {standings.length > 0 && (
                <div className="overflow-hidden rounded-lg border border-border/60 bg-background/40">
                  <div className="border-b border-border/60 px-3 py-2 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                    Tabell
                  </div>
                  <ul className="divide-y divide-border/60">
                    {standings.slice(0, 25).map((row, i) => (
                      <li
                        key={`${row.team}-${i}`}
                        className="flex items-center gap-3 px-3 py-1.5 text-sm"
                      >
                        <span className="w-6 shrink-0 font-mono text-xs text-muted-foreground">
                          {row.position ?? i + 1}
                        </span>
                        <span className="min-w-0 flex-1 break-words">{row.team}</span>
                        {row.played !== null && (
                          <span className="shrink-0 font-mono text-xs text-muted-foreground">
                            {row.played} m
                          </span>
                        )}
                        {row.points !== null && (
                          <span className="shrink-0 font-mono text-xs font-semibold text-foreground">
                            {row.points} p
                          </span>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {sourceEvents.length === 0 && standings.length === 0 && (
                <p className="text-sm text-muted-foreground">
                  Hittade ingen match- eller tabellinformation på sidan.
                </p>
              )}
            </div>
          )}
          <div className="mt-2 flex justify-center">
            <Button
              size="sm"
              variant="ghost"
              className="h-7 gap-1 px-3 text-xs text-muted-foreground hover:text-foreground"
              onClick={() => setShowSource(false)}
            >
              <X className="h-3.5 w-3.5" /> Stäng
            </Button>
          </div>
        </div>
      )}

      {sourceUrl && !showSource && (
        <div className="mt-4 flex justify-center">
          <Button
            size="sm"
            variant="ghost"
            className="h-7 gap-1 px-3 text-xs text-sky-400 hover:text-sky-300"
            onClick={() => setShowSource(true)}
          >
            <Link2 className="h-3.5 w-3.5" /> Visa egen källa
          </Button>
        </div>
      )}





      {showSchedule && (
        <div className="mt-4 rounded-xl border-2 border-primary/60 bg-primary/5 p-3 shadow-glow">
          <div className="mb-2 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-primary">
              <CalendarDays className="h-3.5 w-3.5" />
              {watch.entity_type === "league"
                ? "Hajpers kommande matcher för ligan"
                : watch.entity_type === "player"
                  ? `Hajpers matcher — ${watch.league ?? watch.name}`
                  : `Hajpers matcher — ${watch.name}`}
            </div>
            <Button
              size="sm"
              variant="ghost"
              className="h-7 px-2 text-xs text-muted-foreground hover:text-foreground"
              onClick={() => setShowSchedule(false)}
            >
              Dölj
            </Button>
          </div>
          {scheduleList.length === 0 ? (
            <div className="flex flex-col items-center gap-2">
              <p className="text-sm text-muted-foreground">
                {scheduleLoading || stakeScheduleLoading
                  ? "Hämtar från Hajper och Stake…"
                  : "Inga kommande matcher finns hos Hajper eller Stake just nu."}
              </p>
              <Button
                size="sm"
                variant="ghost"
                className="h-7 gap-1 px-3 text-xs text-muted-foreground hover:text-foreground"
                onClick={() => setShowSchedule(false)}
              >
                <X className="h-3.5 w-3.5" /> Stäng
              </Button>
            </div>
          ) : (
            <ul className="divide-y divide-border/60 overflow-hidden rounded-lg border border-border/60 bg-background/40">
              {scheduleList.map((e) => (
                <ScheduleListRow
                  key={e.external_id}
                  event={e}
                  watch={watch}
                  isTarget={highlightEventId != null && e.external_id === highlightEventId}
                  hajperEventUrlFn={hajperEventUrlFn}
                  stakeEventUrlFn={stakeEventUrlFn}
                  leagueHighlights={leagueHighlights}
                />
              ))}
            </ul>
          )}
          {scheduleList.length > 0 && (
            <div className="mt-2 flex justify-center">
              <Button
                size="sm"
                variant="ghost"
                className="h-7 gap-1 px-3 text-xs text-muted-foreground hover:text-foreground"
                onClick={() => setShowSchedule(false)}
              >
                <X className="h-3.5 w-3.5" /> Stäng
              </Button>
            </div>
          )}
        </div>
      )}



      {showRecent && (
        <div className="mt-4 rounded-xl border-2 border-amber-500/60 bg-amber-500/5 p-3 shadow-glow">
          <div className="mb-2 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-amber-400">
              <History className="h-3.5 w-3.5" />
              Senaste matcher (en månad)
            </div>
            <Button
              size="sm"
              variant="ghost"
              className="h-7 px-2 text-xs text-muted-foreground hover:text-foreground"
              onClick={() => setShowRecent(false)}
            >
              Dölj
            </Button>
          </div>
          {recentMonthList.length === 0 ? (
            <p className="text-sm text-muted-foreground">Inga spelade matcher de senaste 3 dagarna.</p>
          ) : (
            <ul className="divide-y divide-border/60 overflow-hidden rounded-lg border border-border/60 bg-background/40">
              {recentMonthList.map((e) => (
                <li key={e.external_id} className="px-3 py-2">
                  <MatchRow event={e} watch={watch} watchedNames={watchedNames} leagueHighlights={leagueHighlights} bet={findBet(e)} />
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {recentPanelList.length > 0 && showLast && (
        <div className="mt-4">
          <div className="mb-2 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              <Clock className="h-3.5 w-3.5" /> Senaste match
            </div>
            <div className="flex items-center gap-1">
              <Button
                size="sm"
                variant="ghost"
                disabled={fetchingScores}
                title="Hämta resultat för matchen"
                aria-label="Hämta resultat för matchen"
                className="h-7 gap-1 px-2 text-xs text-muted-foreground hover:text-primary"
                onClick={async () => {
                  const targets = recentPanelList.filter((e) => e.timestamp);
                  if (!targets.length) return;
                  setFetchingScores(true);
                  try {
                    const results = (await matchResultsFn({
                      data: {
                        matches: targets.map((e) => ({
                          externalId: e.external_id,
                          home: e.home,
                          away: e.away,
                          timestamp: new Date(e.timestamp as string).toISOString(),
                          league: e.league ?? watch.league,
                          sport: e.sport ?? watch.sport,
                        })),
                      },
                    })) as Array<{
                      external_id: string;
                      home_score: number | null;
                      away_score: number | null;
                    }>;
                    let found = 0;
                    setFetchedScores((prev) => {
                      const next = { ...prev };
                      for (const r of results ?? []) {
                        if (r.home_score != null && r.away_score != null) {
                          found += 1;
                          next[r.external_id] = { home: r.home_score, away: r.away_score };
                        }
                      }
                      return next;
                    });
                    if (found > 0) toast.success("Resultat hämtat");
                    else toast.error("Hittade inget resultat för matchen ännu");
                  } catch (err) {
                    toast.error(
                      err instanceof Error ? err.message : "Kunde inte hämta resultat",
                    );
                  } finally {
                    setFetchingScores(false);
                  }

                }}
              >
                <RotateCcw className={`h-3.5 w-3.5 ${fetchingScores ? "animate-spin" : ""}`} />
                <span className="hidden sm:inline">
                  {fetchingScores ? "Hämtar…" : "Hämta resultat"}
                </span>
              </Button>

              <Button
                size="sm"
                variant="ghost"
                onClick={() => setShowRecent((v) => !v)}
                aria-expanded={showRecent}
                title={showRecent ? "Dölj senaste matcher" : "Visa senaste matcher (en månad)"}
                aria-label={showRecent ? "Dölj senaste matcher" : "Visa senaste matcher (en månad)"}
                className={
                  showRecent
                    ? "h-7 gap-1 bg-amber-500/20 px-2 text-xs text-amber-400 hover:text-amber-400"
                    : "h-7 gap-1 px-2 text-xs text-muted-foreground hover:text-amber-400"
                }
              >
                <History className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">{showRecent ? "Dölj" : "Visa fler"}</span>
              </Button>
              <Button
                size="sm"
                variant="ghost"
                className="h-7 px-2 text-xs text-muted-foreground hover:text-foreground"
                onClick={() => setShowLast(false)}
              >
                Dölj
              </Button>
            </div>
          </div>
          {recentList[0] ? (
            <div className="mb-2 flex items-center gap-2 rounded-lg border border-border/60 bg-background/40 px-3 py-2">
              <span className="min-w-0 flex-1 break-words text-sm font-semibold text-foreground">
                {`${recentList[0].home} vs ${recentList[0].away}`}
              </span>
              <Button
                size="sm"
                variant="ghost"
                className="h-7 shrink-0 px-2 text-xs text-muted-foreground hover:text-primary"
                title="Kopiera matchraden"
                aria-label="Kopiera matchraden"
                onClick={async () => {
                  const text = `${recentList[0].home} vs ${recentList[0].away}`;
                  try {
                    await navigator.clipboard.writeText(text);
                    toast.success("Matchraden kopierad");
                  } catch {
                    toast.error("Kunde inte kopiera");
                  }
                }}
              >
                <Copy className="h-3.5 w-3.5" />
              </Button>
            </div>
          ) : null}
          <ul className="space-y-2">

            {recentPanelList.map((e) => (
              <li key={e.external_id} className="relative">
                <MatchRow
                  event={e}
                  watch={watch}
                  watchedNames={watchedNames}
                  leagueHighlights={leagueHighlights}
                  bet={findBet(e)}
                />
                <div className="mt-1 flex justify-end">
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-6 gap-1 px-2 text-[11px] text-muted-foreground hover:text-destructive"
                    title="Ta bort från senaste match"
                    aria-label="Ta bort från senaste match"
                    onClick={() => hideRecentEvent(eventIdentity(e))}
                  >
                    <X className="h-3 w-3" /> Ta bort
                  </Button>
                </div>
              </li>
            ))}

          </ul>
        </div>
      )}


      <PendingBetsDialog
        open={showPending}
        onClose={() => setShowPending(false)}
        watch={watch}
        bets={pendingBets}
        events={dedupeEvents([...rawUpcoming, ...rawRecent, ...sourceEvents, ...rememberedEvents, ...manualEvents])}
      />

    </div>
  );
}

function SourceDialog({ watch }: { watch: Watch }) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [url, setUrl] = useState(watch.source_url ?? "");
  const saveFn = useServerFn(setWatchSourceUrl);

  const mut = useMutation({
    mutationFn: (value: string | null) => saveFn({ data: { id: watch.id, source_url: value } }),
    onSuccess: (_r, value) => {
      toast.success(value ? "Källa sparad — kortet hämtar från sidan" : "Källa borttagen");
      qc.invalidateQueries({ queryKey: ["watches"] });
      qc.invalidateQueries({ queryKey: ["source-page", watch.id] });
      setOpen(false);
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Kunde inte spara källan"),
  });

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button
          size="icon"
          variant="ghost"
          title="Egen informationskälla (webbsida)"
          aria-label="Egen informationskälla"
          className={
            watch.source_url
              ? "h-9 w-9 text-sky-400 sm:h-10 sm:w-10"
              : "h-9 w-9 text-muted-foreground hover:text-sky-400 sm:h-10 sm:w-10"
          }
        >
          <Link2 className="h-5 w-5" />
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Informationskälla</DialogTitle>
          <DialogDescription>
            Klistra in en webbsida för {watch.name}. Kortet hämtar då kommande matcher och
            tabell direkt från den sidan.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-2">
          <Label htmlFor={`source-${watch.id}`}>Webbadress</Label>
          <Input
            id={`source-${watch.id}`}
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="https://example.com/liga/tabell"
            inputMode="url"
          />
        </div>
        <DialogFooter className="gap-2 sm:justify-between">
          {watch.source_url ? (
            <Button
              variant="ghost"
              className="text-muted-foreground hover:text-destructive"
              disabled={mut.isPending}
              onClick={() => {
                setUrl("");
                mut.mutate(null);
              }}
            >
              Ta bort källa
            </Button>
          ) : (
            <span />
          )}
          <Button
            className="bg-primary text-primary-foreground hover:bg-primary/90"
            disabled={mut.isPending || !url.trim()}
            onClick={() => mut.mutate(url.trim())}
          >
            Spara källa
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function OutcomeBadge({ outcome }: { outcome: Bet["outcome"] }) {
  if (outcome === "win")
    return (
      <span className="inline-flex items-center gap-1 rounded-md bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-emerald-400">
        <TrendingUp className="h-3 w-3" /> Vinst
      </span>
    );
  if (outcome === "loss")
    return (
      <span className="inline-flex items-center gap-1 rounded-md bg-rose-500/15 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-rose-400">
        <TrendingDown className="h-3 w-3" /> Förlust
      </span>
    );
  if (outcome === "void")
    return (
      <span className="inline-flex items-center gap-1 rounded-md bg-muted px-1.5 py-0.5 text-[10px] font-semibold uppercase text-muted-foreground">
        <Minus className="h-3 w-3" /> Void
      </span>
    );
  return (
    <span className="inline-flex items-center gap-1 rounded-md bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-amber-400">
      Pending
    </span>
  );
}

/**
 * Visar utfallsbrickan för ett bett. När bettet fortfarande är "pending" går
 * brickan att klicka upp så att man ser vem man har bettat på (vinnare/favorit)
 * även på avslutade matcher i "egen källa"-tabellen.
 */
function PendingBetReveal({
  event,
  bet,
  guess,
}: {
  event: UpcomingEvent;
  bet?: Bet | null;
  guess: Bet["outcome"] | null;
}) {
  const [open, setOpen] = useState(false);
  const outcome = (guess ?? bet?.outcome ?? "pending") as Bet["outcome"];
  if (!bet) return null;

  if (outcome !== "pending") return <OutcomeBadge outcome={outcome} />;

  const sideName = (key: "home" | "away" | null) =>
    key === "home" ? event.home ?? "Hemma" : key === "away" ? event.away ?? "Borta" : null;

  const slots = [
    { pick: bet.pick_side ?? null, fav: bet.favorite_side ?? null, label: "Match" },
    { pick: bet.pick_side_2 ?? null, fav: bet.favorite_side_2 ?? null, label: "Match" },
    { pick: bet.pick_side_3 ?? null, fav: bet.favorite_side_3 ?? null, label: "Liga" },
  ].filter((s) => s.pick || s.fav);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          onClick={(e) => e.stopPropagation()}
          title="Klicka för att se vem du bettat på"
          aria-label="Visa bett"
          className="cursor-pointer rounded-md transition hover:ring-2 hover:ring-amber-400/50"
        >
          <OutcomeBadge outcome="pending" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-60 space-y-2 p-3">
        <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          Ditt bett
        </p>
        {slots.length === 0 ? (
          <p className="text-sm text-muted-foreground">Inget val registrerat.</p>
        ) : (
          slots.map((s, i) => (
            <div key={i} className="space-y-0.5">
              {s.pick && (
                <p className="text-sm">
                  <span className="text-muted-foreground">Vinnare: </span>
                  <span className="font-medium text-amber-300">{sideName(s.pick)}</span>
                </p>
              )}
              {s.fav && s.fav !== s.pick && (
                <p className="text-sm">
                  <span className="text-muted-foreground">Favorit: </span>
                  <span className="font-medium text-sky-300">{sideName(s.fav)}</span>
                </p>
              )}
            </div>
          ))
        )}
        {bet.stake != null && (
          <p className="text-xs text-muted-foreground">Insats: {bet.stake}</p>
        )}
        {bet.payout != null && (
          <p className="text-xs text-muted-foreground">Utbetalning: {bet.payout}</p>
        )}
        {bet.note ? <p className="text-xs text-muted-foreground">{bet.note}</p> : null}
      </PopoverContent>
    </Popover>
  );
}

function MatchRow({
  event,
  watch,
  watchedNames,
  leagueHighlights,
  bet,
  upcoming,
  notifies,
  bookmaker,
  hideInstagram,
  singleBet,
  scheduleToggle,
  recentToggle,
  leagueBet,
}: {
  event: UpcomingEvent;
  watch: Watch;
  watchedNames: Set<string>;
  leagueHighlights: readonly LeagueHighlight[];
  bet: Bet | undefined;
  upcoming?: boolean;
  notifies?: boolean;
  bookmaker?: { label: string; onOpen: () => void; onPrefetch: () => void };
  hideInstagram?: boolean;
  singleBet?: boolean;
  scheduleToggle?: { show: boolean; onToggle: () => void };
  recentToggle?: { show: boolean; onToggle: () => void };
  /** Visa liga-bett-knappen även på kort som inte är ligor (UFC-kortets egen källa). */
  leagueBet?: boolean;

}) {
  const hasScore = hasFinalScore(event);
  const isFuture =
    !hasScore && !!event.timestamp && new Date(event.timestamp).getTime() > Date.now();
  const homeWin = hasScore && (event.home_score as number) > (event.away_score as number);
  const awayWin = hasScore && (event.away_score as number) > (event.home_score as number);
  const draw = hasScore && !homeWin && !awayWin;
  const winnerLabel = hasScore
    ? draw
      ? "Oavgjort"
      : `Vinnare: ${homeWin ? event.home : event.away}`
    : null;
  // Automatiskt resultat på egen gissning när matchen är spelad.
  // Ett manuellt satt "void" gäller alltid före den härledda gissningen.
  // Valet kan ligga i vilken bett-slot som helst (UFC-korten i "egen källa"
  // använder ofta slot 2 eller liga-sloten), så alla slots vägs in.
  const storedPickedSide = bet?.pick_side ?? bet?.pick_side_2 ?? bet?.pick_side_3 ?? null;
  // Samma fight kan komma från två källor med omvänd röd/blå ordning. Översätt
  // därför det sparade valet via deltagarnamnet innan rätt/fel räknas ut.
  const storedPickedName =
    storedPickedSide === "home"
      ? bet?.home
      : storedPickedSide === "away"
        ? bet?.away
        : null;
  const pickedSide = storedPickedName
    ? normalizeBetName(storedPickedName) === normalizeBetName(event.home ?? "")
      ? "home"
      : normalizeBetName(storedPickedName) === normalizeBetName(event.away ?? "")
        ? "away"
        : storedPickedSide
    : storedPickedSide;
  const guessOutcome: Bet["outcome"] | null =
    bet?.outcome === "void"
      ? null
      : bet?.outcome === "win" || bet?.outcome === "loss"
        ? bet.outcome
        : hasScore && pickedSide
          ? // Oavgjort = förlust, samma regel som avräkningen.
            draw
            ? "loss"
            : (pickedSide === "home" ? homeWin : awayWin)
              ? "win"
              : "loss"
          : null;


  const [matchColor, , matchColorSetAt] = useMatchColor(event);
  const [cardSettings] = useCardSettings(watch.id);
  const isLeague = watch.entity_type === "league";
  const leagueMembersGreen = isLeagueMemberHighlighted(
    event.league ?? (isLeague ? watch.name : watch.league),
    event.sport ?? watch.sport,
    leagueHighlights,
    { home: event.home, away: event.away, event_name: event.event_name },
  );
  


  const sides = [event.home, event.away].filter((s): s is string => Boolean(s));

  return (
    <li
      className={`rounded-lg border px-2 py-2 transition-colors ${
        matchColorClass(matchColor)
          ? matchColorClass(matchColor)
          : guessOutcome === "loss"
            ? "border-rose-500/60 bg-rose-500/10 ring-1 ring-rose-500/30"
            : guessOutcome === "win"
              ? "border-emerald-500/60 bg-emerald-500/10 ring-1 ring-emerald-500/30"
              : "border-border/50 bg-surface/40"
      } relative`}

    >
      {matchColor && (
        <MatchColorCountdown setAt={matchColorSetAt} color={matchColor} className="absolute right-1.5 top-1 z-20" />
      )}
      {upcoming ? (
        <>
          {/* Datumrad överst — likt sportsidornas kort */}
          <p className="flex min-w-0 items-center gap-1.5 text-base font-medium text-primary">
            <CalendarClock className="h-4 w-4 shrink-0" />
            <span className="break-words">{formatMatchDate(event.timestamp) || "Datum ej bekräftat"}</span>
          </p>

          {/* Sidor som rader: namn + Instagram + Bett-knapp */}
          {sides.length === 2 ? (
            <div className="mt-1.5 space-y-1">
              {([
                { key: "home", side: event.home ?? "", win: homeWin, lose: awayWin },
                { key: "away", side: event.away ?? "", win: awayWin, lose: homeWin },
              ] as const).map((row, index) => (
                <div key={`${row.side}-${index}`} className="flex min-w-0 items-center gap-2">
                  {cardSettings.hideNameColorButtons ? (
                    <MarkedText name={row.side} className="flex-1">
                      <CopyableName
                        name={row.side}
                        className={`min-w-0 text-base font-medium ${leagueMembersGreen ? LEAGUE_MEMBER_NAME_CLASS : isLeague && watchedNameClass(row.side, watchedNames) ? "text-sky-400" : row.win ? "text-primary" : draw ? "" : row.lose ? "text-muted-foreground" : ""}`}
                      />
                    </MarkedText>
                  ) : (
                    <MarkableName name={row.side}>
                      <CopyableName
                        name={row.side}
                        className={`min-w-0 text-base font-medium ${leagueMembersGreen ? LEAGUE_MEMBER_NAME_CLASS : isLeague && watchedNameClass(row.side, watchedNames) ? "text-sky-400" : row.win ? "text-primary" : draw ? "" : row.lose ? "text-muted-foreground" : ""}`}
                      />
                    </MarkableName>
                  )}
                  {!hideInstagram && row.side && (
                    <LongPressInstagramButton
                      subject={row.side}
                      size="md"
                      stopPropagation
                      title={`Öppna ${row.side} på Instagram`}
                      ariaLabel={`Öppna ${row.side} på Instagram`}
                      onClick={() =>
                        openInstagram({
                          name: row.side,
                          entity_type:
                            watch.entity_type === "league" ? "team" : watch.entity_type,
                          league: watch.league ?? null,
                        } as Pick<Watch, "name" | "entity_type" | "league">)
                      }
                    />
                  )}
                  {row.side && (!singleBet || index === 0) && (
                    <SideBetButton
                      watch={watch}
                      event={event}
                      bet={bet}
                      sideName={row.side}
                      slot={singleBet ? 1 : index === 0 ? 1 : 2}
                      guessOutcome={guessOutcome}
                    />
                  )}
                </div>
              ))}
            </div>
          ) : event.event_name ? (
            <p className="mt-1.5 break-words text-sm text-foreground">
              <CopyableName name={event.event_name} className="text-sm text-foreground" />
            </p>
          ) : null}

          {/* Åtgärder i en kompakt rad */}
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            {(isLeague || leagueBet) && (
              <LeagueBetCell watch={watch} event={event} bet={bet} force={leagueBet} />
            )}
            {bet && (guessOutcome ?? bet.outcome) !== "pending" && (
              <OutcomeBadge outcome={guessOutcome ?? bet.outcome} />
            )}
            {guessOutcome && (
              <span
                className={`rounded-md px-2 py-1 text-xs font-semibold uppercase tracking-wider ${
                  guessOutcome === "win"
                    ? "bg-emerald-500/15 text-emerald-400"
                    : guessOutcome === "loss"
                      ? "bg-rose-500/15 text-rose-400"
                      : "bg-muted text-muted-foreground"
                }`}
              >
                {guessOutcome === "win"
                  ? "Rätt gissning"
                  : guessOutcome === "loss"
                    ? "Fel gissning"
                    : "Oavgjort"}
              </span>
            )}
            
            {bookmaker && (
              <Button
                size="icon"
                variant="outline"
                className="h-9 w-9 text-amber-400"
                title={`Spela på matchen hos ${bookmaker.label}`}
                aria-label={`Öppna matchen hos ${bookmaker.label}`}
                onPointerEnter={bookmaker.onPrefetch}
                onTouchStart={bookmaker.onPrefetch}
                onClick={bookmaker.onOpen}
              >
                <Ticket className="h-5 w-5" />
              </Button>
            )}
            <MatchNotifyButton watch={watch} event={event} className="h-9 w-9" />
            <MatchColorButton event={event} />
            {scheduleToggle && (
              <Button
                size="icon"
                variant="ghost"
                onClick={scheduleToggle.onToggle}
                aria-expanded={scheduleToggle.show}
                title={scheduleToggle.show ? "Dölj matchtabell" : "Visa hela matchtabellen"}
                aria-label={scheduleToggle.show ? "Dölj matchtabell" : "Visa hela matchtabellen"}
                className={
                  scheduleToggle.show
                    ? "h-9 w-9 bg-primary/20 text-primary"
                    : "h-9 w-9 text-muted-foreground hover:text-primary"
                }
              >
                <CalendarDays className="h-5 w-5" />
              </Button>
            )}
            {recentToggle && (
              <Button
                size="icon"
                variant="ghost"
                onClick={recentToggle.onToggle}
                aria-expanded={recentToggle.show}
                title={recentToggle.show ? "Dölj senaste match" : "Visa senaste match"}
                aria-label={recentToggle.show ? "Dölj senaste match" : "Visa senaste match"}
                className={
                  recentToggle.show
                    ? "h-9 w-9 bg-amber-500/20 text-amber-400"
                    : "h-9 w-9 text-muted-foreground hover:text-amber-400"
                }
              >
                <History className="h-5 w-5" />
              </Button>
            )}

          </div>
        </>
      ) : (
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-2">
          <div className="min-w-0 flex-1">
            <div className="flex min-w-0 flex-col gap-1.5">
              {([
                { key: "home", side: event.home ?? "", win: homeWin, lose: awayWin },
                { key: "away", side: event.away ?? "", win: awayWin, lose: homeWin },
              ] as const).map((row, index) => (
                <div key={`${row.side}-${index}`} className="flex min-w-0 flex-col gap-0.5">
                  <div className="flex min-w-0 items-center gap-1">
                    <CopyableName
                      name={row.side}
                      className={`min-w-0 text-base font-medium ${row.win ? "text-primary" : draw ? "" : row.lose ? "text-muted-foreground" : ""}`}
                    />
                    {/* Direkt på raden: syns det vilken fighter/lag du valde
                        och om gissningen blev rätt eller fel. */}
                    {pickedSide === row.key && (
                      <span
                        className={`shrink-0 rounded-md px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${
                          guessOutcome === "win"
                            ? "bg-emerald-500/20 text-emerald-400"
                            : guessOutcome === "loss"
                              ? "bg-rose-500/20 text-rose-400"
                              : "bg-amber-500/20 text-amber-300"
                        }`}
                        title="Ditt val"
                      >
                        {guessOutcome === "win"
                          ? "✓ Rätt"
                          : guessOutcome === "loss"
                            ? "✗ Fel"
                            : "Ditt val"}
                      </span>
                    )}

                    {!hideInstagram && row.side && (
                      <LongPressInstagramButton
                        subject={row.side}
                        size="sm"
                        stopPropagation
                        title={`Öppna ${row.side} på Instagram`}
                        ariaLabel={`Öppna ${row.side} på Instagram`}
                        onClick={() =>
                          openInstagram({
                            name: row.side,
                            entity_type:
                              watch.entity_type === "league" ? "team" : watch.entity_type,
                            league: watch.league ?? null,
                          } as Pick<Watch, "name" | "entity_type" | "league">)
                        }
                      />
                    )}
                    {/* Bettet från "Kommande match" följer med hit när matchen
                        är avslutad, så man kan följa upp sina val. */}
                    {row.side && (!singleBet || index === 0) && (
                      <SideBetButton
                        watch={watch}
                        event={event}
                        bet={bet}
                        sideName={row.side}
                        slot={singleBet ? 1 : index === 0 ? 1 : 2}
                        guessOutcome={guessOutcome}
                      />
                    )}
                    {hasScore && (
                      <span className="ml-auto shrink-0 rounded-md bg-primary/10 px-1.5 py-0.5 font-mono text-xs text-primary">
                        {index === 0 ? event.home_score : event.away_score}
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>

            {!isFuture && (
              <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                {hasScore ? (
                  <span className="inline-flex items-center gap-1 rounded-md border border-primary/40 bg-primary/10 px-2 py-0.5 font-mono text-sm font-semibold text-primary">
                    {event.home_score}–{event.away_score}
                  </span>
                ) : (
                  <span className="inline-flex items-center rounded-md border border-border/60 bg-surface/60 px-2 py-0.5 text-xs text-muted-foreground">
                    Resultat saknas
                  </span>
                )}
                {winnerLabel && (
                  <span className="text-xs font-medium text-primary">{winnerLabel}</span>
                )}
              </div>
            )}

            <div className="mt-1 font-mono text-sm text-primary">
              {formatDate(event.timestamp)}
            </div>
            {event.league && (
              <div className="mt-1 text-xs text-muted-foreground">{event.league}</div>
            )}
          </div>
          <div className="flex flex-col items-end gap-1.5">
            {bet && <OutcomeBadge outcome={guessOutcome ?? bet.outcome} />}
            {guessOutcome && (
              <span
                className={`rounded-md px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider ${
                  guessOutcome === "win"
                    ? "bg-emerald-500/15 text-emerald-400"
                    : guessOutcome === "loss"
                      ? "bg-rose-500/15 text-rose-400"
                      : "bg-muted text-muted-foreground"
                }`}
              >
                {guessOutcome === "win"
                  ? "Rätt gissning"
                  : guessOutcome === "loss"
                    ? "Fel gissning"
                    : "Oavgjort"}
              </span>
            )}
            {isLeague && <LeagueBetCell watch={watch} event={event} bet={bet} />}
            <MatchColorButton event={event} />
          </div>
        </div>
      )}
      {bet && (bet.stake != null || bet.payout != null || bet.note) && (
        <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 border-t border-border/60 pt-2 text-[11px] text-muted-foreground">
          {bet.stake != null && <span>Insats: <span className="text-foreground">{bet.stake}</span></span>}
          {bet.payout != null && <span>Utbetalning: <span className="text-foreground">{bet.payout}</span></span>}
          {bet.note && <span className="truncate max-w-[220px]">“{bet.note}”</span>}
        </div>
      )}
    </li>
  );
}

function PendingBetsDialog({
  open,
  onClose,
  watch,
  bets,
  events,
}: {
  open: boolean;
  onClose: () => void;
  watch: Watch;
  bets: Bet[];
  events: UpcomingEvent[];
}) {
  const eventMap = new Map(events.map((event) => [event.external_id, event]));
  const qc = useQueryClient();
  const delFn = useServerFn(deleteBet);
  const upsertFn = useServerFn(upsertBet);
  const removeMut = useMutation({
    mutationFn: async (id: string) => delFn({ data: { id } }),
    onMutate: (id) => {
      qc.setQueryData(["bets", watch.id], (old: Bet[] | undefined) =>
        (old ?? []).filter((b) => b.id !== id),
      );
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["bets", watch.id] });
      qc.invalidateQueries({ queryKey: ["ranking"] });
      qc.invalidateQueries({ queryKey: ["all-bets"] });
    },
    onError: (e) => {
      qc.invalidateQueries({ queryKey: ["bets", watch.id] });
      qc.invalidateQueries({ queryKey: ["ranking"] });
      qc.invalidateQueries({ queryKey: ["all-bets"] });
      toast.error(e instanceof Error ? e.message : "Kunde inte rensa bettet");
    },
  });

  /**
   * Manuell avräkning. Små lokala ligor (t.ex. Victorias divisioner i
   * Australien) saknas hos samtliga resultatkällor, så automatiken kan aldrig
   * stänga de bettet. Här kan utfallet sättas direkt — övriga fält (insats,
   * anteckning, vinnare/favorit i alla slots) bevaras och krypteras om.
   */
  const settleMut = useMutation({
    mutationFn: async ({ bet, outcome }: { bet: Bet; outcome: "win" | "loss" | "void" }) => {
      const secret = {
        outcome,
        stake: bet.stake ?? null,
        payout: bet.payout ?? null,
        note: bet.note ?? null,
        pick_side: bet.pick_side ?? null,
        favorite_side: bet.favorite_side ?? null,
        pick_side_2: bet.pick_side_2 ?? null,
        favorite_side_2: bet.favorite_side_2 ?? null,
        pick_side_3: bet.pick_side_3 ?? null,
        favorite_side_3: bet.favorite_side_3 ?? null,
      };
      const enc = await encryptSecret(secret);
      return upsertFn({
        data: {
          watchlist_id: bet.watchlist_id ?? watch.id,
          event_external_id: bet.event_external_id,
          event_time: bet.event_time,
          home: bet.home,
          away: bet.away,
          league: bet.league ?? null,
          ...secret,
          enc,
        },
      } as never);
    },
    onSuccess: () => {
      toast.success("Utfall sparat");
      qc.invalidateQueries({ queryKey: ["bets", watch.id] });
      qc.invalidateQueries({ queryKey: ["ranking"] });
      qc.invalidateQueries({ queryKey: ["all-bets"] });
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Kunde inte spara utfallet"),
  });
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Pending bett ({bets.length})</DialogTitle>
          <DialogDescription>Öppna en match för att justera utfall, vinnare, favorit eller belopp.</DialogDescription>
        </DialogHeader>
        {bets.length > 0 && (
          <button
            type="button"
            onClick={() => bets.forEach((b) => removeMut.mutate(b.id))}
            className="self-end rounded-md border border-destructive/50 px-2.5 py-1 text-xs font-medium text-destructive transition hover:bg-destructive/10"
          >
            Rensa alla
          </button>
        )}
        <div className="space-y-2">

          {bets.map((bet) => {
            const event = eventMap.get(bet.event_external_id) ?? {
              external_id: bet.event_external_id,
              event_name: [bet.home, bet.away].filter(Boolean).join(" vs "),
              home: bet.home ?? watch.name,
              away: bet.away ?? "Motståndare saknas",
              home_score: null,
              away_score: null,
              status: "Pending",
              league: bet.league ?? watch.league ?? undefined,
              timestamp: bet.event_time,
            };
            // Namnet hämtas från matchen när den finns, annars från bettets egna
            // sparade lagnamn — så att valet aldrig visas som ett streck.
            const sideName = (side: "home" | "away" | null | undefined) =>
              side === "home"
                ? event.home || bet.home || "Hemmalag"
                : side === "away"
                  ? event.away || bet.away || "Bortalag"
                  : null;
            const pickName = sideName(bet.pick_side);
            return (
              <div key={bet.id} className="flex items-center justify-between gap-3 rounded-lg border border-border bg-surface/50 p-3">
                <div className="min-w-0">
                  <p className="break-words text-sm font-medium">{event.home} vs {event.away}</p>
                  <p className="mt-0.5 text-xs text-muted-foreground">{formatDate(event.timestamp)}</p>
                  <div className="mt-1.5 flex flex-wrap items-center gap-1 text-[11px]">
                    {pickName && (
                      <span className="inline-flex items-center rounded-md border border-emerald-500/40 bg-emerald-500/10 px-1.5 py-0.5 font-medium text-emerald-400">
                        Vinnare: {pickName}
                      </span>
                    )}
                    {sideName(bet.pick_side_2) && (
                      <span className="inline-flex items-center rounded-md border border-amber-500/40 bg-amber-500/10 px-1.5 py-0.5 font-medium text-amber-400">
                        Vinnare 2: {sideName(bet.pick_side_2)}
                      </span>
                    )}
                  </div>
                  {/* Manuell avräkning för matcher ingen resultatkälla täcker. */}
                  <div className="mt-2 flex flex-wrap items-center gap-1 text-[11px]">
                    <span className="text-muted-foreground">Sätt utfall:</span>
                    {([
                      ["win", "Vinst", "border-emerald-500/50 text-emerald-400 hover:bg-emerald-500/10"],
                      ["loss", "Förlust", "border-rose-500/50 text-rose-400 hover:bg-rose-500/10"],
                      ["void", "Void", "border-border text-muted-foreground hover:bg-surface"],
                    ] as const).map(([key, label, cls]) => (
                      <button
                        key={key}
                        type="button"
                        disabled={settleMut.isPending}
                        onClick={() => settleMut.mutate({ bet, outcome: key })}
                        className={`rounded-md border px-2 py-0.5 font-medium transition disabled:opacity-50 ${cls}`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <BetDialog watch={watch} event={event} bet={bet} upcoming />
                  <button
                    type="button"
                    onClick={() => removeMut.mutate(bet.id)}
                    title="Rensa bettet"
                    className="rounded-md border border-destructive/50 px-2 py-1 text-xs font-medium text-destructive transition hover:bg-destructive/10"
                  >
                    Rensa
                  </button>
                </div>

              </div>
            );

          })}
        </div>
      </DialogContent>
    </Dialog>
  );
}

function SidePicker({
  label,
  home,
  away,
  value,
  onChange,
  accent,
}: {
  label: string;
  home: string;
  away: string;
  value: "home" | "away" | null;
  onChange: (v: "home" | "away" | null) => void;
  accent: "amber" | "emerald";
}) {
  const accentCls =
    accent === "amber"
      ? "border-amber-500/60 bg-amber-500/10 text-amber-400 ring-2 ring-amber-500/40"
      : "border-emerald-500/60 bg-emerald-500/10 text-emerald-400 ring-2 ring-emerald-500/40";
  const options: { key: "home" | "away"; name: string }[] = [
    { key: "home", name: home },
    { key: "away", name: away },
  ];
  return (
    <div>
      <div className="flex items-center justify-between">
        <Label>{label}</Label>
        {value && (
          <button
            type="button"
            onClick={() => onChange(null)}
            className="text-[11px] text-muted-foreground hover:text-foreground"
          >
            Rensa
          </button>
        )}
      </div>
      <div className="mt-1.5 grid grid-cols-2 gap-2">
        {options.map((o) => (
          <button
            key={o.key}
            type="button"
            onClick={() => onChange(value === o.key ? null : o.key)}
            className={`rounded-lg border px-3 py-2 text-sm font-medium transition text-left truncate ${
              value === o.key
                ? accentCls
                : "border-border bg-surface/30 text-muted-foreground hover:text-foreground"
            }`}
          >
            {o.name || "—"}
          </button>
        ))}
      </div>
    </div>
  );
}

/**
 * Bett-knapp vid vardera lag på ligakort. Sparar i databasen (samma tabell som
 * dialogen) så att valen räknas i rankningen och i vinst-/förlustrutorna.
 */
function SideBetButton({
  watch,
  event,
  bet,
  sideName,
  slot = 1,
  label,
  guessOutcome,
  compact = false,
}: {
  watch: Watch;
  event: UpcomingEvent;
  bet: Bet | undefined;
  sideName: string;
  /** 1 = hemmalaget, 2 = bortalaget, 3 = liga-bettet vid ligans namn. */
  slot?: 1 | 2 | 3;
  label?: string;
  guessOutcome: Bet["outcome"] | null;
  /** Kompakt höjd (h-8) så knappen radar jämt med ikonknapparna i schemaraden. */
  compact?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const qc = useQueryClient();
  const upsert = useServerFn(upsertBet);
  const del = useServerFn(deleteBet);

  const pickField =
    slot === 3 ? ("pick_side_3" as const) : slot === 2 ? ("pick_side_2" as const) : ("pick_side" as const);
  const favField =
    slot === 3
      ? ("favorite_side_3" as const)
      : slot === 2
        ? ("favorite_side_2" as const)
        : ("favorite_side" as const);
  const currentPick = bet?.[pickField] ?? null;
  const currentFav = bet?.[favField] ?? null;

  const sides = [
    { key: "home" as const, name: event.home ?? "" },
    { key: "away" as const, name: event.away ?? "" },
  ].filter((s) => s.name);

  // Matchens id kan skilja mellan källorna/vyerna. Finns bettet redan skriver
  // vi till samma rad så att valet följer med matchen i stället för att bli
  // ett nytt, tomt bett.
  const betEventId = bet?.event_external_id ?? event.external_id;

  // Gemensam nyckel för samma match oavsett vilken sida den visas på.
  const sharedKey = useMemo(
    () => matchBetSlotKeys(event.home, event.away, event.timestamp, slot)[0] ?? null,
    [event.home, event.away, event.timestamp, slot],
  );
  // Tabellen "egen källa" kan ha annan starttid än sportsidorna. Vi speglar
  // därför bettet på dagen före/efter och en datumlös nyckel också.
  const sharedKeys = useMemo(
    () => matchBetSlotKeys(event.home, event.away, event.timestamp, slot),
    [event.home, event.away, event.timestamp, slot],
  );
  const nameOfSide = (k: "home" | "away") => (k === "home" ? event.home ?? "" : event.away ?? "");

  const saveMut = useMutation({
    mutationFn: async (next: {
      pick_side: "home" | "away" | null;
      favorite_side: "home" | "away" | null;
      pick_side_2: "home" | "away" | null;
      favorite_side_2: "home" | "away" | null;
      pick_side_3: "home" | "away" | null;
      favorite_side_3: "home" | "away" | null;
    }) => {
      const secret = {
        outcome: bet?.outcome ?? ("pending" as Bet["outcome"]),
        stake: bet?.stake ?? null,
        payout: bet?.payout ?? null,
        note: bet?.note ?? null,
        ...next,
      };
      const enc = await encryptSecret(secret);
      return upsert({
        data: {
          watchlist_id: watch.id,
          event_external_id: betEventId,
          event_time: event.timestamp,
          home: event.home,
          away: event.away,
          league: event.league ?? null,
          ...secret,
          enc,
        },
      });
    },

    // Uppdatera cachen direkt så att valen aldrig blinkar bort medan
    // servern sparar.
    onMutate: (next) => {
      qc.setQueryData(["bets", watch.id], (old: Bet[] | undefined) => {
        const list = old ? [...old] : [];
        const i = list.findIndex((b) => b.event_external_id === betEventId);
        if (i >= 0) list[i] = { ...list[i], ...next };
        else
          list.push({
            ...(bet ?? {}),
            id: bet?.id ?? `tmp-${betEventId}`,
            watchlist_id: watch.id,
            event_external_id: betEventId,
            event_time: event.timestamp ?? null,
            home: event.home ?? null,
            away: event.away ?? null,
            league: event.league ?? null,
            outcome: bet?.outcome ?? "pending",
            stake: bet?.stake ?? null,
            payout: bet?.payout ?? null,
            note: bet?.note ?? null,
            ...next,
          } as Bet);
        return list;
      });
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["bets", watch.id] });
      qc.invalidateQueries({ queryKey: ["ranking"] });
      qc.invalidateQueries({ queryKey: ["all-bets"] });
    },
    onError: (e) => {
      qc.invalidateQueries({ queryKey: ["bets", watch.id] });
      qc.invalidateQueries({ queryKey: ["ranking"] });
      qc.invalidateQueries({ queryKey: ["all-bets"] });
      toast.error(e instanceof Error ? e.message : "Fel");
    },
  });

  // Rensas alla val försvinner bettet helt — då ska det inte ligga kvar som pending.
  const clearMut = useMutation({
    mutationFn: async (id: string) => del({ data: { id } }),
    onMutate: (id) => {
      qc.setQueryData(["bets", watch.id], (old: Bet[] | undefined) =>
        (old ?? []).filter((b) => b.id !== id),
      );
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["bets", watch.id] });
      qc.invalidateQueries({ queryKey: ["ranking"] });
      qc.invalidateQueries({ queryKey: ["all-bets"] });
    },
    onError: (e) => {
      qc.invalidateQueries({ queryKey: ["bets", watch.id] });
      qc.invalidateQueries({ queryKey: ["ranking"] });
      qc.invalidateQueries({ queryKey: ["all-bets"] });
      toast.error(e instanceof Error ? e.message : "Fel");
    },
  });

  // Vinnare och favorit väljs var för sig. Endast X-knappen stänger fönstret.
  const pick = (field: "pick" | "fav", key: "home" | "away") => {
    const current = {
      pick_side: bet?.pick_side ?? null,
      favorite_side: bet?.favorite_side ?? null,
      pick_side_2: bet?.pick_side_2 ?? null,
      favorite_side_2: bet?.favorite_side_2 ?? null,
      pick_side_3: bet?.pick_side_3 ?? null,
      favorite_side_3: bet?.favorite_side_3 ?? null,
    };
    const target = field === "fav" ? favField : pickField;
    const value = current[target] === key ? null : key;
    const next = { ...current, [target]: value };
    const emptied =
      !next.pick_side &&
      !next.favorite_side &&
      !next.pick_side_2 &&
      !next.favorite_side_2 &&
      !next.pick_side_3 &&
      !next.favorite_side_3 &&
      bet?.stake == null &&
      bet?.payout == null &&
      !(bet?.note ?? "").trim() &&
      (bet?.outcome ?? "pending") === "pending";
    if (emptied && bet?.id && !String(bet.id).startsWith("tmp-")) {
      clearMut.mutate(bet.id);
      clearSharedBetAll(sharedKeys);
      return;
    }
    // Spegla valet så att samma match är ifylld på övriga sidor.
    const w = next[pickField];
    const f = slot === 3 ? null : next[favField];
    if (w || f)
      writeSharedBetAll(sharedKeys, {
        winner: w ? nameOfSide(w) : null,
        favorite: f ? nameOfSide(f) : null,
      });
    else clearSharedBetAll(sharedKeys);

    saveMut.mutate(next);
  };

  // Har bettet redan lagts på en annan sida fylls den tomma knappen i här.
  // Ett befintligt val skrivs aldrig över och rensas aldrig av synken.
  const sharedSnapshot = useSyncExternalStore(
    subscribeSharedBets,
    () =>
      typeof window === "undefined"
        ? null
        : sharedKeys.map((k) => window.localStorage.getItem(k) ?? "").join("|") || null,
    () => null,
  );
  // Bett som redan är sparade på ett bevakningskort kan vara äldre än den
  // lokala synkningen. Lägg dem i spegeln utan att skriva över ett nyare val.
  useEffect(() => {
    if ((!currentPick && !currentFav) || hasSharedBetStateAny(sharedKeys)) return;
    writeSharedBetAll(sharedKeys, {
      winner: currentPick ? nameOfSide(currentPick) : null,
      favorite: currentFav ? nameOfSide(currentFav) : null,
    });
  }, [currentPick, currentFav, sharedKeys]);
  const adoptedRef = useRef<string | null>(null);
  useEffect(() => {
    if (!sharedKey) return;
    if (currentPick || currentFav) return;
    if (adoptedRef.current === sharedKey) return;
    // Vi försöker om och om igen tills bett-listan hunnit läsas in, annars kan
    // en tidig kontroll tro att knappen är tom fast ett val redan är sparat.
    const attempt = () => {
      if (adoptedRef.current === sharedKey) return true;
      if (qc.getQueryState(["bets", watch.id])?.status !== "success") return false;
      const shared = readSharedBetAny(sharedKeys);
      if (!shared) return true;
      const names = sides.map((s) => s.name);
      const winnerName = resolveSharedSide(shared.winner, names);
      const favName = resolveSharedSide(shared.favorite, names);
      const keyOf = (name: string | null) =>
        name ? (sides.find((s) => s.name === name)?.key ?? null) : null;
      const w = keyOf(winnerName);
      const f = keyOf(favName);
      if (!w && !f) return true;
      adoptedRef.current = sharedKey;
      saveMut.mutate({
        pick_side: bet?.pick_side ?? null,
        favorite_side: bet?.favorite_side ?? null,
        pick_side_2: bet?.pick_side_2 ?? null,
        favorite_side_2: bet?.favorite_side_2 ?? null,
        pick_side_3: bet?.pick_side_3 ?? null,
        favorite_side_3: bet?.favorite_side_3 ?? null,
        [pickField]: w ?? f,
        [favField]: slot === 3 ? null : f ?? w,
      } as never);
      return true;
    };
    const timer = window.setInterval(() => {
      if (attempt()) window.clearInterval(timer);
    }, 1200);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sharedSnapshot, sharedKey, slot, currentPick, currentFav, watch.id]);




  const hasPick = Boolean(currentPick || currentFav);
  const correct = guessOutcome === "win";
  const wrong = guessOutcome === "loss";

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          onClick={(e) => e.stopPropagation()}
          aria-label={label ? `${label} för ${sideName}` : `Bett för ${sideName}`}
          title={label ? `${label} – välj vinnare i kommande match` : "Bett – välj vinnare"}
          className={`flex ${compact ? "h-8 px-2.5 text-sm" : "h-11 px-3.5 text-base"} shrink-0 items-center rounded-md border font-semibold transition active:scale-95 ${
            correct
              ? "border-amber-400 bg-amber-400/20 text-amber-300"
              : wrong
                ? "border-rose-400/60 bg-rose-400/10 text-rose-300"
                : hasPick
                  ? "border-primary/60 bg-primary/10 text-foreground"
                  : "border-border bg-background/60 text-muted-foreground hover:text-foreground"
          }`}
        >
          {label ?? "Bett"}
          {currentFav && slot !== 3 ? (
            <span
              className="ml-1 text-sky-300"
              title={`Favorit: ${currentFav === "home" ? event.home ?? "" : event.away ?? ""}`}
              aria-hidden
            >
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
                key={`w-${s.key}`}
                type="button"
                onClick={() => pick("pick", s.key)}
                className={`truncate rounded-md border px-2 py-1.5 text-left text-sm transition ${
                  currentPick === s.key
                    ? "border-amber-400/70 bg-amber-400/15 text-amber-300"
                    : "border-border bg-background/60 text-foreground hover:bg-surface"
                }`}
              >
                {s.name}
              </button>
            ))}
          </div>
        </div>
        {slot !== 3 && (
          <div>
            <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Favorit</p>
            <div className="grid gap-1">
              {sides.map((s) => (
                <button
                  key={`f-${s.key}`}
                  type="button"
                  onClick={() => pick("fav", s.key)}
                  className={`truncate rounded-md border px-2 py-1.5 text-left text-sm transition ${
                    currentFav === s.key
                      ? "border-sky-400/70 bg-sky-400/15 text-sky-300"
                      : "border-border bg-background/60 text-foreground hover:bg-surface"
                  }`}
                >
                  {s.name}
                </button>
              ))}
            </div>
          </div>
        )}
        {saveMut.isPending && <p className="text-xs text-muted-foreground">Sparar…</p>}

      </PopoverContent>
    </Popover>
  );
}


function BetDialog({
  watch,
  event,
  bet,
  upcoming,
}: {
  watch: Watch;
  event: UpcomingEvent;
  bet: Bet | undefined;
  upcoming?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [outcome, setOutcome] = useState<Bet["outcome"]>(bet?.outcome ?? (upcoming ? "pending" : "win"));
  const [stake, setStake] = useState<string>(bet?.stake?.toString() ?? "");
  const [payout, setPayout] = useState<string>(bet?.payout?.toString() ?? "");
  const [note, setNote] = useState<string>(bet?.note ?? "");
  const [pickSide, setPickSide] = useState<"home" | "away" | null>(bet?.pick_side ?? null);
  const qc = useQueryClient();
  const upsert = useServerFn(upsertBet);
  const del = useServerFn(deleteBet);

  const pickAndSave = async (side: "home" | "away" | null) => {
    if (!side) return;
    setPickSide(side);
    // Spegla valet till övriga sidor där samma match kan visas.
    writeSharedBetAll(matchBetKeys(event.home, event.away, event.timestamp), {
      winner: side === "home" ? event.home ?? null : event.away ?? null,
      favorite: side === "home" ? event.home ?? null : event.away ?? null,
    });

    const secret = {
      outcome,
      stake: stake === "" ? null : Number(stake),
      payout: payout === "" ? null : Number(payout),
      note: note || null,
      pick_side: side,
      favorite_side: side,
    };
    try {
      const enc = await encryptSecret(secret);
      await upsert({
        data: {
          watchlist_id: watch.id,
          event_external_id: event.external_id,
          event_time: event.timestamp,
          home: event.home,
          away: event.away,
          league: event.league ?? null,
          ...secret,
          enc,
        },
      });
      toast.success("Sparat");
      qc.invalidateQueries({ queryKey: ["bets", watch.id] });
      qc.invalidateQueries({ queryKey: ["ranking"] });
      qc.invalidateQueries({ queryKey: ["all-bets"] });
      setOpen(false);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Fel");
    }
  };

  const saveMut = useMutation({
    mutationFn: async () => {
      const secret = {
        outcome,
        stake: stake === "" ? null : Number(stake),
        payout: payout === "" ? null : Number(payout),
        note: note || null,
        pick_side: pickSide,
        favorite_side: pickSide,
      };
      const enc = await encryptSecret(secret);
      return upsert({
        data: {
          watchlist_id: watch.id,
          event_external_id: event.external_id,
          event_time: event.timestamp,
          home: event.home,
          away: event.away,
          league: event.league ?? null,
          ...secret,
          enc,
        },
      });
    },
    onSuccess: () => {
      toast.success("Sparat");
      qc.invalidateQueries({ queryKey: ["bets", watch.id] });
      qc.invalidateQueries({ queryKey: ["ranking"] });
      qc.invalidateQueries({ queryKey: ["all-bets"] });
      setOpen(false);
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Fel"),
  });

  const delMut = useMutation({
    mutationFn: () => {
      if (!bet) throw new Error("Ingen rad att ta bort");
      return del({ data: { id: bet.id } });
    },
    onSuccess: () => {
      toast.success("Borttaget");
      qc.invalidateQueries({ queryKey: ["bets", watch.id] });
      qc.invalidateQueries({ queryKey: ["ranking"] });
      qc.invalidateQueries({ queryKey: ["all-bets"] });
      setOpen(false);
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Fel"),
  });

  const outcomes: { key: Bet["outcome"]; label: string; className: string }[] = [
    { key: "win", label: "Vinst", className: "border-emerald-500/40 bg-emerald-500/10 text-emerald-400" },
    { key: "loss", label: "Förlust", className: "border-rose-500/40 bg-rose-500/10 text-rose-400" },
    { key: "void", label: "Void", className: "border-border bg-surface text-muted-foreground" },
    { key: "pending", label: "Pending", className: "border-amber-500/40 bg-amber-500/10 text-amber-400" },
  ];

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button
          size="sm"
          variant="outline"
          className={`h-7 px-2 text-xs font-bold ${
            bet && (bet.pick_side || bet.pick_side_2 || bet.pick_side_3)
              ? "border-primary/60 bg-primary/10 text-foreground hover:bg-primary/20 hover:text-foreground"
              : ""
          }`}
        >
          Bett
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Bett-resultat</DialogTitle>
        </DialogHeader>
        <div className="space-y-4 pt-2">
          <div className="rounded-lg border border-border bg-surface/50 p-3 text-sm">
            <div className="font-medium">
              {event.home} <span className="text-muted-foreground">vs</span> {event.away}
            </div>
            <div className="text-xs text-muted-foreground">{formatDate(event.timestamp)}</div>
          </div>

          <SidePicker
            label="Din vinnare"
            home={event.home}
            away={event.away}
            value={pickSide}
            onChange={pickAndSave}
            accent="amber"
          />



          <div>
            <Label>Utfall</Label>
            <div className="mt-1.5 grid grid-cols-2 gap-2">
              {outcomes.map((o) => (
                <button
                  key={o.key}
                  type="button"
                  onClick={() => setOutcome(o.key)}
                  className={`rounded-lg border px-3 py-2 text-sm font-medium transition ${
                    outcome === o.key
                      ? o.className + " ring-2 ring-primary/60"
                      : "border-border bg-surface/30 text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {o.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label htmlFor="stake">Insats</Label>
              <Input
                id="stake"
                inputMode="decimal"
                value={stake}
                onChange={(e) => setStake(e.target.value.replace(",", "."))}
                placeholder="0"
                className="mt-1.5"
              />
            </div>
            <div>
              <Label htmlFor="payout">Utbetalning</Label>
              <Input
                id="payout"
                inputMode="decimal"
                value={payout}
                onChange={(e) => setPayout(e.target.value.replace(",", "."))}
                placeholder="0"
                className="mt-1.5"
              />
            </div>
          </div>

          <div>
            <Label htmlFor="note">Anteckning</Label>
            <Textarea
              id="note"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              rows={2}
              maxLength={500}
              className="mt-1.5"
              placeholder="T.ex. odds, spelbolag, typ av bett…"
            />
          </div>

          <div className="flex gap-2">
            <Button
              className="flex-1 bg-primary text-primary-foreground"
              onClick={() => saveMut.mutate()}
              disabled={saveMut.isPending}
            >
              {saveMut.isPending ? "Sparar…" : "Spara"}
            </Button>
            {bet && (
              <Button
                variant="outline"
                className="text-destructive hover:text-destructive"
                onClick={() => delMut.mutate()}
                disabled={delMut.isPending}
              >
                Ta bort
              </Button>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function ScheduleTableDialog({
  open,
  onClose,
  rows,
}: {
  open: boolean;
  onClose: () => void;
  rows: { watch: Watch; event: UpcomingEvent; time: number | null }[];
}) {
  const now = Date.now();
  const navigate = useNavigate();
  const jumpToWatch = (watch: Watch, event?: UpcomingEvent) => {
    onClose();
    const id = watchAnchorId(watch.external_id);
    setTimeout(() => {
      const el = document.getElementById(id);
      if (el) {
        el.scrollIntoView({ behavior: "smooth", block: "center" });
        el.classList.add("ring-2", "ring-primary");
        setTimeout(() => el.classList.remove("ring-2", "ring-primary"), 2000);
        requestWatchJump({
          watchExternalId: watch.external_id,
          eventExternalId: event?.external_id ?? null,
        });
        return;
      }
      navigate({ to: "/dashboard", hash: id });
    }, 150);
  };
  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-h-[85vh] w-[calc(100vw-1rem)] max-w-2xl overflow-y-auto overflow-x-hidden p-3 sm:p-6">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Calendar className="h-5 w-5 text-primary" /> Matchtabell ({rows.length})
          </DialogTitle>
          <DialogDescription>
            Endast kommande matcher inom "Visa: dagar" och efter "Dölj: timmar".
          </DialogDescription>
        </DialogHeader>
        {rows.length === 0 ? (
          <div className="py-8 text-center text-sm text-muted-foreground">
            Inga matcher hittade i tidsfönstret.
          </div>
        ) : (
          <>
            <div className="space-y-3 sm:hidden">
              {rows.map(({ watch, event, time }) => (
                <MobileScheduleCard
                  key={`mobile-${watch.id}-${event.external_id}`}
                  watch={watch}
                  event={event}
                  time={time}
                  now={now}
                  onJump={jumpToWatch}
                />
              ))}
            </div>
            <div className="hidden overflow-x-auto sm:block">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-border text-xs uppercase text-muted-foreground">
                  <th className="py-2 pr-3 font-medium">Tid</th>
                  <th className="py-2 pr-3 font-medium">Färg</th>
                  <th className="py-2 pr-3 font-medium">Bevakning</th>
                  <th className="py-2 pr-3 font-medium">Match</th>
                  <th className="py-2 pr-3 font-medium">Liga</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(({ watch, event, time }) => (
                  <ScheduleTableRow
                    key={`${watch.id}-${event.external_id}`}
                    watch={watch}
                    event={event}
                    time={time}
                    now={now}
                    onJump={jumpToWatch}
                  />
                ))}
              </tbody>
            </table>
            </div>
          </>
        )}
        <div className="flex justify-center pt-4">
          <Button type="button" variant="outline" onClick={onClose} className="w-full sm:w-auto">
            Stäng
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function useBetsForWatch(watchId: string) {
  const betsFn = useServerFn(listBetsForWatch);
  return useQuery({
    queryKey: ["bets", watchId],
    queryFn: async () => {
      const rows = (await betsFn({ data: { watchlist_id: watchId } })) as Bet[];
      return decryptBetRows(rows);
    },
    staleTime: 30_000,
  });
}

/** Två bett-knappar (hemmalag/bortalag) för en rad i matchtabellen. */
function ScheduleBetCell({
  watch,
  event,
  bet: propBet,
  compact = false,
}: {
  watch: Watch;
  event: UpcomingEvent;
  bet?: Bet | null;
  compact?: boolean;
}) {
  const betsFn = useServerFn(listBetsForWatch);
  const { data: bets } = useQuery({
    queryKey: ["bets", watch.id],
    queryFn: async () => {
      const rows = (await betsFn({ data: { watchlist_id: watch.id } })) as Bet[];
      return decryptBetRows(rows);
    },
    staleTime: 30_000,
    enabled: propBet === undefined,
  });
  const bet = propBet ?? findBetForEvent(bets as Bet[] | undefined, event);
  if (!event.home && !event.away) return null;
  return (
    <div className="flex items-center gap-1">
      {event.home ? (
        <SideBetButton
          watch={watch}
          event={event}
          bet={bet}
          sideName={event.home}
          slot={1}
          compact={compact}
          guessOutcome={null}
        />
      ) : null}
      {event.away ? (
        <SideBetButton
          watch={watch}
          event={event}
          bet={bet}
          sideName={event.away}
          slot={2}
          compact={compact}
          guessOutcome={null}
        />
      ) : null}
    </div>
  );
}

/** Visar hemmalag och bortalag med vinnare/favorit-markeringar under respektive sida. */
function MatchSidesWithBadges({
  event,
  bet,
  size = "sm",
}: {
  event: UpcomingEvent;
  bet?: Bet | null;
  size?: "sm" | "base";
}) {
  const { riskStyle } = useRiskNames();
  const sides = [
    { key: "home" as const, name: event.home ?? "" },
    { key: "away" as const, name: event.away ?? "" },
  ];
  return (
    <div className="flex min-w-0 flex-col gap-1">
      {sides.map((side) => (
        <div key={side.key} className="flex min-w-0 flex-col gap-0.5">
          <CopyableName
            name={side.name}
            nameStyle={riskStyle(side.name)}
            className={`min-w-0 ${size === "base" ? "text-base" : "text-sm"} font-medium`}
          />

        </div>
      ))}
    </div>
  );
}

/** Match-sidor med Instagram- och bett-knappar på samma rad (används i tabellen). */
function ScheduleMatchSides({
  watch,
  event,
  bet,
  size = "sm",
  upcoming = true,
}: {
  watch: Watch;
  event: UpcomingEvent;
  bet?: Bet | null;
  size?: "sm" | "base";
  upcoming?: boolean;
}) {
  const { riskStyle } = useRiskNames();
  const [cardSettings] = useCardSettings(watch.id);

  const sides = [
    { key: "home" as const, name: event.home ?? "" },
    { key: "away" as const, name: event.away ?? "" },
  ].filter((s) => s.name);

  return (
    <div className="flex min-w-0 flex-col gap-1">
      {sides.map((side) => (
        <div key={side.key} className="flex min-w-0 flex-wrap items-center gap-1">
          <MarkedText name={side.name}>
            <CopyableName
              name={side.name}
              nameStyle={riskStyle(side.name)}
              className={`min-w-0 ${size === "base" ? "text-base" : "text-sm"} font-medium`}
            />
          </MarkedText>
          {upcoming && side.name && (
            <>
              {!cardSettings.hideNameColorButtons && <NameColorButton name={side.name} />}
              <NameBlockButton name={side.name} />

              <LongPressInstagramButton
                subject={side.name}
                size="sm"
                stopPropagation
                title={`Öppna ${side.name} på Instagram`}
                ariaLabel={`Öppna ${side.name} på Instagram`}
                onClick={() =>
                  openInstagram({
                    name: side.name,
                    entity_type:
                      watch.entity_type === "league" ? "team" : watch.entity_type,
                    league: watch.league ?? null,
                  } as Pick<Watch, "name" | "entity_type" | "league">)
                }
              />
              <SideBetButton
                watch={watch}
                event={event}
                bet={bet ?? undefined}
                sideName={side.name}
                slot={side.key === "home" ? 1 : 2}
                guessOutcome={null}
              />
            </>
          )}
        </div>
      ))}
    </div>
  );
}



export function GuessDialog({

  filter,
  onClose,
  matches,
}: {
  filter: "win" | "loss" | null;
  onClose: () => void;
  matches: GuessMatch[];
}) {
  const navigate = useNavigate();
  const open = filter != null;
  const title = filter === "win" ? "Vinster" : "Förluster";
  const filtered = matches.filter((m) => m.result === filter);
  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-h-[85vh] max-w-lg overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            {filter === "win" ? (
              <TrendingUp className="h-5 w-5 text-emerald-400" />
            ) : (
              <TrendingDown className="h-5 w-5 text-rose-400" />
            )}
            {title} ({filtered.length})
          </DialogTitle>
          <DialogDescription>
            Alla gissade matcher där resultatet har räknats ut.
          </DialogDescription>
        </DialogHeader>
        {filtered.length === 0 ? (
          <div className="py-8 text-center text-sm text-muted-foreground">
            Inga {title.toLowerCase()} än.
          </div>
        ) : (
          <div className="space-y-3">
            {filtered.map((m) => (
              <button
                type="button"
                key={m.bet.id}
                onClick={() => {
                  onClose();
                  const id = watchAnchorId(m.watchExternalId);
                  setTimeout(() => {
                    // 1. Blåmarkerat matchkort på sidan vinner alltid.
                    if (jumpToBlueMatchCard(m.event.home, m.event.away, m.event.timestamp)) return;
                    const el = document.getElementById(id);
                    if (el) {
                      el.scrollIntoView({ behavior: "smooth", block: "center" });
                      el.classList.add("ring-2", "ring-primary");
                      setTimeout(() => el.classList.remove("ring-2", "ring-primary"), 2000);
                      return;
                    }
                    // 2. Ingen markering kvar – gå bara till listan med alla matcher.
                    if (jumpToMatchList()) return;
                    // Kortet ligger på en annan sida – navigera dit med ankaret.
                    const target = "/dashboard";
                    navigate({ to: target, hash: id });
                  }, 150);
                }}

                className="flex w-full items-start gap-3 rounded-xl border border-border bg-surface/60 p-3 text-left transition-colors hover:border-primary/50 hover:bg-surface"
              >
                {m.watchThumb ? (
                  <img
                    src={m.watchThumb}
                    alt=""
                    className="h-10 w-10 shrink-0 rounded-full object-cover"
                  />
                ) : (
                  <div className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-muted text-muted-foreground">
                    <Trophy className="h-5 w-5" />
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex min-w-0 items-center gap-1.5">
                      <CopyableName name={m.watchName} className="text-sm font-semibold text-foreground" />
                      {m.bet.pick_side_3 || m.bet.favorite_side_3 ? (
                        <span className="shrink-0 rounded-full bg-primary/15 px-2 py-0.5 text-[11px] font-semibold text-primary">
                          Liga-bett
                        </span>
                      ) : null}
                    </span>
                    <span

                      className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold ${
                        m.result === "win"
                          ? "bg-emerald-500/15 text-emerald-400"
                          : "bg-rose-500/15 text-rose-400"
                      }`}
                    >
                      {m.result === "win" ? "Rätt" : "Fel"}
                    </span>
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-1 text-sm text-foreground">
                    <CopyableName name={m.event.home ?? ""} className="text-sm text-foreground" />
                    <span>{typeof m.event.home_score === "number" ? m.event.home_score : "-"}–
                    {typeof m.event.away_score === "number" ? m.event.away_score : "-"}</span>
                    <CopyableName name={m.event.away ?? ""} className="text-sm text-foreground" />
                  </div>

                  <div className="mt-0.5 flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
                    <span>{m.event.timestamp ? formatDate(m.event.timestamp) : "Datum saknas"}</span>
                    {m.event.league ? (
                      <>
                        <span>·</span>
                        <CopyableName name={m.event.league} className="text-xs text-muted-foreground" />
                      </>
                    ) : null}
                  </div>

                  {(m.bet.pick_side || m.bet.pick_side_3) && (
                    <div className="mt-1 flex flex-wrap items-center gap-x-1 text-xs text-muted-foreground">
                      <span>{m.bet.pick_side ? "Tippat:" : "Liga-bett tippat:"}</span>
                      <CopyableName
                        name={(m.bet.pick_side ?? m.bet.pick_side_3) === "home" ? m.event.home ?? "" : m.event.away ?? ""}
                        className="px-0 text-xs text-muted-foreground hover:bg-muted/50"
                        iconClassName="h-3 w-3"
                      />
                    </div>
                  )}

                  {(m.bet.favorite_side ?? m.bet.favorite_side_3) && (
                    <div className="mt-0.5 flex flex-wrap items-center gap-x-1 text-xs text-amber-300/80">
                      <span>Favorit:</span>
                      <CopyableName
                        name={
                          (m.bet.favorite_side ?? m.bet.favorite_side_3) === "home"
                            ? m.event.home ?? ""
                            : m.event.away ?? ""
                        }
                        className="px-0 text-xs text-amber-300/80 hover:bg-muted/50"
                        iconClassName="h-3 w-3"
                      />
                    </div>
                  )}


                </div>
              </button>
            ))}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function defaultMatchDate() {
  const date = new Date();
  date.setDate(date.getDate() + 1);
  return date.toISOString().slice(0, 10);
}

function ManualMatchDialog({ watch }: { watch: Watch }) {
  const [open, setOpen] = useState(false);
  const [opponent, setOpponent] = useState("");
  const [date, setDate] = useState(defaultMatchDate);
  const [time, setTime] = useState("18:00");
  const [league, setLeague] = useState(watch.league === "Manuell bevakning" ? "MMA" : (watch.league ?? "MMA"));
  const qc = useQueryClient();
  const upsert = useServerFn(upsertBet);

  const mut = useMutation({
    mutationFn: async () => {
      const cleanOpponent = opponent.trim().replace(/\s+/g, " ");
      const eventTime = new Date(`${date}T${time}`).toISOString();
      if (!cleanOpponent || Number.isNaN(Date.parse(eventTime))) throw new Error("Fyll i motståndare, datum och tid");
      const secret = {
        outcome: "pending" as const,
        stake: null,
        payout: null,
        note: null,
        pick_side: null,
        favorite_side: null,
      };
      const enc = await encryptSecret(secret);
      return upsert({
        data: {
          watchlist_id: watch.id,
          event_external_id: makeManualEventId(watch.id, eventTime, cleanOpponent),
          event_time: eventTime,
          home: watch.name,
          away: cleanOpponent,
          league: league.trim() || "MMA",
          ...secret,
          enc,
        },
      });
    },
    onSuccess: () => {
      toast.success("Match tillagd");
      qc.invalidateQueries({ queryKey: ["bets", watch.id] });
      qc.invalidateQueries({ queryKey: ["ranking"] });
      qc.invalidateQueries({ queryKey: ["all-bets"] });
      setOpponent("");
      setOpen(false);
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Fel"),
  });

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm" variant="outline" className="h-7 px-2 text-xs">
          <Plus className="mr-1 h-3.5 w-3.5" /> Match
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Lägg till match</DialogTitle>
        </DialogHeader>
        <div className="space-y-4 pt-2">
          <div className="rounded-lg border border-border bg-surface/50 p-3 text-sm">
            <CopyableName name={watch.name} className="font-medium text-foreground" />
            <div className="text-xs text-muted-foreground">Manuell MMA-bevakning</div>
          </div>


          <div>
            <Label htmlFor={`opponent-${watch.id}`}>Motståndare</Label>
            <Input
              id={`opponent-${watch.id}`}
              value={opponent}
              onChange={(e) => setOpponent(e.target.value)}
              placeholder="Ex: Bryce Meredith"
              className="mt-1.5"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label htmlFor={`date-${watch.id}`}>Datum</Label>
              <Input
                id={`date-${watch.id}`}
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="mt-1.5"
              />
            </div>
            <div>
              <Label htmlFor={`match-time-${watch.id}`}>Tid</Label>
              <Input
                id={`match-time-${watch.id}`}
                type="time"
                value={time}
                onChange={(e) => setTime(e.target.value)}
                className="mt-1.5"
              />
            </div>
          </div>

          <div>
            <Label htmlFor={`league-${watch.id}`}>Organisation / sport</Label>
            <Input
              id={`league-${watch.id}`}
              value={league}
              onChange={(e) => setLeague(e.target.value)}
              placeholder="Ex: PFL, UFC, MMA"
              className="mt-1.5"
            />
          </div>

          <Button
            className="w-full bg-primary text-primary-foreground"
            onClick={() => mut.mutate()}
            disabled={mut.isPending || !opponent.trim() || !date || !time}
          >
            {mut.isPending ? "Sparar…" : "Spara match"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function MatchNotifyButton({
  watch,
  event,
  className = "",
}: {
  watch: Watch;
  event: UpcomingEvent;
  className?: string;
}) {
  const time = event.timestamp ? new Date(event.timestamp).getTime() : NaN;
  if (!Number.isFinite(time) || time <= Date.now()) return null;
  const label = event.event_name || `${event.home ?? ""} – ${event.away ?? ""}`;
  return (
    <Button
      size="icon"
      variant="ghost"
      className={`h-9 w-9 shrink-0 text-muted-foreground hover:text-primary ${className}`}
      title={`Lägg till ${label} i kalendern`}
      aria-label={`Lägg till ${label} i kalendern`}
      onClick={(ev) => {
        ev.stopPropagation();
        const ics = buildIcs([event], {
          watchName: watch.name,
          alarmMinutesBefore: 360,
        });
        downloadIcs(`matchping-${label}`, ics);
        toast.success("Öppnar kalendern med matchen (påminnelse 6 h innan)");
      }}
    >
      <CalendarPlus className="h-5 w-5" />
    </Button>
  );
}

function NotifyDialog({
  watch,
  compact = false,
  events = [],
}: {
  watch: Watch;
  compact?: boolean;
  events?: UpcomingEvent[];
}) {
  const [open, setOpen] = useState(false);
  const [hours, setHours] = useState(watch.notify_hours_before);
  const [time, setTime] = useState(watch.notify_time_local.slice(0, 5));
  const [onNew, setOnNew] = useState(Boolean(watch.notify_on_new_match));
  const calendarEvents = useMemo(() => {
    const now = Date.now();
    const map = new Map<string, UpcomingEvent>();
    for (const e of events) {
      if (!e.timestamp) continue;
      const t = new Date(e.timestamp).getTime();
      if (!Number.isFinite(t) || t <= now) continue;
      map.set(eventIdentity(e), e);
    }
    return Array.from(map.values()).sort(
      (a, b) => new Date(a.timestamp!).getTime() - new Date(b.timestamp!).getTime(),
    );
  }, [events]);
  const addToCalendar = (event: UpcomingEvent) => {
    const ics = buildIcs([event], {
      watchName: watch.name,
      alarmMinutesBefore: 360,
    });
    downloadIcs(`matchping-${event.event_name || `${event.home}-${event.away}`}`, ics);
    toast.success("Öppnar kalendern med matchen (påminnelse 6 h innan)");
  };

  const qc = useQueryClient();
  const upd = useServerFn(updateWatchNotify);

  const mut = useMutation({
    mutationFn: () =>
      upd({
        data: {
          id: watch.id,
          notify_hours_before: hours,
          notify_time_local: time,
          notify_on_new_match: onNew,
        },
      }),
    onSuccess: () => {
      toast.success("Sparat");
      qc.invalidateQueries({ queryKey: ["watches"] });
      setOpen(false);
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Fel"),
  });
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button
          size="icon"
          variant="ghost"
          className={compact ? "h-9 w-9 text-muted-foreground hover:text-primary sm:h-10 sm:w-10" : "text-muted-foreground hover:text-primary"}
        >
          <Bell className="h-5 w-5" />
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Notistid för {watch.name}</DialogTitle>
        </DialogHeader>
        <div className="space-y-4 pt-2">
          <WebPushControls />
          <div>
            <Label htmlFor="hours">Timmar innan match</Label>
            <Input
              id="hours"
              type="number"
              min={1}
              max={240}
              value={hours}
              onChange={(e) => setHours(parseInt(e.target.value || "0", 10))}
              className="mt-1.5"
            />
            <p className="mt-1 text-xs text-muted-foreground">
              24 = dagen innan · 48 = två dagar innan · 2 = två timmar innan
            </p>
          </div>
          <div>
            <Label htmlFor="time">Klockslag för e-post (din tidszon)</Label>
            <Input
              id="time"
              type="time"
              value={time}
              onChange={(e) => setTime(e.target.value)}
              className="mt-1.5"
            />
          </div>
          <div className="flex items-start justify-between gap-3 rounded-xl border border-border bg-surface/50 p-3">
            <div className="flex-1">
              <Label htmlFor="on-new" className="text-sm font-semibold">
                Notis vid ny kommande match
              </Label>
              <p className="mt-1 text-xs text-muted-foreground">
                Skicka mail direkt när en ny match dyker upp, utöver notisen enligt tiden ovan.
              </p>
            </div>
            <Switch id="on-new" checked={onNew} onCheckedChange={setOnNew} />
          </div>
          <div className="rounded-xl border border-border bg-surface/50 p-3">
            <p className="text-sm font-semibold">Lägg till i kalendern</p>
            <p className="mt-1 text-xs text-muted-foreground">
              Mobilens kalender kan bara ta emot en match i taget – välj match nedan. Påminnelse 6 h innan.
            </p>
            {calendarEvents.length === 0 ? (
              <p className="mt-2 text-xs text-muted-foreground">Inga kommande matcher.</p>
            ) : (
              <div className="mt-2 max-h-56 space-y-2 overflow-y-auto">
                {calendarEvents.map((e) => (
                  <Button
                    key={eventIdentity(e)}
                    variant="outline"
                    className="h-auto w-full justify-start gap-2 whitespace-normal py-2 text-left"
                    onClick={() => addToCalendar(e)}
                  >
                    <CalendarPlus className="h-4 w-4 shrink-0" />
                    <span className="flex-1 text-xs">
                      <span className="block font-semibold">
                        {e.event_name || `${e.home} – ${e.away}`}
                      </span>
                      <span className="block text-muted-foreground">
                        {e.timestamp ? new Date(e.timestamp).toLocaleString("sv-SE") : ""}
                      </span>
                    </span>
                  </Button>
                ))}
              </div>
            )}
          </div>

          <Button
            className="w-full bg-primary text-primary-foreground"
            onClick={() => mut.mutate()}
            disabled={mut.isPending}
          >
            {mut.isPending ? "Sparar…" : "Spara"}
          </Button>

        </div>
      </DialogContent>
    </Dialog>
  );
}

function BulkNotifyDialog({ count }: { count: number }) {
  const [open, setOpen] = useState(false);
  const [hours, setHours] = useState(24);
  const [time, setTime] = useState("18:00");
  const [onNew, setOnNew] = useState(false);
  const [applyOnNew, setApplyOnNew] = useState(false);
  const [alsoDefaults, setAlsoDefaults] = useState(true);
  const qc = useQueryClient();
  const upd = useServerFn(updateAllWatchNotify);
  const mut = useMutation({
    mutationFn: () =>
      upd({
        data: {
          notify_hours_before: hours,
          notify_time_local: time,
          ...(applyOnNew ? { notify_on_new_match: onNew } : {}),
          also_update_defaults: alsoDefaults,
        },
      }),
    onSuccess: (res: { updated?: number }) => {
      toast.success(`Notisinställning sparad för ${res?.updated ?? count} bevakningar`);
      qc.invalidateQueries({ queryKey: ["watches"] });
      setOpen(false);
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Fel"),
  });

  if (count === 0) return null;

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" className="w-full shrink-0 border-border bg-surface sm:w-auto">
          <Bell className="mr-2 h-4 w-4" /> Notis för alla
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>E-postnotis för alla bevakningar</DialogTitle>
        </DialogHeader>
        <div className="space-y-4 pt-2">
          <p className="text-sm text-muted-foreground">
            Inställningen tillämpas på samtliga {count} bevakningar samtidigt.
          </p>
          <div>
            <Label htmlFor="bulk-hours">Timmar innan match</Label>
            <Input
              id="bulk-hours"
              type="number"
              min={1}
              max={240}
              value={hours}
              onChange={(e) => setHours(parseInt(e.target.value || "0", 10))}
              className="mt-1.5"
            />
            <p className="mt-1 text-xs text-muted-foreground">
              24 = dagen innan · 48 = två dagar innan · 2 = två timmar innan
            </p>
          </div>
          <div>
            <Label htmlFor="bulk-time">Klockslag (din tidszon)</Label>
            <Input
              id="bulk-time"
              type="time"
              value={time}
              onChange={(e) => setTime(e.target.value)}
              className="mt-1.5"
            />
          </div>
          <div className="space-y-3 rounded-xl border border-border bg-surface/50 p-3">
            <div className="flex items-start justify-between gap-3">
              <div className="flex-1">
                <Label htmlFor="bulk-apply-new" className="text-sm font-semibold">
                  Ändra även "notis vid ny match"
                </Label>
                <p className="mt-1 text-xs text-muted-foreground">
                  Av = varje bevakning behåller sin nuvarande inställning.
                </p>
              </div>
              <Switch id="bulk-apply-new" checked={applyOnNew} onCheckedChange={setApplyOnNew} />
            </div>
            {applyOnNew && (
              <div className="flex items-center justify-between gap-3 border-t border-border pt-3">
                <Label htmlFor="bulk-on-new" className="text-sm">
                  Skicka mail vid ny kommande match
                </Label>
                <Switch id="bulk-on-new" checked={onNew} onCheckedChange={setOnNew} />
              </div>
            )}
          </div>
          <div className="flex items-center justify-between gap-3 rounded-xl border border-border bg-surface/50 p-3">
            <Label htmlFor="bulk-defaults" className="text-sm">
              Använd även som standard för nya bevakningar
            </Label>
            <Switch id="bulk-defaults" checked={alsoDefaults} onCheckedChange={setAlsoDefaults} />
          </div>
          <Button
            className="w-full bg-primary text-primary-foreground"
            onClick={() => mut.mutate()}
            disabled={mut.isPending}
          >
            {mut.isPending ? "Sparar…" : `Spara för alla (${count})`}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}



