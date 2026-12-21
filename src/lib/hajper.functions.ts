import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

export const getHajperEventUrl = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) =>
    z
      .object({
        eventId: z.number().int().positive().nullable().optional(),
        entityType: z.enum(["team", "player", "league"]).optional(),
        name: z.string().min(1).max(160),
        home: z.string().max(160).nullable().optional(),
        away: z.string().max(160).nullable().optional(),
        timestamp: z.string().max(64).nullable().optional(),
        league: z.string().max(160).nullable().optional(),
        country: z.string().max(120).nullable().optional(),
        sport: z.string().max(80).nullable().optional(),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const { resolveHajperEventUrl } = await import("./hajper.server");
    return resolveHajperEventUrl(data);
  });

export const getHajperSchedule = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) =>
    z
      .object({
        entityType: z.enum(["team", "player", "league"]).optional(),
        name: z.string().min(1).max(160),
        league: z.string().max(160).nullable().optional(),
        country: z.string().max(120).nullable().optional(),
        sport: z.string().max(80).nullable().optional(),
        limit: z.number().int().min(1).max(100).nullable().optional(),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const { fetchHajperScheduleForWatch } = await import("./hajper.server");
    return fetchHajperScheduleForWatch(data);
  });
