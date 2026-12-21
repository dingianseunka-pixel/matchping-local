import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

/**
 * Bett som läggs direkt på sportsidorna (MMA, tennis, fotboll, basket) ska räknas
 * i vinster/förluster och i rankingen precis som bett på bevakningskorten.
 * Därför skrivs de till `bet_result`. Bett kräver en bevakning, så saknas den
 * skapas den automatiskt för deltagaren man tippar på.
 */

const SideEnum = z.enum(["home", "away"]);

const RecordSchema = z.object({
  external_id: z.string().min(1).max(120),
  name: z.string().min(1).max(200),
  entity_type: z.enum(["team", "player", "league"]),
  sport: z.string().max(80).nullable().optional(),
  league: z.string().max(160).nullable().optional(),
  event_external_id: z.string().min(1).max(300),
  event_time: z.string().nullable().optional(),
  home: z.string().max(160).nullable().optional(),
  away: z.string().max(160).nullable().optional(),
  pick_side: SideEnum,
  favorite_side: SideEnum.nullable().optional(),

});

const ClearSchema = z.object({
  external_id: z.string().min(1).max(120),
  event_external_id: z.string().min(1).max(300),
});

const SettleSchema = ClearSchema.extend({
  outcome: z.enum(["win", "loss", "void"]),
});

type Ctx = { supabase: any; userId: string };

export const recordRosterBet = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => RecordSchema.parse(d))
  .handler(async ({ data, context }) => {
    const ctx = context as unknown as Ctx;
    const { encryptWatchFields, encryptName, encryptField, encryptDeterministic, encryptOutcome } =
      await import("./watch-crypto.server");
    const { findWatchIdByExternalId } = await import("./roster-bets.server");

    let watchId = await findWatchIdByExternalId(ctx, data.external_id);
    if (!watchId) {
      const secret = await encryptWatchFields({
        external_id: data.external_id,
        name: data.name,
        sport: data.sport ?? null,
        league: data.league ?? null,
      });
      const { data: created, error: insErr } = await ctx.supabase
        .from("watchlist")
        .insert({
          user_id: ctx.userId,
          entity_type: data.entity_type,
          // Skapad enbart för att bettet ska räknas – ska inte dyka upp som
          // en bevakning i listorna eller markera "Bevakas"-knappen.
          bet_only: true,
          ...secret,
        } as never)
        .select("id")
        .single();
      if (insErr) throw new Error(insErr.message);
      watchId = (created as { id: string }).id;
    }

    const eventId = await encryptDeterministic("bet-event", data.event_external_id);
    const { error } = await ctx.supabase.from("bet_result").upsert(
      {
        user_id: ctx.userId,
        watchlist_id: watchId,
        event_external_id: eventId,
        event_time: data.event_time ?? null,
        home: data.home ? await encryptName(data.home) : null,
        away: data.away ? await encryptName(data.away) : null,
        league: await encryptField(data.league ?? null),
        outcome: "pending",
        outcome_enc: await encryptOutcome("pending"),
        settled: false,
        pick_side: await encryptField(data.pick_side),
        favorite_side: await encryptField(data.favorite_side ?? data.pick_side),

      } as never,
      { onConflict: "watchlist_id,event_external_id" },
    );
    if (error) throw new Error(error.message);
    return { ok: true, watchlist_id: watchId };
  });

export const settleRosterBet = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => SettleSchema.parse(d))
  .handler(async ({ data, context }) => {
    const ctx = context as unknown as Ctx;
    const { encryptDeterministic, encryptOutcome } = await import("./watch-crypto.server");
    const { findWatchIdByExternalId } = await import("./roster-bets.server");
    const watchId = await findWatchIdByExternalId(ctx, data.external_id);
    if (!watchId) return { ok: false };
    const eventId = await encryptDeterministic("bet-event", data.event_external_id);
    const { error } = await ctx.supabase
      .from("bet_result")
      .update({
        outcome: "pending",
        outcome_enc: await encryptOutcome(data.outcome),
        settled: true,
      } as never)
      .eq("watchlist_id", watchId)
      .eq("event_external_id", eventId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const clearRosterBet = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => ClearSchema.parse(d))
  .handler(async ({ data, context }) => {
    const ctx = context as unknown as Ctx;
    const { encryptDeterministic } = await import("./watch-crypto.server");
    const { findWatchIdByExternalId } = await import("./roster-bets.server");
    const watchId = await findWatchIdByExternalId(ctx, data.external_id);
    if (!watchId) return { ok: true };
    const eventId = await encryptDeterministic("bet-event", data.event_external_id);
    const { error } = await ctx.supabase
      .from("bet_result")
      .delete()
      .eq("watchlist_id", watchId)
      .eq("event_external_id", eventId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });
