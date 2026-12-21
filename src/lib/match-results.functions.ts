import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

export const getMatchResults = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) =>
    z.object({
      matches: z.array(z.object({
        externalId: z.string().min(1).max(500),
        home: z.string().min(1).max(200),
        away: z.string().min(1).max(200),
        timestamp: z.string().refine((value) => Number.isFinite(Date.parse(value)), {
          message: "Ogiltig matchtid",
        }),
        league: z.string().max(200).nullish(),
        sport: z.string().max(100).nullish(),
         sourceUrl: z.string().url().max(500).nullish(),
      })).max(20),
    }).parse(data),
  )
  .handler(async ({ data }) => {
    const { resolveMatchResults } = await import("./match-results.server");
    return resolveMatchResults(data.matches);
  });