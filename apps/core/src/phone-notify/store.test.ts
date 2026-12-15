// iPhone 알림 입구(O-57 N5): 토큰·몸 꼴·같은 알림 한 줄·인증번호 거르기·30일 정리·버스 알림. 시험 자료는 모두 가짜 값.
import { describe, expect, it } from "vitest";
import { openDb } from "../db/db.ts";
import { Repo } from "../db/repo.ts";
import { EventBus } from "../events/bus.ts";
import { phoneNotifyIngestRoutes, phoneNotifyRoutes } from "./routes.ts";
import { KEEP_DAYS, looksLikeOtp, NotifyToken, PhoneNotifyStore } from "./store.ts";

function setup(now = Date.parse("2026-12-15T03:00:00Z")) {
  const repo = new Repo(openDb(":memory:"));
  const bus = new EventBus(repo);
  let t = now;
  const store = new PhoneNotifyStore(repo, bus, () => t);
  const token = new NotifyToken(repo);
  const events: unknown[] = [];
  bus.subscribe((e) => {
    if (e.type === "phone_notify.received") events.push(e.data);
  });
  return { repo, store, token, events, web: phoneNotifyRoutes(store, token), machine: phoneNotifyIngestRoutes(store, token), tick: (ms: number) => (t += ms) };
}

const PAY = { app: "토스", title: "결제 완료", subtitle: "", body: "가짜상점에서 12,300원 결제했어요" };

const post = (app: { request: (u: string, i: RequestInit) => Response | Promise<Response> }, body: unknown, token?: string) =>
  app.request("/ingest/notify", {
    method: "POST",
    headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });

describe("iPhone 알림 입구", () => {
  it("토큰 없음·틀림·만든 적 없음은 401, 만든 토큰이면 저장하고 버스로 알린다", async () => {
    const s = setup();
    expect((await post(s.machine, PAY)).status).toBe(401);
    const tok = s.token.issue();
    expect((await post(s.machine, PAY, "nope")).status).toBe(401);
    const r = await post(s.machine, PAY, tok);
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ received: 1, stored: 1, duplicate: 0, skipped: 0, failed: [] });
    expect(s.store.recent()).toMatchObject([{ app: "토스", title: "결제 완료", body: "가짜상점에서 12,300원 결제했어요", result: null }]);
    expect(s.events).toHaveLength(1);
    // 다시 만들면 옛 토큰은 못 씀
    s.token.issue();
    expect((await post(s.machine, PAY, tok)).status).toBe(401);
  });

  it("401 은 머리 꼴만 기록하고 토큰 값은 남기지 않는다", async () => {
    const s = setup();
    const logs: string[] = [];
    const m = phoneNotifyIngestRoutes(s.store, s.token, (x) => logs.push(x));
    const tok = s.token.issue();
    await post(m, PAY, "otto_n_wrongvalue");
    await m.request("/ingest/notify", { method: "POST", headers: { authorization: tok }, body: "{}" });
    await post(m, PAY, tok);
    expect(logs[0]).toContain("틀린 토큰");
    expect(logs[1]).toContain("Bearer 없음");
    expect(logs[2]).toContain("저장 1");
    expect(logs.join("\n")).not.toContain("wrongvalue");
    expect(logs.join("\n")).not.toContain(tok);
  });

  it("같은 알림을 같은 분에 두 번 보내면 한 줄, 다음 분이면 새 줄", () => {
    const s = setup();
    expect(s.store.ingest(PAY).stored).toBe(1);
    expect(s.store.ingest(PAY)).toMatchObject({ stored: 0, duplicate: 1 });
    s.tick(60_000);
    expect(s.store.ingest(PAY).stored).toBe(1);
    expect(s.store.recent()).toHaveLength(2);
  });

  it("인증번호 꼴은 저장하지 않고 수만 센다", () => {
    const s = setup();
    const r = s.store.ingest({ items: [{ app: "가짜은행", title: "", body: "[가짜은행] 인증번호 [482913] 타인에게 알려주지 마세요" }, PAY] });
    expect(r).toMatchObject({ received: 2, stored: 1, skipped: 1 });
    expect(s.store.recent().map((n) => n.app)).toEqual(["토스"]);
    expect(looksLikeOtp("Your verification code is 1234")).toBe(true);
    expect(looksLikeOtp("12,300원 결제")).toBe(false);
  });

  it("몸 꼴: JSON 아님·목록 아님은 400, 알림 하나가 틀리면 그것만 failed, message 도 본문으로 받는다", async () => {
    const s = setup();
    const tok = s.token.issue();
    expect((await post(s.machine, "{", tok)).status).toBe(400);
    expect((await post(s.machine, { items: "x" }, tok)).status).toBe(400);
    expect((await post(s.machine, [PAY], tok)).status).toBe(400);
    const r = s.store.ingest({ items: [{ app: "토스", title: 3 }, { app: "토스" }, { app: "현대카드", message: "가짜 승인 5,000원", at: "nope" }, { app: "현대카드", message: "가짜 승인 5,000원" }] });
    expect(r.stored).toBe(1);
    expect(r.failed.map((f) => f.index)).toEqual([0, 1, 2]);
    expect(s.store.recent()[0]).toMatchObject({ app: "현대카드", body: "가짜 승인 5,000원" });
  });

  it("보낸 at 이 있으면 그 시각, 30일 지난 원문은 지운다", () => {
    const s = setup();
    s.store.ingest({ ...PAY, at: "2026-11-01T09:00:00+09:00" });
    s.store.ingest({ ...PAY, body: "가짜상점2 1,000원" });
    // 11-01 은 이미 30일 넘음 → 받을 때 정리
    expect(s.store.recent().map((n) => n.body)).toEqual(["가짜상점2 1,000원"]);
    s.tick((KEEP_DAYS + 1) * 86_400_000);
    expect(s.store.prune()).toBe(1);
    expect(s.store.recent()).toEqual([]);
  });

  it("web: 상태 → 토큰 만들기 → 닫기, 감사 로그에 본문이 없다", async () => {
    const s = setup();
    expect(await (await s.web.request("/phone-notify")).json()).toEqual({ configured: false, path: "/ingest/notify", recent: [] });
    const made = (await (await s.web.request("/phone-notify/token", { method: "POST" })).json()) as { token: string };
    expect(made.token).toMatch(/^otto_n_/);
    expect(((await (await s.web.request("/phone-notify")).json()) as { configured: boolean }).configured).toBe(true);
    s.store.ingest(PAY);
    const audit = JSON.stringify(s.repo.db.prepare("SELECT * FROM audit_log").all());
    expect(audit).not.toContain("가짜상점");
    expect(audit).not.toContain(made.token);
    await s.web.request("/phone-notify/token", { method: "DELETE" });
    expect(s.token.configured()).toBe(false);
  });
});
