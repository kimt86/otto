// 웹 푸시 수신 (vite-plugin-pwa 가 만든 sw.js 가 importScripts 로 불러온다).
// iOS 는 푸시마다 알림을 꼭 보여 줘야 한다(안 보이면 구독이 끊길 수 있음).
// 동작 단추(U44 — O-14 받는 쪽): core 푸시 payload 의 actions [{action, title, post?}](「오토야」 명령 결과의 「되돌리기」 — post /api/commands/<id>/undo)를
// 알림 단추로 달고, 그 단추를 누르면(notificationclick event.action) post 주소를 POST 로 부른다. 결과 알림(「되돌렸어요 — …」)은 core 가 따로 보낸다.
// 부르지 못하면(로그인 만료·서버 안 닿음) 알림의 주소(들은 것 — 명령 결과 줄의 되돌리기)를 연다. 동작 단추를 못 그리는 브라우저(iOS 등)는 본문을 눌러 같은 화면으로.
// 시험: apps/web/src/push-sw.test.ts 가 이 파일을 가짜 self·fetch 로 돌린다.

/** payload actions → 알림 단추(최대 2개 — 브라우저 대부분의 상한) */
function actionsOf(d) {
  return Array.isArray(d.actions) ? d.actions.filter((a) => a && typeof a.action === "string" && typeof a.title === "string").slice(0, 2) : [];
}

self.addEventListener("push", (event) => {
  let d = {};
  try {
    d = event.data ? event.data.json() : {};
  } catch {
    d = { body: event.data ? event.data.text() : "" };
  }
  const actions = actionsOf(d);
  const opts = {
    body: d.body || "",
    tag: d.tag || undefined,
    icon: "/icons/icon-192.png?v=20261211",
    // 안드로이드 상태 표시줄 배지 — 흰 실루엣·투명 바탕이어야 한다(O-35). iOS 는 쓰지 않는다
    badge: "/icons/badge-96.png?v=20261211",
    data: { url: d.url || "/", actions },
  };
  if (actions.length) opts.actions = actions.map((a) => ({ action: a.action, title: a.title }));
  event.waitUntil(self.registration.showNotification(d.title || "OTTO", opts));
});

/** 열려 있는 OTTO 창으로 가서 url 을 열고, 창이 없으면 새로 연다 */
async function openUrl(url) {
  const wins = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
  for (const w of wins) {
    if (new URL(w.url).origin !== self.location.origin) continue;
    await w.focus();
    if ("navigate" in w) await w.navigate(url).catch(() => {});
    return;
  }
  await self.clients.openWindow(url);
}

/** 동작 단추의 post 주소(같은 출처의 /api/ 아래만)를 부른다. 성공하면 true */
async function postAction(post) {
  const target = new URL(post, self.location.origin);
  if (target.origin !== self.location.origin || !target.pathname.startsWith("/api/")) return false;
  try {
    const res = await fetch(target.href, { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: "{}", redirect: "manual" });
    return res.ok;
  } catch {
    return false;
  }
}

// 알림을 누르면 열려 있는 OTTO 창으로 가서 해당 화면을 연다. 동작 단추(되돌리기 등)를 눌렀으면 그 API 를 부르고, 실패할 때만 화면을 연다.
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const data = event.notification.data || {};
  const url = new URL(data.url || "/", self.location.origin).href;
  const act = event.action ? (Array.isArray(data.actions) ? data.actions : []).find((a) => a && a.action === event.action) : null;
  event.waitUntil(
    (async () => {
      if (act && typeof act.post === "string") {
        if (await postAction(act.post)) return;
      }
      await openUrl(url);
    })(),
  );
});
