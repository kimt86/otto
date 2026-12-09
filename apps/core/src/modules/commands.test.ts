// 「오토야」 말 명령 시험(U29): 실제 모듈 목록으로 core 를 만들되 Google 은 가짜 fetch, 안경 서비스는 가짜 g2(HUD 한 줄을 적어 둠).
// 시계 고정(2026-12-08 화 KST), OTTO_BACKGROUND=off. 시험 자료는 가짜 이름.
import { mkdtempSync, readdirSync, readFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { KEYCHAIN_NAMES } from "../config.ts";
import { buildCore, type Core, type OttoModule } from "../core.ts";
import type { G2Service } from "../g2/service.ts";
import { draftByRules } from "../plan/measure.ts";
import { MODULES } from "./index.ts";
import { createGoogleModule } from "./google.ts";

const OWNER = "owner@example.com";
const KST = (s: string) => Date.parse(`${s}+09:00`);

let core: Core | null = null;
afterEach(() => {
  core?.ctx.repo.db.close();
  core = null;
});

interface Req {
  method: string;
  url: string;
  body: string;
}

async function make(start = "2026-12-08T10:00:00") {
  let now = KST(start);
  const requests: Req[] = [];
  let evN = 0;
  /** 가짜 Google: 토큰 + 일정 만들기·지우기·목록 + 메일 보내기(불리면 안 됨) */
  const fakeFetch = (async (url: string | URL, init?: RequestInit) => {
    const u = String(url);
    const body = String(init?.body ?? "");
    const method = init?.method ?? "GET";
    if (u.startsWith("https://oauth2.googleapis.com/token")) return Response.json({ access_token: "at", expires_in: 3600 });
    requests.push({ method, url: u, body });
    if (u.includes("/calendar/v3/calendars/primary/events") && method === "POST") {
      const e = JSON.parse(body) as { summary: string; start: unknown; end: unknown };
      if (e.summary === "고장") return Response.json({ error: { code: 500, message: "가짜 오류" } }, { status: 500 });
      return Response.json({ id: `ev${++evN}`, summary: e.summary, start: e.start, end: e.end });
    }
    if (u.includes("/calendar/v3/calendars/primary/events/") && method === "DELETE") return new Response(null, { status: 204 });
    if (u.includes("/calendar/v3/calendars/primary/events") && method === "GET") {
      return Response.json({ items: [{ id: "x1", summary: "가짜 점심 약속", start: { dateTime: "2026-12-09T12:00:00+09:00" }, end: { dateTime: "2026-12-09T13:00:00+09:00" } }] });
    }
    return new Response("{}", { status: 404 });
  }) as typeof fetch;

  // 가짜 안경 서비스: 알림 입구(notice)만 — HUD 한 줄 기록
  const hud: { text: string; key: string }[] = [];
  const fakeG2: OttoModule = {
    name: "g2",
    setup(ctx) {
      ctx.services.provide("g2", { notice: (text: string, key: string) => void hud.push({ text, key }) } as unknown as G2Service);
    },
  };
  const dir = mkdtempSync(path.join(tmpdir(), "otto-commands-"));
  const sent: Record<string, unknown>[] = [];
  core = await buildCore({
    env: { OTTO_DATA_DIR: dir, OTTO_SECRETS: "memory", OTTO_TEST_MODE: "1", OTTO_ACCESS: "off", OTTO_BACKGROUND: "off", OTTO_OWNER_EMAIL: OWNER, OTTO_POLICY_FILE: path.join(dir, "policy.yaml") },
    modules: MODULES.filter((m) => m.name !== "mcp").map((m) => (m.name === "google" ? createGoogleModule({ fetch: fakeFetch }) : m.name === "g2" ? fakeG2 : m)),
    now: () => now,
    pushSender: async (_sub, payload) => void sent.push(JSON.parse(payload) as Record<string, unknown>),
    log: () => {},
  });
  const c = core;
  const google = c.ctx.services.get("google")!;
  await google.auth.setClient("123-abc.apps.googleusercontent.com", "sec");
  await c.ctx.secrets.set(KEYCHAIN_NAMES.googleOauthGrant, JSON.stringify({ refreshToken: "rt", email: OWNER, scopes: [], connectedAt: "2026-12-08T00:00:00.000Z" }));
  c.ctx.repo.upsertPushSubscription({ endpoint: "https://push.example.test/a", p256dh: "k", auth: "a", label: "가짜 폰" });
  const commands = c.ctx.services.get("commands")!;
  const call = async (method: string, url: string, body?: unknown) => {
    const r = await c.web.request(`/api${url}`, { method, headers: { "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return { status: r.status, body: (await r.json()) as Record<string, any> };
  };
  const rows = () => c.ctx.repo.db.prepare("SELECT * FROM command_runs ORDER BY id").all() as Record<string, unknown>[];
  const notes = () => c.ctx.repo.db.prepare("SELECT * FROM notifications ORDER BY id").all() as Record<string, unknown>[];
  const calendarPosts = () => requests.filter((r) => r.method === "POST" && r.url.includes("/calendar/v3/"));
  return { core: c, commands, call, requests, calendarPosts, hud, sent, rows, notes, set: (s: string) => void (now = KST(s)) };
}

describe("「오토야」 + 되돌릴 수 있는 쓰기 → 바로 실행", () => {
  it("wake '내일 15:00 치과 넣어': 승인 카드 없이 가짜 Google 에 일정, command_runs done·reversible=1, 감사 로그 decided_by=wake, 알림 kind=command + 되돌리기, 안경 HUD 한 줄", async () => {
    const t = await make();
    const r = await t.commands.handle({ text: "오토야 내일 15:00 치과 넣어", via: "glass", wake: true });
    expect(r.status).toBe("done");
    expect(r.notice).toBe("내일 15:00 치과 넣었어요");
    // 승인 카드 없음
    expect(t.core.ctx.repo.listApprovals({ limit: 10 })).toEqual([]);
    // 가짜 Google 에 일정 만들기 한 번(내일 15:00 KST)
    expect(t.calendarPosts()).toHaveLength(1);
    expect(JSON.parse(t.calendarPosts()[0]!.body)).toMatchObject({ summary: "치과", start: { dateTime: expect.stringMatching(/^2026-12-09T15:00/) } });
    // command_runs
    const [row] = t.rows();
    expect(row).toMatchObject({ status: "done", reversible: 1, wake: 1, via: "glass", action: "google.calendar_create_event", decided_by: "wake", utterance: "오토야 내일 15:00 치과 넣어" });
    expect(JSON.parse(String(row!.result_json))).toMatchObject({ ref: "ev1" });
    // 감사 로그
    const audit = t.core.ctx.repo.listAudit().find((e) => e.action === "command.executed")!;
    expect(audit).toMatchObject({ actor: "wake", target: "google.calendar_create_event", detail: { decided_by: "wake", runId: row!.id } });
    // 알림: notifications kind=command, 되돌리기 동작, 푸시 payload 에도
    const [n] = t.notes();
    expect(n).toMatchObject({ kind: "command", title: "내일 15:00 치과 넣었어요", capped: 0 });
    expect(n!.delivered_at).not.toBeNull();
    expect(JSON.parse(String(n!.actions_json))).toEqual([{ action: "undo", title: "되돌리기", post: `/api/commands/${row!.id}/undo` }]);
    expect(t.sent).toEqual([expect.objectContaining({ title: "내일 15:00 치과 넣었어요", actions: [expect.objectContaining({ action: "undo", title: "되돌리기" })] })]);
    // 안경 HUD 한 줄 — 푸시와 같은 해요체 한 줄
    expect(t.hud).toEqual([{ text: "내일 15:00 치과 넣었어요", key: `command:${row!.id}` }]);
    // 버스 command.run — 들은 것 화면·대화 시트(U44)가 받는 칸(threadId·createdAt 포함)
    const ev = t.core.ctx.bus.replayAfter(0).filter((e) => e.type === "command.run");
    expect(ev.map((e) => e.data)).toEqual([{ id: row!.id, status: "done", action: "google.calendar_create_event", notice: "내일 15:00 치과 넣었어요", reversible: true, via: "glass", threadId: null, createdAt: row!.created_at }]);
  });

  it("조용 시간(23:30)에도 결과 알림은 바로 나가고 상한(capped)에 걸리지 않는다", async () => {
    const t = await make("2026-12-08T23:30:00");
    const r = await t.commands.handle({ text: "오토야 내일 15:00 치과 넣어", via: "phone", wake: true });
    expect(r.status).toBe("done");
    const [n] = t.notes();
    expect(n).toMatchObject({ kind: "command", capped: 0 });
    expect(n!.delivered_at).not.toBeNull();
    expect(t.sent).toHaveLength(1);
    expect(t.hud).toHaveLength(1);
  });

  it("되돌리기 API → 가짜 Google 에 지우기, status=undone, 되돌림 알림", async () => {
    const t = await make();
    const r = await t.commands.handle({ text: "오토야 내일 15:00 치과 넣어", via: "glass", wake: true });
    const u = await t.call("POST", `/commands/${r.run!.id}/undo`);
    expect(u.status).toBe(200);
    expect(u.body).toMatchObject({ status: "undone", run: { status: "undone", id: r.run!.id } });
    const del = t.requests.filter((x) => x.method === "DELETE");
    expect(del).toHaveLength(1);
    expect(del[0]!.url).toContain("/calendar/v3/calendars/primary/events/ev1");
    expect(t.rows()[0]).toMatchObject({ status: "undone" });
    expect(t.rows()[0]!.undone_at).not.toBeNull();
    expect(t.core.ctx.repo.listAudit().find((e) => e.action === "command.undone")).toMatchObject({ actor: "me" });
    // 두 번은 안 됨
    expect((await t.call("POST", `/commands/${r.run!.id}/undo`)).status).toBe(409);
    expect(t.hud.at(-1)!.text).toMatch(/^되돌렸어요 — 내일 15:00 치과/);
  });

  it("시각이 있는 할 일 말 명령(G3-3) → 할 일 알림 시각이 그 시각으로 잡힌다", async () => {
    const t = await make();
    const r = await t.commands.handle({ text: "오토야 내일 할 일에 가짜 치과 15:00 넣어줘", via: "glass", wake: true });
    expect(r.status).toBe("done");
    const todo = t.core.ctx.services.get("todos")!.listOpen().find((x) => x.title.includes("치과"))!;
    expect(todo).toMatchObject({ dueDate: "2026-12-09", dueTime: "15:00", source: "command", remindAt: new Date(KST("2026-12-09T15:00:00")).toISOString() });
  });

  it("「오토야 취소」는 가장 최근 done 하나만 되돌린다", async () => {
    const t = await make();
    const a = await t.commands.handle({ text: "오토야 내일 15:00 치과 넣어", via: "glass", wake: true });
    t.set("2026-12-08T10:05:00");
    const b = await t.commands.handle({ text: "오토야 우유 사기 추가해", via: "glass", wake: true });
    expect(b.status).toBe("done");
    expect(b.run!.action).toBe("todos.add");
    expect(t.core.ctx.services.get("todos")!.listOpen().map((x) => x.title)).toEqual(["우유 사기"]);
    t.set("2026-12-08T10:06:00");
    const u = await t.commands.handle({ text: "오토야 취소", via: "glass", wake: true });
    expect(u.status).toBe("undone");
    expect(u.run!.id).toBe(b.run!.id);
    expect(t.commands.get(a.run!.id)!.status).toBe("done");
    expect(t.core.ctx.services.get("todos")!.listOpen()).toEqual([]);
    expect(t.requests.filter((x) => x.method === "DELETE")).toEqual([]);
    // 다음 「오토야 되돌려」는 그 앞 것
    const u2 = await t.commands.handle({ text: "오토야 되돌려", via: "glass", wake: true });
    expect(u2.run!.id).toBe(a.run!.id);
    expect((await t.commands.handle({ text: "오토야 취소", via: "glass", wake: true })).status).toBe("nothing");
    // 부름 없는 「취소」는 명령이 아님
    expect((await t.commands.handle({ text: "취소", via: "glass", wake: false })).status).toBe("unknown");
  });

  it("반복 말 할 일(H3-1): 「매주 월요일 분리수거 할 일 추가」 → 반복 할 일, 끝내면 다음 주 것, 「취소」로 되돌림", async () => {
    const t = await make();
    const todos = t.core.ctx.services.get("todos")!;
    const r = await t.commands.handle({ text: "오토야 매주 월요일 분리수거 할 일 추가", via: "glass", wake: true });
    expect(r.status).toBe("done");
    expect(r.notice).toBe("매주 월요일 반복 할 일 「분리수거」 넣었어요");
    const todo = todos.listOpen()[0]!;
    expect(todo).toMatchObject({ title: "분리수거", dueDate: "2026-12-14", repeat: "FREQ=WEEKLY;BYDAY=MO", source: "command" });
    const done = todos.complete(todo.id);
    expect(done.next).toMatchObject({ title: "분리수거", dueDate: "2026-12-21", repeat: "FREQ=WEEKLY;BYDAY=MO" });
    // 되돌리기는 방금 만든 할 일(아직 끝내지 않은 새 상태에서 시험)
    const t2 = await make();
    await t2.commands.handle({ text: "오토야 매주 월요일 분리수거 할 일 추가", via: "glass", wake: true });
    expect(t2.core.ctx.services.get("todos")!.listOpen()).toHaveLength(1);
    expect((await t2.commands.handle({ text: "오토야 취소", via: "glass", wake: true })).status).toBe("undone");
    expect(t2.core.ctx.services.get("todos")!.listOpen()).toEqual([]);
    // 못 담는 반복(격주)은 한 번짜리로 만들지 않는다
    expect((await t2.commands.handle({ text: "오토야 격주 금요일 청소 할 일 추가", via: "glass", wake: true })).status).toBe("unknown");
    // 날짜 없는 「매달」·여러 날짜도 한 번짜리로 만들지 않는다(H3-1 고침 1·2)
    for (const text of ["오토야 매달 월세 보내기 할 일 추가", "오토야 매달 1일, 15일 정산 할 일 추가", "오토야 일주일에 한 번 청소 할 일 추가"]) {
      expect((await t2.commands.handle({ text, via: "glass", wake: true })).status).toBe("unknown");
    }
    expect(t2.core.ctx.services.get("todos")!.listOpen()).toEqual([]);
    // 「내일부터 매일」 → 시작 날짜가 첫 마감, 제목에서 뗀다(고침 3)
    const s = await t2.commands.handle({ text: "오토야 내일부터 매일 영양제 먹기 할 일 추가", via: "glass", wake: true });
    expect(s.notice).toBe("내일부터 매일 반복 할 일 「영양제 먹기」 넣었어요");
    expect(t2.core.ctx.services.get("todos")!.listOpen()[0]).toMatchObject({ title: "영양제 먹기", dueDate: "2026-12-09", repeat: "FREQ=DAILY" });
    // 「3분기」는 반복 아님 — 한 번짜리 할 일(고침 4)
    const q = await t2.commands.handle({ text: "오토야 3분기 실적 정리 할 일 추가", via: "glass", wake: true });
    expect(q.notice).toBe("할 일 「3분기 실적 정리」 넣었어요");
  });

  it("기록 한 줄 → U28 갈라 넣기(via command), 되돌리기 = 그 줄 되돌리기", async () => {
    const t = await make();
    const r = await t.commands.handle({ text: "오토야 점심 김치찌개 12,000원", via: "glass", wake: true });
    expect(r.status).toBe("done");
    expect(r.notice).toMatch(/에 넣었어요$/);
    const lineId = Number(r.run!.result!.ref);
    const line = t.core.ctx.services.get("records")!.getLine(lineId)!;
    expect(line).toMatchObject({ via: "command", status: "applied" });
    await t.commands.undo(r.run!.id);
    expect(t.core.ctx.services.get("records")!.getLine(lineId)!.status).toBe("undone");
  });

  it("프로젝트 만들기 → 되돌리기 = 보관", async () => {
    const t = await make();
    const r = await t.commands.handle({ text: "오토야, 이사 준비 프로젝트 만들어", via: "input", wake: true });
    expect(r).toMatchObject({ status: "done", notice: "프로젝트 「이사 준비」 만들었어요" });
    const projects = t.core.ctx.services.get("projects")!;
    const id = String(r.run!.result!.ref);
    expect(projects.get(id)!.archived_at).toBeNull();
    await t.commands.undo(r.run!.id);
    expect(projects.get(id)!.archived_at).not.toBeNull();
  });
});

describe("확인 카드가 남는 경우", () => {
  it("wake '메일 보내' → 실행 전 확인 카드(되돌릴 수 없음), 메일은 안 보냄", async () => {
    const t = await make();
    // 규칙은 메일을 못 만든다 → 에이전트로
    expect((await t.commands.handle({ text: "오토야 김 대리한테 회의 자료 메일 보내", via: "glass", wake: true })).status).toBe("agent");
    // 에이전트가 「오토야」 턴에서 gmail_send 도구를 부름 → 말 명령 서비스가 카드로
    const agent = t.core.ctx.services.get("agent")!;
    const thread = t.core.ctx.repo.createThread("안경 대화");
    const wake = { utterance: "오토야 김 대리한테 회의 자료 메일 보내", via: "glass" as const };
    const res = await agent.tools.invoke(
      "google",
      "gmail_send",
      { to: "kim@example.com", subject: "회의 자료", body: "가짜 본문" },
      { threadId: thread.id, wake: () => wake },
      { approvals: t.core.ctx.approvals, wakeWrite: (a, p, c) => t.commands.wakeWrite(a, p, c) },
    );
    expect(res.content[0]!.text).toContain("확인 카드");
    const pending = t.core.ctx.repo.listApprovals({ status: "pending", limit: 10 });
    expect(pending).toHaveLength(1);
    expect(pending[0]).toMatchObject({ action: "google.gmail_send" });
    expect(t.rows()[0]).toMatchObject({ status: "asked", reversible: 0, wake: 1, approval_id: pending[0]!.id });
    expect(t.requests.filter((x) => x.url.includes("gmail"))).toEqual([]);
    expect(t.notes().filter((n) => n.kind === "command")).toEqual([]);
  });

  it("에이전트 「오토야」 턴의 되돌릴 수 있는 쓰기 도구는 카드 없이 실행", async () => {
    const t = await make();
    const agent = t.core.ctx.services.get("agent")!;
    const thread = t.core.ctx.repo.createThread("시험");
    const wake = { utterance: "오토야 금요일 저녁 7시에 가족 식사 잡아 줘", via: "input" as const };
    const res = await agent.tools.invoke(
      "google",
      "calendar_create_event",
      { title: "가족 식사", start: "2026-12-11T19:00" },
      { threadId: thread.id, wake: () => wake },
      { approvals: t.core.ctx.approvals, wakeWrite: (a, p, c) => t.commands.wakeWrite(a, p, c) },
    );
    expect(res.content[0]!.text).toContain("바로 실행");
    expect(t.calendarPosts()).toHaveLength(1);
    expect(t.core.ctx.repo.listApprovals({ limit: 10 })).toEqual([]);
    expect(t.rows()[0]).toMatchObject({ status: "done", reversible: 1, thread_id: thread.id, via: "input" });
    // wake 가 없는 턴은 그대로 카드
    await agent.tools.invoke("google", "calendar_create_event", { title: "가족 식사", start: "2026-12-11T19:00" }, { threadId: thread.id, wake: () => null }, { approvals: t.core.ctx.approvals, wakeWrite: (a, p, c) => t.commands.wakeWrite(a, p, c) });
    expect(t.core.ctx.repo.listApprovals({ status: "pending", limit: 10 })).toHaveLength(1);
    expect(t.calendarPosts()).toHaveLength(1);
  });

  it("「오토야」 턴이라도 참석자 있는 일정 만들기는 초대 메일이 나가므로 확인 카드(되돌릴 수 없음)", async () => {
    const t = await make();
    const agent = t.core.ctx.services.get("agent")!;
    const thread = t.core.ctx.repo.createThread("시험");
    const wake = { utterance: "오토야 금요일 3시 회의 잡고 김 대리 초대해", via: "glass" as const };
    const res = await agent.tools.invoke(
      "google",
      "calendar_create_event",
      { title: "주간 회의", start: "2026-12-11T15:00", attendees: ["kim@example.com"] },
      { threadId: thread.id, wake: () => wake },
      { approvals: t.core.ctx.approvals, wakeWrite: (a, p, c) => t.commands.wakeWrite(a, p, c) },
    );
    expect(res.content[0]!.text).toContain("확인 카드");
    expect(t.calendarPosts()).toEqual([]);
    const pending = t.core.ctx.repo.listApprovals({ status: "pending", limit: 10 });
    expect(pending).toHaveLength(1);
    expect(pending[0]).toMatchObject({ action: "google.calendar_create_event" });
    expect(t.rows()[0]).toMatchObject({ status: "asked", reversible: 0, wake: 1, approval_id: pending[0]!.id });
    expect(t.notes().filter((n) => n.kind === "command")).toEqual([]);
    // 「오토야 취소」 대상도 아니다
    expect((await t.commands.handle({ text: "오토야 취소", via: "glass", wake: true })).status).toBe("nothing");
  });

  it("부름 없는 감지 부탁(heard): 읽기는 handle 을 부르지 않고 null(답 찾기 몫), 쓰기는 확인 카드 한 줄", async () => {
    const t = await make();
    expect(await t.commands.heard("내일 일정 알려 줘", "glass")).toBeNull();
    expect(await t.commands.heard("날씨 어때", "glass")).toBeNull();
    expect(t.requests).toEqual([]);
    expect(t.rows()).toEqual([]);
    expect(await t.commands.heard("내일 15:00 치과 넣어", "glass")).toBe("확인 카드를 올렸어요 — 일정 만들기: 치과");
    expect(t.rows()).toHaveLength(1);
    expect(t.calendarPosts()).toEqual([]);
  });

  it("바로 실행이 실패하면 엔진이 안경 한 줄을 보냈다고 told 로 알린다(안경에 두 번 안 뜨게)", async () => {
    const t = await make();
    const started = Date.now();
    const r = await t.commands.handle({ text: "오토야 내일 15:00 고장 넣어", via: "glass", wake: true });
    expect(r).toMatchObject({ status: "failed", told: true });
    // Google 5xx: 사람 앞 길은 다시 부르기를 1초 안으로(C1-4) — 일괄 기본값(15초)이면 여기서 걸린다
    expect(Date.now() - started).toBeLessThan(3000);
    expect(t.calendarPosts()).toHaveLength(3);
    expect(t.hud).toHaveLength(1);
    expect(t.rows()[0]).toMatchObject({ status: "failed" });
    // 확인 카드는 엔진이 알리지 않는다 → 부른 쪽(g2 toOtto)이 한 줄
    expect((await t.commands.handle({ text: "내일 15:00 치과 넣어", via: "glass", wake: false })).told).toBeUndefined();
  });

  it("부름 없는 반복 할 일 말(H3-1) → 확인 카드에 반복이 보인다", async () => {
    const t = await make();
    const w = await t.commands.handle({ text: "매주 월요일 분리수거 할 일 추가", via: "glass", wake: false });
    expect(w.status).toBe("asked");
    const pending = t.core.ctx.repo.listApprovals({ status: "pending", limit: 10 });
    expect(pending).toHaveLength(1);
    expect(JSON.stringify(pending[0])).toContain("반복 매주 월");
    expect(t.core.ctx.services.get("todos")!.listOpen()).toEqual([]);
  });

  it("wake=false 쓰기 명령은 확인 카드, 읽기 명령은 바로", async () => {
    const t = await make();
    const w = await t.commands.handle({ text: "내일 15:00 치과 넣어", via: "glass", wake: false });
    expect(w.status).toBe("asked");
    expect(w.notice).toBe("확인 카드를 올렸어요 — 일정 만들기: 치과");
    expect(t.calendarPosts()).toEqual([]);
    expect(t.core.ctx.repo.listApprovals({ status: "pending", limit: 10 })).toHaveLength(1);
    expect(t.rows()[0]).toMatchObject({ status: "asked", wake: 0, reversible: 1 });
    expect(t.core.ctx.repo.listAudit().find((e) => e.action === "command.asked")).toMatchObject({ actor: "listen" });

    const r = await t.commands.handle({ text: "내일 일정 알려 줘", via: "glass", wake: false });
    expect(r.status).toBe("read");
    expect(r.text).toContain("가짜 점심 약속");
    expect(t.core.ctx.repo.listApprovals({ limit: 10 })).toHaveLength(1);
    expect(t.rows()[1]).toMatchObject({ kind: "read", status: "done", reversible: 0 });
    // 읽기는 「오토야 취소」 대상이 아님
    expect((await t.commands.handle({ text: "오토야 취소", via: "glass", wake: true })).status).toBe("nothing");
  });
});

describe("API", () => {
  it("POST /commands 는 글이 「오토야」로 시작하는지로 wake 를 정하고, 못 읽으면 unknown, GET 은 최근 것", async () => {
    const t = await make();
    const a = await t.call("POST", "/commands", { text: "오토야 내일 15:00 치과 넣어" });
    expect(a.body).toMatchObject({ status: "done", notice: "내일 15:00 치과 넣었어요", run: { via: "input", wake: true } });
    const b = await t.call("POST", "/commands", { text: "내일 3시 미용실 넣어" });
    expect(b.body).toMatchObject({ status: "asked" });
    expect((await t.call("POST", "/commands", { text: "오토야 날씨 어때" })).body).toMatchObject({ status: "unknown" });
    expect((await t.call("POST", "/commands", { text: "x", via: "tv" })).status).toBe(400);
    const list = await t.call("GET", "/commands");
    expect(list.body.runs.map((r: { status: string }) => r.status)).toEqual(["asked", "done"]);
    expect((await t.call("POST", "/commands/undo-last")).body).toMatchObject({ status: "undone" });
    expect((await t.call("POST", "/commands/undo-last")).status).toBe(404);
    expect((await t.call("POST", "/commands/999/undo")).status).toBe(404);
  });
  it("기록은 reversible 이어도 등록된 행동에 되돌리기 함수가 없으면 reversible=false 로 보인다(화면이 「되돌리기」를 그리지 않게)", async () => {
    const t = await make();
    const ins = t.core.ctx.repo.db.prepare(
      "INSERT INTO command_runs (utterance, via, wake, action, kind, summary, notice, args_json, result_json, reversible, status, created_at) VALUES ('x', 'input', 1, ?, 'write', '할 일: 가짜', '넣었어요', 'null', NULL, 1, 'done', ?)",
    );
    ins.run("todo.create", "2026-12-08T00:00:00.000Z");
    ins.run("todos.add", "2026-12-08T00:00:01.000Z");
    const list = await t.call("GET", "/commands");
    expect(list.body.runs.map((r: { action: string; reversible: boolean }) => [r.action, r.reversible])).toEqual([
      ["todos.add", true],
      ["todo.create", false],
    ]);
  });
});

describe("규칙", () => {
  it("말 명령 코드는 푸시를 직접 부르지 않는다(알림 엔진 경유)", () => {
    const root = path.resolve(import.meta.dirname, "..");
    for (const f of ["command/service.ts", "modules/commands.ts", "api/commands.ts"]) {
      const src = readFileSync(path.join(root, f), "utf8");
      expect(src).not.toMatch(/push\.notify\(|ctx\.push\b|PushService/);
    }
    expect(readdirSync(path.join(root, "command")).filter((f) => statSync(path.join(root, "command", f)).isFile()).sort()).toEqual(["parse.test.ts", "parse.ts", "service.ts"]);
  });
});

describe("확인 카드로 간 명령의 결과 되비치기(F1-5)", () => {
  const events = (t: Awaited<ReturnType<typeof make>>) => t.core.ctx.repo.eventsAfter(0).filter((e) => e.type === "command.run");

  it("wake 없는 쓰기 → asked → 카드 승인 → done·reversible, 되돌리기 API 로 되돌림, command.run 이벤트가 한 번 더", async () => {
    const t = await make();
    const w = await t.commands.handle({ text: "내일 15:00 치과 넣어", via: "glass", wake: false });
    expect(w.status).toBe("asked");
    expect(events(t)).toHaveLength(1);
    const [card] = t.core.ctx.repo.listApprovals({ status: "pending", limit: 10 });
    await t.core.ctx.approvals.approve(card!.id);
    expect(t.calendarPosts()).toHaveLength(1);
    const [row] = t.rows();
    expect(row).toMatchObject({ status: "done", reversible: 1, decided_by: "me", approval_id: card!.id });
    expect(JSON.parse(String(row!.result_json))).toMatchObject({ ref: "ev1" });
    expect(events(t)).toHaveLength(2);
    expect((events(t)[1]!.data as { status: string }).status).toBe("done");
    expect(t.core.ctx.repo.listAudit().find((e) => e.action === "command.executed")).toMatchObject({ actor: "me" });
    // 결과 알림 + 되돌리기 단추
    expect(t.notes().some((n) => String(n.kind) === "command")).toBe(true);
    const u = await t.call("POST", `/commands/${w.run!.id}/undo`);
    expect(u.status).toBe(200);
    expect(t.rows()[0]).toMatchObject({ status: "undone" });
    expect(t.requests.filter((x) => x.method === "DELETE")).toHaveLength(1);
  });

  it("카드 거절 → failed + 「거절했어요」, 되돌리기 대상 아님", async () => {
    const t = await make();
    await t.commands.handle({ text: "내일 15:00 치과 넣어", via: "glass", wake: false });
    const [card] = t.core.ctx.repo.listApprovals({ status: "pending", limit: 10 });
    t.core.ctx.approvals.deny(card!.id);
    expect(t.rows()[0]).toMatchObject({ status: "failed", notice: "거절했어요" });
    expect(events(t)).toHaveLength(2);
    expect(t.calendarPosts()).toEqual([]);
    expect(t.core.ctx.repo.listAudit().find((e) => e.action === "command.failed")).toMatchObject({ actor: "me" });
    expect((await t.commands.handle({ text: "오토야 취소", via: "glass", wake: true })).status).toBe("nothing");
  });

  it("카드 만료 → failed + 「거절했어요」", async () => {
    const t = await make();
    await t.commands.handle({ text: "내일 15:00 치과 넣어", via: "glass", wake: false });
    const [card] = t.core.ctx.repo.listApprovals({ status: "pending", limit: 10 });
    t.core.ctx.approvals.close(card!.id, "expired", "timeout", "시험");
    expect(t.rows()[0]).toMatchObject({ status: "failed", notice: "거절했어요" });
  });

  it("승인했지만 실행 실패 → failed", async () => {
    const t = await make();
    await t.commands.handle({ text: "내일 15:00 고장 넣어", via: "glass", wake: false });
    const [card] = t.core.ctx.repo.listApprovals({ status: "pending", limit: 10 });
    const started = Date.now();
    await t.core.ctx.approvals.approve(card!.id);
    expect(Date.now() - started).toBeLessThan(3000);
    expect(t.rows()[0]).toMatchObject({ status: "failed", decided_by: "me" });
    expect(String(t.rows()[0]!.notice)).toContain("못 했어요");
    expect(events(t)).toHaveLength(2);
  });

  it("wake + 되돌릴 수 있는 쓰기는 카드 없이 실행되어 command.run 이 한 번만 나감", async () => {
    const t = await make();
    await t.commands.handle({ text: "오토야 내일 15:00 치과 넣어", via: "glass", wake: true });
    expect(t.rows()[0]).toMatchObject({ status: "done" });
    expect(events(t)).toHaveLength(1);
  });
});

describe("「오토야 취소」 30분 한도(F1-5)", () => {
  it("30분 넘은 done 은 말로 되돌리지 않고 안내, 알림 단추·API(id 지정)는 되돌림", async () => {
    const t = await make();
    const a = await t.commands.handle({ text: "오토야 내일 15:00 치과 넣어", via: "glass", wake: true });
    t.set("2026-12-08T10:31:00");
    const u = await t.commands.handle({ text: "오토야 취소", via: "glass", wake: true });
    expect(u.status).toBe("nothing");
    expect(u.notice).toBe("되돌릴 명령이 없어요 — 들은 것 화면에서 골라 주세요");
    expect(t.commands.get(a.run!.id)!.status).toBe("done");
    const api = await t.call("POST", `/commands/${a.run!.id}/undo`);
    expect(api.status).toBe(200);
    expect(t.commands.get(a.run!.id)!.status).toBe("undone");
  });
});


describe("목표 말·날짜 있는 읽기·기간 마감(H4-1)", () => {
  const workouts = (t: Awaited<ReturnType<typeof make>>) => t.core.ctx.services.get("records")!.list("workout", { limit: 100 });
  const todos = (t: Awaited<ReturnType<typeof make>>) => t.core.ctx.services.get("todos")!.listOpen({ limit: 100 });
  const goals = (t: Awaited<ReturnType<typeof make>>) => t.core.ctx.services.get("plan")!.list({ status: "all" });

  it("「오토야 이번 달 목표 러닝 60km 추가해줘」 → 운동 기록 줄이 아니라 이번 달 목표(세는 법은 초안 규칙 그대로), 알림에 세는 법 한 줄, 「오토야 취소」로 지움", async () => {
    const t = await make();
    const r = await t.commands.handle({ text: "오토야 이번 달 목표 러닝 60km 추가해줘", via: "phone", wake: true });
    expect(r.status).toBe("done");
    expect(r.run).toMatchObject({ action: "plan.goal_add", reversible: true, decidedBy: "wake" });
    // 기록·할 일로 새지 않는다
    expect(workouts(t)).toEqual([]);
    expect(t.core.ctx.repo.db.prepare("SELECT COUNT(*) AS n FROM record_lines").get()).toEqual({ n: 0 });
    expect(todos(t)).toEqual([]);
    const [g] = goals(t);
    expect(g).toMatchObject({ level: "month", periodStart: "2026-12-01", periodEnd: "2026-12-31", text: "러닝 60km", status: "active" });
    expect(g!.measure).toEqual(draftByRules("러닝 60km", "month")!.measure);
    expect(g!.measure).toMatchObject({ source: "workout", agg: "sum", field: "distance", target: 60, period: "month" });
    expect(r.notice).toBe(`이번 달 목표 「러닝 60km」 넣었어요 — ${g!.explain}`);
    expect(t.notes().at(-1)).toMatchObject({ kind: "command", title: r.notice });
    expect(JSON.parse(String(t.notes().at(-1)!.actions_json))).toEqual([{ action: "undo", title: "되돌리기", post: `/api/commands/${r.run!.id}/undo` }]);
    // 감사 로그: 기존 꼴(actor wake) + 계획 저장소의 plan.goal.create(actor command)
    expect(t.core.ctx.repo.listAudit().find((e) => e.action === "command.executed")).toMatchObject({ actor: "wake", target: "plan.goal_add", detail: { decided_by: "wake" } });
    expect(t.core.ctx.repo.listAudit().find((e) => e.action === "plan.goal.create")).toMatchObject({ actor: "command" });
    // 되돌리기 = 그 목표 지우기
    const u = await t.commands.handle({ text: "오토야 취소", via: "phone", wake: true });
    expect(u.status).toBe("undone");
    expect(u.notice).toBe("되돌렸어요 — 이번 달 목표 「러닝 60km」");
    expect(goals(t)).toEqual([]);
  });

  it("「올해 목표로 책 12권 읽기 추가해」·「이번 주 운동 3번 목표 추가」 → 할 일이 아니라 그 층 목표", async () => {
    const t = await make();
    const a = await t.commands.handle({ text: "오토야 올해 목표로 책 12권 읽기 추가해", via: "input", wake: true });
    const b = await t.commands.handle({ text: "오토야 이번 주 운동 3번 목표 추가", via: "input", wake: true });
    expect([a.run?.action, b.run?.action]).toEqual(["plan.goal_add", "plan.goal_add"]);
    expect(todos(t)).toEqual([]);
    const byText = Object.fromEntries(goals(t).map((g) => [g.text, g]));
    expect(byText["책 12권 읽기"]).toMatchObject({ level: "year", periodStart: "2026-01-01", periodEnd: "2026-12-31", measure: draftByRules("책 12권 읽기", "year")!.measure });
    expect(byText["운동 3번"]).toMatchObject({ level: "week", periodStart: "2026-12-07", periodEnd: "2026-12-13", measure: draftByRules("운동 3번", "week")!.measure });
    expect(b.notice).toBe("이번 주 목표 「운동 3번」 넣었어요 — 운동 기록 횟수, 월~일, 3번이면 달성");
  });

  it("층 말 없는 목표는 unknown(에이전트), 부름 없는 목표 말은 확인 카드, 「할 일」 낱말이 있으면 할 일", async () => {
    const t = await make();
    expect((await t.commands.handle({ text: "오토야 운동 3번 목표 추가", via: "input", wake: true })).status).toBe("unknown");
    expect((await t.commands.handle({ text: "오토야 이번 달 목표 러닝 60km", via: "input", wake: true })).status).toBe("unknown");
    expect(goals(t)).toEqual([]);
    expect(workouts(t)).toEqual([]);
    const heard = await t.commands.heard("이번 주 운동 3번 목표 추가", "glass");
    expect(heard).toBe("확인 카드를 올렸어요 — 이번 주 목표 만들기: 운동 3번");
    expect(goals(t)).toEqual([]);
    expect(t.core.ctx.repo.listApprovals({ limit: 10 })).toMatchObject([{ action: "plan.goal_add", status: "pending" }]);
    const m = await t.commands.handle({ text: "오토야 목표 달성 축하 메일 쓰기 할 일 추가", via: "input", wake: true });
    expect(m).toMatchObject({ status: "done", run: { action: "todos.add" } });
    expect(todos(t).map((x) => x.title)).toEqual(["목표 달성 축하 메일 쓰기"]);
  });

  it("「내일 할 일 뭐야」 → 내일 마감 열린 할 일만, 머리 글은 내일 날짜", async () => {
    const t = await make();
    const store = t.core.ctx.services.get("todos")!;
    store.create({ title: "가짜 오늘 일", dueDate: "2026-12-08" });
    store.create({ title: "가짜 내일 일", dueDate: "2026-12-09", dueTime: "10:00" });
    store.create({ title: "가짜 날짜 없는 일" });
    store.create({ title: "가짜 모레 일", dueDate: "2026-12-10" });
    const r = await t.commands.handle({ text: "오토야 내일 할 일 뭐야", via: "input", wake: true });
    expect(r.status).toBe("read");
    expect(r.text!.split("\n")[0]).toBe("내일(2026-12-09) 할 일 1개");
    expect(r.text).toContain("가짜 내일 일 — 마감 2026-12-09 10:00");
    expect(r.text).not.toMatch(/가짜 오늘 일|날짜 없는|모레/);
    expect(r.run).toMatchObject({ action: "todos.todo_list", summary: "내일 할 일 보기", args: { start: "2026-12-09", end: "2026-12-09" } });
    // 「이번 주 할 일」은 그 주(월~일) 마감인 것
    const w = await t.commands.handle({ text: "오토야 이번 주 할 일 알려줘", via: "input", wake: true });
    expect(w.text!.split("\n")[0]).toBe("이번 주(2026-12-07~2026-12-13) 할 일 3개");
    // 「오늘 할 일」은 예전 그대로(날짜 없음·밀린 것 포함)
    const today = await t.commands.handle({ text: "오토야 오늘 할 일 뭐야", via: "input", wake: true });
    expect(today.text).toMatch(/^오늘\(2026-12-08\) 할 일 2개/);
    // 못 읽는 날짜 말은 오늘로 줄이지 않는다
    expect((await t.commands.handle({ text: "오토야 어제 할 일 뭐였는지 알려줘", via: "input", wake: true })).status).toBe("unknown");
  });

  it("「이번 주 일정 알려줘」 → 오늘 하루가 아니라 그 주(월~일)를 읽는다", async () => {
    const t = await make();
    const r = await t.commands.handle({ text: "오토야 이번 주 일정 알려줘", via: "input", wake: true });
    expect(r.status).toBe("read");
    const get = t.requests.filter((x) => x.method === "GET" && x.url.includes("/calendar/v3/calendars/primary/events"));
    expect(get).toHaveLength(1);
    const q = new URL(get[0]!.url).searchParams;
    expect(q.get("timeMin")).toMatch(/^2026-12-07T00:00/);
    expect(q.get("timeMax")).toBe("2026-12-14T00:00:00+09:00"); // 끝날 포함(다음 날 0시 앞까지)
    expect(r.text).toContain("가짜 점심 약속");
    expect(r.run).toMatchObject({ summary: "이번 주 일정 보기", args: { start: "2026-12-07", end: "2026-12-13" } });
  });

  it("「이번 주 안에 보고서 내기 할 일 추가」 → 마감 그 주 일요일, 제목 「보고서 내기」", async () => {
    const t = await make();
    const r = await t.commands.handle({ text: "오토야 이번 주 안에 보고서 내기 할 일 추가", via: "input", wake: true });
    expect(r).toMatchObject({ status: "done", notice: "이번 주까지 할 일 「보고서 내기」 넣었어요" });
    expect(todos(t)).toMatchObject([{ title: "보고서 내기", dueDate: "2026-12-13" }]);
  });
});
