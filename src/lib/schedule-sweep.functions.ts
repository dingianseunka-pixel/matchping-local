import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

/**
 * Kontinuerligt svep av den inloggade användarens bevakningar: kort utan
 * kommande match genomsöks extra hos samtliga svenska spelsidor.
 */
export const sweepMySchedules = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) =>
    z
      .object({ maxRefills: z.number().int().min(1).max(30).optional() })
      .default({})
      .parse(data ?? {}),
  )
  .handler(async ({ data, context }) => {
    const { sweepEmptySchedules } = await import("./schedule-sweep.server");
    return sweepEmptySchedules({
      userId: context.userId,
      maxRefills: data.maxRefills ?? 6,
      budgetMs: 45_000,
    });
  });
