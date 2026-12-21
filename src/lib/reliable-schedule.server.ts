import { createHash } from "crypto";
import { dedupeEvents } from "./event-dedupe";
import type { UpcomingEvent } from "./sports-types";
import { withEventCache, readEventCacheRaw, writeEventCacheRaw } from "./sports-cache.server";
import { leagueEventMatches, leagueIdentityMatches, sportIdentityMatches } from "./league-identity";
import { isEsportsLeague } from "./betmgm.server";
import { eventMatchesWatchContext } from "./watch-event-context";

export type ReliableScheduleInput = {
  watchId: string;
  entityType?: "team" | "player" | "league";
  name: string;
  league?: string | null;
  country?: string | null;
  sport?: string | null;
  limit?: number | null;
};

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_, reject) => {
        timer = setTimeout(() => reject(new Error("Matchkällan tog för lång tid")), timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function futureEvents(events: UpcomingEvent[]) {
  const now = Date.now();
  return dedupeEvents(events)
    .filter((event) => {
      if (!event.timestamp) return true;
      const timestamp = Date.parse(event.timestamp);
      return Number.isFinite(timestamp) && timestamp > now;
    })
    .sort((left, right) => {
      const leftTime = left.timestamp ? Date.parse(left.timestamp) : Number.POSITIVE_INFINITY;
      const rightTime = right.timestamp ? Date.parse(right.timestamp) : Number.POSITIVE_INFINITY;
      return leftTime - rightTime;
    });
}

function matchesRequestedLeague(event: UpcomingEvent, input: ReliableScheduleInput) {
  if (input.entityType !== "league") return eventMatchesWatchContext(event, {
    entity_type: input.entityType ?? "team", name: input.name,
  });
  const wanted = [input.name, input.league, input.country].filter(Boolean).join(" ");
  if (!leagueEventMatches(wanted, event)) return false;
  if (input.sport && event.sport && !sportIdentityMatches(input.sport, event.sport)) return false;
  return true;
}

function isBasketball(input: ReliableScheduleInput) {
  const text = `${input.sport ?? ""} ${input.league ?? ""}`.toLowerCase();
  return /\b(nba|wnba|basket|basketball|euroleague|eurocup)\b/.test(text);
}

function isEsportsEvent(event: UpcomingEvent) {
  const haystack = [event.league, event.event_name, event.home, event.away].filter(Boolean).join(" ");
  if (isEsportsLeague(event.league ?? null)) return true;
  return /\b(nba\s*2k|2k\s*league|enba|ebattle|esports?\s*basket|virtual\s*basket|simulated\s*basket|cyber\s*basket)\b/i.test(
    haystack,
  );
}

function verifiedFutureEvents(events: UpcomingEvent[], input: ReliableScheduleInput) {
  const filtered = futureEvents(events).filter((event) => matchesRequestedLeague(event, input));
  if (!isBasketball(input)) return filtered;
  return filtered.filter((event) => !isEsportsEvent(event));
}

function rosterRowToEvent(row: {
  external_id: string;
  league: string | null;
  sport: string | null;
  next_event_at: string | null;
  next_event_name: string | null;
}): UpcomingEvent | null {
  if (!row.next_event_at || !row.next_event_name) return null;
  const sides = row.next_event_name.split(/\s+vs\s+/i).map((side) => side.trim());
  if (sides.length !== 2 || !sides[0] || !sides[1]) return null;
  return {
    external_id: `roster:${row.external_id}:${row.next_event_at}`,
    event_name: row.next_event_name,
    home: sides[0],
    away: sides[1],
    home_score: null,
    away_score: null,
    status: "Kommande",
    league: row.league ?? undefined,
    sport: row.sport ?? undefined,
    timestamp: row.next_event_at,
  } satisfies UpcomingEvent;
}

/**
 * Katalogen (sport_roster) är den enda källan som alltid är läsbar även när
 * Hajper/Stake blockerar servern. Matchningen får därför inte vara striktare
 * än källorna själva: exakt namnsökning först, annars en bred sport-sökning
 * med samma namn-/liganormalisering som bokmakarkällorna använder.
 */
async function rosterSnapshot(input: ReliableScheduleInput): Promise<UpcomingEvent[]> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { stakeSameParticipant } = await import("./stake.server");
  const now = new Date().toISOString();
  const columns = "external_id,name,league,sport,next_event_at,next_event_name";
  const isLeague = input.entityType === "league";

  const base = () =>
    supabaseAdmin
      .from("sport_roster")
      .select(columns)
      .gte("next_event_at", now)
      .order("next_event_at", { ascending: true });

  const searchValue = (isLeague ? input.league || input.name : input.name)
    .replace(/[%_,]/g, " ")
    .trim()
    .toLocaleLowerCase();

  // Namn och ligor lagras krypterade, så delsträngssökningen görs i minnet på
  // den avkodade katalogen i stället för med ilike i databasen.
  const { decryptRosterRows } = await import("./roster-crypto.server");
  const wideRead = await base().limit(4000);
  const catalogue = await decryptRosterRows(wideRead.error ? [] : (wideRead.data ?? []));

  let rows = catalogue
    .filter((row) =>
      (isLeague ? (row.league ?? "") : (row.name ?? ""))
        .toLocaleLowerCase()
        .includes(searchValue),
    )
    .slice(0, 20);

  // Ett liganamn är inte unikt mellan sporter. Exempelvis används
  // "Bundesliga" även inom tennis och handboll. Filtrera därför även direkta
  // databasträffar på både rätt liga och rätt sport innan de kan nå kortet.
  const matchesRosterContext = (row: {
    name?: string | null;
    league: string | null;
    sport: string | null;
    next_event_name?: string | null;
  }) => {
    if (input.sport && row.sport && !sportIdentityMatches(input.sport, row.sport)) return false;
    if (!isLeague) {
      // En ilike-sökning ger delsträngsträffar: bevakningen "UFC" fick förut
      // med den ungerska fotbollsklubben "Szekszardi UFC". Namnet måste vara
      // samma deltagare, inte bara innehålla söksträngen.
      const sides = (row.next_event_name ?? "").split(/\s+vs\s+/i).map((side) => side.trim());
      const sameName =
        (row.name ? stakeSameParticipant(input.name, row.name) : false) ||
        sides.some((side) => side && stakeSameParticipant(input.name, side));
      return sameName;
    }
    const wantedLeague = [input.name, input.league, input.country].filter(Boolean).join(" ");
    return leagueEventMatches(wantedLeague, {
      league: row.league,
      event_name: row.next_event_name ?? null,
    });
  };

  rows = rows.filter(matchesRosterContext);


  if (!rows.length) {
    // Namnformat skiljer sig ofta ("Bondar, Anna" vs "Anna Bondar"), så matcha
    // brett mot hela katalogen i stället för att ge upp.
    const all = catalogue;
    const wantedLeague = [input.name, input.league, input.country].filter(Boolean).join(" ");
    rows = all.filter((row) => {
      if (!matchesRosterContext(row)) return false;
      if (isLeague) return Boolean(row.league && leagueIdentityMatches(wantedLeague, row.league));
      if (stakeSameParticipant(input.name, row.name)) return true;
      const sides = (row.next_event_name ?? "").split(/\s+vs\s+/i);
      return sides.some((side) => stakeSameParticipant(input.name, side.trim()));
    });
  }

  return rows.flatMap((row) => {
    const event = rosterRowToEvent(row);
    return event ? [event] : [];
  });
}


async function retrySource(
  loader: () => Promise<UpcomingEvent[]>,
  attempts = 2,
  timeoutMs = 20_000,
): Promise<{ events: UpcomingEvent[]; succeeded: boolean }> {
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      const events = futureEvents(await withTimeout(loader(), timeoutMs));
      return { events, succeeded: true };
    } catch {
      if (attempt < attempts - 1) await pause(700 * 2 ** attempt);
    }
  }
  return { events: [], succeeded: false };
}

