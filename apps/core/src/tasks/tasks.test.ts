import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { migrate, MIGRATIONS } from "../db/db.ts";
import { asideRoutes } from "../api/aside.ts";
import {
  parseAccounts,
  parseHostProfiles,
  parseSessions,
  profilesOf,
  RealAsideCli,
  replResult,
  type Account,
  type AsideCli,
  type AsideInspect,
  type AsideProfiles,
  type AsideSessionInfo,
  type AsideTurn,
  type ReplResult,
} from "./aside-cli.ts";
import { parseTranscript } from "./transcript.ts";
import { DEFAULT_MODEL, findProfile, MasterService, MAX_ASSIGN, plain, profileId, systemPrompt, type Llm, type LlmMessage } from "./master.ts";
import { ASIDE_GONE, asideImagePath, isSessionGone, progressOf, TaskService, titleOf } from "./service.ts";

/** 가짜 Aside: 부른 것을 적고, 시험이 정한 답을 준다 */
class FakeCli implements AsideCli {
  calls: string[] = [];
  turnResult: (kind: "exec" | "resume", prompt: string) => Promise<AsideTurn> = async () => ({ id: "ses_1", outcome: "completed", answer: "답", error: null });
  inspects: AsideInspect[] = [];
  lastInspect: AsideInspect = { status: "idle", answer: null, error: null, title: "Aside 제목" };
  replResult: ReplResult = { ok: true, output: "안녕 2", error: null, ms: 14 };
  killed = 0;
  /** 계정을 넘긴 호출 「명령 → 계정」 */
  accounts: string[] = [];
  profileList: AsideProfiles = {
    profiles: [
      { account: `u0:${P0}`, label: "첫째 (first01)", email: "a@x", connected: true },
      { account: `u2:${P2}`, label: "둘째 (two)", email: "b@x", connected: true },
      { account: `u1:${P1}`, label: "Profile 4", email: "c@x", connected: false },
    ],
    defaultAccount: `u0:${P0}`,
  };
  private acc(what: string, a: Account | undefined) {
    if (a) this.accounts.push(`${what} ${a.slice(0, 2)}`);
  }
  async profiles() {
    this.calls.push("profiles");
    return this.profileList;
  }
  /** 계정 → 세션 목록 */
  sessionList = new Map<string, AsideSessionInfo[]>();
  async sessions(account: Account) {
    this.calls.push(`sessions ${account?.slice(0, 2)}`);
    return this.sessionList.get(account ?? "") ?? [];
  }
  async exec(prompt: string, waitSec: number, account?: Account) {
    this.acc("exec", account);
    this.calls.push(`exec ${waitSec} ${prompt}`);
    return this.turnResult("exec", prompt);
  }
  async resume(id: string, prompt: string, waitSec: number, account?: Account) {
    this.acc("resume", account);
    this.calls.push(`resume ${id} ${waitSec} ${prompt}`);
    return this.turnResult("resume", prompt);
  }
  async inspect(id: string, account?: Account) {
    this.acc("inspect", account);
    this.calls.push(`inspect ${id}`);
    const x = this.inspects.shift();
    if (x) this.lastInspect = x;
    return this.lastInspect;
  }
  async steer(id: string, prompt: string, account?: Account) {
    this.acc("steer", account);
    this.calls.push(`steer ${id} ${prompt}`);
  }
  async stop(id: string, account?: Account) {
    this.acc("stop", account);
    this.calls.push(`stop ${id}`);
    this.lastInspect = { ...this.lastInspect, status: "idle" };
  }
  async archive(id: string) {
    this.calls.push(`archive ${id}`);
  }
  async repl(file: string, account?: Account) {
    this.acc("repl", account);
    this.calls.push(`repl ${fs.readFileSync(file, "utf8")}`);
    return this.replResult;
  }
  killAll() {
    this.killed++;
  }
}

const P0 = "aaaaaaaa-0000-4000-8000-000000000000";
const P1 = "bbbbbbbb-1111-4111-8111-111111111111";
const P2 = "cccccccc-2222-4222-8222-222222222222";

let tmp: string;
beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "otto-tasks-"));
});
afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

function make(over: Partial<ConstructorParameters<typeof TaskService>[0]> = {}) {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  migrate(db);
  const cli = new FakeCli();
  const events: { type: string; data: unknown }[] = [];
  const audits: { actor: string; action: string; detail: unknown }[] = [];
  const svc = new TaskService({
    db,
    cli,
    publish: (type, data) => events.push({ type, data }),
    audit: (actor, action, _t, detail) => audits.push({ actor, action, detail }),
    pollMs: 5,
    tmpDir: path.join(tmp, "run"),
    home: tmp,
    syncEveryMs: 0,
    ...over,
  });
  return { db, cli, svc, events, audits };
}

