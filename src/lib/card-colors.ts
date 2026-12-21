/**
 * Färgmarkeringarna på korten sparas i webbläsarens lagring, en nyckel per kort
 * (`mp:cardColor:<watchId>`). Denna modul läser alla markeringar i ett svep så
 * att listan kan filtrera på "endast färgmarkerade kort" utan att varje kort
 * behöver vara uppritat först.
 */

import { eventIdentity } from "./event-dedupe";
import type { UpcomingEvent } from "./sports-types";
import { readLockedSchedule } from "./locked-schedule";

export const CARD_COLOR_KEY_PREFIX = "mp:cardColor:";
export const MATCH_COLOR_EVENT = "matchping:match-color";
export const MATCH_COLOR_TTL_MS = 24 * 60 * 60 * 1000;
const NEXT_MATCH_PREFIX = "mp:nextColorEvent:";
export type ColorEvent = Pick<UpcomingEvent, "external_id" | "home" | "away" | "timestamp">;

export function matchColorKey(event: ColorEvent): string {
  return eventIdentity(event as UpcomingEvent);
}

/** Remember the actual upcoming row, including when its card is unmounted. */
export function rememberUpcomingColorEvent(watchId: string, event: ColorEvent | null) {
  try {
    const key = NEXT_MATCH_PREFIX + watchId;
    const value = JSON.stringify(event);
    if (window.localStorage.getItem(key) === value) return;
    window.localStorage.setItem(key, value);
    window.dispatchEvent(new Event(MATCH_COLOR_EVENT));
  } catch { /* storage unavailable */ }
}

/** Read match marks once; never infer them from whole-card or participant colors. */
export function readMatchColorMarkedWatchIds(
  watches: readonly { id: string; events: readonly UpcomingEvent[] }[],
): Set<string> {
  const marked = new Set<string>();
  if (typeof window === "undefined") return marked;
  const now = Date.now();
  const activeKeys = new Set<string>();
  try {
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const key = window.localStorage.key(i);
      if (!key?.startsWith("mp:matchColor:")) continue;
      try {
        const raw = window.localStorage.getItem(key);
        if (!raw) continue;
        const mark = JSON.parse(raw) as { value?: string; setAt?: number };
        if (mark.value === "purple" ||
            (mark.value === "blue" && typeof mark.setAt === "number" &&
             Number.isFinite(mark.setAt) && now - mark.setAt <= MATCH_COLOR_TTL_MS)) {
          activeKeys.add(key.slice("mp:matchColor:".length));
        }
      } catch { /* ignore malformed marks */ }
    }
    for (const watch of watches) {
      let saved: ColorEvent | null = null;
      try {
        saved = JSON.parse(window.localStorage.getItem(NEXT_MATCH_PREFIX + watch.id) ?? "null");
      } catch { /* use schedule fallback */ }
      const future = (event: ColorEvent) => !event.timestamp || Date.parse(event.timestamp) > now;
      const next = saved && future(saved) ? saved :
        [...watch.events, ...readLockedSchedule(watch.id)]
          .filter(future)
          .sort((a, b) => (a.timestamp ? Date.parse(a.timestamp) : Infinity) -
                         (b.timestamp ? Date.parse(b.timestamp) : Infinity))[0];
      const stored = next ? findStoredMatchColorKey(next) : null;
      if (next && (activeKeys.has(matchColorKey(next)) || activeKeys.has(next.external_id) ||
          (stored && activeKeys.has(stored.slice("mp:matchColor:".length))))) {
        marked.add(watch.id);
      }
    }
  } catch { /* storage unavailable */ }
  return marked;
}

/** En färgmarkering gäller dygnet ut, samma tid som på kortet. */
export const CARD_COLOR_TTL_MS = 24 * 60 * 60 * 1000;

/** Skickas när ett kort byter färg, så listan räknar om direkt. */
export const CARD_COLOR_EVENT = "matchping:card-color";

/**
 * Alla kort som just nu har en giltig färgmarkering. Uppgiften som gått ut
 * räknas inte med (kortet städar själv bort den).
 */
export function readColorMarkedWatchIds(): Set<string> {
  const marked = new Set<string>();
  if (typeof window === "undefined") return marked;
  const now = Date.now();
  try {
    const keys: string[] = [];
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const key = window.localStorage.key(i);
      if (key && key.startsWith(CARD_COLOR_KEY_PREFIX)) keys.push(key);
    }
    for (const key of keys) {
      const watchId = key.slice(CARD_COLOR_KEY_PREFIX.length);
      if (!watchId) continue;
      const raw = window.localStorage.getItem(key);
      // Gamla markeringar utan tidsstämpel gäller inte längre.
      if (!raw || !raw.startsWith("{")) continue;
      let parsed: { value?: string; setAt?: number };
      try {
        parsed = JSON.parse(raw) as { value?: string; setAt?: number };
      } catch {
        continue;
      }
      const value = parsed.value ?? null;
      const setAt = parsed.setAt ?? 0;
      if (!value) continue;
      if (!Number.isFinite(setAt) || now - setAt > CARD_COLOR_TTL_MS) continue;
      marked.add(watchId);
    }
  } catch {
    /* lagringen kan vara blockerad – då blir listan tom i stället för att krascha */
  }
  return marked;
}

const MATCH_PREFIX = "mp:matchColor:";

function sideMatches(a: string, b: string) {
  if (!a || !b) return false;
  if (a === b || a.includes(b) || b.includes(a)) return true;
  const ta = a.split(" ").filter((t) => t.length > 2);
  const tb = new Set(b.split(" ").filter((t) => t.length > 2));
  return ta.some((t) => tb.has(t));
}

/**
 * Samma match kan komma från olika källor med lite olika lagnamn eller tid.
 * Hitta en redan sparad markering för matchen så att den inte tappas när
 * källan byts i bakgrunden.
 */
export function findStoredMatchColorKey(event: ColorEvent): string | null {
  if (typeof window === "undefined") return null;
  const exact = MATCH_PREFIX + matchColorKey(event);
  try {
    if (window.localStorage.getItem(exact)) return exact;
    if (event.external_id && window.localStorage.getItem(MATCH_PREFIX + event.external_id)) {
      return MATCH_PREFIX + event.external_id;
    }
    const ident = matchColorKey(event).split("|");
    if (ident.length !== 3) return null;
    const [h, a, day] = ident;
    const dayMs = Date.parse(day);
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const key = window.localStorage.key(i);
      if (!key?.startsWith(MATCH_PREFIX)) continue;
      const parts = key.slice(MATCH_PREFIX.length).split("|");
      if (parts.length !== 3) continue;
      const d = Date.parse(parts[2]);
      if (!Number.isFinite(d) || !Number.isFinite(dayMs) || d !== dayMs) continue;
      const direct = sideMatches(h, parts[0]) && sideMatches(a, parts[1]);
      const swapped = sideMatches(h, parts[1]) && sideMatches(a, parts[0]);
      if (direct || swapped) return key;
    }
  } catch { /* storage unavailable */ }
  return null;
}
