// 프로젝트 1급(U20) 시험: 세션에서 저절로 만들기(저장소·워크스페이스)·직접 만들기·저장소 여러 개·보관·되살리기·30일 조용·
// 보고판 순서(최근 활동 — O-30 「내 차례」 없음)·CURRENT.md 「## 요약」(임시 저장소)·도구 글. 모모 projects.test 의 묶기·세기·진행 한 줄 시험을 새 서비스로 옮겼다.
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { applyHerdr, applyHook, endSession } from "@otto/connector-claude-code";
import { describe, expect, it } from "vitest";
import type { StatusDocReply } from "../cc/hub.ts";
import { openDb } from "../db/db.ts";
import { Repo } from "../db/repo.ts";
import { EventBus } from "../events/bus.ts";
import { insertFakeGoal } from "../plan/fake-goal.ts";
import { activityAt, DOING_CHARS, doingFromDoc, inProjects, isShallowDir, projectRoot, type ProjSession } from "./rules.ts";
import { formatProjects, PROJECT_REF_TABLES, PROJECT_SPECIAL_TABLES, ProjectsService, readLocalStatusDoc } from "./service.ts";

const NOW = Date.parse("2026-12-08T01:00:00.000Z"); // 10:00 KST
const ago = (min: number) => new Date(NOW - min * 60_000).toISOString();
const DAY = 24 * 60;

function sess(o: Partial<ProjSession> & { sessionId: string }): ProjSession {
  return {
    host: "mbp",
    pane: "w1:p1",
    tabId: null,
    title: "",
    cwd: "/p/app",
    state: "waiting_input",
    stateAt: ago(10),
    lastPrompt: null,
    lastPromptAt: null,
    lastMessage: null,
    lastMessageAt: null,
    lastError: null,
    viaHerdr: true,
    startedAt: ago(60),
    // updatedAt 은 herdr 스냅숏마다 바뀌어 늘 최근 — 활동 시각으로 쓰지 않는다
    updatedAt: ago(0),
    endedAt: null,
    workspace: null,
    ...o,
  };
}

const CURRENT = ["지금 작업 상태", "", "## 진행 중", "- 앱 탭 개선(큰 작업): 일정·할 일·프로젝트", "- 두 번째 항목", "", "## 지금 상태", "- 다른 칸"].join("\n");
const doc = (text: string, p = "/p/app/CURRENT.md"): StatusDocReply => ({ ok: true, doc: { path: p, text, mtime: "2026-12-08T00:00:00.000Z" } });

function setup(o: { sessions?: ProjSession[]; reply?: (dir: string) => Promise<StatusDocReply>; statusDoc?: boolean } = {}) {
  let now = NOW;
  const repo = new Repo(openDb(":memory:"));
  const bus = new EventBus(repo);
  const live: ProjSession[] = o.sessions ?? [];
  const calls: string[] = [];
  const p = new ProjectsService({
    repo,
    bus,
    sessions: () => live,
    ...(o.statusDoc === false
      ? {}
      : {
          statusDoc: async (host: string, dir: string) => {
            calls.push(`${host}:${dir}`);
            return o.reply ? o.reply(dir) : { ok: true, doc: null };
          },
        }),
    now: () => now,
    docTimeoutMs: 50,
  });
  const count = () => (repo.db.prepare("SELECT count(*) AS n FROM projects").get() as { n: number }).n;
  return { p, repo, bus, live, calls, count, advance: (ms: number) => void (now += ms), setNow: (t: number) => void (now = t) };
}

describe("규칙(모모 projects.ts 그대로)", () => {
  it("projectRoot: 작업 폴더 꼬리(/.momo-worktrees/…, /.claude/worktrees/…)를 뗀다", () => {
    expect(projectRoot("/p/app/.momo-worktrees/feat-x/apps")).toBe("/p/app");
    expect(projectRoot("/p/app/.claude/worktrees/wf_1/apps/core")).toBe("/p/app");
    expect(projectRoot("/p/app/apps/web")).toBe("/p/app/apps/web");
    expect(projectRoot("/p/other/")).toBe("/p/other");
    expect(projectRoot(null)).toBeNull();
  });

  it("isShallowDir: 맨 위·한 칸·홈·홈 바로 아래는 얕고, 그 아래는 아니다", () => {
    for (const d of ["/", "/p", "/Users", "/Users/u", "/Users/u/", "/Users/u/Projects", "/home/u/code", "/root", "/root/x", "/var/root"]) expect(isShallowDir(d)).toBe(true);
    for (const d of ["/p/app", "/Users/u/Projects/foo", "/home/u/code/app", "/root/x/y", "/opt/srv/app"]) expect(isShallowDir(d)).toBe(false);
  });

  it("활동 시각 = 상태 바뀐 때·요청·답·시작·끝 중 가장 늦은 것", () => {
    expect(activityAt(sess({ sessionId: "a", stateAt: ago(50), lastMessageAt: ago(5), lastPromptAt: ago(8) }))).toBe(NOW - 5 * 60_000);
  });

  it("herdr 밖에서 끝난 세션(done·ended)만 빠진다", () => {
    expect(["working", "waiting_input", "needs_attention", "error", "unknown"].every((state) => inProjects({ viaHerdr: false, state: state as never }))).toBe(true);
    expect(inProjects({ viaHerdr: false, state: "done" }) || inProjects({ viaHerdr: false, state: "ended" })).toBe(false);
    // ACP 세션(O-58)은 herdr 밖이어도 끝난 뒤까지 프로젝트에 남는다
    expect(inProjects({ viaHerdr: false, state: "done", agent: "agy" })).toBe(true);
    expect(inProjects({ viaHerdr: true, state: "ended" })).toBe(true);
  });

  it("CURRENT.md 「## 진행 중」 첫 - 항목 한 줄, 200자 안. 칸·항목이 없으면 null", () => {
    expect(doingFromDoc(CURRENT)).toBe("앱 탭 개선(큰 작업): 일정·할 일·프로젝트");
    expect(doingFromDoc("## 진행 중\n\n## 다음")).toBeNull();
    expect(doingFromDoc("# 제목\n- 그냥 항목")).toBeNull();
    const long = doingFromDoc(`## 진행 중\n- ${"가".repeat(300)}`)!;
    expect(long.length).toBe(DOING_CHARS);
    expect(long.endsWith("…")).toBe(true);
  });
});

describe("세션에서 저절로", () => {
  it("처음 보는 cwd 의 세션 이벤트가 오면 kind=repo 프로젝트가 하나 생기고, 같은 저장소의 두 번째 세션은 새로 만들지 않는다", async () => {
    const { p, bus, live, count, repo } = setup();
    const off = p.attachBus(bus, (h, id) => live.find((s) => s.host === h && s.sessionId === id));
    live.push(sess({ sessionId: "a", cwd: "/p/notes" }));
    bus.publish("cc.session_updated", { host: "mbp", sessionId: "a", state: "waiting_input", prevState: null });
    expect(count()).toBe(1);
    const row = repo.db.prepare("SELECT * FROM projects").get() as { kind: string; name: string; created_by: string; last_active_at: string };
    expect(row).toMatchObject({ kind: "repo", name: "notes", created_by: "auto", last_active_at: ago(10) });
    // 같은 저장소(아래 폴더·worktree 포함)의 두 번째 세션
    live.push(sess({ sessionId: "b", cwd: "/p/notes/apps/web", stateAt: ago(1) }));
    live.push(sess({ sessionId: "c", cwd: "/p/notes/.claude/worktrees/wf_x" }));
    bus.publish("cc.session_updated", { host: "mbp", sessionId: "b", state: "working", prevState: null });
    bus.publish("cc.session_updated", { host: "mbp", sessionId: "c", state: "working", prevState: null });
    expect(count()).toBe(1);
    expect(p.projectOf(live[1]!)).toBe(p.projectOf(live[0]!));
    expect(p.get(p.projectOf(live[0]!)!)!.last_active_at).toBe(ago(1));
    // 다른 호스트의 같은 경로는 다른 저장소
    live.push(sess({ sessionId: "d", host: "mini", cwd: "/p/notes" }));
    bus.publish("cc.session_updated", { host: "mini", sessionId: "d", state: "working", prevState: null });
    expect(count()).toBe(2);
    off();
  });

  it("폴더 없이 직접 만든 같은 이름 프로젝트가 있으면 새 폴더 세션은 거기에 붙는다(둘이 생기지 않음)", () => {
    const { p, count } = setup();
    const mine = p.create({ name: "Akadia", by: "user" });
    const old = p.create({ name: "akadia", by: "user", repos: [{ host: "mbp", path: "/p/other" }] });
    const id = p.observe(sess({ sessionId: "a", workspace: "akadia", cwd: "/p/akadia" }))!;
    expect(id).toBe(mine.id);
    expect(id).not.toBe(old.id);
    expect(count()).toBe(2);
    expect(p.repos(id).map((r) => r.path)).toEqual(["/p/akadia"]);
    // 이름이 다르면 예전처럼 새로 만든다
    expect(p.observe(sess({ sessionId: "b", workspace: null, cwd: "/p/zeta" }))).not.toBe(mine.id);
  });

  it("herdr 워크스페이스가 있으면 kind=workspace 로 묶인다(다른 저장소도, 워크스페이스 없는 같은 저장소 세션도)", () => {
    const { p, count } = setup();
    const a = p.observe(sess({ sessionId: "a", workspace: "shop", cwd: "/p/shop-api" }))!;
    const b = p.observe(sess({ sessionId: "b", workspace: "shop", cwd: "/p/shop-web" }))!;
    const c = p.observe(sess({ sessionId: "c", workspace: null, cwd: "/p/shop-web/src" }))!;
    expect(count()).toBe(1);
    expect(new Set([a, b, c]).size).toBe(1);
    expect(p.get(a)).toMatchObject({ kind: "workspace", name: "shop" });
    expect(p.repos(a).map((r) => [r.path, r.workspace])).toEqual([
      ["/p/shop-api", "shop"],
      ["/p/shop-web", "shop"],
    ]);
  });

  it("윗폴더(홈) 세션이 먼저 보여도 아래 저장소 세션은 제 프로젝트를 따로 만든다(홈은 정확히 같은 폴더만 잇는다)", () => {
    const { p, count } = setup();
    const home = p.observe(sess({ sessionId: "h", cwd: "/Users/u", workspace: null }))!;
    expect(p.get(home)).toMatchObject({ kind: "repo", name: "u" });
    const foo = p.observe(sess({ sessionId: "f", cwd: "/Users/u/Projects/foo" }))!;
    const bar = p.observe(sess({ sessionId: "b", cwd: "/Users/u/Projects/bar/src" }))!;
    expect(new Set([home, foo, bar]).size).toBe(3);
    expect(count()).toBe(3);
    // ~/Projects(홈 바로 아래)도 얕은 폴더라 아래를 잇지 않는다
    const projDir = p.observe(sess({ sessionId: "pd", cwd: "/Users/u/Projects" }))!;
    expect(p.observe(sess({ sessionId: "z", cwd: "/Users/u/Projects/zed" }))).not.toBe(projDir);
    // 홈에서 다시 뜬 세션은 홈 프로젝트로(정확히 같은 폴더)
    expect(p.observe(sess({ sessionId: "h2", cwd: "/Users/u/" }))).toBe(home);
    expect(p.observe(sess({ sessionId: "r", cwd: "/root", host: "linux" }))).not.toBeNull();
    expect(p.observe(sess({ sessionId: "r2", cwd: "/root/app", host: "linux" }))).not.toBe(p.projectOf(sess({ sessionId: "r", cwd: "/root", host: "linux" })));
  });

  it("워크스페이스 pane 이 홈에 있으면 홈을 저장소로 붙이지 않는다 — 워크스페이스 이름으로만 소속, 홈 아래 다른 세션을 끌어오지 않는다", () => {
    const { p, count } = setup();
    // 홈 pane 이 먼저면 묶을 저장소가 없어 아직 만들지 않는다
    expect(p.observe(sess({ sessionId: "h0", workspace: "foo", cwd: "/Users/u" }))).toBeNull();
    const foo = p.observe(sess({ sessionId: "a", workspace: "foo", cwd: "/Users/u/Projects/foo" }))!;
    expect(p.observe(sess({ sessionId: "h", workspace: "foo", cwd: "/Users/u" }))).toBe(foo);
    expect(p.projectOf(sess({ sessionId: "h", workspace: "foo", cwd: "/Users/u" }))).toBe(foo);
    expect(p.repos(foo).map((r) => r.path)).toEqual(["/Users/u/Projects/foo"]);
    const zed = p.observe(sess({ sessionId: "z", workspace: null, cwd: "/Users/u/Projects/zed" }))!;
    expect(zed).not.toBe(foo);
    // 워크스페이스 없는 홈 세션도 foo 로 가지 않는다
    expect(p.observe(sess({ sessionId: "h2", workspace: null, cwd: "/Users/u" }))).not.toBe(foo);
    // 다른 워크스페이스의 홈 pane 이 foo 로(또는 홈 프로젝트로) 가지 않는다
    expect(p.observe(sess({ sessionId: "o", workspace: "other", cwd: "/Users/u" }))).toBeNull();
    expect(count()).toBe(3);
  });

  it("보통 깊이의 저장소는 아래 폴더 세션을 그대로 잇는다(얕은 폴더 규칙이 정상 저장소를 가르지 않음)", () => {
    const { p, count } = setup();
    const foo = p.observe(sess({ sessionId: "a", cwd: "/Users/u/Projects/foo" }))!;
    expect(p.observe(sess({ sessionId: "b", cwd: "/Users/u/Projects/foo/apps/web" }))).toBe(foo);
    expect(p.observe(sess({ sessionId: "c", cwd: "/Users/u/Projects/foo/.claude/worktrees/wf_1/apps" }))).toBe(foo);
    expect(p.observe(sess({ sessionId: "d", workspace: "foo", cwd: "/Users/u/Projects/foo/src" }))).toBe(foo);
    expect(count()).toBe(1);
  });

  it("repoRoot 가 없으면(옛 relay) 예전 그대로: 아래 폴더 세션이 먼저 보이면 갈린다", () => {
    const { p, count } = setup();
    const web = p.observe(sess({ sessionId: "a", cwd: "/Users/u/Projects/foo/apps/web" }))!;
    const foo = p.observe(sess({ sessionId: "b", cwd: "/Users/u/Projects/foo" }))!;
    expect(web).not.toBe(foo);
    expect(count()).toBe(2);
    // 뒤에 오는 아래 폴더 세션은 가장 깊은 줄로
    expect(p.observe(sess({ sessionId: "c", cwd: "/Users/u/Projects/foo/apps/web/src" }))).toBe(web);
    expect(p.observe(sess({ sessionId: "d", cwd: "/Users/u/Projects/foo/apps/core" }))).toBe(foo);
  });

  it("(F2-4) repoRoot 가 있으면 아래 폴더 세션이 먼저 와도 프로젝트 하나 — 저장소 줄은 맨 위 폴더, 이름은 맨 위 폴더 이름", () => {
    const { p, count } = setup();
    const R = "/Users/u/Projects/foo";
    const web = p.observe(sess({ sessionId: "a", cwd: `${R}/apps/web`, repoRoot: R }))!;
    expect(p.get(web)).toMatchObject({ name: "foo", kind: "repo", created_by: "auto" });
    expect(p.repos(web)).toEqual([{ host: "mbp", path: R, workspace: null }]);
    expect(p.observe(sess({ sessionId: "b", cwd: R, repoRoot: R }))).toBe(web);
    // 옛 relay 의 아래 폴더 세션(repoRoot 없음)도 맨 위 줄 아래라 같은 프로젝트
    expect(p.observe(sess({ sessionId: "c", cwd: `${R}/apps/core` }))).toBe(web);
    // 저장소 밖에 둔 worktree(relay 가 본 저장소 맨 위를 알려 줌)도 같은 프로젝트, 다른 호스트는 따로
    expect(p.observe(sess({ sessionId: "d", cwd: "/Users/u/wt/foo-feature", repoRoot: R }))).toBe(web);
    expect(p.projectOf(sess({ sessionId: "d", cwd: "/Users/u/wt/foo-feature", repoRoot: R }))).toBe(web);
    expect(p.observe(sess({ sessionId: "e", host: "mini", cwd: `${R}/apps/web`, repoRoot: R }))).not.toBe(web);
    expect(count()).toBe(2);
  });

  it("(F2-4) repoRoot 가 얕은 폴더(홈이 저장소 — dotfiles)면 쓰지 않고 세션 폴더로(얕은 폴더 규칙 그대로)", () => {
    const { p } = setup();
    const a = p.observe(sess({ sessionId: "a", cwd: "/Users/u/Projects/foo", repoRoot: "/Users/u" }))!;
    expect(p.repos(a).map((r) => r.path)).toEqual(["/Users/u/Projects/foo"]);
    const b = p.observe(sess({ sessionId: "b", cwd: "/Users/u/Projects/bar", repoRoot: "/Users/u" }))!;
    expect(b).not.toBe(a);
  });

  it("(F2-4) 이미 갈린 저절로 만든 두 프로젝트는 맨 위 폴더가 알려질 때 합쳐진다 — 딸린 줄(태그·할 일·맡긴 일·회의록) 옮기고 빈 쪽은 보관", () => {
    const { p, repo, bus, count } = setup();
    const db = repo.db;
    const R = "/Users/u/Projects/foo";
    // 옛 relay 때 갈림(아래 폴더 먼저)
    const web = p.observe(sess({ sessionId: "a", cwd: `${R}/apps/web`, workspace: "web" }))!;
    const foo = p.observe(sess({ sessionId: "b", cwd: R }))!;
    expect(web).not.toBe(foo);
    insertFakeGoal(db, "g-ship");
    insertFakeGoal(db, "g-both");
    p.setGoalTag(web, "g-ship", false);
    p.setGoalTag(web, "g-both", false);
    p.suggestGoalTag(foo, "g-both");
    const at = "2026-12-08T00:00:00Z";
    db.prepare("INSERT INTO todos (title, project_id, created_at, updated_at) VALUES ('배포 확인', ?, ?, ?)").run(web, at, at);
    db.prepare("INSERT INTO aside_chats (id, title, status, created_at, updated_at, project_id) VALUES ('c1', '맡긴 일', 'done', ?, ?, ?)").run(at, at, web);
    db.prepare("INSERT INTO aside_scripts (name, code, created_at, updated_at, project_id) VALUES ('대본', 'x', ?, ?, ?)").run(at, at, web);
    db.prepare("INSERT INTO listen_talk_summaries (first_conversation_id, last_conversation_id, started_at, ended_at, model, created_at, updated_at, project_id) VALUES (1, 2, ?, ?, 'm', ?, ?, ?)").run(at, at, at, at, web);
    db.prepare("INSERT INTO listen_meetings (group_id, device_id, started_at, speakers, suggested_at, project_id) VALUES (1, 'd', ?, 2, ?, ?)").run(at, at, web);
    db.prepare("INSERT INTO candidates (kind, text, created_at, project_id) VALUES ('todo', '후보', ?, ?)").run(at, web);
    const events: { id: string; why: string }[] = [];
    bus.subscribe((e) => void (e.type === "projects.updated" && events.push(e.data as { id: string; why: string })));

    // 새 relay: 아래 폴더 세션이 맨 위 폴더를 알려 줌 → 합침
    expect(p.observe(sess({ sessionId: "a", cwd: `${R}/apps/web`, workspace: "web", repoRoot: R }))).toBe(foo);
    expect(p.repos(foo).map((r) => r.path).sort()).toEqual([R, `${R}/apps/web`]);
    expect(p.repos(web)).toEqual([]);
    expect(p.get(web)!.archived_at).not.toBeNull();
    expect(p.get(foo)!.archived_at).toBeNull();
    expect(count()).toBe(2); // 지우지 않음
    // 태그: 겹치면 확인한 쪽(suggested=false)
    expect(p.goalTags(foo)).toEqual([
      { goalId: "g-both", suggested: false },
      { goalId: "g-ship", suggested: false },
    ]);
    expect(p.goalTags(web)).toEqual([]);
    for (const t of ["todos", "aside_chats", "aside_scripts", "listen_talk_summaries", "listen_meetings", "candidates"]) {
      expect((db.prepare(`SELECT project_id AS id FROM ${t}`).all() as { id: string }[]).map((r) => r.id), t).toEqual([foo]);
    }
    expect(repo.listAudit().find((a) => a.action === "project.merge")).toMatchObject({ target: web });
    expect(events).toContainEqual({ id: web, why: "merge" });
    // 다시 봐도 그대로(합칠 것 없음), 아래 폴더 세션은 계속 맨 위 프로젝트로
    expect(p.observe(sess({ sessionId: "c", cwd: `${R}/apps/web/src` }))).toBe(foo);
    expect(p.get(web)!.archived_at).not.toBeNull();
  });

  it("(F2-4) 맨 위 줄이 아직 없으면 아래 폴더 프로젝트 하나가 맨 위 줄을 받고, 다른 갈린 것은 합쳐진다", () => {
    const { p } = setup();
    const R = "/Users/u/Projects/foo";
    const web = p.observe(sess({ sessionId: "a", cwd: `${R}/apps/web` }))!;
    const core = p.observe(sess({ sessionId: "b", cwd: `${R}/apps/core` }))!;
    expect(p.get(web)!.name).toBe("web");
    expect(p.observe(sess({ sessionId: "c", cwd: `${R}/apps/core`, repoRoot: R }))).toBe(web);
    expect(p.get(web)!.name).toBe("foo");
    expect(p.repos(web).map((r) => r.path).sort()).toEqual([R, `${R}/apps/core`, `${R}/apps/web`]);
    expect(p.get(core)!.archived_at).not.toBeNull();
  });

  it("(F2-4) 직접 만든 프로젝트·손으로 붙인 저장소 줄은 합치지 않는다", () => {
    const { p, repo } = setup();
    const R = "/Users/u/Projects/foo";
    // 직접 만든 프로젝트의 아래 폴더 줄 — 그대로, 그 폴더 세션도 그대로 그 프로젝트로
    const m = p.create({ name: "웹 화면", by: "user", repos: [{ host: "mbp", path: `${R}/apps/web` }] });
    // 저절로 만든 프로젝트에 사용자가 손으로 붙인 아래 폴더 줄 — 그대로
    const docsAuto = p.observe(sess({ sessionId: "x", cwd: "/p/docs" }))!;
    p.addRepo(docsAuto, { host: "mbp", path: `${R}/docs` });
    const top = p.observe(sess({ sessionId: "a", cwd: R, repoRoot: R }))!;
    expect(top).not.toBe(m.id);
    expect(p.observe(sess({ sessionId: "b", cwd: `${R}/apps/web`, repoRoot: R }))).toBe(m.id);
    expect(p.observe(sess({ sessionId: "c", cwd: `${R}/docs`, repoRoot: R }))).toBe(docsAuto);
    expect(p.repos(m.id).map((r) => r.path)).toEqual([`${R}/apps/web`]);
    expect(p.repos(docsAuto).map((r) => r.path).sort()).toEqual([`${R}/docs`, "/p/docs"]);
    expect(p.get(m.id)!.archived_at).toBeNull();
    expect(p.get(docsAuto)!.archived_at).toBeNull();
    expect(repo.listAudit().some((a) => a.action === "project.merge")).toBe(false);
    // 맨 위 줄이 직접 만든 프로젝트 것이면 저절로 만든 아래 폴더 프로젝트를 그쪽으로 합치지도 않는다
    const { p: q } = setup();
    const sub = q.observe(sess({ sessionId: "a", cwd: `${R}/apps/web` }))!;
    const mine = q.create({ name: "내 것", by: "user", repos: [{ host: "mbp", path: R }] });
    expect(q.observe(sess({ sessionId: "a", cwd: `${R}/apps/web`, repoRoot: R }))).toBe(sub);
    expect(q.repos(mine.id).map((r) => r.path)).toEqual([R]);
  });

  it("(F2-4) 다른 저장소가 남는 워크스페이스 프로젝트에서 옮긴 줄은 워크스페이스를 비운다 — 그 워크스페이스의 다른 저장소 세션은 원래 프로젝트에 남음", () => {
    const { p } = setup();
    const W = "/Users/u/w";
    const ws = p.observe(sess({ sessionId: "a", workspace: "W", cwd: `${W}/foo/apps/web` }))!;
    expect(p.observe(sess({ sessionId: "b", workspace: "W", cwd: `${W}/bar` }))).toBe(ws);
    // 훅만 있는 세션(워크스페이스 없음)이 저장소 맨 위에서 — 옛 relay 라 따로 생김
    const foo = p.observe(sess({ sessionId: "c", cwd: `${W}/foo` }))!;
    expect(foo).not.toBe(ws);
    expect(p.repos(ws).map((r) => r.path).sort()).toEqual([`${W}/bar`, `${W}/foo/apps/web`]);
    // 새 relay 가 맨 위 폴더를 알려 줌 → 아래 폴더 줄이 foo 로 옮겨지고 워크스페이스는 비워진다
    expect(p.observe(sess({ sessionId: "c", cwd: `${W}/foo`, repoRoot: `${W}/foo` }))).toBe(foo);
    expect(p.repos(foo)).toContainEqual({ host: "mbp", path: `${W}/foo/apps/web`, workspace: null });
    expect(p.repos(ws)).toEqual([{ host: "mbp", path: `${W}/bar`, workspace: "W" }]);
    expect(p.get(ws)!.archived_at).toBeNull();
    // 같은 워크스페이스의 다른 저장소 세션은 원래 프로젝트에
    expect(p.projectOf(sess({ sessionId: "b", workspace: "W", cwd: `${W}/bar` }))).toBe(ws);
    expect(p.observe(sess({ sessionId: "d", workspace: "W", cwd: `${W}/baz` }))).toBe(ws);
    // 아래 폴더 세션은 맨 위 프로젝트로
    expect(p.projectOf(sess({ sessionId: "a", cwd: `${W}/foo/apps/web`, repoRoot: `${W}/foo` }))).toBe(foo);
  });

  it("(F2-4) 맨 위 폴더 안쪽의 독립 저장소(따로 clone)는 그 세션이 보이는 동안 합치지 않는다", () => {
    const O = "/Users/u/Projects/outer";
    const I = `${O}/vendor/inner`;
    const innerSess = sess({ sessionId: "i", cwd: I, repoRoot: I });
    const { p, live } = setup({ sessions: [innerSess] });
    const inner = p.observe(innerSess)!;
    const outerSess = sess({ sessionId: "o", cwd: O, repoRoot: O });
    live.push(outerSess);
    const outer = p.observe(outerSess)!;
    expect(outer).not.toBe(inner);
    expect(p.get(inner)).toMatchObject({ name: "inner", archived_at: null });
    expect(p.repos(inner).map((r) => r.path)).toEqual([I]);
    expect(p.observe(innerSess)).toBe(inner);
    expect(p.observe(sess({ sessionId: "o2", cwd: `${O}/src`, repoRoot: O }))).toBe(outer);
  });

  it("(F2-4) 합칠 때 옮기는 표 목록이 DB 의 project_id 칸과 맞다(새 표를 더하면 PROJECT_REF_TABLES 에)", () => {
    const { repo } = setup();
    const tables = (repo.db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[]).map((t) => t.name);
    const withProject = tables.filter((t) => (repo.db.prepare(`PRAGMA table_info(${t})`).all() as { name: string }[]).some((c) => c.name === "project_id"));
    expect(withProject.sort()).toEqual([...PROJECT_REF_TABLES, ...PROJECT_SPECIAL_TABLES].sort());
  });

  it("저장소로 먼저 만든 프로젝트가 워크스페이스 안에서 보이면 그 워크스페이스로 바뀐다(새로 만들지 않음)", () => {
    const { p, count } = setup();
    const a = p.observe(sess({ sessionId: "a", cwd: "/p/blog" }))!;
    expect(p.get(a)!.kind).toBe("repo");
    expect(p.observe(sess({ sessionId: "b", workspace: "writing", cwd: "/p/blog" }))).toBe(a);
    expect(p.get(a)).toMatchObject({ kind: "workspace", name: "writing" });
    expect(count()).toBe(1);
  });

  it("herdr 밖에서 끝난 세션(헤드리스 자동 실행)은 프로젝트를 만들지 않는다, herdr 안에서 끝난 세션은 끝남으로 센다", async () => {
    const off = { viaHerdr: false, pane: null };
    const pane = (sessionId: string, at: string) => applyHerdr(undefined, "mbp", { pane: `w1:${sessionId}`, tabId: "t1", sessionId, status: "working", cwd: "/p/app", title: "" }, at);
    const done = { ...applyHook(pane("h", ago(40)), "mbp", { hook: "Stop", sessionId: "h", pane: "w1:h", cwd: "/p/app" }, ago(20)), workspace: "app" };
    const ended = { ...endSession(pane("h2", ago(40)), ago(5)), workspace: "app" };
    const { p, count } = setup({
      sessions: [
        ...Array.from({ length: 3 }, (_, i) => sess({ ...off, sessionId: `run${i}`, cwd: "/p/batch/run", state: "ended", stateAt: ago(2 + i), endedAt: ago(2 + i) })),
        done,
        ended,
        sess({ ...off, sessionId: "m-off", cwd: "/p/app", state: "ended", stateAt: ago(1), endedAt: ago(1) }),
      ],
    });
    const b = await p.list();
    expect(count()).toBe(1);
    expect(b.projects.map((x) => x.name)).toEqual(["app"]);
    expect(b.projects[0]!.counts).toEqual({ working: 0, waiting: 0, needsYou: 0, done: 2 });
    expect(b.projects[0]!.sessions.map((s) => s.sessionId).sort()).toEqual(["h", "h2"]);
  });
});

