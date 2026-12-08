// 「오토야」 되돌릴 수 있는 쓰기 넓히기 시험(G1-5, O-14): todos.done·todos.link·candidates.accept·candidates.drop·
// google.calendar_update_event(참석자 없음)는 「오토야」면 카드 없이 실행되고 「오토야 취소」로 되돌려진다.
// 참석자 있는 일정 고치기·gmail_send 는 여전히 카드, wake 없는 쓰기도 카드. 실제 모듈 목록 + 가짜 Google fetch.
// 시계 고정(2026-12-08 화 KST), OTTO_BACKGROUND=off. 시험 자료는 가짜 이름.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { reversibleFor } from "../approvals/service.ts";
import { ACTION_RENAME_SESSION } from "../cc/service.ts";
import { KEYCHAIN_NAMES } from "../config.ts";
import { buildCore, type Core, type OttoModule } from "../core.ts";
import type { G2Service } from "../g2/service.ts";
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

/** 가짜 Google 일정: ev1 은 참석자 없음, ev2 는 참석자 있음. PATCH 는 몸을 합쳐 돌려준다 */
function fakeEvents() {
  const events: Record<string, Record<string, unknown>> = {
    ev1: { id: "ev1", summary: "가짜 치과", location: "가짜 의원", start: { dateTime: "2026-12-09T15:00:00+09:00", timeZone: "Asia/Seoul" }, end: { dateTime: "2026-12-09T16:00:00+09:00", timeZone: "Asia/Seoul" } },
    ev2: {
      id: "ev2",
      summary: "가짜 주간 회의",
      start: { dateTime: "2026-12-10T10:00:00+09:00" },
      end: { dateTime: "2026-12-10T11:00:00+09:00" },
      attendees: [{ email: "kim@example.com" }, { email: OWNER, self: true }],
    },
  };
  return events;
}

async function make(start = "2026-12-08T10:00:00") {
  let now = KST(start);
  const requests: Req[] = [];
  const events = fakeEvents();
  const fakeFetch = (async (url: string | URL, init?: RequestInit) => {
    const u = String(url);
    const body = String(init?.body ?? "");
    const method = init?.method ?? "GET";
    if (u.startsWith("https://oauth2.googleapis.com/token")) return Response.json({ access_token: "at", expires_in: 3600 });
    requests.push({ method, url: u, body });
    const m = /\/calendar\/v3\/calendars\/primary\/events\/([^/?]+)/.exec(u);
    if (m && events[m[1]!]) {
      const e = events[m[1]!]!;
      if (method === "GET") return Response.json(e);
      if (method === "PATCH") {
        const patch = JSON.parse(body) as Record<string, unknown>;
        for (const [k, v] of Object.entries(patch)) {
          if (v && typeof v === "object" && e[k] && typeof e[k] === "object") e[k] = { ...(e[k] as object), ...(v as object) };
          else e[k] = v;
        }
        return Response.json(e);
      }
    }
    return new Response("{}", { status: 404 });
  }) as typeof fetch;

  const fakeG2: OttoModule = {
    name: "g2",
    setup(ctx) {
      ctx.services.provide("g2", { notice: () => {} } as unknown as G2Service);
    },
  };
  const dir = mkdtempSync(path.join(tmpdir(), "otto-commands-rev-"));
  core = await buildCore({
    env: { OTTO_DATA_DIR: dir, OTTO_SECRETS: "memory", OTTO_TEST_MODE: "1", OTTO_ACCESS: "off", OTTO_BACKGROUND: "off", OTTO_OWNER_EMAIL: OWNER, OTTO_POLICY_FILE: path.join(dir, "policy.yaml") },
    modules: MODULES.filter((m) => m.name !== "mcp").map((m) => (m.name === "google" ? createGoogleModule({ fetch: fakeFetch }) : m.name === "g2" ? fakeG2 : m)),
    now: () => now,
    pushSender: async () => {},
    log: () => {},
  });
  const c = core;
  const google = c.ctx.services.get("google")!;
  await google.auth.setClient("123-abc.apps.googleusercontent.com", "sec");
  await c.ctx.secrets.set(KEYCHAIN_NAMES.googleOauthGrant, JSON.stringify({ refreshToken: "rt", email: OWNER, scopes: [], connectedAt: "2026-12-08T00:00:00.000Z" }));
  const commands = c.ctx.services.get("commands")!;
  const agent = c.ctx.services.get("agent")!;
  const thread = c.ctx.repo.createThread("시험");
  /** 에이전트 도구 부르기. wake 를 주면 「오토야」 턴 */
  const invoke = (group: string, name: string, args: unknown, wake?: string) =>
    agent.tools.invoke(
      group,
      name,
      args,
      { threadId: thread.id, wake: () => (wake ? { utterance: wake, via: "glass" as const } : null) },
      { approvals: c.ctx.approvals, wakeWrite: (a, p, cx) => commands.wakeWrite(a, p, cx) },
    );
  const rows = () => c.ctx.repo.db.prepare("SELECT * FROM command_runs ORDER BY id").all() as Record<string, unknown>[];
  const pending = () => c.ctx.repo.listApprovals({ status: "pending", limit: 20 });
  const audit = (action: string) => c.ctx.repo.listAudit().filter((e) => e.action === action);
  const undoLast = () => commands.handle({ text: "오토야 취소", via: "glass", wake: true });
  return { core: c, commands, invoke, rows, pending, audit, undoLast, requests, events, set: (s: string) => void (now = KST(s)) };
}

/** 바로 실행된 행 하나: done·reversible 1·decided_by wake, 감사 로그 command.executed(actor wake) */
function expectWakeDone(t: Awaited<ReturnType<typeof make>>, action: string) {
  const row = t.rows().at(-1)!;
  expect(row).toMatchObject({ action, status: "done", reversible: 1, wake: 1, decided_by: "wake" });
  expect(t.pending()).toEqual([]);
  expect(t.audit("command.executed").find((e) => (e.detail as { runId?: unknown }).runId === row.id)).toMatchObject({ actor: "wake", target: action, detail: { decided_by: "wake" } });
  return row;
}

/** 되돌린 행: undone, 감사 로그 command.undone */
function expectUndone(t: Awaited<ReturnType<typeof make>>, id: unknown) {
  const row = t.rows().find((r) => r.id === id)!;
  expect(row.status).toBe("undone");
  expect(row.undone_at).not.toBeNull();
  expect(t.audit("command.undone").find((e) => (e.detail as { runId?: unknown }).runId === id)).toMatchObject({ actor: "wake" });
}

describe("「오토야」 + 할 일 끝냄·묶기 → 바로 실행·되돌리기", () => {
  it("todos.done: 카드 없이 끝냄, 「오토야 취소」로 다시 open", async () => {
    const t = await make();
    const todos = t.core.ctx.services.get("todos")!;
    const { todo } = todos.create({ title: "우유 사기" });
    const res = await t.invoke("todos", "todo_done", { id: todo.id }, "오토야 우유 사기 끝냈어");
    expect(res.content[0]!.text).toContain("바로 실행");
    expect(todos.get(todo.id)!.status).toBe("done");
    const row = expectWakeDone(t, "todos.done");
    expect(t.audit("todos.done").map((e) => e.target)).toEqual([`todo:${todo.id}`]);

    const u = await t.undoLast();
    expect(u.status).toBe("undone");
    expect(u.run!.id).toBe(row.id);
    expect(todos.get(todo.id)!).toMatchObject({ status: "open", doneAt: null });
    expectUndone(t, row.id);
    expect(t.audit("todos.reopened").map((e) => e.actor)).toEqual(["wake"]);
  });

  it("todos.done 반복 할 일: 이번에 생긴 다음 것은 지우고 다시 open, 버렸던 할 일은 다시 버림으로", async () => {
    const t = await make();
    const todos = t.core.ctx.services.get("todos")!;
    const { todo } = todos.create({ title: "가짜 화분 물 주기", repeat: "daily", dueDate: "2026-12-08" });
    await t.invoke("todos", "todo_done", { id: todo.id }, "오토야 화분 물 줬어");
    const next = todos.listOpen().find((x) => x.repeatFrom === todo.id)!;
    expect(next).toBeTruthy();
    await t.undoLast();
    expect(todos.get(todo.id)!.status).toBe("open");
    expect(todos.get(next.id)).toBeNull();
    // 다시 끝내면 다음 것이 다시 하나
    todos.complete(todo.id);
    expect(todos.listOpen().filter((x) => x.repeatFrom === todo.id)).toHaveLength(1);

    const { todo: d } = todos.create({ title: "가짜 버린 일" });
    todos.drop(d.id);
    await t.invoke("todos", "todo_done", { id: d.id }, "오토야 그거 끝냈어");
    expect(todos.get(d.id)!.status).toBe("done");
    await t.undoLast();
    expect(todos.get(d.id)!.status).toBe("dropped");
  });

  it("todos.link: 카드 없이 프로젝트에 묶고, 되돌리면 앞 프로젝트로", async () => {
    const t = await make();
    const todos = t.core.ctx.services.get("todos")!;
    const projects = t.core.ctx.services.get("projects")!;
    const a = projects.create({ name: "가짜 이사", by: "user" });
    const b = projects.create({ name: "가짜 여행", by: "user" });
    const { todo } = todos.create({ title: "견적 받기", projectId: a.id });
    const res = await t.invoke("todos", "todo_link", { id: todo.id, project: b.id }, "오토야 견적 받기 여행 프로젝트로 옮겨");
    expect(res.content[0]!.text).toContain("바로 실행");
    expect(todos.get(todo.id)!.projectId).toBe(b.id);
    const row = expectWakeDone(t, "todos.link");
    await t.undoLast();
    expect(todos.get(todo.id)!.projectId).toBe(a.id);
    expectUndone(t, row.id);

    // 앞에 프로젝트가 없었으면 되돌리기가 뗀다
    const { todo: n } = todos.create({ title: "가짜 짐 싸기" });
    await t.invoke("todos", "todo_link", { id: n.id, project: b.id }, "오토야 짐 싸기 여행에 묶어");
    expect(todos.get(n.id)!.projectId).toBe(b.id);
    await t.undoLast();
    expect(todos.get(n.id)!.projectId).toBeNull();
  });
});

describe("「오토야」 + 후보 넣기·버리기 → 바로 실행·되돌리기", () => {
  it("candidates.accept(할 일 후보): 할 일이 생기고, 되돌리면 그 할 일은 지워지고 후보는 pending", async () => {
    const t = await make();
    const cands = t.core.ctx.services.get("candidates")!;
    const todos = t.core.ctx.services.get("todos")!;
    const { candidate } = cands.add({ kind: "todo", text: "가짜 견적서 보내기" });
    const res = await t.invoke("candidates", "candidate_accept", { id: candidate.id }, "오토야 그 후보 넣어");
    expect(res.content[0]!.text).toContain("바로 실행");
    const after = cands.get(candidate.id)!;
    expect(after.status).toBe("accepted");
    const todoId = after.todoId!;
    expect(todos.get(todoId)!.title).toBe("가짜 견적서 보내기");
    const row = expectWakeDone(t, "candidates.accept");

    await t.undoLast();
    expect(cands.get(candidate.id)!).toMatchObject({ status: "pending", todoId: null, decidedAt: null });
    expect(todos.get(todoId)).toBeNull();
    expectUndone(t, row.id);
    expect(t.audit("candidates.reopened")).toHaveLength(1);
    // 다시 넣을 수 있다
    await cands.accept(candidate.id);
    expect(cands.get(candidate.id)!.status).toBe("accepted");
  });

  it("candidates.accept(기록 후보): 한 줄이 들어가고, 되돌리면 그 줄은 undone·후보는 pending", async () => {
    const t = await make();
    const cands = t.core.ctx.services.get("candidates")!;
    const records = t.core.ctx.services.get("records")!;
    const { candidate } = cands.add({ kind: "record", text: "점심 김치찌개 12,000원" });
    await t.invoke("candidates", "candidate_accept", { id: candidate.id }, "오토야 그거 기록에 넣어");
    const lineId = cands.get(candidate.id)!.recordLineId!;
    expect(records.getLine(lineId)!.status).toBe("applied");
    expectWakeDone(t, "candidates.accept");
    await t.undoLast();
    expect(records.getLine(lineId)!.status).toBe("undone");
    expect(cands.get(candidate.id)!).toMatchObject({ status: "pending", recordLineId: null });
  });

  it("candidates.drop: 카드 없이 버리고, 되돌리면 pending", async () => {
    const t = await make();
    const cands = t.core.ctx.services.get("candidates")!;
    const { candidate } = cands.add({ kind: "promise", text: "가짜 금요일 저녁 약속" });
    const res = await t.invoke("candidates", "candidate_drop", { id: candidate.id }, "오토야 그 후보 버려");
    expect(res.content[0]!.text).toContain("바로 실행");
    expect(cands.get(candidate.id)!.status).toBe("dropped");
    const row = expectWakeDone(t, "candidates.drop");
    await t.undoLast();
    expect(cands.get(candidate.id)!).toMatchObject({ status: "pending", decidedAt: null });
    expectUndone(t, row.id);
  });
});

describe("「오토야」 + 일정 고치기", () => {
  it("참석자 없는 일정: 카드 없이 PATCH(sendUpdates none), 되돌리면 앞 값으로 다시 PATCH", async () => {
    const t = await make();
    const res = await t.invoke("google", "calendar_update_event", { event_id: "ev1", start: "2026-12-09T17:00", title: "가짜 치과 검진" }, "오토야 내일 치과 5시로 옮겨");
    expect(res.content[0]!.text).toContain("바로 실행");
    expect(t.events.ev1).toMatchObject({ summary: "가짜 치과 검진", start: { dateTime: expect.stringMatching(/^2026-12-09T17:00/) } });
    const row = expectWakeDone(t, "google.calendar_update_event");
    const patches = () => t.requests.filter((r) => r.method === "PATCH");
    expect(patches()).toHaveLength(1);
    expect(patches()[0]!.url).toContain("sendUpdates=none");

    await t.undoLast();
    expect(patches()).toHaveLength(2);
    expect(patches()[1]!.url).toContain("sendUpdates=none");
    // 바꾼 칸만 앞 값으로(장소는 건드리지 않음)
    expect(JSON.parse(patches()[1]!.body)).toEqual({
      summary: "가짜 치과",
      start: { dateTime: "2026-12-09T15:00:00+09:00", timeZone: "Asia/Seoul", date: null },
      end: { dateTime: "2026-12-09T16:00:00+09:00", timeZone: "Asia/Seoul", date: null },
    });
    expect(t.events.ev1).toMatchObject({ summary: "가짜 치과", location: "가짜 의원", start: { dateTime: "2026-12-09T15:00:00+09:00" } });
    expectUndone(t, row.id);
  });

  it("참석자 있는 일정 고치기는 「오토야」여도 확인 카드(asked), Google 에 쓰지 않음", async () => {
    const t = await make();
    const res = await t.invoke("google", "calendar_update_event", { event_id: "ev2", start: "2026-12-10T14:00" }, "오토야 회의 2시로 옮겨");
    expect(res.content[0]!.text).toContain("확인 카드");
    expect(t.requests.filter((r) => r.method === "PATCH")).toEqual([]);
    expect(t.pending()).toHaveLength(1);
    expect(t.rows()[0]).toMatchObject({ action: "google.calendar_update_event", status: "asked", reversible: 0, wake: 1 });
    expect((await t.undoLast()).status).toBe("nothing");
  });
});

describe("확인 카드로 남는 것", () => {
  it("gmail_send 는 「오토야」여도 카드(asked)", async () => {
    const t = await make();
    const res = await t.invoke("google", "gmail_send", { to: "kim@example.com", subject: "가짜 회의 자료", body: "가짜 본문" }, "오토야 김 대리한테 메일 보내");
    expect(res.content[0]!.text).toContain("확인 카드");
    expect(t.rows()[0]).toMatchObject({ action: "google.gmail_send", status: "asked", reversible: 0 });
    expect(t.requests.filter((r) => r.url.includes("gmail"))).toEqual([]);
  });

  it("wake 없는 쓰기(todo_done·candidate_drop·일정 고치기)는 예전처럼 카드", async () => {
    const t = await make();
    const todos = t.core.ctx.services.get("todos")!;
    const cands = t.core.ctx.services.get("candidates")!;
    const { todo } = todos.create({ title: "가짜 빨래하기" });
    const { candidate } = cands.add({ kind: "todo", text: "가짜 서류 정리" });
    await t.invoke("todos", "todo_done", { id: todo.id });
    await t.invoke("candidates", "candidate_drop", { id: candidate.id });
    await t.invoke("google", "calendar_update_event", { event_id: "ev1", title: "가짜 바뀐 제목" });
    expect(t.pending().map((a) => a.action).sort()).toEqual(["candidates.drop", "google.calendar_update_event", "todos.done"]);
    expect(todos.get(todo.id)!.status).toBe("open");
    expect(cands.get(candidate.id)!.status).toBe("pending");
    expect(t.requests.filter((r) => r.method === "PATCH")).toEqual([]);
    expect(t.rows()).toEqual([]);
    // 말 명령(부름 없음)으로 감지된 것도 카드
    const r = await t.commands.handle({ text: "내일 할 일 우유 사기 넣어", via: "glass", wake: false });
    expect(r.status).toBe("asked");
  });

  it("세션 이름 바꾸기: 앞 이름이 있을 때만 되돌릴 수 있음(undo 는 앞 이름으로 /rename)", async () => {
    const t = await make();
    const reg = t.core.ctx.approvals.action(ACTION_RENAME_SESSION)!;
    expect(reversibleFor(reg, { host: "mbp", sessionId: "s1", name: "새 이름", prevName: "옛 이름" })).toBe(true);
    expect(reversibleFor(reg, { host: "mbp", sessionId: "s1", name: "새 이름", prevName: null })).toBe(false);
    expect(reversibleFor(reg, { host: "mbp", sessionId: "s1", name: "새 이름" })).toBe(false);
    const cc = t.core.ctx.services.get("cc")!;
    const calls: unknown[] = [];
    cc.renameSession = async (host, sessionId, name, actor) => {
      calls.push({ host, sessionId, name, actor });
      return { ok: true };
    };
    expect(await reg.undo!({ host: "mbp", sessionId: "s1", name: "새 이름", prevName: "옛 이름" }, { text: "" })).toContain("옛 이름");
    expect(calls).toEqual([{ host: "mbp", sessionId: "s1", name: "옛 이름", actor: "core" }]);
  });
});

describe("선언", () => {
  it("되돌릴 수 있는 쓰기 행동 목록(넓힌 뒤) — 나머지는 카드", async () => {
    const t = await make();
    const all = t.core.ctx.approvals.listActions().filter((a) => a.kind === "write").map((a) => a.id);
    const declared = all.filter((id) => {
      const r = t.core.ctx.approvals.action(id)!;
      return !!r.reversible && !!r.undo;
    });
    expect(declared.sort()).toEqual(
      [
        "candidates.accept",
        "candidates.drop",
        "claude_code.rename_session",
        "google.calendar_create_event",
        "google.calendar_update_event",
        "google.tasks_complete_task",
        "google.tasks_create_task",
        "google.tasks_update_task",
        // 목표 만들기(H4-1 — 되돌리기 = 그 목표 지우기)
        "plan.goal_add",
        "projects.create",
        "records.line",
        "todos.add",
        "todos.done",
        "todos.link",
      ].sort(),
    );
    // 묻는 것으로 남는 대표(되돌릴 수 없음)
    for (const id of ["google.gmail_send", "google.gmail_send_draft", "google.drive_share_file", "google.drive_unshare", "google.calendar_delete_event", "google.tasks_delete_task", "claude_code.send_prompt", "claude_code.start_session"]) {
      const r = t.core.ctx.approvals.action(id);
      if (r) expect(reversibleFor(r, {})).toBe(false);
    }
  });
});