describe("맡긴 일 대화", () => {
  it("5초 안에 끝나면 바로 답, 제목은 Aside 것, 감사 로그엔 길이만", async () => {
    const { svc, cli, audits, events } = make();
    const c = svc.start("example.com 제목 알려 줘");
    expect(c.status).toBe("running");
    expect(c.title).toBe("example.com 제목 알려 줘");
    await vi.waitFor(() => expect(svc.chat(c.id)!.status).toBe("done"));
    expect(cli.calls[0]).toBe("exec 5 example.com 제목 알려 줘");
    const got = svc.chat(c.id)!;
    expect(got.asideId).toBe("ses_1");
    expect(got.title).toBe("Aside 제목");
    expect(svc.messages(c.id).map((m) => [m.role, m.kind, m.text])).toEqual([
      ["me", "say", "example.com 제목 알려 줘"],
      ["aside", "answer", "답"],
    ]);
    expect(audits).toEqual([{ actor: "me", action: "aside.exec", detail: { chars: 19, account: null, projectId: null } }]);
    expect(JSON.stringify(audits)).not.toContain("example");
    expect(events.filter((e) => e.type === "tasks.updated").length).toBeGreaterThanOrEqual(2);
  });

  it("오래 걸리면 inspect 로 따라가고 중간 글을 progress 로, 끝나면 답", async () => {
    const { svc, cli } = make();
    cli.turnResult = async () => ({ id: "ses_2", outcome: "timed_out", answer: null, error: "Stopped waiting" });
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    cli.inspects = [
      { status: "running", answer: null, error: null, title: null },
      { status: "running", answer: "열어 보는 중이에요.\n\n![x](/a.png)", error: null, title: null },
    ];
    const orig = cli.inspect.bind(cli);
    cli.inspect = async (id) => {
      if (cli.inspects.length === 0) await gate;
      return orig(id);
    };
    const c = svc.start("느린 일");
    await vi.waitFor(() => expect(svc.chat(c.id)!.progress).toBe("열어 보는 중이에요."));
    expect(svc.chat(c.id)!.status).toBe("running");
    cli.inspects = [{ status: "idle", answer: "다 했어요", error: null, title: "느린 일 제목" }];
    release();
    await vi.waitFor(() => expect(svc.chat(c.id)!.status).toBe("done"));
    expect(svc.chat(c.id)!.progress).toBeNull();
    expect(svc.chat(c.id)!.title).toBe("느린 일 제목");
    expect(svc.messages(c.id).at(-1)!.text).toBe("다 했어요");
  });

  it("하는 중엔 이어 말하기 409, 끝난 뒤엔 resume — 옛 답은 다시 붙이지 않는다", async () => {
    const { svc, cli, audits } = make();
    cli.turnResult = async () => ({ id: "ses_3", outcome: "timed_out", answer: null, error: null });
    cli.inspects = [{ status: "idle", answer: "첫 답", error: null, title: null }];
    const c = svc.start("첫 말");
    expect(() => svc.say(c.id, "또")).toThrow(/하는 중/);
    await vi.waitFor(() => expect(svc.chat(c.id)!.status).toBe("done"));
    // 이어 말하기: 처음 inspect 는 아직 옛 답(running), 그다음 새 답
    cli.inspects = [
      { status: "running", answer: "첫 답", error: null, title: null },
      { status: "idle", answer: "둘째 답", error: null, title: null },
    ];
    svc.say(c.id, "이어서");
    expect(svc.chat(c.id)!.progress).toBeNull();
    await vi.waitFor(() => expect(svc.chat(c.id)!.status).toBe("done"));
    expect(cli.calls).toContain("resume ses_3 5 이어서");
    expect(svc.messages(c.id).filter((m) => m.kind === "answer").map((m) => m.text)).toEqual(["첫 답", "둘째 답"]);
    expect(audits.map((a) => a.action)).toEqual(["aside.exec", "aside.resume"]);
  });

  it("Aside 가 지운 세션(Session not found)에 이어 말하면 「지웠습니다」로 실패, 그 뒤 이어 말하기는 409", async () => {
    const { svc, cli } = make();
    const c = svc.start("첫 말");
    await vi.waitFor(() => expect(svc.chat(c.id)!.status).toBe("done"));
    cli.turnResult = async (kind) => {
      if (kind === "resume") throw new Error("Session not found: ses_1");
      return { id: "ses_1", outcome: "completed", answer: "답", error: null };
    };
    svc.say(c.id, "이어서");
    await vi.waitFor(() => expect(svc.chat(c.id)!.status).toBe("failed"));
    expect(svc.chat(c.id)!.error).toMatch(new RegExp(`^${ASIDE_GONE}`));
    expect(() => svc.say(c.id, "또")).toThrow(/새로 맡겨/);
    expect([isSessionGone("Session not found: x"), isSessionGone("Stopped waiting"), isSessionGone(null)]).toEqual([true, false, false]);
  });

  it("따라가던 세션을 Aside 가 지우면(inspect Session not found) 기다리지 않고 「지웠습니다」로 닫는다", async () => {
    const { svc, cli } = make();
    cli.turnResult = async () => ({ id: "ses_g", outcome: "timed_out", answer: null, error: null });
    cli.inspect = async () => {
      throw new Error("Session not found");
    };
    const c = svc.start("오래 걸릴 일");
    await vi.waitFor(() => expect(svc.chat(c.id)!.status).toBe("failed"));
    expect(svc.chat(c.id)!.error).toMatch(new RegExp(`^${ASIDE_GONE}`));
  });

  it("끼어들기·멈추기 → stopped, 감사 로그", async () => {
    const { svc, cli, audits } = make();
    cli.turnResult = async () => ({ id: "ses_4", outcome: "timed_out", answer: null, error: null });
    cli.lastInspect = { status: "running", answer: null, error: null, title: null };
    const c = svc.start("오래 걸릴 일");
    await vi.waitFor(() => expect(svc.chat(c.id)!.asideId).toBe("ses_4"));
    await svc.steer(c.id, "6병짜리로");
    expect(cli.calls).toContain("steer ses_4 6병짜리로");
    await svc.stop(c.id);
    await vi.waitFor(() => expect(svc.chat(c.id)!.status).toBe("stopped"));
    expect(svc.messages(c.id).map((m) => m.kind)).toEqual(["say", "steer", "stopped"]);
    expect(audits.map((a) => a.action)).toEqual(["aside.exec", "aside.steer", "aside.stop"]);
    await expect(svc.steer(c.id, "또")).rejects.toThrow(/하는 중이 아닙니다/);
  });

  it("세션을 못 열면 실패, 한 차례 상한을 넘기면 멈추고 실패", async () => {
    const a = make();
    a.cli.turnResult = async () => {
      throw new Error("Aside 가 세션을 열지 못했습니다: 로그인 필요");
    };
    const c1 = a.svc.start("안 될 일");
    await vi.waitFor(() => expect(a.svc.chat(c1.id)!.status).toBe("failed"));
    expect(a.svc.chat(c1.id)!.error).toContain("로그인 필요");

    let t = Date.parse("2026-12-03T00:00:00Z");
    const b = make({ turnMaxMs: 60_000, now: () => new Date(t) });
    b.cli.turnResult = async () => ({ id: "ses_5", outcome: "timed_out", answer: null, error: null });
    b.cli.lastInspect = { status: "running", answer: null, error: null, title: null };
    const c2 = b.svc.start("끝없는 일");
    await vi.waitFor(() => expect(b.cli.calls.filter((x) => x.startsWith("inspect")).length).toBeGreaterThan(1));
    t += 61_000;
    await vi.waitFor(() => expect(b.svc.chat(c2.id)!.status).toBe("failed"));
    expect(b.svc.chat(c2.id)!.error).toBe("한 번에 1분을 넘겨 멈췄습니다");
    expect(b.cli.calls).toContain("stop ses_5");
    expect(b.audits.at(-1)).toMatchObject({ actor: "core", action: "aside.stop" });
  });

  it("동시에 하는 중인 일 상한, Aside 가 없으면 503", async () => {
    const { svc, cli } = make({ maxRunning: 1 });
    cli.turnResult = () => new Promise(() => {});
    svc.start("하나");
    expect(() => svc.start("둘")).toThrow(/1개라/);
    const none = new TaskService({ db: (() => { const d = new DatabaseSync(":memory:"); migrate(d); return d; })(), cli: null, publish: () => {}, audit: () => {} });
    expect(none.available).toBe(false);
    expect(() => none.start("x")).toThrow(/Aside 를 쓸 수 없습니다/);
  });

  it("다시 켜지면: 세션 id 가 있는 대화는 다시 따라가고, 없는 것·도는 대본은 실패로", async () => {
    const { db, svc, cli } = make();
    const at = "2026-12-03T00:00:00.000Z";
    db.prepare("INSERT INTO aside_chats (id, aside_id, title, status, turn_at, created_at, updated_at) VALUES (?, ?, 't', 'running', ?, ?, ?)").run("a", "ses_r", new Date().toISOString(), at, at);
    db.prepare("INSERT INTO aside_chats (id, aside_id, title, status, turn_at, created_at, updated_at) VALUES (?, NULL, 't', 'running', ?, ?, ?)").run("b", at, at, at);
    db.prepare("INSERT INTO aside_scripts (name, code, created_at, updated_at) VALUES ('s', 'x', ?, ?)").run(at, at);
    db.prepare("INSERT INTO aside_script_runs (script_id, status, started_at) VALUES (1, 'running', ?)").run(at);
    cli.lastInspect = { status: "idle", answer: "다시 받은 답", error: null, title: null };
    svc.recover();
    expect(svc.chat("b")!.status).toBe("failed");
    expect(svc.runs(1)[0]!.status).toBe("failed");
    await vi.waitFor(() => expect(svc.chat("a")!.status).toBe("done"), { timeout: 3000 });
    expect(svc.messages("a").at(-1)!.text).toBe("다시 받은 답");
    svc.close();
    expect(cli.killed).toBe(1);
  });
});

describe("대본", () => {
  it("저장 · 실행(임시 파일은 지움) · 고치기 · 지우기", async () => {
    const { svc, cli, audits, events } = make();
    const sc = svc.saveScript({ name: " 제목 읽기 ", code: 'console.log("안녕", 1+1)' });
    expect(sc.name).toBe("제목 읽기");
    const run = svc.runScript(sc.id);
    expect(run.status).toBe("running");
    expect(() => svc.runScript(sc.id)).toThrow(/이미 도는 중/);
    await vi.waitFor(() => expect(svc.runs(sc.id)[0]!.status).toBe("ok"));
    expect(svc.runs(sc.id)[0]).toMatchObject({ output: "안녕 2", ms: 14, error: null });
    expect(cli.calls).toContain('repl console.log("안녕", 1+1)');
    expect(fs.readdirSync(path.join(tmp, "run"))).toEqual([]);
    cli.replResult = { ok: false, output: "", error: "Error: 일부러", ms: 16 };
    svc.runScript(sc.id);
    await vi.waitFor(() => expect(svc.runs(sc.id)[0]!.status).toBe("failed"));
    expect(svc.script(sc.id)!.lastRun!.error).toBe("Error: 일부러");
    expect(svc.updateScript(sc.id, { code: "console.log(3)" }).code).toBe("console.log(3)");
    svc.deleteScript(sc.id);
    expect(svc.script(sc.id)).toBeNull();
    expect(audits.map((a) => a.action)).toEqual(["aside.script.save", "aside.repl", "aside.repl.done", "aside.repl", "aside.repl.done", "aside.script.edit", "aside.script.delete"]);
    expect(JSON.stringify(audits)).not.toContain("안녕");
    expect(events.every((e) => e.type === "tasks.script_updated")).toBe(true);
  });
});

describe("순수 함수", () => {
  it("titleOf · progressOf", () => {
    expect(titleOf("  a\n b ")).toBe("a b");
    expect(titleOf("가".repeat(50))).toHaveLength(40);
    expect(progressOf("첫 문단\n\n둘째 문단 ![s](/x.png)")).toBe("둘째 문단");
    expect(progressOf("![s](/x.png)")).toBeNull();
  });

  it("asideImagePath: 세션 폴더 아래 그림만", () => {
    const h = "/Users/x";
    const ok = "/Users/x/.aside/u/0/sessions/2026-12-03_abc/tmp/repl-display-1.jpeg";
    expect(asideImagePath(ok, h)).toBe(ok);
    expect(asideImagePath("/Users/x/.aside/u/0/sessions/2026-12-03_abc/a.png", h)).not.toBeNull();
    expect(asideImagePath("/Users/x/.aside/u/0/sessions/../../../.ssh/id.png", h)).toBeNull();
    expect(asideImagePath("/Users/x/.aside/u/0/memory/a.png", h)).toBeNull();
    expect(asideImagePath("/Users/x/.aside/u/0/sessions/s/a.txt", h)).toBeNull();
    expect(asideImagePath("relative/a.png", h)).toBeNull();
    expect(asideImagePath("/etc/passwd", h)).toBeNull();
  });

  it("replResult: JSON · 오류 · 시간 넘김 · JSON 아님", () => {
    expect(replResult({ code: 0, stdout: '{"run":{"content":[{"type":"text","text":"안녕 2"}],"error":null,"elapsedMs":20}}', stderr: "", timedOut: false }, 99)).toEqual({ ok: true, output: "안녕 2", error: null, ms: 20 });
    expect(replResult({ code: 1, stdout: '{"run":{"content":[{"type":"text","text":""}],"error":"Error: 일부러","elapsedMs":16}}', stderr: "", timedOut: false }, 99)).toMatchObject({ ok: false, error: "Error: 일부러" });
    expect(replResult({ code: null, stdout: "", stderr: "", timedOut: true }, 150000)).toMatchObject({ ok: false, error: "시간 상한을 넘겨 멈췄습니다" });
    expect(replResult({ code: 2, stdout: "", stderr: "bad usage", timedOut: false }, 5)).toMatchObject({ ok: false, error: "bad usage" });
  });

  it("v23 DB 에 v24~ 를 끝까지 올린다(모모 26개 + OTTO 27~)", () => {
    const db = new DatabaseSync(":memory:");
    for (let v = 0; v < 23; v++) db.exec(MIGRATIONS[v]!);
    db.exec("PRAGMA user_version = 23");
    migrate(db);
    expect((db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version).toBe(MIGRATIONS.length);
    expect(MIGRATIONS.length).toBeGreaterThanOrEqual(27);
    db.prepare("INSERT INTO aside_chats (id, title, status, created_at, updated_at) VALUES ('x', 't', 'done', 'a', 'a')").run();
    expect(() => db.prepare("INSERT INTO aside_chats (id, title, status, created_at, updated_at) VALUES ('y', 't', 'weird', 'a', 'a')").run()).toThrow();
  });
});

describe("프로필별 대화(12-03 둘째 판)", () => {
  it("고른 프로필로 exec·inspect·resume·steer·stop·대본 실행까지 같은 계정을 넘긴다", async () => {
    const { svc, cli, audits } = make();
    await svc.profiles();
    cli.turnResult = async () => ({ id: "ses_2", outcome: "timed_out", answer: null, error: null });
    cli.inspects = [{ status: "running", answer: null, error: null, title: null }];
    const c = svc.start("둘째로 읽기", `u2:${P2}`);
    expect(c.account).toBe(`u2:${P2}`);
    await vi.waitFor(() => expect(svc.chat(c.id)!.asideId).toBe("ses_2"));
    await svc.steer(c.id, "방향");
    await svc.stop(c.id);
    await vi.waitFor(() => expect(svc.chat(c.id)!.status).toBe("stopped"));
    cli.turnResult = async () => ({ id: "ses_2", outcome: "completed", answer: "끝", error: null });
    svc.say(c.id, "이어서");
    await vi.waitFor(() => expect(svc.chat(c.id)!.status).toBe("done"));
    const sc = svc.saveScript({ name: "n", code: "1", chatId: c.id });
    expect(sc.account).toBe(`u2:${P2}`);
    svc.runScript(sc.id);
    await vi.waitFor(() => expect(svc.script(sc.id)!.lastRun!.status).toBe("ok"));
    expect(new Set(cli.accounts.map((x) => x.split(" ")[1]))).toEqual(new Set(["u2"]));
    for (const w of ["exec", "inspect", "steer", "stop", "resume", "repl"]) expect(cli.accounts).toContain(`${w} u2`);
    expect(audits.find((a) => a.action === "aside.exec")!.detail).toEqual({ chars: 6, account: `u2:${P2}`, projectId: null });
  });

  it("프로필 없이 맡기면 기본 프로필 · 모르는·꼴 틀린·안 열린 프로필은 거절", async () => {
    const { svc } = make();
    await svc.profiles();
    expect(svc.start("기본").account).toBe(`u0:${P0}`);
    expect(() => svc.start("x", "u0:../../etc")).toThrow("프로필 값이 맞지 않습니다");
    expect(() => svc.start("x", `u9:${P2}`)).toThrow("모르는 프로필");
    expect(() => svc.start("x", `u1:${P1}`)).toThrow("열려 있지 않습니다");
  });

  it("첫 판 줄(account 없음)은 프로필 목록을 처음 읽을 때 기본으로 채우고, 목록은 1분 캐시", async () => {
    let t = Date.parse("2026-12-03T00:00:00Z");
    const { svc, cli, db } = make({ now: () => new Date(t) });
    db.prepare("INSERT INTO aside_chats (id, title, status, created_at, updated_at) VALUES ('old', 't', 'done', 'a', 'a')").run();
    db.prepare("INSERT INTO aside_scripts (name, code, created_at, updated_at) VALUES ('s', 'c', 'a', 'a')").run();
    await svc.profiles();
    expect(svc.chat("old")!.account).toBe(`u0:${P0}`);
    expect(svc.listScripts()[0]!.account).toBe(`u0:${P0}`);
    await svc.profiles();
    expect(cli.calls.filter((c) => c === "profiles")).toHaveLength(1);
    t += 61_000;
    await svc.profiles();
    await svc.profiles(true);
    expect(cli.calls.filter((c) => c === "profiles")).toHaveLength(3);
  });

  it("계정 목록 + 계정별 프로필 → 목록(순수): 차례 · 기본 · 이름 없으면 이메일 · 꼴 틀린 id 는 뺌", () => {
    const acc = parseAccounts({
      currentAccountId: 1,
      accounts: [
        { id: 0, email: "a@x", profileBindings: [{ profileId: P0 }] },
        { id: 1, email: "b@x", profileBindings: [{ profileId: P1 }, { profileId: "bad id" }] },
        { id: "x" },
      ],
    })!;
    expect(acc.list.map((a) => a.id)).toEqual([0, 1]);
    const hosts = parseHostProfiles({ profiles: [{ profileId: P1, label: "둘 (b)", connected: true }, { nope: 1 }] });
    expect(hosts).toEqual([{ profileId: P1, label: "둘 (b)", connected: true }]);
    expect(profilesOf(acc, [{ a: acc.list[0]!, hosts: [] }, { a: acc.list[1]!, hosts }])).toEqual({
      profiles: [
        { account: `u0:${P0}`, label: "a@x", email: "a@x", connected: false },
        { account: `u1:${P1}`, label: "둘 (b)", email: "b@x", connected: true },
      ],
      defaultAccount: `u1:${P1}`,
    });
    expect(parseAccounts({ nope: 1 })).toBeNull();
  });
});

const sess = (id: string, o: Partial<AsideSessionInfo> = {}): AsideSessionInfo => ({
  id,
  title: `세션 ${id}`,
  status: "idle",
  source: "app",
  incognito: false,
  ephemeral: false,
  createdAt: "2026-12-03T01:00:00.000Z",
  updatedAt: "2026-12-03T01:05:00.000Z",
  ...o,
});
const line = (o: unknown) => JSON.stringify(o);
/** 기록 파일 쓰기: ~/.aside/u/<n>/sessions/<날짜>_<id>/messages.jsonl */
function writeTranscript(home: string, n: number, id: string, lines: unknown[]) {
  const dir = path.join(home, ".aside", "u", String(n), "sessions", `2026-12-03_${id}`);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "messages.jsonl"), lines.map(line).join("\n") + "\n");
}
const turnLines = (q: string, a: string, ts = 1796275884455) => [
  { role: "turn-lifecycle", event: "started", turnId: "t", timestamp: ts },
  { role: "user", content: [{ type: "text", text: q }], timestamp: ts },
  { role: "assistant", content: [{ type: "thinking", thinking: "속생각" }, { type: "text", text: "보는 중" }], stopReason: "toolUse", timestamp: ts + 1 },
  { role: "toolResult", toolCallId: "x", toolName: "repl", content: [{ type: "text", text: "도구 결과" }], timestamp: ts + 2 },
  { role: "assistant", content: [{ type: "text", text: a }], stopReason: "stop", timestamp: ts + 3 },
  { role: "turn-lifecycle", event: "finished", turnId: "t", timestamp: ts + 4 },
];

describe("기록 읽기 · 세션 목록(순수)", () => {
  it("parseTranscript: 말 · 끼어들기 · 차례의 마지막 답만, 생각·도구는 뺌, 깨진 줄·글 하나 content", () => {
    const jsonl = [
      ...turnLines("쿠팡 열어 줘", "열었어요"),
      { role: "turn-lifecycle", event: "started" },
      { role: "user", content: "글 하나 꼴" },
      { role: "user", content: [{ type: "text", text: "아니 네이버로" }] },
      { role: "assistant", content: [{ type: "text", text: "중간" }], stopReason: "toolUse" },
      "깨진 줄",
      { role: "turn-lifecycle", event: "finished" },
    ]
      .map((x) => (typeof x === "string" ? x : line(x)))
      .join("\n");
    expect(parseTranscript(jsonl).map((m) => [m.role, m.kind, m.text])).toEqual([
      ["me", "say", "쿠팡 열어 줘"],
      ["aside", "answer", "열었어요"],
      ["me", "say", "글 하나 꼴"],
      ["me", "steer", "아니 네이버로"],
      ["aside", "answer", "중간"],
    ]);
    expect(parseTranscript(turnLines("q", "a").map(line).join("\n"))[0]!.at).toBe(new Date(1796275884455).toISOString());
    expect(parseTranscript("")).toEqual([]);
  });
  it("parseSessions: 꼴 · 이상한 id 뺌 · trigger.source", () => {
    expect(
      parseSessions({ sessions: [{ id: "X9i0Rb1bRJ3QIkNr", title: "t", trigger: { type: "user", source: "cli" }, status: "idle", incognito: false, ephemeral: false, createdAt: "a", updatedAt: "b" }, { id: "../x" }] }),
    ).toEqual([{ id: "X9i0Rb1bRJ3QIkNr", title: "t", status: "idle", source: "cli", incognito: false, ephemeral: false, createdAt: "a", updatedAt: "b" }]);
    expect(parseSessions({})).toBeNull();
  });
});

describe("놓친 대화 가져오기(12-03 셋째 판)", () => {
  it("맥서버에서 직접 한 세션을 프로필별로 들이고(말·답), 시크릿·일회용·닫힌 프로필은 뺀다", async () => {
    const { svc, cli, audits } = make();
    writeTranscript(tmp, 0, "appSess1", turnLines("관리비 읽어 줘", "12만 원이에요"));
    writeTranscript(tmp, 2, "appSess2", turnLines("메일 확인", "새 메일 없어요"));
    cli.sessionList.set(`u0:${P0}`, [sess("appSess1"), sess("secret01", { incognito: true }), sess("ephem001", { ephemeral: true })]);
    cli.sessionList.set(`u2:${P2}`, [sess("appSess2", { status: "running" })]);
    cli.sessionList.set(`u1:${P1}`, [sess("closed01")]);
    expect(await svc.sync(true)).toEqual({ added: 2, updated: 0, failed: 0 });
    const chats = svc.listChats();
    expect(chats.map((c) => [c.asideId, c.account?.slice(0, 2), c.source, c.status]).sort()).toEqual([
      ["appSess1", "u0", "aside", "done"],
      ["appSess2", "u2", "aside", "running"],
    ]);
    const one = chats.find((c) => c.asideId === "appSess1")!;
    expect(one.title).toBe("세션 appSess1");
    expect(svc.messages(one.id).map((m) => [m.role, m.text])).toEqual([
      ["me", "관리비 읽어 줘"],
      ["aside", "12만 원이에요"],
    ]);
    expect(cli.calls).not.toContain("sessions u1");
    expect(audits.filter((a) => a.action === "aside.import")).toHaveLength(2);
    // 두 번째는 바뀐 것이 없으면 그대로
    expect(await svc.sync(true)).toEqual({ added: 0, updated: 0, failed: 0 });
    expect(svc.listChats()).toHaveLength(2);
  });

  it("OTTO 대화를 맥서버에서 직접 이어 말하면 기록으로 다시 짓고, 바뀌지 않았으면 손대지 않는다", async () => {
    const { svc, cli } = make();
    await svc.profiles();
    const c = svc.start("example 읽기");
    await vi.waitFor(() => expect(svc.chat(c.id)!.status).toBe("done"));
    // OTTO 가 한 차례 그대로(내 말 1개) → 손대지 않음
    writeTranscript(tmp, 0, "ses_1", turnLines("example 읽기", "답"));
    cli.sessionList.set(`u0:${P0}`, [sess("ses_1", { updatedAt: "2026-12-03T02:00:00.000Z" })]);
    expect(await svc.sync(true)).toEqual({ added: 0, updated: 0, failed: 0 });
    // 맥서버에서 한 번 더 말함 → 다시 지음
    writeTranscript(tmp, 0, "ses_1", [...turnLines("example 읽기", "답"), ...turnLines("아래도 읽어", "아래는 비었어요", 1796275990000)]);
    cli.sessionList.set(`u0:${P0}`, [sess("ses_1", { updatedAt: "2026-12-03T03:00:00.000Z" })]);
    expect(await svc.sync(true)).toEqual({ added: 0, updated: 1, failed: 0 });
    expect(svc.chat(c.id)!.source).toBe("otto");
    expect(svc.messages(c.id).map((m) => m.text)).toEqual(["example 읽기", "답", "아래도 읽어", "아래는 비었어요"]);
    expect(svc.listChats()).toHaveLength(1);
  });

  it("OTTO 가 세션 id 를 받기 전에 가져오기가 먼저 들였으면 OTTO 대화로 합친다", async () => {
    const { svc, cli } = make();
    await svc.profiles();
    let release!: () => void;
    cli.turnResult = () => new Promise((res) => (release = () => res({ id: "ses_race", outcome: "completed", answer: "답", error: null })));
    const c = svc.start("경합");
    // 띄우는 중에는 막 생긴 세션을 들이지 않는다
    cli.sessionList.set(`u0:${P0}`, [sess("ses_race", { createdAt: new Date().toISOString() })]);
    expect(await svc.sync(true)).toEqual({ added: 0, updated: 0, failed: 0 });
    // 오래된 것처럼 보이면 들이지만, OTTO 가 id 를 받으면 들인 것을 지운다
    cli.sessionList.set(`u0:${P0}`, [sess("ses_race")]);
    expect((await svc.sync(true)).added).toBe(1);
    release();
    await vi.waitFor(() => expect(svc.chat(c.id)!.status).toBe("done"));
    expect(svc.listChats().map((x) => [x.id === c.id, x.asideId])).toEqual([[true, "ses_race"]]);
  });

  it("15초 안에 다시 부르면(force 아님) 건너뛰고, 목록 한쪽이 실패해도 나머지는 들인다", async () => {
    const { svc, cli } = make();
    await svc.sync(true);
    const n = cli.calls.filter((x) => x.startsWith("sessions")).length;
    await svc.sync();
    expect(cli.calls.filter((x) => x.startsWith("sessions")).length).toBe(n);
    cli.sessions = async (a: Account) => {
      if (a?.startsWith("u2")) throw new Error("boom");
      return [sess("okSess01")];
    };
    expect(await svc.sync(true)).toEqual({ added: 1, updated: 0, failed: 1 });
  });
});

