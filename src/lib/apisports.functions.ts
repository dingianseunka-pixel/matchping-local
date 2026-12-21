import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import type { SearchResult, UpcomingEvent } from "./sports-types";
import {
  getRecentMmaFightsForFighter,
  getUpcomingMmaFightsForFighter,
  searchMmaFighters,
} from "./apisports.server";

export const searchFighterMma = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) =>
    z.object({ query: z.string().trim().min(2).max(80) }).parse(d),
  )
  .handler(async ({ data }): Promise<SearchResult[]> => searchMmaFighters(data.query));

export const getUpcomingForFighterMma = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) => z.object({ fighterId: z.string() }).parse(d))
  .handler(async ({ data }): Promise<UpcomingEvent[]> => getUpcomingMmaFightsForFighter(data.fighterId));

export const getRecentForFighterMma = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) => z.object({ fighterId: z.string() }).parse(d))
  .handler(async ({ data }): Promise<UpcomingEvent[]> => getRecentMmaFightsForFighter(data.fighterId));
