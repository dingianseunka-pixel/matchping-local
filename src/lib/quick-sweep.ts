// Samlad snabbhämtning vid sidstart. Långsamma hämtningar (spelsidor, svep)
// väntar på den (max 45 s) så att de inte tränger undan den i webbläsarens kö.
let resolveFn: (() => void) | null = null;
const promise = new Promise<void>((r) => (resolveFn = r));
export function markQuickSweepDone() {
  resolveFn?.();
}
export function waitForQuickSweep() {
  return Promise.race([promise, new Promise<void>((r) => setTimeout(r, 45_000))]);
}
