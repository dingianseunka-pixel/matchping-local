/**
 * Bakgrundssynk av ligakatalogen.
 *
 * Synken startas från ligapanelen men körs i en modul-global store så att den
 * fortsätter även om man byter sida (komponenten avmonteras). När man kommer
 * tillbaka visas rätt status igen, och resultatet levereras oavsett var man är.
 */
import { useSyncExternalStore } from "react";

export type RosterSyncResult = {
  total: number;
  added: number;
  leagues: number;
  hajperEvents: number;
  hajperLeagues: number;
  errors: string[];
  syncedAt: string;
};

type State = { pending: boolean; result: RosterSyncResult | null };

const EMPTY: State = { pending: false, result: null };

const states = new Map<string, State>();
const listeners = new Map<string, Set<() => void>>();

function emit(sport: string) {
  listeners.get(sport)?.forEach((fn) => fn());
}

function setState(sport: string, next: State) {
  states.set(sport, next);
  emit(sport);
}

export function getSyncState(sport: string): State {
  return states.get(sport) ?? EMPTY;
}

export function primeSyncResult(sport: string, result: RosterSyncResult) {
  const current = getSyncState(sport);
  if (current.pending || current.result) return;
  setState(sport, { pending: false, result });
}

function subscribe(sport: string, cb: () => void) {
  let set = listeners.get(sport);
  if (!set) {
    set = new Set();
    listeners.set(sport, set);
  }
  set.add(cb);
  return () => {
    set?.delete(cb);
  };
}

export function useRosterSyncState(sport: string): State {
  return useSyncExternalStore(
    (cb) => subscribe(sport, cb),
    () => getSyncState(sport),
    () => EMPTY,
  );
}

/**
 * Startar synken om den inte redan pågår. Promisen lever i modulen, så den
 * körs klart även om användaren navigerar bort direkt efter klicket.
 */
export function startRosterSync(
  sport: string,
  run: () => Promise<RosterSyncResult>,
  handlers: {
    onSuccess?: (result: RosterSyncResult) => void;
    onError?: (message: string) => void;
  } = {},
) {
  if (getSyncState(sport).pending) return;
  setState(sport, { pending: true, result: getSyncState(sport).result });
  void run().then(
    (result) => {
      setState(sport, { pending: false, result });
      handlers.onSuccess?.(result);
    },
    (error: unknown) => {
      const message = error instanceof Error ? error.message : "Kunde inte synka ligorna";
      const result: RosterSyncResult = {
        total: getSyncState(sport).result?.total ?? 0,
        added: 0,
        leagues: getSyncState(sport).result?.leagues ?? 0,
        hajperEvents: 0,
        hajperLeagues: 0,
        errors: [message],
        syncedAt: new Date().toISOString(),
      };
      setState(sport, { pending: false, result });
      handlers.onError?.(message);
    },
  );
}

/** Enkel pending-flagga för godtyckliga bakgrundsjobb (t.ex. "synka alla"). */
const tasks = new Map<string, boolean>();
const taskListeners = new Map<string, Set<() => void>>();

function emitTask(key: string) {
  taskListeners.get(key)?.forEach((fn) => fn());
}

export function useBackgroundTaskPending(key: string): boolean {
  return useSyncExternalStore(
    (cb) => {
      let set = taskListeners.get(key);
      if (!set) {
        set = new Set();
        taskListeners.set(key, set);
      }
      set.add(cb);
      return () => set?.delete(cb);
    },
    () => tasks.get(key) ?? false,
    () => false,
  );
}

/** Kör jobbet i modulen så att det överlever sidbyten. */
export function startBackgroundTask<T>(
  key: string,
  run: () => Promise<T>,
  handlers: { onSuccess?: (value: T) => void; onError?: (message: string) => void } = {},
) {
  if (tasks.get(key)) return;
  tasks.set(key, true);
  emitTask(key);
  void run().then(
    (value) => {
      tasks.set(key, false);
      emitTask(key);
      handlers.onSuccess?.(value);
    },
    (error: unknown) => {
      tasks.set(key, false);
      emitTask(key);
      handlers.onError?.(error instanceof Error ? error.message : "Något gick fel");
    },
  );
}
