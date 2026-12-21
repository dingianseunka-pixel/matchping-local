import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const OutcomeEnum = z.enum(["win", "loss", "void", "pending"]);
const SideEnum = z.enum(["home", "away"]);

const UpsertSchema = z.object({
  watchlist_id: z.string().uuid(),
  event_external_id: z.string().min(1).max(300),
  // Tider kommer från flera källor med olika format ("2026-08-07 19:00:00",
// utan tidszon, epoch-ms m.m.) — normalisera i stället för att avvisa.
  event_time: z
    .union([z.string(), z.number()])
    .nullable()
    .optional()
    .transform((v) => {
      if (v === null || v === undefined || v === "") return null;
      if (typeof v === "number") {
        const d = new Date(v < 1e12 ? v * 1000 : v);
        return Number.isNaN(d.getTime()) ? null : d.toISOString();
      }
      const raw = v.trim();
      let d = new Date(raw);
      if (Number.isNaN(d.getTime())) d = new Date(raw.replace(" ", "T"));
      if (Number.isNaN(d.getTime())) d = new Date(`${raw.replace(" ", "T")}Z`);
      return Number.isNaN(d.getTime()) ? null : d.toISOString();
    }),
  home: z.string().max(160).nullable().optional(),
  away: z.string().max(160).nullable().optional(),
  league: z.string().max(160).nullable().optional(),
  outcome: OutcomeEnum,
  stake: z.number().finite().min(0).max(10_000_000).nullable().optional(),
  payout: z.number().finite().min(0).max(10_000_000).nullable().optional(),
  note: z.string().max(500).nullable().optional(),
  pick_side: SideEnum.nullable().optional(),
  favorite_side: SideEnum.nullable().optional(),
  pick_side_2: SideEnum.nullable().optional(),
  favorite_side_2: SideEnum.nullable().optional(),
  pick_side_3: SideEnum.nullable().optional(),
  favorite_side_3: SideEnum.nullable().optional(),
  enc: z.string().max(4000).nullable().optional(),
});

export const listBetsForWatch = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { watchlist_id: string }) =>
    z.object({ watchlist_id: z.string().uuid() }).parse(d),
  )
  .handler(async ({ data, context }) => {
    const { data: rows, error } = await context.supabase
      .from("bet_result")
      .select("*")
      .eq("watchlist_id", data.watchlist_id)
      .order("event_time", { ascending: false, nullsFirst: false });
    if (error) throw new Error(error.message);
    const {
      decryptName,
      decryptField,
      encryptDeterministic,
      encryptField,
      decryptSide,
      encryptSide,
      isEncryptedName,
      encryptOutcome,
      decryptOutcome,
    } = await import("./watch-crypto.server");

    // Migrera gamla rader: match-id och spelval (home/away) ska ligga krypterat,
    // och när den privata `enc`-blobben finns får inga läsbara kolumner ligga kvar.
    const SIDE_FIELDS = [
      "pick_side",
      "favorite_side",
      "pick_side_2",
      "favorite_side_2",
      "pick_side_3",
      "favorite_side_3",
    ] as const;
    await Promise.all(
      (rows ?? []).map(async (row) => {
        const update: Record<string, unknown> = {};
        if (row.event_external_id && !isEncryptedName(row.event_external_id)) {
          update.event_external_id = await encryptDeterministic(
            "bet-event",
            row.event_external_id,
          );
        }
        // Spelvalen krypteras i vila — utan dem säger raderna ingenting om vad
        // användaren har tippat, även om någon läser tabellen direkt.
        for (const field of SIDE_FIELDS) {
          const value = row[field] as string | null;
          if (value && !isEncryptedName(value)) {
            update[field] = await encryptField(value);
          }
        }
        // Stake/payout/note är känsliga och lever bara i `enc`-blobben.
        if (row.enc && (row.stake !== null || row.payout !== null || row.note !== null)) {
          Object.assign(update, { stake: null, payout: null, note: null });
        }
        // Utfallet flyttas till den krypterade kolumnen; den läsbara enum-raden
        // hålls på "pending" och `settled` bär om bettet är avräknat.
        const storedOutcome = (row as { outcome_enc?: string | null }).outcome_enc ?? null;
        if (!storedOutcome) {
          update.outcome_enc = await encryptOutcome(row.outcome as never);
          update.settled = row.outcome !== "pending";
          update.outcome = "pending";
        }


        if (!Object.keys(update).length) return;
        await context.supabase
          .from("bet_result")
          .update(update as never)
          .eq("id", row.id);
      }),
    );

    return Promise.all(
      (rows ?? []).map(async (row) => ({
        ...row,
        outcome: await decryptOutcome(
          (row as { outcome_enc?: string | null }).outcome_enc,
          row.outcome as never,
        ),
        event_external_id:
          (await decryptField(row.event_external_id)) ?? row.event_external_id,
        home: row.home ? (await decryptName(row.home)) || null : row.home,
        away: row.away ? (await decryptName(row.away)) || null : row.away,
        league: await decryptField(row.league),
        note: await decryptField(row.note),
        pick_side: await decryptSide(row.pick_side),
        favorite_side: await decryptSide(row.favorite_side),
        pick_side_2: await decryptSide(row.pick_side_2),
        favorite_side_2: await decryptSide(row.favorite_side_2),
        pick_side_3: await decryptSide(row.pick_side_3),
        favorite_side_3: await decryptSide(row.favorite_side_3),
      })),
    );

  });

