import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { sportIdentityMatches } from "./league-identity";
import {
  WATCH_SECRET_FIELDS,
  decryptField,
  decryptWatchNames,

  decryptWatchRow,
  encryptField,
  encryptName,
  encryptWatchFields,
  isEncryptedName,
} from "./watch-crypto.server";


const AddSchema = z.object({
  entity_type: z.enum(["team", "player", "league"]),
  external_id: z.string().min(1).max(64),
  name: z.string().min(1).max(200),
  sport: z.string().max(80).optional(),
  league: z.string().max(160).optional(),
  country: z.string().max(80).optional(),
  thumb_url: z.string().url().max(500).optional(),
});

export const listMyWatches = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z.object({ include_bet_only: z.boolean().optional() }).parse(d ?? {}),
  )
  .handler(async ({ data, context }) => {
    let query = context.supabase.from("watchlist").select("*");
    // Rader som bara finns för att ett bett ska kunna registreras visas inte,
    // utom på vinst-/förlustsidorna där bett från sportsidorna ska med.
    if (!data.include_bet_only) query = query.or("bet_only.is.null,bet_only.eq.false");
    const { data: rows, error } = await query.order("created_at", { ascending: false });
    const data_ = rows;
    if (error) throw new Error(error.message);
    const stored = data_ ?? [];

    if (!stored.length) return stored;

    // Alla identifierande kolumner ligger krypterade i databasen — dekryptera
    // för appen och migrera eventuella gamla klartextrader i bakgrunden.
    const watches = await decryptWatchNames(stored);
    const legacy = stored.filter(
      (row) =>
        (row.name && !isEncryptedName(row.name)) ||
        WATCH_SECRET_FIELDS.some((field) => {
          const value = (row as Record<string, unknown>)[field];
          return typeof value === "string" && value !== "" && !isEncryptedName(value);
        }),
    );
    if (legacy.length) {
      await Promise.all(
        legacy.map(async (row) => {
          const update: Record<string, unknown> = { name: await encryptName(row.name) };
          for (const field of WATCH_SECRET_FIELDS) {
            const value = (row as Record<string, unknown>)[field];
            if (typeof value === "string" && value !== "" && !isEncryptedName(value)) {
              update[field] = await encryptField(value);
            }
          }
          return context.supabase
            .from("watchlist")
            .update(update as never)
            .eq("id", row.id);
        }),
      );
    }


    // Skicka med katalogens senast verifierade framtida match redan i samma
    // svar som bevakningarna. Korten kan då visa en match direkt även om ett
    // separat live-anrop till en bookmaker är långsamt eller tillfälligt faller.
    const now = new Date().toISOString();
    const { data: rosterRaw } = await context.supabase
      .from("sport_roster")
      .select("external_id,name,league,sport,next_event_at,next_event_name")
      .gte("next_event_at", now)
      .order("next_event_at", { ascending: true })
      .limit(2000);
    // Katalogens namn/ligor lagras krypterade – avkoda innan namnmatchningen.
    const { decryptRosterRows } = await import("@/lib/roster-crypto.server");
    const rosterRows = await decryptRosterRows(rosterRaw ?? []);

    const normalize = (value: string) =>
      value
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLocaleLowerCase()
        .replace(/\b(fc|cf|sc|ac|afc|bk|club|team|the|uefa)\b/g, " ")
        .replace(/[^a-z0-9]+/g, " ")
        .trim();
    const sameName = (left: string, right: string) => {
      const a = normalize(left);
      const b = normalize(right);
      if (!a || !b) return false;
      if (a === b) return true;
      const short = a.length <= b.length ? a : b;
      const long = a.length <= b.length ? b : a;
      return short.length >= 5 && long.includes(short);
    };

    return watches.map((watch) => {
      const byId = (rosterRows ?? []).find(
        (row) => watch.entity_type !== "league" && row.external_id === watch.external_id,
      );
      const snapshot = byId ?? (rosterRows ?? []).find((row) => {
        if (watch.sport && row.sport && !sportIdentityMatches(watch.sport, row.sport)) return false;
        if (watch.entity_type === "league") {
          // En katalograd beskriver en deltagares närmaste match och är inte ett
          // verifierat ligaschema. Ligakort hämtar därför alltid sin match från
          // schemakällorna, så en gammal/flyttad tid aldrig kan följa med här.
          return false;
        }
        if (sameName(row.name, watch.name)) return true;
        // Motståndarens katalograd har samma match – använd den också.
        const sides = (row.next_event_name ?? "").split(/\s+vs\s+/i).map((s) => s.trim());
        return sides.length === 2 && sides.some((side) => side && sameName(side, watch.name));
      });
      return {
        ...watch,
        roster_event_external_id: snapshot?.external_id ?? null,
        roster_event_name: snapshot?.next_event_name ?? null,
        roster_event_at: snapshot?.next_event_at ?? null,
        roster_event_league: snapshot?.league ?? null,
      };
    });
  });

