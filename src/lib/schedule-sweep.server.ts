/**
 * Kontinuerligt bakgrundssvep av alla bevakade kort.
 *
 * Kort som redan har ett verifierat kommande schema lämnas i fred (det kostar
 * bara en cacheläsning). Kort som saknar kommande match får en extra, grundlig
 * genomsökning: samtliga svenska spelsidor sveps för alla sporter, och hittas
 * inget där körs hela den vanliga källkedjan (Hajper/Stake/BetMGM/sportdata).
 * Allt som hittas sparas som "senast verifierade schema", så kortet visar
 * matchen direkt vid nästa sidladdning.
 */

import type { UpcomingEvent } from "./sports-types";
import {
  fetchReliableSchedule,
  readRememberedSchedule,
  rememberSchedule,
  type ReliableScheduleInput,
} from "./reliable-schedule.server";
import { decryptWatchNames } from "./watch-crypto.server";

type WatchRow = {
  id: string;
  user_id: string;
  entity_type: "team" | "player" | "league";
  external_id: string;
  name: string;
  sport: string | null;
  league: string | null;
  country: string | null;
};

export type ScheduleSweepResult = {
  checked: number;
  withSchedule: number;
  empty: number;
  filled: number;
  remaining: number;
};

const LIMIT = 20;
const CONCURRENCY = 3;

function toInput(watch: WatchRow): ReliableScheduleInput {
  return {
    watchId: watch.id,
    entityType: watch.entity_type,
    name: watch.name,
    league: watch.league,
    country: watch.country,
    sport: watch.sport,
    limit: LIMIT,
  };
}

/** Grundlig hämtning för ett kort utan kommande match. */
async function refillWatch(input: ReliableScheduleInput): Promise<UpcomingEvent[]> {
  const { fetchSwedishBooksScheduleForWatch } = await import("./swedish-books.server");
  const swedish = await fetchSwedishBooksScheduleForWatch({
    entityType: input.entityType,
    name: input.name,
    league: input.league,
    country: input.country,
    sport: input.sport,
    limit: LIMIT,
    thorough: true,
  }).catch(() => [] as UpcomingEvent[]);

  const saved = await rememberSchedule(input, swedish);
  if (saved.length > 0) return saved;

  // Inget hos de svenska bolagen: kör hela den vanliga kedjan, som själv
  // sparar det den hittar.
  return fetchReliableSchedule(input).catch(() => [] as UpcomingEvent[]);
}

/**
 * Går igenom bevakningarna, prioriterar de som saknar kommande match och
 * fyller på dem. Anropet håller sig inom sin tidsbudget och resten tas i
 * nästa pass (klienten och cron-jobbet anropar återkommande).
 */
export async function sweepEmptySchedules(options: {
  userId?: string;
  maxRefills?: number;
  budgetMs?: number;
} = {}): Promise<ScheduleSweepResult> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const maxRefills = Math.min(Math.max(options.maxRefills ?? 8, 1), 60);
  const deadline = Date.now() + Math.min(Math.max(options.budgetMs ?? 45_000, 5_000), 120_000);

  let query = supabaseAdmin
    .from("watchlist")
    .select("id,user_id,entity_type,external_id,name,sport,league,country");
  if (options.userId) query = query.eq("user_id", options.userId);
  const { data, error } = await query;
  if (error) throw new Error(error.message);

  const watches = (await decryptWatchNames((data ?? []) as WatchRow[])) as WatchRow[];

  // Steg 1: billig kontroll av vilka kort som verkligen saknar kommande match.
  const empty: ReliableScheduleInput[] = [];
  let withSchedule = 0;
  for (let i = 0; i < watches.length; i += 10) {
    const group = watches.slice(i, i + 10).map(toInput);
    const states = await Promise.all(
      group.map(async (input) => ({
        input,
        events: await readRememberedSchedule(input).catch(() => [] as UpcomingEvent[]),
      })),
    );
    for (const state of states) {
      if (state.events.length > 0) withSchedule += 1;
      else empty.push(state.input);
    }
  }

  // Steg 2: extra genomsökning av de tomma korten, några i taget.
  let filled = 0;
  let handled = 0;
  for (let i = 0; i < empty.length && handled < maxRefills && Date.now() < deadline; i += CONCURRENCY) {
    const group = empty.slice(i, i + CONCURRENCY).slice(0, maxRefills - handled);
    const results = await Promise.all(group.map((input) => refillWatch(input).catch(() => [])));
    handled += group.length;
    filled += results.filter((events) => events.length > 0).length;
  }

  return {
    checked: watches.length,
    withSchedule,
    empty: empty.length,
    filled,
    remaining: Math.max(0, empty.length - handled),
  };
}
