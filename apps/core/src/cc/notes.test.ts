// 세션 메모장(2026-11-02, research/2026-11-02-세션-메모/지시문-구현.md N2·N3·N4): DB v20 · 메모 API · 세션 목록 openNotes.
// 진짜 relay·모델은 쓰지 않는다 — 세션은 DB 에 바로 넣는다.
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { CcPolicyFile, type CcSession } from "@otto/connector-claude-code";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ApprovalService } from "../approvals/service.ts";
import { ccRoutes } from "../api/cc.ts";
import { ccNoteRoutes, NOTE_MAX } from "../api/cc-notes.ts";
import { migrate, MIGRATIONS, openDb } from "../db/db.ts";
import { Repo, type CcNote } from "../db/repo.ts";
import { EventBus } from "../events/bus.ts";
import { MemorySecrets } from "../memory-secrets.ts";
import { PolicyFile } from "../policy/policy.ts";
import { PushService } from "../push/service.ts";
import { RelayHub } from "./hub.ts";
import { CcService } from "./service.ts";

const A = "0b8f6a8e-1c2d-4e5f-8a9b-0c1d2e3f4a5b";
const B = "1b8f6a8e-1c2d-4e5f-8a9b-0c1d2e3f4a5b";
const C = "2b8f6a8e-1c2d-4e5f-8a9b-0c1d2e3f4a5b";
const T = (s: number) => new Date(Date.UTC(2026, 10, 2, 3, 0, s)).toISOString();

const session = (sessionId: string, o: Partial<CcSession> = {}): CcSession => ({
  host: "mbp",
  sessionId,
  pane: "w1:p1",
  tabId: null,
  title: "",
  cwd: "/p/momo",
  state: "waiting_input",
  stateAt: new Date().toISOString(),
  lastPrompt: null,
  lastPromptAt: null,
  lastMessage: null,
  lastMessageAt: null,
  lastError: null,
  viaHerdr: true,
  startedAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
  endedAt: null,
  ...o,
});

