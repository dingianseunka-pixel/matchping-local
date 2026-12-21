import { useEffect } from "react";

/**
 * Tar automatiskt bort blå kortmarkering på matcher som är avslutade och som
 * saknar aktivt bett. Markeringar i andra färger och kort med bett rörs aldrig.
 */

/** Hur lång tid efter avspark en match räknas som avslutad. */
const FINISHED_AFTER_MS = 3 * 60 * 60 * 1000;

/** Finns ett sparat bett-val på någon av matchens bett-knappar? */
function hasLocalBet(externalId: string, eventAt: string | null | undefined) {
  const base = `mp:rosterBet:${externalId}:${eventAt ?? ""}`;
  for (const slot of [1, 2, 3]) {
    try {
      const raw = window.localStorage.getItem(`${base}:${slot}`);
      if (!raw) continue;
      if (raw === "picked" || raw === "correct") return true;
      const parsed = JSON.parse(raw) as { winner?: string | null; favorite?: string | null };
      if (parsed?.winner || parsed?.favorite) return true;
    } catch {
      /* ignore */
    }
  }
  return false;
}

export type BlueMarkRow = { external_id: string; next_event_at: string | null };

export function useAutoClearFinishedBlueMarks<T extends string>(
  rows: BlueMarkRow[],
  colorMarks: Record<string, T>,
  setColorMarks: (updater: (prev: Record<string, T>) => Record<string, T>) => void,
  colorKey: string,
) {
  useEffect(() => {
    if (typeof window === "undefined") return;

    const sweep = () => {
      const stale = rows.filter((row) => {
        if (colorMarks[row.external_id] !== ("blue" as T)) return false;
        const ts = row.next_event_at ? Date.parse(row.next_event_at) : NaN;
        if (!Number.isFinite(ts) || Date.now() - ts < FINISHED_AFTER_MS) return false;
        return !hasLocalBet(row.external_id, row.next_event_at);
      });
      if (stale.length === 0) return;
      setColorMarks((prev) => {
        const next = { ...prev };
        let changed = false;
        for (const row of stale) {
          if (next[row.external_id] === ("blue" as T)) {
            delete next[row.external_id];
            changed = true;
          }
        }
        if (!changed) return prev;
        try {
          window.localStorage.setItem(colorKey, JSON.stringify(next));
        } catch {
          /* ignore */
        }
        return next;
      });
    };

    sweep();
    const timer = window.setInterval(sweep, 60_000);
    return () => window.clearInterval(timer);
  }, [rows, colorMarks, setColorMarks, colorKey]);
}
