import { useCallback, useEffect, useState } from "react";

/**
 * "Hoppa över" ett kort tills den kommande matchens starttid har passerat.
 * Sparas lokalt i webbläsaren per bevakning.
 */

const KEY = "watch-skip-until-v1";
const EVENT = "watch-skip-until";

type Store = Record<string, number>;

export function readSkipStore(): Store {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(KEY);
    const parsed = raw ? (JSON.parse(raw) as Store) : {};
    if (!parsed || typeof parsed !== "object") return {};
    const now = Date.now();
    const out: Store = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (typeof v === "number" && v > now) out[k] = v;
    }
    return out;
  } catch {
    return {};
  }
}

function write(store: Store) {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(store));
  } catch {
    /* ignorera */
  }
  window.dispatchEvent(new Event(EVENT));
}

export function setSkipUntil(watchId: string, until: number | null) {
  const store = readSkipStore();
  if (!until || until <= Date.now()) delete store[watchId];
  else store[watchId] = until;
  write(store);
}

/** Visar alla dolda kort igen – rensar alla "hoppa över"-poster på en gång. */
export function clearAllSkips() {
  write({});
}

function useStore() {
  const [store, setStore] = useState<Store>({});
  useEffect(() => {
    const sync = () => setStore(readSkipStore());
    sync();
    window.addEventListener(EVENT, sync);
    window.addEventListener("storage", sync);
    const timer = window.setInterval(sync, 30_000);
    return () => {
      window.removeEventListener(EVENT, sync);
      window.removeEventListener("storage", sync);
      window.clearInterval(timer);
    };
  }, []);
  return store;
}

/** Map över alla kort som är dolda just nu (watchId -> tidsstämpel). */
export function useSkipMap() {
  return useStore();
}

/** Skip-status för ett enskilt kort. */
export function useSkipUntil(watchId: string) {
  const store = useStore();
  const until = store[watchId] ?? null;
  const skip = useCallback(
    (ts: number | null) => setSkipUntil(watchId, ts),
    [watchId],
  );
  const clear = useCallback(() => setSkipUntil(watchId, null), [watchId]);
  return { until, skip, clear };
}
