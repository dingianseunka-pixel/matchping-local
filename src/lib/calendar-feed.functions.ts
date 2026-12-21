import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";


function newToken(): string {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/** Status för kalenderprenumerationen – returnerar aldrig själva länken. */
export const getMyCalendarFeed = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data } = await context.supabase
      .from("calendar_feed")
      .select("created_at,last_accessed_at")
      .eq("user_id", context.userId)
      .maybeSingle();
    return {
      exists: Boolean(data),
      created_at: data?.created_at ?? null,
      last_accessed_at: data?.last_accessed_at ?? null,
    };
  });

/** Visar länken – kräver sidans lösenord. Skapar en token om den saknas. */
export const revealMyCalendarFeed = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ password: z.string().min(1).max(128) }).parse(d))
  .handler(async ({ data, context }) => {
    const secret = await import("./calendar-feed-secret.server");
    if (!(await secret.verifySitePassword(data.password))) {
      return { ok: false as const, token: null };
    }

    const { data: row } = await context.supabase
      .from("calendar_feed")
      .select("token")
      .eq("user_id", context.userId)
      .maybeSingle();

    if (row?.token) {
      const plain = await secret.decryptFeedToken(row.token);
      if (plain) return { ok: true as const, token: plain };
    }

    const token = newToken();
    const { error } = await context.supabase.from("calendar_feed").upsert(
      { user_id: context.userId, token: await secret.encryptFeedToken(token) },
      { onConflict: "user_id" },
    );
    if (error) throw new Error(error.message);
    return { ok: true as const, token };
  });

/** Byter ut länken så att gamla prenumerationer slutar fungera. */
export const rotateMyCalendarFeed = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ password: z.string().min(1).max(128) }).parse(d))
  .handler(async ({ data, context }) => {
    const secret = await import("./calendar-feed-secret.server");
    if (!(await secret.verifySitePassword(data.password))) {
      return { ok: false as const, token: null };
    }
    const token = newToken();
    const { error } = await context.supabase
      .from("calendar_feed")
      .upsert(
        {
          user_id: context.userId,
          token: await secret.encryptFeedToken(token),
          last_accessed_at: null,
        },
        { onConflict: "user_id" },
      );
    if (error) throw new Error(error.message);
    return { ok: true as const, token };
  });


/** Slår på/av kalendersynk för en enskild bevakning. */
export const setWatchCalendarSync = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z.object({ id: z.string().uuid(), calendar_sync: z.boolean() }).parse(d),
  )
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase
      .from("watchlist")
      .update({ calendar_sync: data.calendar_sync } as never)
      .eq("id", data.id)
      .eq("user_id", context.userId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

/** Ställer in hur många minuter innan matchstart kalenderpåminnelsen ska ske. */
export const setWatchCalendarAlarm = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z.object({ id: z.string().uuid(), minutes: z.number().int().min(0).max(10080) }).parse(d),
  )
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase
      .from("watchlist")
      .update({ calendar_alarm_minutes: data.minutes } as never)
      .eq("id", data.id)
      .eq("user_id", context.userId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

/** Slår på/av kalendersynk för alla bevakningar på en gång. */
export const setAllWatchCalendarSync = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ calendar_sync: z.boolean() }).parse(d))
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase
      .from("watchlist")
      .update({ calendar_sync: data.calendar_sync } as never)
      .eq("user_id", context.userId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });
