import { useCallback, useEffect, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { listAllMyBets, upsertBet } from "@/lib/bets.functions";
import { getMatchResults } from "@/lib/match-results.functions";
import { decryptBetRows, encryptSecret } from "@/lib/bet-crypto";
import { settleOutcome, settleSide } from "@/lib/finished-bets";

/**
 * Global auto-avräkning.
 *
 * Korten avräknar bara de matcher som råkar visas just då. Den här passet
 * går i stället igenom *alla* öppna bett — även på kort som inte renderas,
 * matcher som fallit ur listorna eller ligger flera veckor bakåt — hämtar
 * slutresultat och skriver vinst/förlust/void till databasen.
 *
 * Blobben `enc` innehåller utfallet också, så den skrivs om med samma nyckel
 * som klienten redan har. Saknas nyckeln lämnas raden orörd i stället för att
 * riskera att insats/anteckning tappas.
 */

type BetRow = {
  id: string;
  watchlist_id: string;
  event_external_id: string;
  event_time: string | null;
  home: string | null;
  away: string | null;
  league: string | null;
  sport?: string | null;
  source_url?: string | null;
  outcome: "win" | "loss" | "void" | "pending";
  stake: number | null;
  payout: number | null;
  note: string | null;
  enc: string | null;
  pick_side: "home" | "away" | null;
  favorite_side: "home" | "away" | null;
  pick_side_2?: "home" | "away" | null;
  favorite_side_2?: "home" | "away" | null;
  pick_side_3?: "home" | "away" | null;
  favorite_side_3?: "home" | "away" | null;
};

// Resultatkällan avgör när matchen verkligen är slut. Börja därför kontrollera
// vid start i stället för efter en uppskattad matchlängd: tennis och MMA har
// ingen pålitlig sluttid och en UFC-fight kan ligga flera timmar in i galan.
const GRACE_MS = 0;
const MAX_AGE_MS = 180 * 24 * 60 * 60 * 1000;
// Nyss avslutade matcher jagas hårt: resultatet finns bara kvar hos källorna
// en kort stund, så vi låser fast utfallet direkt efter slutsignalen.
const FRESH_MS = 36 * 60 * 60 * 1000;
// Fortsätt genom hela färsk-zonen. Den gamla gränsen på 60 försök gjorde att
// sena UFC-fighter och långa tennismatcher gavs upp innan de var avgjorda.
const FRESH_TRIES = 36 * 60;
const BATCH = 20;
const MAX_PER_RUN = 80;
const FAST_INTERVAL_MS = 60 * 1000;
const SLOW_INTERVAL_MS = 5 * 60 * 1000;

function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

export function useAutoSettle() {
  const listBets = useServerFn(listAllMyBets);
  const resultsFn = useServerFn(getMatchResults);
  const upsert = useServerFn(upsertBet);
  const qc = useQueryClient();
  const running = useRef(false);
  const attempted = useRef(new Map<string, number>());
  const cursor = useRef(0);

  const endTimers = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const hasFresh = useRef(false);
  const runRef = useRef<null | (() => Promise<void>)>(null);

  const run = useCallback(async () => {
    if (running.current) return;
    running.current = true;
    try {
      const raw = (await listBets({} as never)) as unknown as BetRow[];
      const rows = (await decryptBetRows(raw as never[])) as unknown as BetRow[];
      const now = Date.now();

      // Varje bettad match bevakas individuellt: ett pass schemaläggs exakt när
      // matchen rimligen är slut (och en gång till strax efter), så utfallet
      // skrivs in direkt i vinster/förluster i stället för vid nästa intervall.
      const pending = rows.filter((row) => row.outcome === "pending" && row.event_time);
      for (const row of pending) {
        const start = Date.parse(row.event_time!);
        if (!Number.isFinite(start)) continue;
        for (const [suffix, at] of [
          ["end", start + GRACE_MS],
          ["late", start + GRACE_MS + 10 * 60 * 1000],
        ] as const) {
          const key = `${row.id}:${suffix}`;
          if (endTimers.current.has(key)) continue;
          const delay = at - now + 5000;
          if (delay <= 0 || delay > 12 * 60 * 60 * 1000) continue;
          endTimers.current.set(
            key,
            setTimeout(() => {
              endTimers.current.delete(key);
              void runRef.current?.();
            }, delay),
          );
        }
      }

      // Så länge det finns nyss avslutade eller pågående bett fortsätter
      // kontrollen varje minut i stället för att gå ner i långsamt läge.
      hasFresh.current = pending.some((row) => {
        const start = Date.parse(row.event_time!);
        return Number.isFinite(start) && start > now - FRESH_MS;
      });

      const openAll = rows
        .filter((row) => {
          if (row.outcome !== "pending") return false;
          if (!row.home || !row.away || !row.event_time) return false;
          const side = settleSide(row);
          if (!side) return false;
          const start = Date.parse(row.event_time);
          if (!Number.isFinite(start)) return false;
          if (start > now - GRACE_MS) return false;
          if (start < now - MAX_AGE_MS) return false;
          // Nyss avslutade matcher jagas varje minut. Äldre rader fortsätter
          // kontrolleras i långsamt läge utan en permanent stoppgräns.
          const tries = attempted.current.get(row.id) ?? 0;
          const fresh = start > now - FRESH_MS;
          return !fresh || tries < FRESH_TRIES;
        })
        .sort((a, b) => Date.parse(b.event_time ?? "") - Date.parse(a.event_time ?? ""));

      // Tidigare togs bara de 80 senaste raderna varje pass. Med många öppna
      // bett kom äldre matcher aldrig i tur och blev kvar som "ej avgjord".
      // Färska matcher går alltid först, resten roteras igenom pass för pass.
      const fresh = openAll.filter((row) => Date.parse(row.event_time ?? "") > now - FRESH_MS);
      const older = openAll.filter((row) => Date.parse(row.event_time ?? "") <= now - FRESH_MS);
      const slots = Math.max(0, MAX_PER_RUN - fresh.length);
      let rotated: BetRow[] = [];
      if (older.length > 0 && slots > 0) {
        const start = cursor.current % older.length;
        rotated = [...older.slice(start), ...older.slice(0, start)].slice(0, slots);
        cursor.current = (start + rotated.length) % older.length;
      }
      const open = [...fresh.slice(0, MAX_PER_RUN), ...rotated];


      if (open.length === 0) return;

      let changed = false;
      for (const group of chunk(open, BATCH)) {
        const lookups = group.map((row) => ({
          externalId: row.event_external_id,
          home: row.home ?? "",
          away: row.away ?? "",
          timestamp: new Date(row.event_time ?? "").toISOString(),
          league: row.league,
          sport: row.sport,
           sourceUrl: row.source_url,
        }));
        let resolved: Array<{
          external_id: string;
          home_score: number | null;
          away_score: number | null;
        }> = [];
        try {
          resolved = (await resultsFn({ data: { matches: lookups } })) as never;
        } catch {
          continue;
        }
        const byId = new Map(resolved.map((event) => [event.external_id, event]));

        for (const row of group) {
          attempted.current.set(row.id, (attempted.current.get(row.id) ?? 0) + 1);
          const event = byId.get(row.event_external_id);
          const home = event?.home_score;
          const away = event?.away_score;
          if (home == null || away == null) continue;

          const side = settleSide(row);
          if (!side) continue;
          // Ett val på vinnande lag är fel om matchen slutar oavgjort. `void`
          // används inte här: användaren har valt home/away, inte ett draw-no-bet-marknad.
          const outcome = settleOutcome(side, home, away);
          if (!outcome) continue;

          const secret = {
            outcome,
            stake: row.stake ?? null,
            payout: row.payout ?? null,
            note: row.note ?? null,
            pick_side: row.pick_side ?? null,
            favorite_side: row.favorite_side ?? null,
            pick_side_2: row.pick_side_2 ?? null,
            favorite_side_2: row.favorite_side_2 ?? null,
            pick_side_3: row.pick_side_3 ?? null,
            favorite_side_3: row.favorite_side_3 ?? null,
          };
          const enc = await encryptSecret(secret);
          // Raden har en krypterad blobb men nyckeln saknas på den här
          // enheten: rör den inte, annars tappas insats och anteckning.
          if (row.enc && !enc) continue;

          try {
            await upsert({
              data: {
                watchlist_id: row.watchlist_id,
                event_external_id: row.event_external_id,
                event_time: row.event_time,
                home: row.home,
                away: row.away,
                league: row.league,
                ...secret,
                enc,
              },
            } as never);
            changed = true;
            attempted.current.delete(row.id);
          } catch {
            /* försöker igen nästa pass */
          }
        }
      }

      if (changed) {
        qc.invalidateQueries({ queryKey: ["bets"] });
        qc.invalidateQueries({ queryKey: ["all-bets"] });
        qc.invalidateQueries({ queryKey: ["ranking"] });
      }
    } catch {
      /* nästa pass försöker igen */
    } finally {
      running.current = false;
    }
  }, [listBets, resultsFn, upsert, qc]);

  useEffect(() => {
    runRef.current = run;
    void run();
    let ticks = 0;
    const timer = setInterval(() => {
      ticks += 1;
      // Varje minut så länge det finns pågående/nyss avslutade bett (och den
      // första halvtimmen efter sidladdning), annars var femte minut.
      if (
        hasFresh.current ||
        ticks <= 30 ||
        ticks % Math.round(SLOW_INTERVAL_MS / FAST_INTERVAL_MS) === 0
      )
        void run();
    }, FAST_INTERVAL_MS);
    const onFocus = () => {
      if (document.visibilityState === "visible") void run();
    };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onFocus);
    const timers = endTimers.current;
    return () => {
      clearInterval(timer);
      timers.forEach((t) => clearTimeout(t));
      timers.clear();
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onFocus);
    };
  }, [run]);

  return run;
}