export const listAllMyBets = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data: rows, error } = await context.supabase
      .from("bet_result")
      .select("*")
      .eq("user_id", context.userId)
      .order("event_time", { ascending: false, nullsFirst: false });
    if (error) throw new Error(error.message);
    const {
      decryptName,
      decryptField,
      decryptSide,
      encryptField,
      isEncryptedName,
      encryptOutcome,
      decryptOutcome,
    } = await import("./watch-crypto.server");

    // Migrera äldre rader där spelvalen fortfarande ligger i klartext.
    const SIDE_FIELDS = [
      "pick_side",
      "favorite_side",
      "pick_side_2",
      "favorite_side_2",
      "pick_side_3",
      "favorite_side_3",
    ] as const;
    await Promise.all(
      (rows ?? []).map(async (row) => {
        const update: Record<string, unknown> = {};
        for (const field of SIDE_FIELDS) {
          const value = row[field] as string | null;
          if (value && !isEncryptedName(value)) {
            update[field] = await encryptField(value);
          }
        }
        const storedOutcome = (row as { outcome_enc?: string | null }).outcome_enc ?? null;
        if (!storedOutcome) {
          update.outcome_enc = await encryptOutcome(row.outcome as never);
          update.settled = row.outcome !== "pending";
          update.outcome = "pending";
        }
        if (!Object.keys(update).length) return;
        await context.supabase
          .from("bet_result")
          .update(update as never)
          .eq("id", row.id);
      }),
    );

    // Bett från sportsidorna använder dolda bet_only-bevakningar. Sporten
    // finns på den raden, inte i bet_result, och måste följa med till den
    // globala avräkningen så rätt resultatkälla (framför allt tennis) väljs.
    const watchIds = [...new Set((rows ?? []).map((row) => row.watchlist_id))];
    // En användare kan ha hundratals dolda bett-bevakningar. En enda `.in()`
    // gör då URL:en för lång och hela listan/rankningen får ett 500-svar.
    // Hämta därför bevakningarnas metadata i små, stabila grupper.
    const watchChunks: string[][] = [];
    for (let index = 0; index < watchIds.length; index += 75) {
      watchChunks.push(watchIds.slice(index, index + 75));
    }
    const watchResults = await Promise.all(
      watchChunks.map((ids) =>
        context.supabase
          .from("watchlist")
          .select("id,sport,source_url,bet_only")
          .in("id", ids),
      ),
    );
    const watchError = watchResults.find((result) => result.error)?.error;
    if (watchError) throw new Error(watchError.message);
    const watches = watchResults.flatMap((result) => result.data ?? []);
    const sports = new Map(
      await Promise.all(
        watches.map(async (watch) => [
          watch.id,
          await decryptField(watch.sport),
        ] as const),
      ),
    );
    const betOnlyByWatch = new Map(
      watches.map((watch) => [watch.id, watch.bet_only === true] as const),
    );
    const sourceUrls = new Map(
      await Promise.all(
        watches.map(async (watch) => [
          watch.id,
          await decryptField(watch.source_url),
        ] as const),
      ),
    );

    return Promise.all(
      (rows ?? []).map(async (row) => ({
        ...row,
        sport: sports.get(row.watchlist_id) ?? null,
        source_url: sourceUrls.get(row.watchlist_id) ?? null,
        bet_only: betOnlyByWatch.get(row.watchlist_id) ?? false,
        outcome: await decryptOutcome(
          (row as { outcome_enc?: string | null }).outcome_enc,
          row.outcome as never,
        ),
        event_external_id:
          (await decryptField(row.event_external_id)) ?? row.event_external_id,
        home: row.home ? (await decryptName(row.home)) || null : row.home,
        away: row.away ? (await decryptName(row.away)) || null : row.away,
        league: await decryptField(row.league),
        note: await decryptField(row.note),
        pick_side: await decryptSide(row.pick_side),
        favorite_side: await decryptSide(row.favorite_side),
        pick_side_2: await decryptSide(row.pick_side_2),
        favorite_side_2: await decryptSide(row.favorite_side_2),
        pick_side_3: await decryptSide(row.pick_side_3),
        favorite_side_3: await decryptSide(row.favorite_side_3),
      })),
    );
  });

