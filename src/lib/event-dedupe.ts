import type { UpcomingEvent } from "./sports-types";

function normalizePart(value: string | null | undefined) {
  return (value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/(["']).*?\1/g, " ")
    .replace(/\([^)]*\)|\[[^\]]*\]/g, " ")
    .replace(/\b(fc|cf|sc|club|team)\b/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

export function eventParticipantsIdentity(event: UpcomingEvent) {
  return [normalizePart(event.home), normalizePart(event.away)]
    .filter(Boolean)
    .sort()
    .join("|");
}

export function eventIdentity(event: UpcomingEvent) {
  const participants = eventParticipantsIdentity(event);
  const timestamp = event.timestamp ? Date.parse(event.timestamp) : NaN;
  const day = Number.isFinite(timestamp)
    ? new Date(timestamp).toISOString().slice(0, 10)
    : "unknown-date";

  if (participants.includes("|")) return `${participants}|${day}`;
  return event.external_id || `${normalizePart(event.event_name)}|${day}`;
}

export function hasFinalScore(event: UpcomingEvent) {
  return typeof event.home_score === "number" && typeof event.away_score === "number";
}

/** Merge two versions of the same match, keeping the richest fields. */
export function mergeEvents(a: UpcomingEvent, b: UpcomingEvent): UpcomingEvent {
  const base = hasFinalScore(b) && !hasFinalScore(a) ? b : a;
  const other = base === a ? b : a;
  return {
    ...other,
    ...base,
    home_score: hasFinalScore(base)
      ? base.home_score
      : hasFinalScore(other)
        ? other.home_score
        : (base.home_score ?? other.home_score ?? null),
    away_score: hasFinalScore(base)
      ? base.away_score
      : hasFinalScore(other)
        ? other.away_score
        : (base.away_score ?? other.away_score ?? null),
    timestamp: base.timestamp ?? other.timestamp,
    league: base.league ?? other.league,
    status: base.status ?? other.status,
    venue: base.venue ?? other.venue,
  };
}

function richness(event: UpcomingEvent) {
  // Slutresultat väger tyngst, sedan tid och liga.
  return (
    Number(hasFinalScore(event)) * 4 +
    Number(Boolean(event.timestamp)) +
    Number(Boolean(event.league))
  );
}

export function dedupeEvents(events: UpcomingEvent[]) {
  const unique = new Map<string, UpcomingEvent>();
  for (const event of events) {
    const key = eventIdentity(event);
    const current = unique.get(key);
    if (!current) {
      unique.set(key, event);
      continue;
    }
    const merged = mergeEvents(current, event);
    unique.set(key, richness(event) > richness(current) ? mergeEvents(event, current) : merged);
  }
  return [...unique.values()];
}