/** 가짜 모델: 차례대로 답을 준다(받은 메시지는 seen 에) */
function fakeLlm(replies: (LlmMessage | ((msgs: LlmMessage[]) => LlmMessage))[]) {
  const seen: LlmMessage[][] = [];
  const keys: string[] = [];
  const llm: Llm = async ({ key, messages }) => {
    seen.push(messages);
    keys.push(key);
    const r = replies.shift();
    if (!r) throw new Error("답이 더 없음");
    return { message: typeof r === "function" ? r(messages) : r, usage: { prompt_tokens: 100, completion_tokens: 10 } };
  };
  return { llm, seen, keys };
}
const call = (id: string, name: string, args: unknown) => ({ id, type: "function" as const, function: { name, arguments: JSON.stringify(args) } });
const KEY = "sk-or-v1-테스트키";

function makeMaster(replies: Parameters<typeof fakeLlm>[0], key: string | null = KEY) {
  const m = make();
  const f = fakeLlm(replies);
  const master = new MasterService({ db: m.db, tasks: m.svc, getKey: async () => key ?? undefined, llm: f.llm, publish: (t, d) => m.events.push({ type: t, data: d }), audit: (a, b, _t, d) => m.audits.push({ actor: a, action: b, detail: d }), reportDelayMs: 5 });
  return { ...m, master, ...f };
}

describe("마스터(12-03 셋째 판)", () => {
  it("프로필 아이디 · 고르기 · 시스템 글은 도구 설명과 프로필만", () => {
    const list = make().cli.profileList.profiles;
    expect(list.map(profileId)).toEqual(["a", "b", "c"]);
    expect(findProfile(list, "B")!.account).toBe(`u2:${P2}`);
    expect(findProfile(list, "@a")!.account).toBe(`u0:${P0}`);
    expect(findProfile(list, `u2:${P2}`)!.account).toBe(`u2:${P2}`);
    expect(findProfile(list, "없음")).toBeNull();
    const sp = systemPrompt(list, new Map([[`u0:${P0}`, 2]]));
    expect(sp).toContain("- a, 하는 중인 세션 2개");
    expect(sp).toContain("- c (닫힘 — assign 불가)");
    // 12-03 사용자: 도구 설명만 — 역할·규칙 글은 없다, stop_chat 도구도 없다
    expect(sp.split("\n")[0]).toBe("도구:");
    expect(sp).not.toMatch(/너는|지킬 것|맡기지 않는다|stop_chat/);
  });

  it("키가 없으면 모델을 부르지 않고 알린다", async () => {
    const { master, seen } = makeMaster([], null);
    master.say("뭐 해 줘");
    await vi.waitFor(() => expect(master.running).toBe(false));
    expect(seen).toHaveLength(0);
    expect(master.lines().at(-1)!.text).toContain("otto-aside-openrouter");
  });

  it("나눠 맡기기 → 맡긴 일이 모두 끝나면 결과를 모아 한 번 보고, 키는 DB·감사 로그에 없다", async () => {
    const { master, svc, seen, keys, db, audits } = makeMaster([
      { role: "assistant", content: "두 곳에 나눠 맡겼습니다(먼저 쓴 글)", tool_calls: [call("c1", "assign", { profile: "a", task: "관리비 읽기" }), call("c2", "assign", { profile: "b", task: "메일 읽기" })] },
      { role: "assistant", content: "a 에게 관리비, b 에게 메일을 맡겼어요." },
      (msgs) => ({ role: "assistant", content: `결과: ${msgs.at(-1)!.content!.includes("[자동 알림] 맡긴 일 2개") ? "둘 다 끝" : "?"}` }),
    ]);
    master.say("관리비랑 메일 확인해 줘");
    await vi.waitFor(() => expect(master.lines().some((l) => l.text.startsWith("결과:"))).toBe(true));
    const kids = svc.listChats().filter((c) => c.source === "master");
    expect(kids.map((c) => c.account!.slice(0, 2)).sort()).toEqual(["u0", "u2"]);
    const ls = master.lines();
    expect(ls.map((l) => [l.role, l.card?.kind ?? null, l.card?.profile ?? null])).toEqual([
      ["me", null, null],
      ["tool", "assign", "a"],
      ["tool", "assign", "b"],
      ["master", null, null],
      ["event", null, null],
      ["master", null, null],
    ]);
    expect(ls.at(-1)!.text).toBe("결과: 둘 다 끝");
    // 도구를 부르며 먼저 쓴 글은 화면·목록 요약에 안 보인다(모델에는 그대로 넘어감)
    expect(ls.some((l) => l.text.includes("먼저 쓴 글"))).toBe(false);
    expect(seen[1]!.find((m) => m.role === "assistant")!.content).toContain("먼저 쓴 글");
    // 두 번째 부름엔 도구 결과가 짝 맞춰 들어갔다
    expect(seen[1]!.filter((m) => m.role === "tool").map((m) => m.tool_call_id)).toEqual(["c1", "c2"]);
    expect(seen[0]![0]!.role).toBe("system");
    expect(keys.every((k) => k === KEY)).toBe(true);
    const dump = JSON.stringify(db.prepare("SELECT * FROM aside_master_messages").all()) + JSON.stringify(audits);
    expect(dump).not.toContain("sk-or");
    expect(audits.filter((a) => a.action === "aside.master.llm")).toHaveLength(3);
    expect(audits.find((a) => a.action === "aside.exec")!.actor).toBe("master");
  });

  it("닫힌·모르는 프로필, 한 번에 맡기는 상한은 도구가 거절하고 모델에 까닭을 돌려준다", async () => {
    const many = Array.from({ length: MAX_ASSIGN + 1 }, (_, i) => call(`m${i}`, "assign", { profile: "a", task: `일 ${i}` }));
    const { master, seen, svc } = makeMaster([
      { role: "assistant", content: "", tool_calls: [call("x1", "assign", { profile: "c", task: "닫힌 데" }), call("x2", "assign", { profile: "zz", task: "모름" })] },
      { role: "assistant", content: "", tool_calls: many },
      { role: "assistant", content: "끝" },
      { role: "assistant", content: "보고" },
    ]);
    // 동시 상한(4)에 걸리지 않게 끝나지 않는 일로
    (svc as unknown as { d: { maxRunning: number } }).d.maxRunning = 100;
    master.say("많이 맡겨");
    await vi.waitFor(() => expect(master.lines().some((l) => l.text === "끝")).toBe(true));
    const tools = seen[1]!.filter((m) => m.role === "tool").map((m) => JSON.parse(m.content!) as { ok: boolean; error?: string });
    expect(tools[0]!.error).toContain("열려 있지 않습니다");
    expect(tools[1]!.error).toContain("모르는 프로필");
    const lim = seen[2]!.filter((m) => m.role === "tool").slice(2).map((m) => JSON.parse(m.content!) as { ok: boolean; error?: string });
    expect(lim.filter((x) => x.ok)).toHaveLength(MAX_ASSIGN);
    expect(lim.at(-1)!.error).toContain(`${MAX_ASSIGN}개까지만`);
  });

  it("생각 중엔 말을 받지 않고, 멈추면 멈춤 줄, 새로 시작 뒤엔 앞 대화를 넘기지 않는다", async () => {
    let release!: () => void;
    const m = make();
    const seen: LlmMessage[][] = [];
    const llm: Llm = ({ messages, signal }) => {
      seen.push(messages);
      return new Promise((res, rej) => {
        release = () => res({ message: { role: "assistant", content: "네" } });
        signal.addEventListener("abort", () => rej(new Error("aborted")));
      });
    };
    const master = new MasterService({ db: m.db, tasks: m.svc, getKey: async () => KEY, llm, publish: () => {}, audit: () => {} });
    master.say("첫 말");
    await vi.waitFor(() => expect(seen).toHaveLength(1));
    expect(() => master.say("또")).toThrow("생각하는 중");
    master.stop();
    await vi.waitFor(() => expect(master.running).toBe(false));
    expect(master.lines().at(-1)!.text).toBe("멈췄습니다");
    master.reset();
    master.say("새 말");
    await vi.waitFor(() => expect(seen).toHaveLength(2));
    release();
    await vi.waitFor(() => expect(master.running).toBe(false));
    expect(seen[1]!.slice(1).map((x) => x.content)).toEqual(["새 말"]);
  });

  it("plain: 목록 한 줄은 마크다운 기호 없이", () => {
    expect(plain("**둘 다 끝났어요.**\n\n- a: [링크](https://x) 값\n## 끝")).toBe("둘 다 끝났어요. a: 링크 값 끝");
  });

  it("모델: 기본 · 바꾸기 · 꼴 검사", () => {
    const { master } = makeMaster([]);
    expect(master.model()).toBe(DEFAULT_MODEL);
    master.setModel("deepseek/deepseek-v4.1-flash");
    expect(master.model()).toBe("deepseek/deepseek-v4.1-flash");
    expect(() => master.setModel("rm -rf /")).toThrow("모델 이름 꼴");
  });

  it("API: 보기 · 말 · 모델 · 새로 시작, 키 값은 응답에 없다", async () => {
    const { master, svc } = makeMaster([{ role: "assistant", content: "안녕" }]);
    const app = asideRoutes(svc, { home: tmp, master });
    const req = (p: string, method = "GET", b?: unknown) => app.request(p, { method, headers: { "content-type": "application/json" }, ...(b === undefined ? {} : { body: JSON.stringify(b) }) });
    expect((await req("/aside/master/say", "POST", { text: "" })).status).toBe(400);
    expect((await req("/aside/master/say", "POST", { text: "안녕" })).status).toBe(202);
    await vi.waitFor(() => expect(master.running).toBe(false));
    const g = await (await req("/aside/master")).text();
    expect(g).not.toContain("sk-or");
    expect(JSON.parse(g)).toMatchObject({ running: false, model: DEFAULT_MODEL, keyReady: true });
    expect((await req("/aside/master/model", "PUT", { model: "x" })).status).toBe(400);
    expect((await req("/aside/master/model", "PUT", { model: "anthropic/claude-haiku-5.5" })).status).toBe(200);
    expect((await req("/aside/master/reset", "POST")).status).toBe(200);
    const list = (await (await req("/aside")).json()) as { master: { last: string } };
    expect(list.master.last).toBe("안녕");
    expect((await asideRoutes(svc, { home: tmp }).request("/aside/master")).status).toBe(409);
  });
});

