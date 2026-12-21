import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const scheduleInput = z.object({
  watchId: z.string().uuid(),
  entityType: z.enum(["team", "player", "league"]).optional(),
  name: z.string().min(1).max(200),
  league: z.string().max(160).nullable().optional(),
  country: z.string().max(120).nullable().optional(),
  sport: z.string().max(80).nullable().optional(),
  limit: z.number().int().min(1).max(100).nullable().optional(),
});

export const getReliableSchedule = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => scheduleInput.parse(data))
  .handler(async ({ data }) => {
    const { fetchReliableSchedule } = await import("./reliable-schedule.server");
    return fetchReliableSchedule(data);
  });

/** Snabbt första svar (sparat schema + sportdatabaser). */
export const getQuickSchedule = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => scheduleInput.parse(data))
  .handler(async ({ data }) => {
    const { fetchQuickSchedule } = await import("./reliable-schedule.server");
    return fetchQuickSchedule(data);
  });

/** Sparade scheman för alla bevakningar samtidigt. */
export const getRememberedSchedules = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) =>
    z.object({ items: z.array(scheduleInput).max(300) }).parse(data),
  )
  .handler(async ({ data }) => {
    const { readRememberedSchedules } = await import("./reliable-schedule.server");
    return readRememberedSchedules(data.items);
  });

/** Snabbhämtning för en hel grupp bevakningar i ett anrop. */
export const getQuickSchedules = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) =>
    z.object({ items: z.array(scheduleInput).max(60) }).parse(data),
  )
  .handler(async ({ data }) => {
    const { fetchQuickSchedules } = await import("./reliable-schedule.server");
    return fetchQuickSchedules(data.items);
  });
