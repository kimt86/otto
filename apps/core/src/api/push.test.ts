// 웹 푸시 구독 API(U03 — 모모 api/cc.ts 에서 뗌)
import { beforeEach, describe, expect, it } from "vitest";
import { openDb } from "../db/db.ts";
import { Repo } from "../db/repo.ts";
import { MemorySecrets } from "../memory-secrets.ts";
import { PushService } from "../push/service.ts";
import { pushRoutes } from "./push.ts";

let repo: Repo;
let app: ReturnType<typeof pushRoutes>;
let sent: string[];

beforeEach(() => {
  repo = new Repo(openDb(":memory:"));
  sent = [];
  const push = new PushService({ repo, secrets: new MemorySecrets(), subject: "https://otto.akadia.app", send: async (sub) => void sent.push(sub.endpoint) });
  app = pushRoutes(repo, push);
});

const json = (method: string, p: string, body: unknown) => app.request(p, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

describe("웹 푸시 API", () => {
  it("구독 → 목록 → 시험 알림 → 끊기, 감사 로그에 남는다", async () => {
    expect((await json("POST", "/push/subscribe", { endpoint: "https://push.example/a", keys: { p256dh: "p", auth: "a" }, label: "폰" })).status).toBe(200);
    const g = (await (await app.request("/push")).json()) as { publicKey: string; devices: { label: string }[]; sessionDone: boolean };
    expect(g.publicKey.length).toBeGreaterThan(20);
    expect(g.devices.map((d) => d.label)).toEqual(["폰"]);
    expect(g.sessionDone).toBe(false);
    expect(await (await app.request("/push/test", { method: "POST" })).json()).toEqual({ sent: 1, failed: 0 });
    expect(sent).toEqual(["https://push.example/a"]);
    expect((await json("POST", "/push/unsubscribe", { endpoint: "https://push.example/a" })).status).toBe(200);
    expect(repo.listPushSubscriptions()).toEqual([]);
    expect(repo.listAudit().map((e) => e.action).reverse()).toEqual(["push.subscribed", "push.unsubscribed"]);
  });

  it("잘못된 본문은 400, 세션 완료 알림 켜기", async () => {
    expect((await json("POST", "/push/subscribe", { endpoint: "not a url", keys: { p256dh: "p", auth: "a" } })).status).toBe(400);
    expect((await json("POST", "/push/unsubscribe", { endpoint: "::" })).status).toBe(400);
    expect((await json("PUT", "/push/prefs", { sessionDone: "yes" })).status).toBe(400);
    expect(await (await json("PUT", "/push/prefs", { sessionDone: true })).json()).toEqual({ sessionDone: true });
  });
});