describe("직접 만들기·저장소·목표 태그", () => {
  it("직접 만든 프로젝트에 저장소 두 개를 붙일 수 있고, 그 저장소 세션은 그 프로젝트로 간다(새로 만들지 않음)", async () => {
    const { p, count } = setup();
    const m = p.create({ name: "이사 준비", by: "user" });
    expect(m).toMatchObject({ kind: "manual", created_by: "user" });
    p.addRepo(m.id, { host: "mbp", path: "/p/move-site" });
    p.addRepo(m.id, { host: "mini", path: "/p/move-scripts/" });
    expect(p.repos(m.id).map((r) => `${r.host}:${r.path}`)).toEqual(["mbp:/p/move-site", "mini:/p/move-scripts"]);
    expect(p.observe(sess({ sessionId: "a", cwd: "/p/move-site/web" }))).toBe(m.id);
    expect(p.observe(sess({ sessionId: "b", host: "mini", cwd: "/p/move-scripts" }))).toBe(m.id);
    expect(count()).toBe(1);
    expect(() => p.addRepo(m.id, { host: "mbp", path: "relative/path" })).toThrow(/절대 경로/);
  });

  it("다른 프로젝트에 붙어 있던 저장소를 붙이면 옮기고, 비게 된 저절로 만든 프로젝트는 보관한다", () => {
    const { p } = setup();
    const auto = p.observe(sess({ sessionId: "a", cwd: "/p/tool" }))!;
    const m = p.create({ name: "도구 모음", by: "user" });
    expect(p.addRepo(m.id, { host: "mbp", path: "/p/tool" })).toEqual({ movedFrom: auto });
    expect(p.get(auto)!.archived_at).not.toBeNull();
    expect(p.observe(sess({ sessionId: "b", cwd: "/p/tool" }))).toBe(m.id);
  });

  it("수정: 이름과 폴더를 한 번에 바꾸고, 하나라도 틀리면 아무것도 안 바뀐다", () => {
    const { p } = setup();
    const auto = p.observe(sess({ sessionId: "a", cwd: "/p/new" }))!;
    const m = p.create({ name: "이사", by: "user", repos: [{ host: "mbp", path: "/p/old" }] });
    expect(() => p.edit(m.id, { name: "바뀜", remove: [{ host: "mbp", path: "/p/old" }], add: [{ host: "mbp", path: "relative" }] })).toThrow(/절대 경로/);
    expect(p.get(m.id)!.name).toBe("이사");
    expect(p.repos(m.id).map((r) => r.path)).toEqual(["/p/old"]);
    expect(p.edit(m.id, { name: "바뀜", remove: [{ host: "mbp", path: "/p/old" }], add: [{ host: "mbp", path: "/p/new/" }] })).toEqual({ movedFrom: ["new"] });
    expect(p.get(m.id)!.name).toBe("바뀜");
    expect(p.repos(m.id).map((r) => r.path)).toEqual(["/p/new"]);
    expect(p.get(auto)!.archived_at).not.toBeNull();
    expect(p.observe(sess({ sessionId: "a", cwd: "/p/new" }))).toBe(m.id);
    expect(p.observe(sess({ sessionId: "b", cwd: "/p/old" }))).not.toBe(m.id);
  });

  it("수정: 워크스페이스 프로젝트의 폴더를 바꾸면 워크스페이스를 이어받고, 뗀 폴더는 도로 붙지 않는다", () => {
    const { p } = setup();
    const id = p.observe(sess({ sessionId: "a", cwd: "/p/old", workspace: "w" }))!;
    p.edit(id, { remove: [{ host: "mbp", path: "/p/old" }], add: [{ host: "mbp", path: "/p/new" }] });
    expect(p.observe(sess({ sessionId: "a", cwd: "/p/old", workspace: "w" }))).toBe(id);
    expect(p.observe(sess({ sessionId: "b", cwd: "/p/new", workspace: "w" }))).toBe(id);
    expect(p.repos(id).map((r) => r.path)).toEqual(["/p/new"]);
  });

  it("이름을 고친 저절로 만든 프로젝트는 워크스페이스 세션이 와도 이름이 그대로다", () => {
    const { p } = setup();
    const id = p.observe(sess({ sessionId: "a", cwd: "/p/tool" }))!;
    p.edit(id, { name: "내 도구" });
    expect(p.observe(sess({ sessionId: "a", cwd: "/p/tool", workspace: "w" }))).toBe(id);
    expect(p.get(id)!.name).toBe("내 도구");
  });

  it("만들기는 한 번에: 뒤 저장소가 틀리면(상대 경로) 프로젝트·앞 저장소·옮김이 남지 않는다", () => {
    const { p, count, repo } = setup();
    const auto = p.observe(sess({ sessionId: "a", cwd: "/p/tool" }))!;
    expect(() =>
      p.create({ name: "망가진 것", by: "user", repos: [{ host: "mbp", path: "/p/tool" }, { host: "mbp", path: "/p/new" }, { host: "mbp", path: "relative" }] }),
    ).toThrow(/절대 경로/);
    expect(count()).toBe(1);
    expect(p.repos(auto).map((r) => r.path)).toEqual(["/p/tool"]);
    expect(p.get(auto)!.archived_at).toBeNull();
    expect((repo.db.prepare("SELECT count(*) AS n FROM project_repos").get() as { n: number }).n).toBe(1);
    expect(repo.listAudit(10).some((a) => a.action === "project.create")).toBe(false);
  });

  it("keepOwned 면 다른 프로젝트에 붙은 저장소는 옮기지 않고 빈 저장소만 붙인다", () => {
    const { p } = setup();
    const auto = p.observe(sess({ sessionId: "a", cwd: "/p/tool" }))!;
    expect(p.repoOwner("mbp", "/p/tool/")?.id).toBe(auto);
    const m = p.create({ name: "모음", by: "otto", keepOwned: true, repos: [{ host: "mbp", path: "/p/tool" }, { host: "mbp", path: "/p/free" }] });
    expect(p.repos(m.id).map((r) => r.path)).toEqual(["/p/free"]);
    expect(p.repos(auto).map((r) => r.path)).toEqual(["/p/tool"]);
    expect(p.get(auto)!.archived_at).toBeNull();
  });

  it("목표 태그: 넣기·권함(suggested)·확인·떼기, goal_id 는 goals 표의 것만(v32)", () => {
    const { p, repo } = setup();
    expect(() => p.create({ name: "건강", goalIds: ["g-run"], by: "otto" })).toThrow(/없는 목표/);
    insertFakeGoal(repo.db, "g-run");
    insertFakeGoal(repo.db, "g-sleep");
    const m = p.create({ name: "건강", goalIds: ["g-run"], by: "otto" });
    p.setGoalTag(m.id, "g-sleep", true);
    expect(p.goalTags(m.id)).toEqual([
      { goalId: "g-run", suggested: false },
      { goalId: "g-sleep", suggested: true },
    ]);
    p.setGoalTag(m.id, "g-sleep", false);
    expect(p.goalTags(m.id)[1]).toEqual({ goalId: "g-sleep", suggested: false });
    expect(p.removeGoalTag(m.id, "g-run")).toBe(true);
    expect(p.goalTags(m.id).map((g) => g.goalId)).toEqual(["g-sleep"]);
    expect(() => p.setGoalTag(m.id, "nope", false)).toThrow(/없는 목표/);
    // suggestGoalTag 는 확인한 태그를 권함으로 되돌리지 않는다
    expect(p.suggestGoalTag(m.id, "g-sleep")).toBe(false);
    expect(p.goalTags(m.id)).toEqual([{ goalId: "g-sleep", suggested: false }]);
    expect(p.suggestGoalTag(m.id, "g-run")).toBe(true);
    expect(p.goalTags(m.id)).toContainEqual({ goalId: "g-run", suggested: true });
    // 목표를 지우면 태그도 지워진다(트리거)
    repo.db.prepare("DELETE FROM goals WHERE id = 'g-sleep'").run();
    expect(p.goalTags(m.id).map((g) => g.goalId)).toEqual(["g-run"]);
  });
});

