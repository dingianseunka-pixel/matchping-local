(function() {
  const DB_KEY = "matchping_iphone_local_db_v1";
  function getDb() { try { return JSON.parse(localStorage.getItem(DB_KEY) || "{}"); } catch { return {}; } }
  function setDb(db) { try { localStorage.setItem(DB_KEY, JSON.stringify(db)); } catch {} }

  const origPush = history.pushState.bind(history);
  history.pushState = function(s, t, u) {
    if (typeof u === "string" && u.startsWith("/") && !u.startsWith("/matchping-local")) u = "/matchping-local" + u;
    return origPush(s, t, u);
  };

  async function fetchLiveMatches(query) {
    const leagues = [
      "soccer/eng.1", "soccer/esp.1", "soccer/ita.1", "soccer/ger.1",
      "soccer/swe.1", "soccer/uefa.champions", "hockey/nhl", "basketball/nba"
    ];
    const results = [];
    await Promise.all(leagues.map(async (lg) => {
      try {
        const r = await origFetch(`https://site.api.espn.com/apis/site/v2/sports/${lg}/scoreboard`);
        const data = await r.json();
        for (const ev of (data.events || [])) {
          const name = ev.name || "";
          if (!query || name.toLowerCase().includes(query.toLowerCase())) {
            results.push({
              id: ev.id,
              title: name,
              start_time: ev.date,
              league: lg,
              status: ev.status?.type?.description || "Kommande"
            });
          }
        }
      } catch {}
    }));
    return results;
  }

  const origFetch = window.fetch.bind(window);
  window.fetch = async function(input, init) {
    const url = typeof input === "string" ? input : (input && input.url) || "";
    if (url.includes("/_serverFn/")) {
      const db = getDb();
      const watches = db.watchlist || [];
      let query = "";
      try {
        const u = new URL(url, location.origin);
        const p = u.searchParams.get("payload") || (init && init.body) || "";
        const m = String(p).match(/"query"\s*,\s*"([^"]+)"/);
        if (m) query = m[1];
      } catch {}

      if (query || url.includes("search") || url.includes("events") || url.includes("schedule")) {
        const events = await fetchLiveMatches(query);
        return new Response(JSON.stringify({
          result: { t: 9, i: 0, a: events.map((e, i) => ({ t: 10, i: i + 1, p: { k: Object.keys(e), v: Object.values(e) } })) },
          context: {}
        }), { status: 200, headers: { "Content-Type": "application/json" } });
      }

      return new Response(JSON.stringify({
        result: { t: 9, i: 0, a: watches.map((w, i) => ({ t: 10, i: i + 1, p: { k: Object.keys(w), v: Object.values(w) } })) },
        context: {}
      }), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    return origFetch(input, init);
  };

  if ("serviceWorker" in navigator) navigator.serviceWorker.register("/matchping-local/sw.js").catch(() => {});
})();
