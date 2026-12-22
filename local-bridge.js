(function() {
  const DB_KEY = "matchping_iphone_local_db_v1";
  function getDb() { try { return JSON.parse(localStorage.getItem(DB_KEY) || "{}"); } catch { return {}; } }
  const origPush = history.pushState.bind(history);
  history.pushState = function(s, t, u) {
    if (typeof u === "string" && u.startsWith("/") && !u.startsWith("/matchping-local")) u = "/matchping-local" + u;
    return origPush(s, t, u);
  };
  const origFetch = window.fetch.bind(window);
  window.fetch = async function(input, init) {
    const url = typeof input === "string" ? input : (input && input.url) || "";
    if (url.includes("/_serverFn/")) {
      const watches = getDb().watchlist || [];
      return new Response(JSON.stringify({ result: { t: 9, i: 0, a: [] }, context: {} }), {
        status: 200, headers: { "Content-Type": "application/json" }
      });
    }
    return origFetch(input, init);
  };
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("/matchping-local/sw.js").catch(() => {});
})();
