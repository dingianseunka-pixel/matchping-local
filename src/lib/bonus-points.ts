import { useCallback, useEffect, useState } from "react";

/**
 * Manuella pluspoäng per bevakningskort. Sparas lokalt i webbläsaren och
 * räknas ovanpå vinster/förluster utan att någon match behöver finnas.
 */

const KEY = "watch-bonus-points-v1";

export type BonusPoints = { win: number; loss: number };

type Store = Record<string, BonusPoints>;

const EMPTY: BonusPoints = { win: 0, loss: 0 };

function readStore(): Store {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(KEY);
    const parsed = raw ? (JSON.parse(raw) as Store) : {};
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function writeStore(store: Store) {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(store));
  } catch {
    /* ignorera full lagring */
  }
  window.dispatchEvent(new Event("watch-bonus-points"));
}

export function useBonusPoints(watchId: string) {
  const [points, setPoints] = useState<BonusPoints>(EMPTY);

  useEffect(() => {
    const sync = () => setPoints(readStore()[watchId] ?? EMPTY);
    sync();
    window.addEventListener("watch-bonus-points", sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener("watch-bonus-points", sync);
      window.removeEventListener("storage", sync);
    };
  }, [watchId]);

  const update = useCallback(
    (kind: "win" | "loss", delta: number) => {
      const store = readStore();
      const current = store[watchId] ?? EMPTY;
      const next = {
        ...current,
        [kind]: Math.max(0, (current[kind] ?? 0) + delta),
      } as BonusPoints;
      if (next.win === 0 && next.loss === 0) delete store[watchId];
      else store[watchId] = next;
      writeStore(store);
      setPoints(next);
    },
    [watchId],
  );

  const clear = useCallback(
    (kind: "win" | "loss") => {
      const store = readStore();
      const current = store[watchId] ?? EMPTY;
      const next = { ...current, [kind]: 0 } as BonusPoints;
      if (next.win === 0 && next.loss === 0) delete store[watchId];
      else store[watchId] = next;
      writeStore(store);
      setPoints(next);
    },
    [watchId],
  );

  return { points, update, clear };
}
