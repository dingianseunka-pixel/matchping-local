import type { CSSProperties } from "react";
import { nameScore, normalizeName } from "@/lib/fuzzy-name";
import { matchBetKey } from "@/lib/bet-sync";

/**
 * Hjälpfunktioner för att färglägga bevakningsnamn efter antal vinster.
 *
 * Ju fler vinster ett lag/spelare har, desto mer lysande gult blir titeln,
 * så att toppkorten sticker ut direkt i listan.
 */

export type WinStats = {
  wins: number;
  losses: number;
  rate: number;
};

export type BetLike = {
  id?: string;
  watchlist_id: string;
  outcome: "win" | "loss" | "void" | "pending";
  favorite_side?: "home" | "away" | null;
  pick_side?: "home" | "away" | null;
  favorite_side_2?: "home" | "away" | null;
  pick_side_2?: "home" | "away" | null;
  home?: string | null;
  away?: string | null;
  event_time?: string | null;
};

/**
 * Samma match kan ligga som bett på flera bevakningar/sidor (lagkort, ligakort,
 * "allt i en lista"). Rankningen ska bara räkna **en** poäng per spelad match,
 * så alla dubbletter av samma match slås ihop innan poängen räknas.
 */
export function matchIdentity(bet: {
  home?: string | null;
  away?: string | null;
  event_time?: string | null;
  id?: string;
}): string {
  return matchBetKey(bet.home, bet.away, bet.event_time) ?? `bet:${bet.id ?? ""}`;
}

/** Behåller ett bett per match — avgjorda rader vinner över öppna. */
export function dedupeBetsByMatch<T extends BetLike>(bets: T[]): T[] {
  const byMatch = new Map<string, T>();
  for (const bet of bets) {
    const key = matchIdentity(bet);
    const current = byMatch.get(key);
    if (!current) {
      byMatch.set(key, bet);
      continue;
    }
    const settled = (b: BetLike) => b.outcome === "win" || b.outcome === "loss";
    if (!settled(current) && settled(bet)) byMatch.set(key, bet);
  }
  return [...byMatch.values()];
}

/** Normaliserar ett lag-/spelarnamn så att jämförelser blir stabila. */
export function riskKey(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, " ");
}

/**
 * Det sparade utfallet är den enda sanningen för bettet. Poängen tilldelas
 * alltid laget som markerats som favorit; vinnarvalets sida får aldrig vända
 * eller flytta den poängen.
 */
export function favoriteOutcome(bet: BetLike): "win" | "loss" | null {
  if (bet.outcome !== "win" && bet.outcome !== "loss") return null;
  if (!bet.favorite_side) return null;
  return bet.outcome;
}

/**
 * Vinster/förluster per lag- eller spelarnamn. Endast favoritlaget räknas.
 */
export function statsByName(bets: BetLike[]): Map<string, WinStats> {
  const map = new Map<string, WinStats>();
  for (const bet of dedupeBetsByMatch(bets)) {
    const outcome = favoriteOutcome(bet);
    if (!outcome) continue;
    const sides = [bet.favorite_side, bet.favorite_side_2];
    const names = new Set<string>();
    for (const side of sides) {
      if (!side) continue;
      const name = (side === "home" ? bet.home : bet.away)?.trim();
      if (name) names.add(riskKey(name));
    }
    for (const key of names) {
      const current = map.get(key) ?? { wins: 0, losses: 0, rate: 0 };
      if (outcome === "win") current.wins += 1;
      else current.losses += 1;
      const settled = current.wins + current.losses;
      current.rate = settled ? current.wins / settled : 0;
      map.set(key, current);
    }
  }
  return map;
}

/** Sant när förlusterna är fler än vinsterna – laget är i riskzonen. */
export function isRiskStats(stats: WinStats | undefined): boolean {
  return Boolean(stats && stats.losses > stats.wins);
}

/**
 * Röd, lysande stil för lag/spelare i riskzonen. Ju större förlustövervikt,
 * desto starkare rött – markeringen försvinner när vinsterna kommit ikapp.
 */
export function lossTitleStyle(losses: number, wins: number): CSSProperties {
  const diff = losses - wins;
  if (diff <= 0) return {};
  const ratio = Math.min(diff / 3, 1);
  const red = "oklch(0.68 0.21 25)";
  return {
    color: `color-mix(in oklab, ${red} ${Math.round(55 + ratio * 45)}%, var(--color-foreground))`,
    textShadow: `0 0 ${8 + ratio * 12}px oklch(0.68 0.21 25 / ${0.3 + ratio * 0.4})`,
  };
}