export const addWatch = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => AddSchema.parse(d))
  .handler(async ({ data, context }) => {
    const { data: profile } = await context.supabase
      .from("profiles")
      .select("timezone, default_notify_hours_before, default_notify_time_local")
      .eq("id", context.userId)
      .maybeSingle();

    const secret = await encryptWatchFields({
      external_id: data.external_id,
      name: data.name,
      sport: data.sport ?? null,
      league: data.league ?? null,
      country: data.country ?? null,
      thumb_url: data.thumb_url ?? null,
    });

    const { data: row, error } = await context.supabase
      .from("watchlist")
      .insert({
        user_id: context.userId,
        entity_type: data.entity_type,
        ...secret,
        timezone: profile?.timezone ?? "Europe/Stockholm",
        notify_hours_before: profile?.default_notify_hours_before ?? 24,
        notify_time_local: profile?.default_notify_time_local ?? "18:00",
      } as never)
      .select()

      .single();
    if (error) throw new Error(error.message);
    return row ? ((await decryptWatchRow(row as unknown as Record<string, unknown>)) as typeof row) : row;


  });

export const removeWatch = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string }) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    // Radera bara den inloggade användarens rad och kontrollera att den
    // verkligen försvann – annars kan borttagningen se ut att "inte hända".
    const { data: deleted, error } = await context.supabase
      .from("watchlist")
      .delete()
      .eq("id", data.id)
      .eq("user_id", context.userId)
      .select("id");
    if (error) throw new Error(error.message);
    if (!deleted || deleted.length === 0) {
      throw new Error("Bevakningen kunde inte tas bort (hittades inte).");
    }
    return { ok: true, deleted: deleted.length };
  });

export const updateWatchNotify = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        id: z.string().uuid(),
        notify_hours_before: z.number().int().min(1).max(240),
        notify_time_local: z
          .string()
          .regex(/^\d{2}:\d{2}(:\d{2})?$/, "Ogiltig tid"),
        notify_on_new_match: z.boolean().optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const update: Record<string, unknown> = {
      notify_hours_before: data.notify_hours_before,
      notify_time_local: data.notify_time_local,
    };
    if (typeof data.notify_on_new_match === "boolean") {
      update.notify_on_new_match = data.notify_on_new_match;
    }
    const { error } = await context.supabase
      .from("watchlist")
      .update(update as never)
      .eq("id", data.id);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const updateAllWatchNotify = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        notify_hours_before: z.number().int().min(1).max(240),
        notify_time_local: z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/, "Ogiltig tid"),
        notify_on_new_match: z.boolean().optional(),
        also_update_defaults: z.boolean().optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const update: Record<string, unknown> = {
      notify_hours_before: data.notify_hours_before,
      notify_time_local: data.notify_time_local,
    };
    if (typeof data.notify_on_new_match === "boolean") {
      update.notify_on_new_match = data.notify_on_new_match;
    }
    const { data: rows, error } = await context.supabase
      .from("watchlist")
      .update(update as never)
      .eq("user_id", context.userId)
      .select("id");
    if (error) throw new Error(error.message);

    if (data.also_update_defaults) {
      const { error: pErr } = await context.supabase
        .from("profiles")
        .update({
          default_notify_hours_before: data.notify_hours_before,
          default_notify_time_local: data.notify_time_local,
        } as never)
        .eq("id", context.userId);
      if (pErr) throw new Error(pErr.message);
    }

    return { ok: true, updated: rows?.length ?? 0 };
  });

export const setWatchDone = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z.object({ id: z.string().uuid(), is_done: z.boolean() }).parse(d),
  )
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase
      .from("watchlist")
      .update({ is_done: data.is_done } as never)
      .eq("id", data.id);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const clearAllWatchDone = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { error } = await context.supabase
      .from("watchlist")
      .update({ is_done: false } as never)
      .eq("user_id", context.userId)
      .eq("is_done", true);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const getMyProfile = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data, error } = await context.supabase
      .from("profiles")
      .select("*")
      .eq("id", context.userId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!data) return data;
    return {
      ...data,
      display_name: (await decryptField(data.display_name)) ?? data.display_name,
    };

  });

export const updateMyProfile = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        display_name: z.string().trim().min(1).max(80),
        timezone: z.string().min(1).max(64),
        default_notify_hours_before: z.number().int().min(1).max(240),
        default_notify_time_local: z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase
      .from("profiles")
      .update({ ...data, display_name: await encryptName(data.display_name) })
      .eq("id", context.userId);

    if (error) throw new Error(error.message);
    return { ok: true };
  });
