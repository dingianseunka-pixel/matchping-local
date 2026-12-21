/**
 * Gemensamt tidsfilter för "Visa: dagar" och "Dölj: timmar".
 *
 * Alla vyer (Mina bevakningar, sportsidorna, Allt i en lista och
 * matchtabellerna) använder exakt samma regler, så att en match aldrig
 * försvinner på ett ställe men syns på ett annat.
 *
 * Regler — medvetet försiktiga så att inget göms i onödan:
 *  - Saknad eller oläsbar starttid göms aldrig (vi kan inte verifiera den).
 *  - "Dagar" räknas till och med slutet av den kalenderdagen, inte exakt
 *    N × 24 timmar. En match sent på dag 3 syns alltså fortfarande.
 *  - "Timmar" döljer matcher som startar tidigare än N timmar från nu.
 *  - Matcher som redan startat göms (med en kort marginal för klockskillnader).
 */

export type TimeWindow = { days: number | null; hours: number | null };

/** Marginal för klockskillnader mellan källa och webbläsare. */
const STARTED_GRACE_MS = 2 * 60_000;

/** Tolkar värden från select-menyerna ("all", "3", 3, null …). */
export function parseWindowValue(value: unknown): number | null {
  if (value === null || value === undefined || value === "all") return null;
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) && n > 0 ? n : null;
}

export function parseTimeWindow(days: unknown, hours: unknown): TimeWindow {
  return { days: parseWindowValue(days), hours: parseWindowValue(hours) };
}

export function isTimeWindowActive(window: TimeWindow): boolean {
  return window.days !== null || window.hours !== null;
}

/** Exakt gräns: `days` × 24 timmar från nu (strikt filter). */
export function dayWindowLimit(days: number, now: number): number {
  return now + days * 86_400_000;
}

export function toTimestamp(value: string | number | Date | null | undefined): number | null {
  if (value === null || value === undefined || value === "") return null;
  const t =
    typeof value === "number"
      ? value
      : value instanceof Date
        ? value.getTime()
        : Date.parse(value);
  return Number.isFinite(t) ? t : null;
}

/**
 * Ska en match med den här starttiden synas med det valda filtret?
 * Okänd tid ⇒ göms när ett filter är aktivt (vi kan inte verifiera den).
 */
export function isWithinTimeWindow(
  value: string | number | Date | null | undefined,
  window: TimeWindow,
  now: number = Date.now(),
): boolean {
  if (!isTimeWindowActive(window)) return true;
  const t = toTimestamp(value);
  if (t === null) return false;
  if (t <= now - STARTED_GRACE_MS) return false;
  if (window.days !== null && t > dayWindowLimit(window.days, now)) return false;
  if (window.hours !== null && t < now + window.hours * 3_600_000) return false;
  return true;
}

/** Sant om minst en av matcherna ligger inom filtret. */
export function anyWithinTimeWindow(
  values: Array<string | number | Date | null | undefined>,
  window: TimeWindow,
  now: number = Date.now(),
): boolean {
  if (!isTimeWindowActive(window)) return true;
  if (values.length === 0) return false;
  return values.some((value) => isWithinTimeWindow(value, window, now));
}