describe("API", () => {
  it("말 검사 · 404 · 대화 시작 · 대본 저장과 실행", async () => {
    const { svc } = make();
    const app = asideRoutes(svc, { home: tmp });
    const post = (p: string, b: unknown) => app.request(p, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(b) });
    expect((await post("/aside/chats", { text: "  " })).status).toBe(400);
    const r = await post("/aside/chats", { text: "example.com 읽기" });
    expect(r.status).toBe(201);
    const { chat } = (await r.json()) as { chat: { id: string } };
    await vi.waitFor(async () => expect(((await (await app.request(`/aside/chats/${chat.id}`)).json()) as { chat: { status: string } }).chat.status).toBe("done"));
    expect((await app.request("/aside/chats/nope")).status).toBe(404);
    expect((await post(`/aside/chats/${chat.id}/steer`, { text: "x" })).status).toBe(409);
    const s = (await (await post("/aside/scripts", { name: "대본", code: "console.log(1)", chatId: chat.id })).json()) as { script: { id: number } };
    expect((await post(`/aside/scripts/${s.script.id}/run`, {})).status).toBe(202);
    const prof = (await (await app.request("/aside/profiles")).json()) as AsideProfiles;
    expect(prof.profiles).toHaveLength(3);
    expect((await post("/aside/chats", { text: "x", account: "u0:nope" })).status).toBe(400);
    expect((await post("/aside/chats", { text: "x", account: `u1:${P1}` })).status).toBe(409);
    const list = (await (await app.request("/aside")).json()) as { available: boolean; chats: unknown[]; scripts: unknown[] };
    expect(list).toMatchObject({ available: true });
    expect(list.chats).toHaveLength(1);
    expect(list.scripts).toHaveLength(1);
    expect((await app.request(`/aside/scripts/${s.script.id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: "{}" })).status).toBe(400);
  });

  it("그림: 세션 폴더 그림만, 심볼릭 링크로 빠져나가면 404", async () => {
    const { svc } = make();
    const app = asideRoutes(svc, { home: tmp });
    const dir = path.join(tmp, ".aside", "u", "0", "sessions", "2026-12-03_abc", "tmp");
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "shot.png"), "pngbytes");
    fs.writeFileSync(path.join(tmp, "secret.png"), "secret");
    fs.symlinkSync(path.join(tmp, "secret.png"), path.join(dir, "link.png"));
    const real = await fs.promises.realpath(tmp);
    const ok = await app.request(`/aside/image?path=${encodeURIComponent(path.join(dir, "shot.png"))}`);
    expect(ok.status).toBe(200);
    expect(ok.headers.get("content-type")).toBe("image/png");
    expect(await ok.text()).toBe("pngbytes");
    expect((await app.request(`/aside/image?path=${encodeURIComponent(path.join(dir, "link.png"))}`)).status).toBe(404);
    expect((await app.request(`/aside/image?path=${encodeURIComponent(path.join(tmp, "secret.png"))}`)).status).toBe(404);
    expect((await app.request(`/aside/image?path=${encodeURIComponent(`${dir}/../../../../../../secret.png`)}`)).status).toBe(404);
    expect(real).toBeTruthy();
  });
});

describe("RealAsideCli(가짜 실행 파일)", () => {
  it("인자를 그대로 넘기고(-- 뒤에 말), JSON 을 읽고, 실패 글을 돌려준다", async () => {
    const bin = path.join(tmp, "aside");
    // 받은 인자를 JSON 으로 답하는 가짜 aside
    fs.writeFileSync(
      bin,
      `#!/bin/sh
case "$1 $2" in
  "exec --json") printf '{"session":{"id":"ses_x"},"outcome":"timed_out","answer":null,"error":"Stopped"}\\n'; exit 1;;
  "session inspect") printf '{"session":{"status":"idle","title":"T"},"answer":"A","error":null}\\n';;
  "session stop") echo "no such session" >&2; exit 1;;
  "repl --json") printf '{"run":{"content":[{"type":"text","text":"ran"}],"error":null,"elapsedMs":7}}\\n';;
  "account list") printf '{"currentAccountId":0,"accounts":[{"id":0,"email":"a@x","profileBindings":[{"profileId":"${P0}"}]}]}\\n';;
  "host profiles") printf '{"host":"local","profiles":[{"profileId":"${P0}","label":"첫째 (%s)","connected":true}]}\\n' "$4";;
  *) echo "$@" >&2; exit 2;;
esac
`,
      { mode: 0o755 },
    );
    const cli = new RealAsideCli({ bin });
    expect(await cli.exec("-빼기로 시작하는 말", 5)).toEqual({ id: "ses_x", outcome: "timed_out", answer: null, error: "Stopped" });
    expect(await cli.inspect("ses_x")).toEqual({ status: "idle", answer: "A", error: null, title: "T" });
    await expect(cli.stop("ses_x")).rejects.toThrow("Aside 멈추기 실패: no such session");
    expect(await cli.repl("/x.js")).toMatchObject({ ok: true, output: "ran", ms: 7 });
    await expect(cli.resume("ses_x", "x", 5)).rejects.toThrow(/세션을 열지 못했습니다/);
    expect(await cli.profiles()).toEqual({ profiles: [{ account: `u0:${P0}`, label: "첫째 (u0)", email: "a@x", connected: true }], defaultAccount: `u0:${P0}` });
    expect(cli.running).toBe(0);
  });
});
