(function() {
  const DB_KEY = "matchping_iphone_local_db_v1";
  function getDb() { try { return JSON.parse(localStorage.getItem(DB_KEY) || "{}"); } catch { return {}; } }
  const origFetch = window.fetch.bind(window);
  window.fetch = async function(input, init) {
    const url = typeof input === "string" ? input : (input && input.url) || "";
    if (url.includes("/_serverFn/")) {
      const watches = getDb().watchlist || [];
      const payload = { result: { t: 9, i: 0, a: watches.map((w, idx) => ({ t: 10, i: idx + 1, p: { k: Object.keys(w), v: Object.values(w) } })) }, context: {} };
      return new Response(JSON.stringify(payload), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    return origFetch(input, init);
  };
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("/matchping-local/sw.js").catch(() => {});
})();
