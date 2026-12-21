/**
 * Delad logik för att hoppa mellan katalogen (roster) och bevakningskorten
 * på samma sida — och för att komma tillbaka till exakt samma position.
 */

export function watchAnchorId(externalId: string) {
  return `watch-${externalId.replace(/[^a-zA-Z0-9_:-]/g, "_")}`;
}

export function rosterReturnKey(sport: string) {
  return `matchping-roster-return-${sport}`;
}

export function saveRosterScroll(sport: string) {
  try {
    sessionStorage.setItem(rosterReturnKey(sport), String(window.scrollY));
  } catch {
    // Sessionslagring kan vara blockerad – hoppet fungerar ändå.
  }
}

export function restoreRosterScroll(sport: string) {
  try {
    const raw = sessionStorage.getItem(rosterReturnKey(sport));
    if (!raw) return;
    const y = Number(raw);
    if (!Number.isFinite(y)) return;
    window.scrollTo({ top: y, behavior: "auto" });
  } catch {
    // Ignorera – vi faller tillbaka på webbläsarens egen återställning.
  }
}

/** Event som skickas när användaren klickar en rad i matchtabellen. */
export const WATCH_JUMP_EVENT = "matchping:jump-to-match";

export type WatchJumpDetail = {
  watchExternalId: string;
  eventExternalId: string | null;
};

export function requestWatchJump(detail: WatchJumpDetail) {
  window.dispatchEvent(new CustomEvent<WatchJumpDetail>(WATCH_JUMP_EVENT, { detail }));
}