describe("보관·되살리기·조용함", () => {
  it("보관한 프로젝트는 목록에서 빠지고, 그 저장소에 새 세션이 뜨면 archived_at 이 비워진다", async () => {
    const { p, live, advance } = setup({ sessions: [sess({ sessionId: "a", cwd: "/p/game" })] });
    const id = p.observe(live[0]!)!;
    p.archive(id);
    expect(p.get(id)!.archived_at).not.toBeNull();
    const b = await p.list({ archived: true });
    expect(b.projects.map((x) => x.id)).not.toContain(id);
    expect(b.archived!.map((x) => x.id)).toEqual([id]);
    // 옛 세션이 계속 움직여도 그대로 보관
    live[0] = { ...live[0]!, stateAt: new Date(NOW + 60_000).toISOString() };
    advance(2 * 60_000);
    expect((await p.list()).projects).toHaveLength(0);
    // 보관 뒤 시작한 새 세션
    live.push(sess({ sessionId: "b", cwd: "/p/game", startedAt: new Date(NOW + 5 * 60_000).toISOString(), stateAt: new Date(NOW + 5 * 60_000).toISOString() }));
    advance(5 * 60_000);
    expect((await p.list()).projects.map((x) => x.id)).toEqual([id]);
    expect(p.get(id)!.archived_at).toBeNull();
  });

  it("마지막 활동 31일 전인 프로젝트만 quietOver30d 목록에 든다(29일 전은 보고판에 접혀서)", async () => {
    const { p } = setup({
      sessions: [
        sess({ sessionId: "old", cwd: "/p/old", stateAt: ago(31 * DAY), startedAt: ago(31 * DAY + 10) }),
        sess({ sessionId: "mid", cwd: "/p/mid", stateAt: ago(29 * DAY), startedAt: ago(29 * DAY + 10) }),
        sess({ sessionId: "new", cwd: "/p/new", stateAt: ago(5) }),
      ],
    });
    const b = await p.list();
    expect(b.quietOver30d.map((x) => x.name)).toEqual(["old"]);
    expect(b.projects.map((x) => [x.name, x.folded])).toEqual([
      ["new", false],
      ["mid", true],
    ]);
  });

  it("세션이 없어져도 DB last_active_at 으로 조용함을 잰다, 막 만든 직접 프로젝트는 접히지 않는다", async () => {
    const { p, live, setNow } = setup({ sessions: [sess({ sessionId: "a", cwd: "/p/x", stateAt: ago(3) })] });
    await p.list();
    live.length = 0;
    p.create({ name: "새 일", by: "user" });
    setNow(NOW + 32 * DAY * 60_000);
    const b = await p.list();
    expect(b.quietOver30d.map((x) => x.name)).toEqual(["x", "새 일"]);
    expect(b.projects).toHaveLength(0);
    setNow(NOW + 60_000);
    const c = await p.list();
    expect(c.projects.find((x) => x.name === "새 일")!.folded).toBe(false);
  });
});

