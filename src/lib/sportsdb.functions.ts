import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import {
  fetchRecentForLeague,
  fetchRecentForTeam,
  fetchScheduleForLeague,
  fetchScheduleForTeam,
  fetchUpcomingForLeague,
  fetchUpcomingForTeam,
  searchSportsEntity,
} from "./sportsdb.server";
import type { SearchResult } from "./sports-types";
export type { SearchResult, UpcomingEvent } from "./sports-types";

export const searchEntity = createServerFn({ method: "POST" })
  .inputValidator((d: { query: string }) => z.object({ query: z.string().trim().min(1).max(80) }).parse(d))
  .handler(async ({ data }): Promise<SearchResult[]> => searchSportsEntity(data.query));

export const getUpcomingForTeam = createServerFn({ method: "POST" })
  .inputValidator((d: { teamId: string; name?: string | null; league?: string | null; sport?: string | null }) =>
    z
      .object({
        teamId: z.string(),
        name: z.string().nullish(),
        league: z.string().nullish(),
        sport: z.string().nullish(),
      })
      .parse(d),
  )
  .handler(async ({ data }) =>
    fetchUpcomingForTeam(data.teamId, { name: data.name, league: data.league, sport: data.sport }),
  );

export const getRecentForTeam = createServerFn({ method: "POST" })
  .inputValidator((d: { teamId: string; name?: string | null; league?: string | null; sport?: string | null }) =>
    z.object({
      teamId: z.string(),
      name: z.string().nullish(),
      league: z.string().nullish(),
      sport: z.string().nullish(),
    }).parse(d),
  )
  .handler(async ({ data }) => fetchRecentForTeam(data.teamId, {
    name: data.name,
    league: data.league,
    sport: data.sport,
  }));

export const getUpcomingForLeague = createServerFn({ method: "POST" })
  .inputValidator((d: { leagueId: string; name?: string | null; sport?: string | null }) =>
    z.object({ leagueId: z.string(), name: z.string().nullish(), sport: z.string().nullish() }).parse(d),
  )
  .handler(async ({ data }) => fetchUpcomingForLeague(data.leagueId, { name: data.name, sport: data.sport }));

export const getRecentForLeague = createServerFn({ method: "POST" })
  .inputValidator((d: { leagueId: string; name?: string | null; sport?: string | null }) =>
    z.object({ leagueId: z.string(), name: z.string().nullish(), sport: z.string().nullish() }).parse(d),
  )
  .handler(async ({ data }) => fetchRecentForLeague(data.leagueId, { name: data.name, sport: data.sport }));


export const getScheduleForTeam = createServerFn({ method: "POST" })
  .inputValidator((d: { teamId: string; name?: string | null; league?: string | null; sport?: string | null }) =>
    z
      .object({
        teamId: z.string(),
        name: z.string().nullish(),
        league: z.string().nullish(),
        sport: z.string().nullish(),
      })
      .parse(d),
  )
  .handler(async ({ data }) =>
    fetchScheduleForTeam(data.teamId, { name: data.name, league: data.league, sport: data.sport }),
  );

export const getScheduleForLeague = createServerFn({ method: "POST" })
  .inputValidator((d: { leagueId: string; name?: string | null; sport?: string | null }) =>
    z.object({ leagueId: z.string(), name: z.string().nullish(), sport: z.string().nullish() }).parse(d),
  )
  .handler(async ({ data }) => fetchScheduleForLeague(data.leagueId, { name: data.name, sport: data.sport }));