describe("DB v20 — cc_notes", () => {
  it("v19 DB 를 올리면 세션 행은 그대로, 메모 표가 생기고 core 를 다시 열어도 메모가 남는다", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "momo-notes-"));
    try {
      const file = path.join(dir, "momo.db");
      const db = new DatabaseSync(file);
      db.exec(MIGRATIONS.slice(0, 19).join("\n"));
      db.exec("PRAGMA user_version = 19");
      db.close();
      const repo1 = new Repo(openDb(file));
      repo1.putCcSession(session(A, { state: "ended", endedAt: T(0) }));
      const n = repo1.addCcNote({ host: "mbp", sessionId: A, cwd: "/p/momo", workspace: "momo", text: "다음에 할 일" }, T(1));
      expect(n).toEqual({ id: n.id, host: "mbp", sessionId: A, cwd: "/p/momo", workspace: "momo", text: "다음에 할 일", createdAt: T(1), updatedAt: T(1), doneAt: null, sentAt: null });
      // 다시 연다(core 재시작)
      const db2 = openDb(file);
      expect((db2.prepare("PRAGMA user_version").get() as { user_version: number }).user_version).toBe(MIGRATIONS.length);
      expect(MIGRATIONS.length).toBeGreaterThanOrEqual(20);
      const repo2 = new Repo(db2);
      expect(repo2.listCcNotes("mbp", A)).toEqual([n]);
      expect(repo2.getCcSession("mbp", A)).toMatchObject({ state: "ended" });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("v20 은 새 표만 더한다(옛 core 가 몰라도 도는 모양 — ALTER·DROP 없음)", () => {
    const v20 = MIGRATIONS[19]!;
    expect(v20).toContain("CREATE TABLE cc_notes");
    expect(v20).not.toMatch(/\bALTER\b|\bDROP\b/);
    const db = new DatabaseSync(":memory:");
    migrate(db);
    expect(db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'cc_notes'").get()).toBeTruthy();
  });

  it("차례 · 끝냄/되살림 · 보냄 · 폴더별 · 수 · 옮기기 · 지우기", () => {
    const repo = new Repo(openDb(":memory:"));
    const add = (sessionId: string, text: string, at: string, cwd = "/p/momo") => repo.addCcNote({ host: "mbp", sessionId, cwd, workspace: "momo", text }, at);
    const a1 = add(A, "a1", T(1));
    const a2 = add(A, "a2", T(2));
    const a3 = add(A, "a3", T(3));
    const b1 = add(B, "b1", T(4));
    add(C, "c1", T(5), "/p/other");
    repo.updateCcNote(a1.id, { done: true }, T(10));
    expect(repo.listCcNotes("mbp", A).map((n) => n.text)).toEqual(["a3", "a2", "a1"]);
    expect(repo.getCcNote(a1.id)).toMatchObject({ doneAt: T(10), updatedAt: T(10) });
    // 이미 끝낸 것을 다시 끝내도 끝낸 때는 그대로
    repo.updateCcNote(a1.id, { done: true }, T(11));
    expect(repo.getCcNote(a1.id)!.doneAt).toBe(T(10));
    repo.updateCcNote(a2.id, { done: true }, T(12));
    expect(repo.listCcNotes("mbp", A).map((n) => n.text)).toEqual(["a3", "a2", "a1"]);
    repo.updateCcNote(a2.id, { done: false, text: "a2 고침" }, T(13));
    expect(repo.getCcNote(a2.id)).toMatchObject({ text: "a2 고침", doneAt: null });
    expect(repo.updateCcNote(a3.id, { sent: true }, T(14))).toMatchObject({ sentAt: T(14), text: "a3", doneAt: null });
    expect(repo.updateCcNote(9999, { done: true })).toBeUndefined();
    // 같은 폴더 다른 세션: 안 끝낸 것만
    expect(repo.listCcNotesInFolder("mbp", "/p/momo", B).map((n) => n.text)).toEqual(["a3", "a2 고침"]);
    expect(repo.listCcNotesInFolder("mbp", "/p/momo", A).map((n) => n.text)).toEqual(["b1"]);
    expect(Object.fromEntries(repo.countOpenCcNotes())).toEqual({ [`mbp/${A}`]: 2, [`mbp/${B}`]: 1, [`mbp/${C}`]: 1 });
    expect(repo.moveCcNote(b1.id, { host: "mbp", sessionId: A, cwd: "/p/momo", workspace: "momo-2" }, T(20))).toMatchObject({ sessionId: A, workspace: "momo-2", updatedAt: T(20) });
    expect(Object.fromEntries(repo.countOpenCcNotes())).toEqual({ [`mbp/${A}`]: 3, [`mbp/${C}`]: 1 });
    expect(repo.deleteCcNote(b1.id)).toBe(true);
    expect(repo.deleteCcNote(b1.id)).toBe(false);
  });
});

// ── API ─────────────────────────────

let dir: string;
let repo: Repo;
let bus: EventBus;
let hub: RelayHub;
let cc: CcService;

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "momo-notes-api-"));
  writeFileSync(path.join(dir, "policy.yaml"), "auto_approve: []\n");
  writeFileSync(path.join(dir, "cc.yaml"), "auto_allow:\n  tools: [Read]\n");
  repo = new Repo(openDb(":memory:"));
  bus = new EventBus(repo);
  hub = new RelayHub(repo, () => {});
  const approvals = new ApprovalService({ repo, bus, policy: new PolicyFile(path.join(dir, "policy.yaml")) });
  cc = new CcService({ repo, bus, hub, approvals, policy: new CcPolicyFile(path.join(dir, "cc.yaml")) });
  repo.putCcSession(session(A));
  repo.putCcSession(session(B, { state: "ended", endedAt: new Date().toISOString() }));
  repo.putCcSession(session(C, { cwd: "/p/other" }));
});

afterEach(() => {
  hub.close();
  rmSync(dir, { recursive: true, force: true });
});