/** Nyckeln för "senast verifierade schema" måste vara identisk mellan kortets
 *  hämtning och det kontinuerliga bakgrundssvepet, därför byggs den här. */
export function lastGoodScheduleKey(input: ReliableScheduleInput) {
  const limit = Math.min(Math.max(input.limit ?? 20, 1), 100);
  const fingerprint = createHash("sha256")
    .update(
      JSON.stringify({
        entityType: input.entityType,
        name: input.name,
        league: input.league,
        country: input.country,
        sport: input.sport,
        limit,
      }),
    )
    .digest("hex")
    .slice(0, 20);
  return {
    provider: "reliable-lastgood-v1",
    entityType: (input.entityType ?? "team") as "team" | "player" | "league",
    entityId: `${input.watchId}:${fingerprint}`,
    dataKind: "upcoming" as const,
  };
}

/** Senast kända schema, alltid filtrerat på framtid + rätt liga/sport. */
export async function readRememberedSchedule(
  input: ReliableScheduleInput,
): Promise<UpcomingEvent[]> {
  const limit = Math.min(Math.max(input.limit ?? 20, 1), 100);
  const cached = await readEventCacheRaw(lastGoodScheduleKey(input)).catch(() => null);
  if (!cached) return [];
  return verifiedFutureEvents(cached.events, input).slice(0, limit);
}

