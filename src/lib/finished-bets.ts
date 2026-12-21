/**
 * Delad logik för "Avslutade med aktivt bett".
 *
 * Både panelen och gruppräknarna i "Allt i en lista" använder de här
 * funktionerna, så rubrikens siffra kan aldrig glida isär från antalet rader
 * som faktiskt renderas.
 */

export type FinishedBetLike = {
  id: string;
  event_time?: string | null;
  outcome?: "win" | "loss" | "void" | "pending" | null;
  pick_side?: "home" | "away" | null;
  favorite_side?: "home" | "away" | null;
  pick_side_2?: "home" | "away" | null;
  favorite_side_2?: "home" | "away" | null;
  pick_side_3?: "home" | "away" | null;
  favorite_side_3?: "home" | "away" | null;
};

/** Bettet har minst ett aktivt val (vinnare eller favorit) i någon slot. */
export function hasActivePick(bet: FinishedBetLike): boolean {
  return Boolean(
    bet.pick_side ||
      bet.pick_side_2 ||
      bet.pick_side_3 ||
      bet.favorite_side ||
      bet.favorite_side_2 ||
      bet.favorite_side_3,
  );
}

/** Sidan som ska avräknas: vinnarvalen först, favoriten som sista utväg. */
export function settleSide(bet: FinishedBetLike): "home" | "away" | null {
  return bet.pick_side ?? bet.pick_side_2 ?? bet.pick_side_3 ?? bet.favorite_side ?? null;
}

/** Matchen är spelad (starttiden har passerat) och har ett aktivt bett. */
export function isFinishedBet(bet: FinishedBetLike, now = Date.now()): boolean {
  const t = bet.event_time ? Date.parse(bet.event_time) : Number.NaN;
  if (!Number.isFinite(t) || t > now) return false;
  return hasActivePick(bet);
}

/**
 * "Pågående med aktivt bett" speglar kortens stjärnmarkering: så länge ett
 * bett har ett aktivt val (vinnare eller favorit) och inte är avräknat ska
 * det finnas med i listan. Det finns ingen tidsgräns – alla matcher med en
 * stjärna räknas som pågående/kommande tills de avräknas.
 */
export function isLiveBet(bet: FinishedBetLike, _now = Date.now()): boolean {
  return hasActivePick(bet) && !isDecided(bet);
}

/**
 * Utfallet för ett spelat bett. Användaren har valt home/away — inte en
 * "draw no bet"-marknad — så oavgjort räknas som förlust, aldrig `void`.
 */
export function settleOutcome(
  side: "home" | "away",
  homeScore: number | null | undefined,
  awayScore: number | null | undefined,
): "win" | "loss" | null {
  if (homeScore == null || awayScore == null) return null;
  const won = side === "home" ? homeScore > awayScore : awayScore > homeScore;
  return won ? "win" : "loss";
}

/** Ett bett är avgjort när utfallet är vinst eller förlust. */
export function isDecided(bet: FinishedBetLike): boolean {
  return bet.outcome === "win" || bet.outcome === "loss";
}

export function readHiddenIds(key: string): Set<string> {
  if (typeof window === "undefined") return new Set();
  try {
    const raw = window.localStorage.getItem(key);
    return new Set<string>(raw ? (JSON.parse(raw) as string[]) : []);
  } catch {
    return new Set();
  }
}

/** De rader panelen faktiskt visar — och därmed exakt det räknaren ska visa. */
export function visibleFinishedBets<T extends { bet: FinishedBetLike }>(
  items: T[],
  options: { hiddenIds?: Set<string>; hideUndecided?: boolean } = {},
): T[] {
  const hidden = options.hiddenIds ?? new Set<string>();
  return items
    .filter(({ bet }) => !hidden.has(bet.id))
    .filter(({ bet }) => !options.hideUndecided || isDecided(bet));
}

/** Räknaren i rubriken. Alltid härledd ur samma filter som listan. */
export function countVisibleFinishedBets<T extends { bet: FinishedBetLike }>(
  items: T[],
  options: { hiddenIds?: Set<string>; hideUndecided?: boolean } = {},
): number {
  return visibleFinishedBets(items, options).length;
}
