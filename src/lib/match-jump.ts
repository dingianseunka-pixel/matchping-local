/**
 * Hoppa från vinst-/förlustlistan till rätt matchkort på sidan.
 *
 * Korten märks med `data-match-keys` (samma nycklar som bett-synken använder)
 * och `data-match-blue="1"` när kortet är blåmarkerat. Klick i vinst/förlust
 * går då direkt till det blåmarkerade kortet — annars bara till listan.
 */
import { matchBetKeys } from "@/lib/bet-sync";

export function matchJumpAttrs(
  home: string | null | undefined,
  away: string | null | undefined,
  timestamp: string | null | undefined,
  blue: boolean,
) {
  const keys = matchBetKeys(home, away, timestamp);
  if (keys.length === 0) return {} as Record<string, string>;
  const attrs: Record<string, string> = { "data-match-keys": keys.join(" ") };
  if (blue) attrs["data-match-blue"] = "1";
  return attrs;
}

/** Id på listcontainern som vi faller tillbaka till. */
export const MATCH_LIST_ANCHOR_ID = "match-list-anchor";

function highlight(el: HTMLElement) {
  el.scrollIntoView({ behavior: "smooth", block: "center" });
  el.classList.add("ring-2", "ring-primary");
  window.setTimeout(() => el.classList.remove("ring-2", "ring-primary"), 2000);
}

/** Hittar och scrollar till det blåmarkerade kortet för matchen. */
export function jumpToBlueMatchCard(
  home: string | null | undefined,
  away: string | null | undefined,
  timestamp: string | null | undefined,
) {
  if (typeof document === "undefined") return false;
  const keys = new Set(matchBetKeys(home, away, timestamp));
  if (keys.size === 0) return false;
  const nodes = Array.from(
    document.querySelectorAll<HTMLElement>('[data-match-keys][data-match-blue="1"]'),
  );
  for (const node of nodes) {
    const own = (node.dataset.matchKeys ?? "").split(" ");
    if (own.some((key) => keys.has(key))) {
      highlight(node);
      return true;
    }
  }
  return false;
}

/** Faller tillbaka till listan med alla matcher. */
export function jumpToMatchList() {
  if (typeof document === "undefined") return false;
  const list = document.getElementById(MATCH_LIST_ANCHOR_ID);
  if (!list) return false;
  list.scrollIntoView({ behavior: "smooth", block: "start" });
  return true;
}