describe("보고판 순서(O-30 — 최근 활동 순, 승인 기다림은 사실 수만)", () => {
  it("승인 기다림·상황 wait 가 있어도 차례는 최근 활동 순이다, 세션 줄도 최근 순. approvals 는 needs_attention 세션 수만", async () => {
    const sit = { asked: "", did: "", wait: "배포 확인하기", next: null, from: ago(30), at: ago(29) };
    const { p } = setup({
      sessions: [
        sess({ sessionId: "busy", workspace: "recent", cwd: "/p/recent", state: "working", stateAt: ago(1) }),
        sess({ sessionId: "w1", workspace: "blocked", cwd: "/p/blocked", state: "working", stateAt: ago(2) }),
        sess({ sessionId: "w2", workspace: "blocked", cwd: "/p/blocked", state: "needs_attention", stateAt: ago(40) }),
        sess({ sessionId: "s", workspace: "waits", cwd: "/p/waits", lastMessageAt: ago(30), situation: sit, stateAt: ago(30) }),
        sess({ sessionId: "q", workspace: "quiet", cwd: "/p/quiet", stateAt: ago(60 * 25), startedAt: ago(60 * 26) }),
      ],
    });
    const b = await p.list();
    expect(b.projects.map((x) => [x.name, x.approvals, x.folded])).toEqual([
      ["recent", 0, false],
      ["blocked", 1, false],
      ["waits", 0, false],
      ["quiet", 0, true],
    ]);
    expect(b.projects[1]!.sessions.map((s) => s.sessionId)).toEqual(["w1", "w2"]);
    expect(b.projects[1]!.sessions[0]).not.toHaveProperty("myTurn");
    const waiting = p.approvalsByProject();
    expect([...waiting.values()].flat().map((s) => s.sessionId)).toEqual(["w2"]);
  });
});

