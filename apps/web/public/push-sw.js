// 웹 푸시 수신 (vite-plugin-pwa 가 만든 sw.js 가 importScripts 로 불러온다).
// iOS 는 푸시마다 알림을 꼭 보여 줘야 한다(안 보이면 구독이 끊길 수 있음).
self.addEventListener("push", (event) => {
  let d = {};
  try {
    d = event.data ? event.data.json() : {};
  } catch {
    d = { body: event.data ? event.data.text() : "" };
  }
  event.waitUntil(
    self.registration.showNotification(d.title || "OTTO", {
      body: d.body || "",
      tag: d.tag || undefined,
      icon: "/icons/icon-192.png?v=20261109",
      data: { url: d.url || "/" },
    }),
  );
});

// 알림을 누르면 열려 있는 OTTO 창으로 가서 해당 화면을 연다. 창이 없으면 새로 연다.
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = new URL((event.notification.data && event.notification.data.url) || "/", self.location.origin).href;
  event.waitUntil(
    (async () => {
      const wins = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      for (const w of wins) {
        if (new URL(w.url).origin !== self.location.origin) continue;
        await w.focus();
        if ("navigate" in w) await w.navigate(url).catch(() => {});
        return;
      }
      await self.clients.openWindow(url);
    })(),
  );
});
