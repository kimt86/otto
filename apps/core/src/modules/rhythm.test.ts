// 리듬·알림 모듈 시험(U30): 실제 모듈 목록으로 core 를 만들고(시계 고정, OTTO_BACKGROUND=off) 오늘 띠·리듬 설정 API 와
// 바탕 이벤트 → 알림 엔진 → 푸시 길을 본다. 시험 자료는 가짜.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { buildCore, type Core } from "../core.ts";
import { RHYTHM_KV } from "../notify/policy.ts";
import { MODULES } from "./index.ts";

const KST = (s: string) => Date.parse(`${s}+09:00`);
let core: Core | null = null;
afterEach(() => {
  core?.ctx.repo.db.close();
  core = null;
});

async function make(start: string, modules = MODULES) {
  let now = KST(start);
  const dir = mkdtempSync(path.join(tmpdir(), "otto-rhythm-"));
  const sent: { endpoint: string; payload: Record<string, unknown> }[] = [];
  core = await buildCore({
    env: { OTTO_DATA_DIR: dir, OTTO_SECRETS: "memory", OTTO_TEST_MODE: "1", OTTO_ACCESS: "off", OTTO_BACKGROUND: "off", OTTO_POLICY_FILE: path.join(dir, "policy.yaml") },
    modules,
    now: () => now,
    pushSender: async (sub, payload) => void sent.push({ endpoint: sub.endpoint, payload: JSON.parse(payload) as Record<string, unknown> }),
    log: () => {},
  });
  const c = core;
  const call = async (method: string, url: string, body?: unknown) => {
    const r = await c.web.request(`/api${url}`, { method, headers: { "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return { status: r.status, body: (await r.json()) as Record<string, any> };
  };
  return { core: c, call, sent, set: (s: string) => void (now = KST(s)) };
}

describe("오늘 띠 API", () => {
  it("브리핑 시각 전에도 주입한 초안 제공자의 초안을 돌려준다", async () => {
    const t = await make("2026-12-08T06:10:00");
    t.core.ctx.services.get("rhythm")!.setDraftProvider({ draft: (k, day) => (k === "briefing" ? { title: "가짜 브리핑", body: `${day} 회의 둘`, items: ["보고서 마무리"] } : { title: "가짜 정리", body: "아직" }) });
    const r = await t.call("GET", "/today/strip");
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({
      date: "2026-12-08",
      phase: "briefing",
      quiet: true,
      briefing: { at: new Date(KST("2026-12-08T07:30:00")).toISOString(), sent: false, draft: { title: "가짜 브리핑", body: "2026-12-08 회의 둘", items: ["보고서 마무리"] } },
      wrap: { at: new Date(KST("2026-12-08T21:30:00")).toISOString(), sent: false, draft: { title: "가짜 정리" }, deferred: [] },
      notifications: [],
    });
  });

  it("기본 초안 제공자(U31 브리핑 모듈 없이)는 오늘 할 일 수를 센다, 정리 시각 뒤엔 phase wrap, 미뤄 둔 권유가 띠에 보인다", async () => {
    const t = await make("2026-12-08T21:40:00", MODULES.filter((m) => m.name !== "briefings"));
    t.core.ctx.services.get("todos")!.create({ title: "장보기" });
    t.core.ctx.repo.setKv(RHYTHM_KV.suggestCap, "0");
    await t.core.ctx.notify.notify({ kind: "suggest", title: "스트레칭 어때요?" });
    const r = await t.call("GET", "/today/strip");
    expect(r.body.phase).toBe("wrap");
    expect(r.body.briefing.draft).toMatchObject({ title: "아침 브리핑", body: "오늘 할 일 1개예요.", items: ["장보기"] });
    expect(r.body.wrap.deferred).toEqual([expect.objectContaining({ kind: "suggest", title: "스트레칭 어때요?" })]);
    expect(r.body.notifications).toEqual([expect.objectContaining({ status: "capped", title: "스트레칭 어때요?" })]);
  });
});

describe("리듬 설정 API", () => {
  it("GET 은 기본값과 다음 예정, PUT 으로 평일 브리핑 08:00 → 다음 예정이 따라 바뀌고 다시 읽으면 08:00", async () => {
    const t = await make("2026-12-08T22:00:00"); // 화요일 밤
    const g = await t.call("GET", "/settings/rhythm");
    expect(g.body).toMatchObject({
      settings: { weekday: { briefing: "07:30", wrap: "21:30" }, weekend: { briefing: "09:00", wrap: "21:30" }, quiet: { from: "22:30", to: "07:00" }, suggestCap: 3 },
      next: { briefing: new Date(KST("2026-12-09T07:30:00")).toISOString() },
    });
    const p = await t.call("PUT", "/settings/rhythm", { weekday: { briefing: "08:00" } });
    expect(p.status).toBe(200);
    expect(p.body.next.briefing).toBe(new Date(KST("2026-12-09T08:00:00")).toISOString());
    const again = await t.call("GET", "/settings/rhythm");
    expect(again.body.settings.weekday).toEqual({ briefing: "08:00", wrap: "21:30" });
    expect(t.core.ctx.repo.getKv(RHYTHM_KV.weekdayBriefing)).toBe("08:00");
    // 조용 시간·하루 상한도 같은 길
    await t.call("PUT", "/settings/rhythm", { quiet: { from: "23:00", to: "06:30" }, suggestCap: 5 });
    expect((await t.call("GET", "/settings/rhythm")).body.settings).toMatchObject({ quiet: { from: "23:00", to: "06:30" }, suggestCap: 5 });
    expect(t.core.ctx.repo.listAudit(20).find((a) => a.action === "settings.rhythm")).toMatchObject({ actor: "me", detail: { fields: ["quiet.from", "quiet.to", "suggestCap"] } });
  });

  it("틀린 값은 400(아무것도 안 씀)", async () => {
    const t = await make("2026-12-08T12:00:00");
    for (const body of [{ weekday: { briefing: "8:00" } }, { quiet: { from: "24:00" } }, { suggestCap: 99 }, { suggestCap: 1.5 }, { color: "red" }, null])
      expect((await t.call("PUT", "/settings/rhythm", body)).status, JSON.stringify(body)).toBe(400);
    expect((await t.call("GET", "/settings/rhythm")).body.settings.weekday.briefing).toBe("07:30");
  });
});

describe("바탕 이벤트 → 알림 엔진 → 푸시", () => {
  it("승인 요청은 조용 시간에도 바로(live my_turn), OTTO 보고는 모아 두었다 07:00 뒤", async () => {
    const t = await make("2026-12-08T23:30:00");
    const { repo, bus, notify } = t.core.ctx;
    repo.upsertPushSubscription({ endpoint: "https://push.example.test/a", p256dh: "k", auth: "a", label: "가짜 폰" });
    const a = repo.createApproval({ source: "agent", threadId: null, action: "google.gmail_send", summary: "메일 보내기", detail: "", payload: {}, ttlMs: 60_000, auto: false });
    bus.publish("approval.created", { approvalId: a.id, status: "pending" });
    bus.publish("otto.report", { preview: "세션이 끝났어요", messageId: "m1" });
    for (let i = 0; i < 20 && t.sent.length < 1; i++) await new Promise((r) => setTimeout(r, 5));
    expect(t.sent.map((s) => s.payload.title)).toEqual(["OTTO 승인 요청"]);
    expect(notify.byRef("msg:m1")).toMatchObject({ kind: "my_turn", status: "held" });
    t.set("2026-12-09T07:00:10");
    await t.core.ctx.services.get("rhythm")!.scheduler.tick();
    expect(t.sent.map((s) => s.payload.title)).toEqual(["OTTO 승인 요청", "OTTO"]);
  });
});