describe("요약·진행 한 줄(상태 문서)", () => {
  it("임시 저장소의 CURRENT.md 「## 요약」 칸을 읽어 summary 로 준다, 칸이 없으면 비운다", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "otto-proj-"));
    writeFileSync(path.join(dir, "CURRENT.md"), "# 상태\n\n## 요약\n- 리디자인 끝냄\n- 보고판 만드는 중\n\n## 진행 중\n- 보고판 띠\n");
    const { p, live } = setup({ sessions: [sess({ sessionId: "a", cwd: dir })], reply: async (d) => readLocalStatusDoc(d) });
    const b = await p.list();
    expect(b.projects[0]!.summary?.lines).toEqual(["리디자인 끝냄", "보고판 만드는 중"]);
    expect(b.projects[0]).toMatchObject({ doing: "보고판 띠", doingFrom: "current" });
    expect(p.get(b.projects[0]!.id)!.summary).toBe("리디자인 끝냄\n보고판 만드는 중");
    // 칸이 없어지면 비운다(캐시 지난 뒤)
    writeFileSync(path.join(dir, "CURRENT.md"), "# 상태\n\n## 진행 중\n- 다른 일\n");
    const { p: p2 } = setup({ sessions: live, reply: async (d) => readLocalStatusDoc(d) });
    expect((await p2.list()).projects[0]!.summary).toBeNull();
    expect(readLocalStatusDoc(path.join(dir, "없는 폴더")).ok).toBe(false);
  });

  it("CURRENT.md 가 있으면 진행 한 줄 current, 없으면 가장 최근 요청(request, 한 줄로)", async () => {
    const { p } = setup({
      sessions: [
        sess({ sessionId: "a", workspace: "app", stateAt: ago(1), lastPrompt: "시험 돌려 줘", lastPromptAt: ago(1) }),
        sess({ sessionId: "b", workspace: "notes", cwd: "/p/notes", stateAt: ago(2), lastPrompt: "옛 요청", lastPromptAt: ago(50) }),
        sess({ sessionId: "c", workspace: "notes", cwd: "/p/notes", stateAt: ago(3), lastPrompt: "로그인 고쳐 줘\n둘째 줄", lastPromptAt: ago(3) }),
      ],
      reply: async (dir) => (dir === "/p/app" ? doc(CURRENT) : { ok: true, doc: null }),
    });
    const { projects } = await p.list();
    expect(projects.map((x) => [x.name, x.doing, x.doingFrom])).toEqual([
      ["app", "앱 탭 개선(큰 작업): 일정·할 일·프로젝트", "current"],
      ["notes", "로그인 고쳐 줘 둘째 줄", "request"],
    ]);
  });

  it("문서를 못 읽으면(relay 끊김) DB 에 남은 마지막 요약 그대로, 폴더별 2분 캐시·동시 요청은 한 번만", async () => {
    let ok = true;
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const { p, calls, advance } = setup({
      sessions: [sess({ sessionId: "a", workspace: "app" })],
      reply: async () => (await gate, ok ? doc("## 요약\n- 끝냄") : { ok: false, error: "relay 끊김" }),
    });
    const both = Promise.all([p.list(), p.list()]);
    release();
    await both;
    expect(calls).toEqual(["mbp:/p/app"]);
    expect((await p.list()).projects[0]!.summary?.lines).toEqual(["끝냄"]);
    expect(calls).toHaveLength(1);
    ok = false;
    advance(3 * 60_000);
    expect((await p.list()).projects[0]!.summary?.lines).toEqual(["끝냄"]);
    expect(calls).toHaveLength(2);
  });

  it("문서가 늦으면 이번엔 request 로 바로 주고, 받아 둔 것을 다음에 쓴다", async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const { p } = setup({ sessions: [sess({ sessionId: "a", workspace: "app", lastPrompt: "요청", lastPromptAt: ago(1) })], reply: async () => (await gate, doc(CURRENT)) });
    expect((await p.list()).projects[0]).toMatchObject({ doing: "요청", doingFrom: "request" });
    release();
    await new Promise((r) => setTimeout(r, 0));
    expect((await p.list()).projects[0]).toMatchObject({ doingFrom: "current" });
  });
});

