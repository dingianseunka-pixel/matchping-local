import type { UpcomingEvent } from "./sports-types";
import { dedupeEvents } from "./event-dedupe";

/**
 * Låser fast matcher som ett kort har hämtat. En match som kortet en gång
 * har visat ligger kvar tills dess starttid har passerat, även om senare
 * hämtningar inte längre hittar den. Sparas i webbläsaren så att det
 * överlever omladdningar.
 */

const PREFIX = "mp:lockedSchedule:";
const MAX = 20;
export const LOCKED_SCHEDULE_EVENT = "matchping:locked-schedule";

function isAhead(event: UpcomingEvent, now: number) {
  if (!event.timestamp) return false;
  const t = Date.parse(event.timestamp);
  return Number.isFinite(t) && t > now;
}

export function readLockedSchedule(watchId: string): UpcomingEvent[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(PREFIX + watchId);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as UpcomingEvent[];
    const now = Date.now();
    return Array.isArray(parsed) ? parsed.filter((e) => isAhead(e, now)) : [];
  } catch {
    return [];
  }
}

/** Slår ihop nya matcher med de låsta och sparar resultatet. */
export function lockSchedule(watchId: string, fresh: UpcomingEvent[]): UpcomingEvent[] {
  const now = Date.now();
  const merged = dedupeEvents([...fresh, ...readLockedSchedule(watchId)])
    .filter((e) => !e.timestamp || Date.parse(e.timestamp) > now)
    .sort(
      (a, b) =>
        (a.timestamp ? Date.parse(a.timestamp) : Infinity) -
        (b.timestamp ? Date.parse(b.timestamp) : Infinity),
    )
    .slice(0, MAX);
  if (typeof window !== "undefined") {
    try {
      const keep = merged.filter((e) => isAhead(e, now));
      const next = JSON.stringify(keep);
      const prev = window.localStorage.getItem(PREFIX + watchId);
      if (keep.length) window.localStorage.setItem(PREFIX + watchId, next);
      else window.localStorage.removeItem(PREFIX + watchId);
    } catch {
      /* fullt lagringsutrymme – visa ändå */
    }
    window.dispatchEvent(new CustomEvent(LOCKED_SCHEDULE_EVENT, { detail: { watchId } }));
  }
  return merged;
}
