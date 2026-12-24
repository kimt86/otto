// 공개 데모가 앱보다 먼저 읽는 글(gate.mjs 가 index.html 에 끼운다). 데모 서버는 쓰기를 받지 않으므로:
//   - 열린 탭은 방문자의 이 창(sessionStorage)에만 둔다. 서버에 두면 방문자끼리 서로의 화면을 바꾼다.
//   - 화면을 열 때 저절로 나가는 「봤음」 표시는 조용히 받은 척한다. 나머지 쓰기는 서버가 403 과 안내 글로 답한다.
(() => {
  const KEY = "otto.demo.tabs";
  const real = window.fetch.bind(window);
  const reply = (body) => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
  const QUIET = [/^\/api\/notifications\/seen$/, /^\/api\/shelf\/open$/, /^\/api\/aside\/chats\/[^/]+\/seen$/];

  const read = async () => {
    const kept = sessionStorage.getItem(KEY);
    if (kept) return JSON.parse(kept);
    return (await (await real("/api/tabs")).json()).tabs;
  };
  const save = (tabs) => {
    sessionStorage.setItem(KEY, JSON.stringify(tabs));
    return reply({ tabs });
  };

  async function tabs(method, path, body) {
    const list = await read();
    const id = decodeURIComponent(path.split("/")[3] ?? "");
    if (method === "GET") return reply({ tabs: list });
    if (method === "DELETE") return save(list.filter((x) => x.id !== id));
    if (id === "order") return save(body.ids.flatMap((k) => list.find((x) => x.id === k) ?? []));
    if (id) return save(list.map((x) => (x.id === id ? { ...x, hash: body.hash, title: body.title, name: x.hash === body.hash ? x.name : null } : x)));
    const row = { id: body.id, hash: body.hash, title: body.title ?? "", by: "me", at: new Date().toISOString(), name: null };
    const i = list.findIndex((x) => x.id === body.after);
    list.splice(i < 0 ? list.length : i + 1, 0, row);
    return save(list.slice(-24));
  }

  window.fetch = async (input, init) => {
    const url = new URL(typeof input === "string" ? input : (input.url ?? String(input)), location.href);
    const method = (init?.method ?? input.method ?? "GET").toUpperCase();
    if (url.origin === location.origin) {
      if (/^\/api\/tabs(\/|$)/.test(url.pathname)) return tabs(method, url.pathname, init?.body ? JSON.parse(init.body) : {});
      if (method !== "GET" && QUIET.some((r) => r.test(url.pathname))) return reply({ ok: true, seenAt: new Date().toISOString(), unseen: 0 });
    }
    return real(input, init);
  };
})();
