/**
 * Öppnar en ny flik direkt vid klick (så popup-blockeraren släpper igenom)
 * och navigerar den när URL:en har lösts ut asynkront.
 *
 * OBS: `noopener` får INTE användas här – då returnerar window.open null
 * och vi kan aldrig styra fliken vidare (resultat: tom sida).
 */
export type PendingTab = {
  navigate: (url: string) => void;
  close: () => void;
};

const LOADING_HTML = `<!doctype html><html lang="sv"><head><meta charset="utf-8"><title>Öppnar match…</title>
<style>html,body{height:100%;margin:0;display:flex;align-items:center;justify-content:center;background:#0b1120;color:#e2e8f0;font:16px/1.5 system-ui,-apple-system,Segoe UI,sans-serif}
.s{width:26px;height:26px;border:3px solid #334155;border-top-color:#38bdf8;border-radius:50%;animation:r .8s linear infinite;margin-right:12px}
@keyframes r{to{transform:rotate(360deg)}}</style></head>
<body><div class="s"></div><span>Öppnar matchen…</span></body></html>`;

export function openPendingTab(): PendingTab {
  let tab: Window | null = null;
  try {
    tab = window.open("", "_blank");
    if (tab) {
      try {
        tab.document.write(LOADING_HTML);
        tab.document.close();
      } catch {
        /* ignorera */
      }
    }
  } catch {
    tab = null;
  }

  return {
    navigate(url: string) {
      if (tab && !tab.closed) {
        try {
          tab.location.replace(url);
          tab.focus?.();
          return;
        } catch {
          /* faller igenom */
        }
      }
      const opened = window.open(url, "_blank", "noopener,noreferrer");
      if (!opened) window.location.href = url;
    },
    close() {
      try {
        if (tab && !tab.closed) tab.close();
      } catch {
        /* ignorera */
      }
    },
  };
}
