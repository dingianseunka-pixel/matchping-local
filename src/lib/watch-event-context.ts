import { leagueEventMatches } from "./league-identity";

/** Ignore club suffixes, but never erase qualifiers such as Tula or U21. */
export function participantIdentityMatches(wanted: string, candidate: string) {
  const identity = (value: string) => value.normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, " ").trim().split(/\s+/)
    .filter((token) => !["fc", "cf", "sc", "ac", "afc", "bc", "bk", "pfk", "fk", "club", "the"].includes(token))
    .sort().join(" ");
  const name = identity(wanted);
  return Boolean(name) && name === identity(candidate);
}

/** A participant's schedule includes cups and tournaments; only league watches restrict competition. */
export function eventMatchesWatchContext(
  event: { league?: string | null; home?: string | null; away?: string | null; event_name?: string | null },
  watch: { entity_type: string; name: string; league?: string | null; country?: string | null },
) {
  if (watch.entity_type !== "league") {
    const sides = [event.home, event.away].filter((side): side is string => Boolean(side));
    return sides.some((side) => participantIdentityMatches(watch.name, side));
  }
  const wanted = [watch.name, watch.league, watch.country].filter(Boolean).join(" ");
  return leagueEventMatches(wanted, event);
}