// 공개 데모(scripts/demo) — 문이 쓰기를 막고, 데이터가 빈 화면을 채우는지
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterAll, expect, test } from "vitest";
import { createGate, refuse, untilFour } from "../demo/gate.mjs";
import { buildDemo } from "../demo/seed.ts";

const closers: (() => void)[] = [];
afterAll(() => closers.forEach((f) => f()));
const listen = (s: http.Server) =>
  new Promise<number>((r) => {
    closers.push(() => s.close());
    s.listen(0, "127.0.0.1", () => r((s.address() as AddressInfo).port));
  });

test("문: 읽기만 넘기고, 쿠키·Cloudflare 머리는 core 에 닿지 않는다", async () => {
  const seen: http.IncomingMessage[] = [];
  const corePort = await listen(
    http.createServer((q, s) => {
      seen.push(q);
      if (q.url === "/") return void s.writeHead(200, { "content-type": "text/html", "set-cookie": "a=1" }).end('<head><script src="/theme.js"></script></head>');
      s.writeHead(200, { "content-type": "application/json" }).end('{"a":1,"b":2}');
    }),
  );
  const base = `http://127.0.0.1:${await listen(createGate({ corePort, llms: "안내", script: "//x", overlay: { "/api/tabs": { tabs: [] } }, merge: { "/api/settings": { b: 3 } } }))}`;

  for (const method of ["POST", "PUT", "PATCH", "DELETE"]) expect((await fetch(`${base}/api/todos`, { method })).status).toBe(403);
  expect(seen).toHaveLength(0);

  const home = await fetch(base, { headers: { cookie: "s=1", "cf-ray": "x", "cf-connecting-ip": "1.2.3.4", authorization: "Bearer x" } });
  const html = await home.text();
  expect(html.indexOf("/demo.js")).toBeLessThan(html.indexOf("/theme.js"));
  expect(home.headers.get("set-cookie")).toBeNull();
  expect(home.headers.get("x-robots-tag")).toBe("noindex");
  for (const k of ["cookie", "cf-ray", "cf-connecting-ip", "authorization"]) expect(seen[0]!.headers[k]).toBeUndefined();

  expect(await (await fetch(`${base}/api/tabs`)).json()).toEqual({ tabs: [] });
  expect(await (await fetch(`${base}/api/settings`)).json()).toEqual({ a: 1, b: 3 });
  expect(await (await fetch(`${base}/llms.txt`)).text()).toBe("안내");
  expect((await fetch(`${base}/sw.js`)).status).toBe(404);
});

test("문: 거절 규칙과 새벽 4시까지 남은 때", () => {
  expect(refuse("GET", "/")).toBeNull();
  expect(refuse("CONNECT", "/")).toBe(403);
  expect(refuse("GET", `/${"a".repeat(5000)}`)).toBe(414);
  expect(untilFour(Date.parse("2026-12-24T03:00:00+09:00"))).toBe(3_600_000);
  expect(untilFour(Date.parse("2026-12-24T04:00:00+09:00"))).toBe(24 * 3_600_000);
});

test("데이터: 새벽에 새로 만들어도 빈 화면이 없다", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "otto-demo-"));
  const now = Date.parse("2026-12-25T04:00:00+09:00");
  await buildDemo(dir, now - 24 * 3_600_000);
  await buildDemo(dir, now);
  // 이틀째에도 대시보드·문서가 쌓이지 않는다
  expect(fs.readdirSync(path.join(dir, "otto-boards"))).toHaveLength(3);
  expect(fs.readdirSync(path.join(dir, "otto-docs"))).toHaveLength(2);
  const db = new DatabaseSync(path.join(dir, "otto.db"), { readOnly: true });
  const n = (sql: string) => Number(Object.values(db.prepare(sql).get() as object)[0]);
  expect(n("SELECT count(*) FROM pages")).toBe(9);
  // 근거 없는 쪽 · 앞날에 온 알림 · 오늘 것이 없는 날이 없어야 한다
  expect(n("SELECT count(*) FROM pages p WHERE NOT EXISTS (SELECT 1 FROM page_sources s WHERE s.page_id = p.id AND s.role = 'cite' AND s.fact_id IS NOT NULL)")).toBe(0);
  expect(n(`SELECT count(*) FROM phone_notifications WHERE received_at > '${new Date(now).toISOString()}'`)).toBe(0);
  expect(n("SELECT count(*) FROM phone_notifications WHERE received_at >= '2026-12-24T15:00:00.000Z'")).toBe(6);
  expect(n("SELECT count(*) FROM sources WHERE kind = 'share'")).toBe(3);
  db.close();
  const { overlay, merge } = JSON.parse(fs.readFileSync(path.join(dir, "overlay.json"), "utf8"));
  expect(overlay["/api/tabs"].tabs).toHaveLength(4);
  expect(merge["/api/settings"].google.clientConfigured).toBe(true);
  fs.rmSync(dir, { recursive: true, force: true });
});