export const upsertBet = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => UpsertSchema.parse(d))
  .handler(async ({ data, context }) => {
    // Lagnamn/motståndare är personuppgifter i praktiken — de krypteras innan
    // de skrivs till databasen och dekrypteras först när appen läser dem.
    const { encryptName, encryptField, encryptDeterministic, encryptSide, encryptOutcome } =
      await import("./watch-crypto.server");
    const home = data.home ? await encryptName(data.home) : null;
    const away = data.away ? await encryptName(data.away) : null;
    const league = await encryptField(data.league ?? null);
    const note = data.enc ? null : await encryptField(data.note ?? null);
    const eventId = await encryptDeterministic("bet-event", data.event_external_id);

    const { error } = await context.supabase
      .from("bet_result")
      .upsert(
        {
          user_id: context.userId,
          watchlist_id: data.watchlist_id,
          event_external_id: eventId,
          event_time: data.event_time ?? null,
          home,
          away,
          league,
          // Belopp och anteckning lagras enbart i `enc`-blobben.
          // Utfall och vald sida (home/away) sparas alltid även i kolumnerna:
          // utan de krypterade lagnamnen säger de ingenting, och då kan
          // vinnare/favorit aldrig försvinna om nyckeln saknas på en enhet.
          // Utfallet lagras krypterat; enum-kolumnen hålls på "pending" och
          // `settled` visar bara om bettet är avräknat.
          outcome: "pending",
          outcome_enc: await encryptOutcome(data.outcome),
          settled: data.outcome !== "pending",
          stake: data.enc ? null : (data.stake ?? null),
          payout: data.enc ? null : (data.payout ?? null),
          note,
          pick_side: await encryptSide(data.pick_side),
          favorite_side: await encryptSide(data.favorite_side),
          pick_side_2: await encryptSide(data.pick_side_2),
          favorite_side_2: await encryptSide(data.favorite_side_2),
          pick_side_3: await encryptSide(data.pick_side_3),
          favorite_side_3: await encryptSide(data.favorite_side_3),

          enc: data.enc ?? null,
        } as never,
        { onConflict: "watchlist_id,event_external_id" },
      );
    if (error) throw new Error(error.message);
    return { ok: true };
  });


/**
 * Raderar ett bett fullständigt: själva raden, alla dubbletter av samma match
 * (kan finnas om matchen dykt upp med flera id:n), notisloggen för matchen och
 * den dolda bet_only-bevakning som sportsidorna skapar när den blir tom.
 * Inget spår lämnas kvar i databasen.
 */
export const deleteBet = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string }) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { data: row } = await context.supabase
      .from("bet_result")
      .select("id, watchlist_id, event_external_id")
      .eq("id", data.id)
      .eq("user_id", context.userId)
      .maybeSingle();

    const watchlistId = (row?.watchlist_id as string | undefined) ?? null;
    const eventId = (row?.event_external_id as string | undefined) ?? null;

    // 1. Notisloggen för matchen (annars finns matchen kvar sökbar där).
    if (eventId) {
      await context.supabase
        .from("notification_log")
        .delete()
        .eq("user_id", context.userId)
        .eq("event_external_id", eventId);
    }

    // 2. Alla bett-rader för samma match hos användaren, inte bara den valda.
    if (eventId) {
      await context.supabase
        .from("bet_result")
        .delete()
        .eq("user_id", context.userId)
        .eq("event_external_id", eventId);
    }
    const { error } = await context.supabase
      .from("bet_result")
      .delete()
      .eq("id", data.id)
      .eq("user_id", context.userId);
    if (error) throw new Error(error.message);

    // 3. Dold bet_only-bevakning utan bett kvar städas bort helt.
    if (watchlistId) {
      const { data: watch } = await context.supabase
        .from("watchlist")
        .select("id, bet_only")
        .eq("id", watchlistId)
        .eq("user_id", context.userId)
        .maybeSingle();
      if (watch?.bet_only) {
        const { count } = await context.supabase
          .from("bet_result")
          .select("id", { count: "exact", head: true })
          .eq("user_id", context.userId)
          .eq("watchlist_id", watchlistId);
        if (!count) {
          await context.supabase
            .from("notification_log")
            .delete()
            .eq("user_id", context.userId)
            .eq("watchlist_id", watchlistId);
          await context.supabase
            .from("watchlist")
            .delete()
            .eq("id", watchlistId)
            .eq("user_id", context.userId);
        }
      }
    }
    return { ok: true };
  });


/**
 * Nollställer allt: rankningen samt vinster/förluster på alla sidor
 * (mina bevakningar och sportsidorna). Tar bort användarens alla bett och
 * städar även bort de dolda bet_only-bevakningar som sportsidorna skapar.
 */
export const resetAllBets = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    // 1. Hämta dolda bet-bevakningar så vi kan städa allt som pekar på dem.
    const { data: betOnlyWatches } = await context.supabase
      .from("watchlist")
      .select("id")
      .eq("user_id", context.userId)
      .eq("bet_only", true);
    const betOnlyIds = (betOnlyWatches ?? []).map((w) => w.id as string);

    // 2. Notislogg kopplad till användaren (annars blockeras raderingen av FK).
    if (betOnlyIds.length > 0) {
      await context.supabase
        .from("notification_log")
        .delete()
        .eq("user_id", context.userId)
        .in("watchlist_id", betOnlyIds);
    }

    // 3. Alla bett.
    const { error } = await context.supabase
      .from("bet_result")
      .delete()
      .eq("user_id", context.userId);
    if (error) throw new Error(error.message);

    // 4. Dolda bevakningar som bara fanns för att bära ett bett.
    const { error: watchError } = await context.supabase
      .from("watchlist")
      .delete()
      .eq("user_id", context.userId)
      .eq("bet_only", true);
    if (watchError) throw new Error(watchError.message);

    // 5. Verifiera att inget spår finns kvar.
    const { count: remaining } = await context.supabase
      .from("bet_result")
      .select("id", { count: "exact", head: true })
      .eq("user_id", context.userId);
    if ((remaining ?? 0) > 0) {
      throw new Error("Kunde inte radera alla bett, försök igen.");
    }

    return { ok: true, removedWatches: betOnlyIds.length };
  });