describe("도구 글(cc_projects — 모모 formatProjects)", () => {
  it("이름·상태 수·진행 한 줄·세션(host·session_id), 상태는 사실 낱말(승인 기다림), 24시간 조용한 것은 뺀다", async () => {
    const { p } = setup({
      sessions: [
        sess({ sessionId: "a", workspace: "app", lastPrompt: "시험 돌려 줘", lastPromptAt: ago(1) }),
        sess({ sessionId: "n", workspace: "notes", cwd: "/p/notes", state: "needs_attention", stateAt: ago(2) }),
        sess({ sessionId: "q", workspace: "quiet", cwd: "/p/quiet", stateAt: ago(60 * 25), startedAt: ago(60 * 26) }),
      ],
      reply: async (dir) => (dir === "/p/app" ? doc(CURRENT) : { ok: true, doc: null }),
    });
    const t = formatProjects((await p.list()).projects);
    expect(t).toContain("- app (입력 대기 1) · 폴더: /p/app");
    expect(t).toContain("CURRENT.md 진행 중: 앱 탭 개선");
    expect(t).toContain("- notes (승인 기다림 1)");
    expect(t).toContain("[승인 기다림] — host: mbp, session_id: n");
    expect(t).not.toContain("내 차례");
    expect(t).not.toContain("quiet");
    expect(t).not.toContain("필요 ");
    expect(formatProjects([])).toContain("없음");
  });
});

