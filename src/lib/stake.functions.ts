import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

export const getStakeEventUrl = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) =>
    z
      .object({
        name: z.string().min(1).max(160),
        sport: z.enum(["mma", "tennis", "football", "nba", "boxing"]),
        home: z.string().max(160).nullable().optional(),
        away: z.string().max(160).nullable().optional(),
        timestamp: z.string().max(64).nullable().optional(),
        league: z.string().max(160).nullable().optional(),
        eventUrl: z.string().url().max(500).nullable().optional(),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const { resolveStakeEventUrl } = await import("./stake.server");
    return resolveStakeEventUrl(data);
  });

export const getStakeSchedule = createServerFn({ method: "POST" })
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
    const { fetchStakeScheduleForWatch } = await import("./stake.server");
    return fetchStakeScheduleForWatch(data);
  });
