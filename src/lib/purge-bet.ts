/**
 * Total radering av ett bett.
 *
 * Databasraden tas bort på servern (se `purgeBet` i bets.functions.ts). Här
 * städas allt som kan ligga kvar på enheten: bett-spegeln mellan sidorna,
 * sportsidornas lokala val, blå matchmarkeringar, larm och rankningscachen.
 * Efteråt finns inget spår kvar och inget går att söka fram.
 */
import { clearSharedBetAll, matchBetKeys, matchBetSlotKeys } from "@/lib/bet-sync";
import { clearRankingCache } from "@/lib/secure-ranking-cache";

type PurgeTarget = {
  event_external_id?: string | null;
  event_time?: string | null;
  home?: string | null;
  away?: string | null;
};

/** Nycklar som hör till exakt den här matchen, oavsett vy eller källa. */
function relatedKeyPrefixes(bet: PurgeTarget): string[] {
  const id = bet.event_external_id ?? "";
  const out: string[] = [];
  if (id) {
    out.push(
      `mp:rosterBet:${id}`,
      `mp:matchColor:${id}`,
      `mp:alarmFired:${id}`,
      `mp:cardColor:${id}`,
    );
  }
  return out;
}

export function purgeBetLocal(bet: PurgeTarget): void {
  if (typeof window === "undefined") return;
  try {
    // 1. Delade bett-nycklar (alla slots + alla datumvarianter).
    for (const slot of [1, 2, 3] as const) {
      clearSharedBetAll(matchBetSlotKeys(bet.home, bet.away, bet.event_time, slot));
    }
    clearSharedBetAll(matchBetKeys(bet.home, bet.away, bet.event_time));

    // 2. Allt annat lokalt som pekar på matchens id.
    const prefixes = relatedKeyPrefixes(bet);
    if (prefixes.length > 0) {
      const doomed: string[] = [];
      for (let i = 0; i < window.localStorage.length; i++) {
        const key = window.localStorage.key(i);
        if (!key) continue;
        if (prefixes.some((p) => key === p || key.startsWith(`${p}:`))) doomed.push(key);
      }
      for (const key of doomed) window.localStorage.removeItem(key);
    }

    // 3. Rankningscachen räknas om från grunden.
    clearRankingCache();
  } catch {
    /* lagringsfel ska aldrig blockera raderingen */
  }
}