const notes = () => ccNoteRoutes({ repo, bus, cc });
const json = (method: string, body: unknown) => ({ method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const post = async (sid: string, text: unknown) => notes().request(`/cc/sessions/mbp/${sid}/notes`, json("POST", { text }));
const events = () => repo.eventsAfter(0).filter((e) => e.type === "cc.notes_updated").map((e) => e.data);
const audits = () => repo.listAudit(100).map((a) => a.action);

describe("메모 API", () => {
  it("쓰기: 글을 다듬어 저장하고 세션 폴더를 같이 둔다. 빈 글·2000자 넘음은 400(한국어), 모르는 세션 404. 감사 로그 없음, 이벤트 있음", async () => {
    const r = await post(A, "  다음엔 테스트 정리  ");
    expect(r.status).toBe(201);
    const { note } = (await r.json()) as { note: CcNote };
    expect(note).toMatchObject({ host: "mbp", sessionId: A, cwd: "/p/momo", text: "다음엔 테스트 정리", doneAt: null, sentAt: null });
    expect(await post(A, "x".repeat(NOTE_MAX))).toHaveProperty("status", 201);
    const long = await post(A, "x".repeat(NOTE_MAX + 1));
    expect(long.status).toBe(400);
    expect(((await long.json()) as { message: string }).message).toBe("메모는 2,000자까지 쓸 수 있습니다");
    const empty = await post(A, "   ");
    expect(empty.status).toBe(400);
    expect(((await empty.json()) as { message: string }).message).toBe("메모 글이 비었습니다");
    expect((await post("0b8f6a8e-1c2d-4e5f-8a9b-000000000000", "x")).status).toBe(404);
    expect((await post("not-a-session", "x")).status).toBe(400);
    expect(events()).toEqual([
      { host: "mbp", sessionId: A },
      { host: "mbp", sessionId: A },
    ]);
    expect(audits().filter((a) => a.startsWith("cc.note"))).toEqual([]);
  });

  it("끝난 세션에도 쓸 수 있고, 목록: 이 세션 것 + 같은 폴더 다른 세션(끝난 것 포함)의 안 끝낸 것", async () => {
    await post(A, "a 할 일");
    await post(B, "b 아이디어");
    await post(C, "다른 폴더");
    const bDone = (await ((await post(B, "b 끝낸 것")).json())) as { note: CcNote };
    await notes().request(`/cc/notes/${bDone.note.id}`, json("PATCH", { done: true }));
    const got = (await (await notes().request(`/cc/sessions/mbp/${A}/notes`)).json()) as { notes: CcNote[]; others: CcNote[] };
    expect(got.notes.map((n) => n.text)).toEqual(["a 할 일"]);
    expect(got.others.map((n) => [n.sessionId, n.text])).toEqual([[B, "b 아이디어"]]);
    // 모르는 세션: 남은 메모만, others 없음
    const gone = (await (await notes().request("/cc/sessions/mbp/0b8f6a8e-1c2d-4e5f-8a9b-000000000000/notes")).json()) as { notes: CcNote[]; others: CcNote[] };
    expect(gone).toEqual({ notes: [], others: [] });
  });

  it("고치기·했음·되살림·보냄·지우기 — 없는 메모 404, 바꿀 것 없음 400", async () => {
    const { note } = (await (await post(A, "처음")).json()) as { note: CcNote };
    const patch = async (body: unknown, id = note.id) => notes().request(`/cc/notes/${id}`, json("PATCH", body));
    expect(((await (await patch({ text: "고침" })).json()) as { note: CcNote }).note.text).toBe("고침");
    expect(((await (await patch({ done: true })).json()) as { note: CcNote }).note.doneAt).not.toBeNull();
    expect(((await (await patch({ done: false })).json()) as { note: CcNote }).note.doneAt).toBeNull();
    expect(((await (await patch({ sent: true })).json()) as { note: CcNote }).note.sentAt).not.toBeNull();
    expect((await patch({})).status).toBe(400);
    expect((await patch({ text: "x".repeat(NOTE_MAX + 1) })).status).toBe(400);
    expect((await patch({ done: true }, 9999)).status).toBe(404);
    expect((await patch({ done: true }, 0)).status).toBe(400);
    expect((await notes().request(`/cc/notes/${note.id}`, { method: "DELETE" })).status).toBe(200);
    expect((await notes().request(`/cc/notes/${note.id}`, { method: "DELETE" })).status).toBe(404);
    expect(repo.listCcNotes("mbp", A)).toEqual([]);
  });

  it("옮기기: 끝난 세션 메모를 이 세션으로(세션 ID·폴더가 바뀜, 두 세션 다 이벤트). 모르는 세션 404, 다른 호스트 409", async () => {
    const { note } = (await (await post(B, "이어서 할 일")).json()) as { note: CcNote };
    const move = async (body: unknown) => notes().request(`/cc/notes/${note.id}/move`, json("POST", body));
    const r = await move({ host: "mbp", sessionId: A });
    expect(r.status).toBe(200);
    expect(((await r.json()) as { note: CcNote }).note).toMatchObject({ sessionId: A, cwd: "/p/momo", text: "이어서 할 일" });
    expect(events().slice(-2)).toEqual([
      { host: "mbp", sessionId: B },
      { host: "mbp", sessionId: A },
    ]);
    expect((await move({ host: "mbp", sessionId: "0b8f6a8e-1c2d-4e5f-8a9b-000000000000" })).status).toBe(404);
    expect((await move({ host: "work", sessionId: A })).status).toBe(409);
    expect((await move({ host: "mbp", sessionId: "x" })).status).toBe(400);
  });
});

describe("세션 목록 openNotes(N4)", () => {
  it("안 끝낸 메모 수를 세션마다(0 이면 칸 없음) — 끝난 세션 줄에도", async () => {
    await post(A, "1");
    await post(A, "2");
    const { note } = (await (await post(B, "끝난 세션 메모")).json()) as { note: CcNote };
    await post(C, "끝낼 것");
    const c1 = repo.listCcNotes("mbp", C)[0]!;
    repo.updateCcNote(c1.id, { done: true });
    const routes = ccRoutes({ repo, bus, cc, hub });
    const body = (await (await routes.request("/cc/sessions")).json()) as { sessions: { sessionId: string; openNotes?: number }[] };
    const by = new Map(body.sessions.map((s) => [s.sessionId, s]));
    expect(by.get(A)!.openNotes).toBe(2);
    expect(by.get(B)!.openNotes).toBe(1);
    expect(by.get(C)).not.toHaveProperty("openNotes");
    expect(note.sessionId).toBe(B);
  });
});
