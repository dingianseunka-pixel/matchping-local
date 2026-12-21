self.addEventListener("push", (event) => {
  let message;
  try { message = event.data?.json(); } catch { message = null; }
  event.waitUntil(self.registration.showNotification(message?.title || "MatchPing", {
    body: message?.body || "Du har en matchpåminnelse.",
    tag: message?.tag || "matchping-reminder",
    icon: "/push-icon-192.png",
    data: { url: message?.url || "/dashboard" },
  }));
});
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = new URL(event.notification.data?.url || "/dashboard", self.location.origin);
  if (target.origin !== self.location.origin) return;
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const client of windows) {
      if (new URL(client.url).origin === target.origin) {
        await client.navigate(target.href);
        return client.focus();
      }
    }
    return self.clients.openWindow(target.href);
  })());
});