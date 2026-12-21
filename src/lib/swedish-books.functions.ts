import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

export const getSwedishBooksSchedule = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) =>
    z
      .object({
        entityType: z.enum(["team", "player", "league"]).optional(),
        name: z.string().min(1).max(160),
        league: z.string().max(160).nullable().optional(),
        country: z.string().max(120).nullable().optional(),
        sport: z.string().max(80).nullable().optional(),
        limit: z.number().int().min(1).max(100).optional(),
        thorough: z.boolean().optional(),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const { fetchSwedishBooksScheduleForWatch } = await import("./swedish-books.server");
    return fetchSwedishBooksScheduleForWatch(data);
  });