/** Sparar ett verifierat framtidsschema i sju dygn. */
export async function rememberSchedule(input: ReliableScheduleInput, events: UpcomingEvent[]) {
  const verified = verifiedFutureEvents(events, input);
  if (!verified.length) return [];
  await writeEventCacheRaw(lastGoodScheduleKey(input), verified, 7 * 24 * 60 * 60_000);
  return verified;
}

export async function fetchReliableSchedule(input: ReliableScheduleInput): Promise<UpcomingEvent[]> {
  const limit = Math.min(Math.max(input.limit ?? 20, 1), 100);
  const payload = {
    entityType: input.entityType,
    name: input.name,
    league: input.league,
    country: input.country,
    sport: input.sport,
    limit,
  };
  const fingerprint = createHash("sha256")
    .update(JSON.stringify(payload))
    .digest("hex")
    .slice(0, 20);

  const lastGood = () => readRememberedSchedule(input);

  const remember = async (events: UpcomingEvent[]) => {
    // Behåll hela det verifierade framtidsschemat länge nog för att överleva
    // omladdningar och flera dagars tillfälliga blockeringar hos källorna.
    await rememberSchedule(input, events);
    return events;
  };

  // Tidigare verifierat schema och katalogen används som komplement, men
  // livekällorna (Hajper + alla svenska spelsidor m.fl.) frågas ALLTID så att
  // nya matcher aldrig missas bara för att ett äldre svar redan finns.
  const [rememberedFirst, snapshot] = await Promise.all([
    lastGood().catch(() => [] as UpcomingEvent[]),
    rosterSnapshot(input)
      .then((rows) => verifiedFutureEvents(rows, input))
      .catch(() => [] as UpcomingEvent[]),
  ]);

  try {
    const events = await withEventCache(
      {
        provider: "hajper-stake-betmgm-swedish-reliable-v12",
        entityType: input.entityType ?? "team",
        entityId: `${input.watchId}:${fingerprint}`,
        dataKind: "upcoming",
      },
      async () => {
        const [
          { fetchHajperScheduleForWatch },
          { fetchStakeScheduleForWatch },
          { fetchBetmgmScheduleForWatch },
          { fetchFallbackSchedule },
          { fetchSwedishBooksScheduleForWatch },
        ] = await Promise.all([
          import("./hajper.server"),
          import("./stake.server"),
          import("./betmgm.server"),
          import("./fallback-schedule.server"),
          import("./swedish-books.server"),
        ]);
        const [hajper, stake, betmgm, sportsdb, swedishBooks] = await Promise.all([
          retrySource(() => fetchHajperScheduleForWatch(payload), 2, 25_000),
          retrySource(() => fetchStakeScheduleForWatch(payload), 2, 25_000),
          retrySource(() => fetchBetmgmScheduleForWatch(payload), 2, 20_000),
          retrySource(() => fetchFallbackSchedule({ ...payload, limit }), 2, 20_000),
          retrySource(() => fetchSwedishBooksScheduleForWatch({ ...payload, limit }), 2, 35_000),
        ]);

        if (
          !hajper.succeeded &&
          !stake.succeeded &&
          !betmgm.succeeded &&
          !sportsdb.succeeded &&
          !swedishBooks.succeeded
        ) {
          throw new Error("Ingen av matchkällorna kunde nås");
        }

        return verifiedFutureEvents(
          [
            // Svenska spelbolag först – deras matcher prioriteras när
            // dubbletter och begränsningar skärs bort.
            ...swedishBooks.events,
            ...hajper.events,
            ...stake.events,
            ...betmgm.events,
            ...sportsdb.events,
          ],
          input,
        ).slice(0, limit);
      },
      { ttlMs: 5 * 60_000 },
    );
    const merged = verifiedFutureEvents(
      [...events, ...rememberedFirst, ...(input.entityType === "league" ? [] : snapshot)],
      input,
    ).slice(0, limit);
    if (merged.length > 0) return remember(merged);
  } catch {
    // Live-källorna kan blockeras – reserverna nedan tar över.
  }

  if (rememberedFirst.length > 0) return rememberedFirst;

  // En ligas katalograd hör till en deltagare, inte till tävlingens officiella
  // schema, men är bättre än ett tomt kort när allt annat är blockerat.
  const catalogue = input.entityType === "league"
    ? []
    : verifiedFutureEvents(await rosterSnapshot(input).catch(() => []), input).slice(0, limit);
  if (catalogue.length > 0) return remember(catalogue);

  // Hittades matchen inte hos Hajper/Stake/BetMGM: svep samtliga svenska
  // spelsidor innan vi faller tillbaka på sportdatabaserna.
  try {
    const { fetchSwedishBooksScheduleForWatch } = await import("./swedish-books.server");
    const swedish = await withTimeout(
      fetchSwedishBooksScheduleForWatch({ ...payload, limit }),
      45_000,
    );
    const verified = verifiedFutureEvents(swedish, input).slice(0, limit);
    if (verified.length > 0) return remember(verified);
  } catch {
    // Enskilda spelsidor kan blockera eller vara nere – reservkällan tar över.
  }

  // TheSportsDB/ESPN (och API-Sports för MMA) utan cache-lagret.
  const { fetchFallbackSchedule } = await import("./fallback-schedule.server");
  const fallback = verifiedFutureEvents(
    await fetchFallbackSchedule({ ...payload, limit }).catch(() => []),
    input,
  ).slice(0, limit);
  if (fallback.length > 0) return remember(fallback);

  // Senast kända schema (upp till sju dygn gammalt) så att kortet aldrig
  // tappar sina matcher när alla källor är nere samtidigt.
  const remembered = await lastGood().catch(() => []);
  if (remembered.length > 0) return remembered;

  // Sista utväg: den nyligen synkade sportkatalogen, även för ligor.
  return snapshot.slice(0, limit);
}