describe("세션 목록은 한 번만 읽는다(C1-2)", () => {
  // cc.sessions() 는 부를 때마다 lastModels(cc_tokens 14일치 GROUP BY)를 한 번 돈다 — 세션마다 다시 부르면 /api/projects 가 2.4초 걸렸다
  function counted(live: ProjSession[]) {
    const s = setup();
    let lastModels = 0;
    const p = new ProjectsService({
      repo: s.repo,
      sessions: () => {
        lastModels++;
        return live;
      },
      now: () => NOW,
      docTimeoutMs: 50,
    });
    return { p, calls: () => lastModels };
  }
  const many = Array.from({ length: 8 }, (_, i) => sess({ sessionId: `s${i}`, cwd: `/p/app${i % 3}/sub`, repoRoot: `/p/app${i % 3}` } as Partial<ProjSession> & { sessionId: string }));

  it("보고판(list) 한 번에 lastModels 1번", async () => {
    const { p, calls } = counted(many);
    const b = await p.list();
    expect(b.projects.length).toBeGreaterThan(0);
    expect(calls()).toBe(1);
  });

  it("방(room)·승인 기다림·syncAll 도 1번씩", async () => {
    const { p, calls } = counted(many);
    p.syncAll();
    expect(calls()).toBe(1);
    p.approvalsByProject();
    expect(calls()).toBe(2);
    const id = p.syncAll().values().next().value as string;
    const before = calls();
    await p.room(id);
    expect(calls() - before).toBe(1);
  });
});