/** Räknar vinster/förluster per bevakning baserat på favoritsidan i betten. */
export function winStatsFromBets(bets: BetLike[]): WinStats {
  let wins = 0;
  let losses = 0;
  for (const bet of dedupeBetsByMatch(bets)) {
    if (bet.outcome === "win") wins += 1;
    else if (bet.outcome === "loss") losses += 1;
  }
  const settled = wins + losses;
  return { wins, losses, rate: settled ? wins / settled : 0 };
}

/** Grupperar vinster per bevaknings-id (en poäng per spelad match). */
export function winsByWatchId(bets: BetLike[]): Map<string, WinStats> {
  const map = new Map<string, WinStats>();
  const perWatch = new Map<string, BetLike[]>();
  for (const bet of bets) {
    const list = perWatch.get(bet.watchlist_id) ?? [];
    list.push(bet);
    perWatch.set(bet.watchlist_id, list);
  }
  const unique = [...perWatch.values()].flatMap((list) => dedupeBetsByMatch(list));
  for (const bet of unique) {
    const current = map.get(bet.watchlist_id) ?? { wins: 0, losses: 0, rate: 0 };
    if (bet.outcome === "win") current.wins += 1;
    else if (bet.outcome === "loss") current.losses += 1;
    const settled = current.wins + current.losses;
    current.rate = settled ? current.wins / settled : 0;
    map.set(bet.watchlist_id, current);
  }
  return map;
}

/**
 * Exakt samma räkning som rankningssidan gör, men returnerad per namn:
 * favoritlaget får vinsten/förlusten, en poäng per match, och
 * liga-bett (bett 3) landar under nyckeln `liga:<liganamn>`.
 *
 * Korten använder den här kartan så att ett korts vinster/förluster alltid
 * är identiska med rankningens siffror för samma lag – även när bettet ligger
 * på en annan bevakning.
 */
export function rankingStatsByName(
  bets: (BetLike & { league?: string | null; pick_side_3?: "home" | "away" | null; favorite_side_3?: "home" | "away" | null })[],
): Map<string, WinStats> {
  const map = new Map<string, WinStats>();
  const counted = new Set<string>();
  const ordered = [...bets].sort((a, b) => {
    const rank = (o: BetLike["outcome"]) => (o === "win" || o === "loss" ? 0 : 1);
    return rank(a.outcome) - rank(b.outcome);
  });
  const bump = (key: string, outcome: "win" | "loss") => {
    const current = map.get(key) ?? { wins: 0, losses: 0, rate: 0 };
    if (outcome === "win") current.wins += 1;
    else current.losses += 1;
    const settled = current.wins + current.losses;
    current.rate = settled ? current.wins / settled : 0;
    map.set(key, current);
  };

  for (const bet of ordered) {
    const matchKey = matchIdentity(bet);
    // Endast laget som uttryckligen markerats som favorit rankas.
    const favoriteSide = bet.favorite_side ?? null;
    if (favoriteSide) {
      const team = (favoriteSide === "home" ? bet.home : bet.away)?.trim();
      if (team) {
        const key = riskKey(team);
        if (!counted.has(`${key}@${matchKey}`)) {
          counted.add(`${key}@${matchKey}`);
          const outcome = favoriteOutcome(bet);
          if (outcome) bump(key, outcome);
          else if (!map.has(key)) map.set(key, { wins: 0, losses: 0, rate: 0 });
        }
      }
    }


    const leagueSide = bet.pick_side_3 ?? bet.favorite_side_3 ?? null;
    const leagueName = (bet.league ?? "").trim();
    if (leagueSide && leagueName) {
      const key = `liga:${riskKey(leagueName)}`;
      if (!counted.has(`${key}@${matchKey}`)) {
        counted.add(`${key}@${matchKey}`);
        const settled = bet.outcome === "win" || bet.outcome === "loss";
        if (settled) {
          const won = bet.pick_side
            ? bet.pick_side === leagueSide
              ? bet.outcome === "win"
              : bet.outcome === "loss"
            : bet.outcome === "win";
          bump(key, won ? "win" : "loss");
        } else if (!map.has(key)) map.set(key, { wins: 0, losses: 0, rate: 0 });
      }
    }
  }
  return map;
}


/** Hittar högsta antalet vinster i en karta med statistik. */
export function maxWins(stats: Map<string, WinStats>): number {
  let max = 0;
  for (const s of stats.values()) {
    if (s.wins > max) max = s.wins;
  }
  return max;
}

/** Minsta antal vinster för att över huvud taget kunna lysa. */
const MIN_WINS = 3;
/** Marginalen vinster måste ha över förluster (3 förluster ⇒ 6 vinster). */
const WIN_MARGIN = 3;
/** Hur många toppbevakningar som får lysa. */
const TOP_COUNT = 5;

/**
 * Väljer ut vilka bevakningar som får lysa gult:
 * bara lag/spelare (aldrig ligor), minst 3 vinster, minst 3 fler vinster än
 * förluster, och bara de högst rankade.
 */
export function glowingWatchIds(
  stats: Map<string, WinStats>,
  isEligible: (id: string) => boolean,
): Set<string> {
  const candidates = [...stats.entries()]
    .filter(
      ([id, s]) =>
        isEligible(id) && s.wins >= MIN_WINS && s.wins - s.losses >= WIN_MARGIN,
    )
    .sort((a, b) => b[1].wins - a[1].wins || b[1].rate - a[1].rate)
    .slice(0, TOP_COUNT);
  return new Set(candidates.map(([id]) => id));
}


/**
 * Returnerar en stil där titeln går från normal förgrundsfärg upp till
 * lysande gult beroende på hur många vinster bevakningen har i förhållande
 * till den med flest vinster.
 */
export function winTitleStyle(
  wins: number,
  maxWins: number,
): CSSProperties {
  if (maxWins <= 0 || wins <= 0) return {};
  const ratio = Math.min(wins / maxWins, 1);
  // Gult som blandas in mer ju högre ratio.
  const yellow = "oklch(0.86 0.18 95)";
  return {
    color: `color-mix(in oklab, ${yellow} ${Math.round(ratio * 100)}%, var(--color-foreground))`,
    textShadow:
      ratio > 0.55
        ? `0 0 ${8 + ratio * 16}px oklch(0.86 0.18 95 / ${0.25 + ratio * 0.45})`
        : undefined,
  };
}

/**
 * Kortens vinster/förluster: slår ihop **alla** bett som hör till bevakningen
 * (samma watchlist-rad) med de bett som rankningen räknar på lagets/ligans
 * namn – oavsett var bettet lades (t.ex. "Allt i en lista"). Varje spelad
 * match räknas en enda gång per kort.
 */
export function cardStatsByWatch(
  bets: (BetLike & { league?: string | null; pick_side_3?: "home" | "away" | null; favorite_side_3?: "home" | "away" | null })[],
  watches: { id: string; name?: string | null; entity_type?: string | null }[],
): Map<string, WinStats> {
  // Korten ska visa exakt samma siffror som rankningen. Därför räknas först
  // den gemensamma namnrankningen och kopplas sedan till respektive kort.
  // watchlist_id får inte styra poängen: endast laget som valts som favorit
  // ska få matchens sparade vinst eller förlust.
  const ranked = rankingStatsByName(bets);
  // Kortets namn kan vara skrivet lite annorlunda än i bettet (extra initial,
  // accenter, punkt eller klubbsuffix). Bygg därför även en tolerant nyckel så
  // att t.ex. "Fares Ziam" på kortet hittar rankningens rad.
  const loose = new Map<string, WinStats>();
  for (const [key, stats] of ranked) {
    if (key.startsWith("liga:")) continue;
    const soft = normalizeName(key);
    if (soft && !loose.has(soft)) loose.set(soft, stats);
  }
  const out = new Map<string, WinStats>();
  for (const watch of watches) {
    const name = (watch.name ?? "").trim();
    if (!name) continue;
    const isLeague = watch.entity_type === "league";
    const key = isLeague ? `liga:${riskKey(name)}` : riskKey(name);
    let stats = ranked.get(key);
    if (!stats && !isLeague) {
      stats = loose.get(normalizeName(name));
      if (!stats) {
        let best: WinStats | undefined;
        let bestScore = 0;
        for (const [rk, rs] of ranked) {
          if (rk.startsWith("liga:")) continue;
          const score = nameScore(name, rk);
          if (score > bestScore) {
            bestScore = score;
            best = rs;
          }
        }
        if (bestScore >= 0.9) stats = best;
      }
    }
    if (stats) out.set(watch.id, { ...stats });
  }
  return out;

}