/**
 * Snabb hämtning för kortets första visning: sparat schema, katalogen och
 * sportdatabaserna (ESPN/TheSportsDB) – inga långsamma spelsidor. Svarar
 * normalt inom några sekunder så att korten får sina matcher direkt.
 */
export async function fetchQuickSchedule(input: ReliableScheduleInput): Promise<UpcomingEvent[]> {
  const limit = Math.min(Math.max(input.limit ?? 20, 1), 100);
  const payload = {
    entityType: input.entityType,
    name: input.name,
    league: input.league,
    country: input.country,
    sport: input.sport,
    limit,
  };
  const { fetchFallbackSchedule } = await import("./fallback-schedule.server");
  const [remembered, snapshot, fallback] = await Promise.all([
    readRememberedSchedule(input).catch(() => [] as UpcomingEvent[]),
    input.entityType === "league"
      ? Promise.resolve([] as UpcomingEvent[])
      : rosterSnapshot(input).catch(() => [] as UpcomingEvent[]),
    withTimeout(fetchFallbackSchedule(payload), 15_000).catch(() => [] as UpcomingEvent[]),
  ]);
  const merged = verifiedFutureEvents([...fallback, ...remembered, ...snapshot], input).slice(0, limit);
  if (merged.length) await rememberSchedule(input, merged).catch(() => undefined);
  return merged;
}

/** Läser sparade scheman för många bevakningar på en gång (endast databasen). */
export async function readRememberedSchedules(
  inputs: ReliableScheduleInput[],
): Promise<Record<string, UpcomingEvent[]>> {
  const out: Record<string, UpcomingEvent[]> = {};
  for (let i = 0; i < inputs.length; i += 40) {
    const chunk = inputs.slice(i, i + 40);
    const rows = await Promise.all(
      chunk.map((input) => readRememberedSchedule(input).catch(() => [] as UpcomingEvent[])),
    );
    chunk.forEach((input, idx) => {
      if (rows[idx].length) out[input.watchId] = rows[idx];
    });
  }
  return out;
}

/** Snabbhämtning för många bevakningar på en gång (begränsad samtidighet). */
export async function fetchQuickSchedules(
  inputs: ReliableScheduleInput[],
): Promise<Record<string, UpcomingEvent[]>> {
  const out: Record<string, UpcomingEvent[]> = {};
  let next = 0;
  const worker = async () => {
    while (next < inputs.length) {
      const input = inputs[next++];
      const events = await fetchQuickSchedule(input).catch(() => [] as UpcomingEvent[]);
      if (events.length) out[input.watchId] = events;
    }
  };
  await Promise.all(Array.from({ length: 8 }, worker));
  return out;
}
