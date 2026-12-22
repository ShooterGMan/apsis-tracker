self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

self.addEventListener("push", (event) => {
  const { title, body, url, actions, tag } = event.data.json();
  event.waitUntil(self.registration.showNotification(title, {
    body, icon: "/icon-192.png", badge: "/badge-96.png", tag: tag || "nudge", data: { url, actions },
    actions: actions ? [{ action: "snooze", title: "Snooze 7 days" }, { action: "pause", title: "Pause" }] : [],
  }));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const { url, actions } = event.notification.data;
  const open = () => self.clients.openWindow(url);
  const token = event.action && actions?.[event.action];
  event.waitUntil(token
    ? fetch("/api/act", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ token }) })
        .then((r) => (r.ok ? undefined : open()), open)
    : open());
});
