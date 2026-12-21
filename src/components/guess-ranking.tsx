import { useEffect, useMemo, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Card } from "@/components/ui/card";
import { getMatchResults } from "@/lib/match-results.functions";
import { GUESS_EVENT, guessStatsByTeam, listGuesses, resolveGuessOutcome, saveGuess, type GuessBet } from "@/lib/guess-bets";

const SETTLE_AFTER_MS = 2 * 60 * 60 * 1000;

/** Egen tabell i rankningen för "Gissa bet"-gissningar per lag. */
export function GuessRanking({ search }: { search: string }) {
  const [guesses, setGuesses] = useState<GuessBet[]>([]);
  const resultsFn = useServerFn(getMatchResults);

  useEffect(() => {
    const load = () => setGuesses(listGuesses());
    load();
    window.addEventListener(GUESS_EVENT, load);
    return () => window.removeEventListener(GUESS_EVENT, load);
  }, []);

  // Avgör spelade matcher.
  useEffect(() => {
    const due = guesses.filter(
      (g) => !g.outcome && g.timestamp && Date.parse(g.timestamp) + SETTLE_AFTER_MS < Date.now(),
    );
    if (!due.length) return;
    let alive = true;
    void (async () => {
      for (let i = 0; i < due.length && alive; i += 20) {
        const chunk = due.slice(i, i + 20).filter((g): g is GuessBet & { timestamp: string } => typeof g.timestamp === "string");
        try {
          const res = await resultsFn({
            data: {
              matches: chunk.map((g) => ({
                externalId: g.externalId || g.key,
                home: g.home,
                away: g.away,
                timestamp: g.timestamp,
                league: g.league ?? null,
                sport: g.sport ?? null,
              })),
            },
          });
          for (const g of chunk) {
            const r = (res ?? []).find((e) => e.external_id === (g.externalId || g.key));
            if (!r || r.home_score == null || r.away_score == null) continue;
            const outcome = resolveGuessOutcome(g.pick, g.direction ?? "win", r.home_score, r.away_score);
            saveGuess({ ...g, outcome }, g.key);
          }
        } catch {
          /* försök igen senare */
        }
      }
    })();
    return () => {
      alive = false;
    };
  }, [guesses, resultsFn]);

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return guessStatsByTeam(guesses)
      .filter((r) => !q || r.name.toLowerCase().includes(q))
      .sort((a, b) => b.guesses - a.guesses || b.wins - a.wins);
  }, [guesses, search]);

  return (
    <section className="space-y-2">
      <h2 className="font-display text-lg font-bold">Gissningar</h2>
      {rows.length === 0 ? (
        <Card className="p-4 text-center text-sm text-muted-foreground">Inga gissningar än.</Card>
      ) : (
        <ol className="space-y-2">
          {rows.map((r, i) => (
            <li key={r.id}>
              <Card className="flex flex-wrap items-center gap-3 p-3">
                <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-surface text-sm font-bold text-muted-foreground">
                  {i + 1}
                </span>
                <p className="min-w-0 flex-1 break-words text-sm font-semibold">{r.name}</p>
                <div className="flex shrink-0 items-center gap-1.5 text-xs font-medium">
                  <span className="rounded-md bg-primary/15 px-2 py-1 text-primary">{r.guesses} G</span>
                  <span className="rounded-md bg-primary/15 px-2 py-1 text-primary">{r.wins} R</span>
                  <span className="rounded-md bg-destructive/15 px-2 py-1 text-destructive">{r.losses} F</span>
                  {r.pending > 0 && (
                    <span className="rounded-md bg-surface px-2 py-1 text-muted-foreground">{r.pending} P</span>
                  )}
                </div>
              </Card>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
