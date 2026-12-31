// 프로젝트 모듈(U20) 시험: 실제 core(포트 0·임시 데이터·메모리 비밀·뒤 작업 끔)에 가짜 relay 를 붙여
// 세션이 보이면 프로젝트가 저절로 생기는 것, /api/projects(목록·방·만들기·고치기·저장소·태그·보관), 도구 등록(projects 묶음·cc_projects)을 본다.
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { RelayToCore } from "@otto/shared";
import { afterEach, describe, expect, it } from "vitest";
import { toolPolicy } from "../agent/tool-gate.ts";
import { hashToken } from "../cc/hub.ts";
import { CC_GROUP } from "../cc/tools.ts";
import { startCore, type RunningCore } from "../core.ts";
import type { ProjectBoard, ProjectView } from "../projects/service.ts";
import { PROJECTS_GROUP } from "../projects/tools.ts";
import { insertFakeGoal } from "../plan/fake-goal.ts";
import { MODULES } from "./index.ts";

const TOKEN = "t".repeat(43);
const running: RunningCore[] = [];
const sockets: WebSocket[] = [];
afterEach(async () => {
  for (const ws of sockets.splice(0)) ws.close();
  for (const c of running.splice(0)) await c.stop();
});

async function start(): Promise<RunningCore> {
  const env = {
    OTTO_DATA_DIR: mkdtempSync(path.join(tmpdir(), "otto-proj-mod-")),
    OTTO_WEB_PORT: "0",
    OTTO_MACHINE_PORT: "0",
    OTTO_RELAY_PORT: "0",
    OTTO_SECRETS: "memory",
    OTTO_TEST_MODE: "1",
    OTTO_ACCESS: "off",
    OTTO_BACKGROUND: "off",
    OTTO_CC_POLICY_FILE: path.join(mkdtempSync(path.join(tmpdir(), "otto-cc-pol-")), "none.yaml"),
    OTTO_POLICY_FILE: path.join(mkdtempSync(path.join(tmpdir(), "otto-pol-")), "none.yaml"),
  };
  const c = await startCore({ env, modules: MODULES, log: () => {} });
  running.push(c);
  return c;
}

async function relay(port: number) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/relay`);
  sockets.push(ws);
  await new Promise((r) => ws.addEventListener("open", r));
  const send = (m: RelayToCore) => ws.send(JSON.stringify(m));
  const welcome = new Promise((r) => ws.addEventListener("message", (e) => JSON.parse(String(e.data)).t === "welcome" && r(null)));
  send({ t: "hello", protocol: 1, host: "mbp", token: TOKEN, version: "0.1.0", epoch: "epoch-aaaa" });
  await welcome;
  return { ws, send };
}

const sleep = (ms = 60) => new Promise((r) => setTimeout(r, ms));
const now = () => new Date().toISOString();
const pane = (n: number, cwd: string, workspace?: string) => ({ pane: `w${n}:p1`, tabId: `w${n}:t1`, sessionId: `s${n}`, status: "idle" as const, cwd, title: "main", ...(workspace ? { workspace } : {}) });

const api = (c: RunningCore, p: string, init?: { method?: string; body?: unknown }) =>
  c.web.request(`/api${p}`, {
    method: init?.method ?? "GET",
    ...(init?.body === undefined ? {} : { headers: { "content-type": "application/json" }, body: JSON.stringify(init.body) }),
  });

describe("세션이 보이면 저절로(실제 relay)", () => {
  it("처음 보는 저장소 세션 → kind=repo 하나, 같은 저장소 두 번째 세션은 그대로, 워크스페이스 세션 → kind=workspace", async () => {
    const c = await start();
    c.ctx.repo.createHost("mbp", hashToken(TOKEN));
    const r = await relay(c.ports.relay);
    r.send({ t: "herdr", at: now(), pane: pane(1, "/p/notes") });
    r.send({ t: "herdr", at: now(), pane: pane(2, "/p/notes/sub") });
    r.send({ t: "herdr", at: now(), pane: pane(3, "/p/shop-api", "shop") });
    await sleep();
    const rows = c.ctx.repo.db.prepare("SELECT name, kind, created_by FROM projects ORDER BY name").all();
    expect(rows).toEqual([
      { name: "notes", kind: "repo", created_by: "auto" },
      { name: "shop", kind: "workspace", created_by: "auto" },
    ]);
    const b = (await (await api(c, "/projects")).json()) as ProjectBoard;
    expect(b.projects.map((p) => [p.name, p.sessions.length]).sort()).toEqual([
      ["notes", 2],
      ["shop", 1],
    ]);
  });
});

describe("/api/projects", () => {
  it("만들기·방·고치기(이름·목표 태그)·저장소 두 개 붙이기·떼기·보관·되살리기", async () => {
    const c = await start();
    insertFakeGoal(c.ctx.repo.db, "g1");
    insertFakeGoal(c.ctx.repo.db, "g2");
    expect((await api(c, "/projects", { method: "POST", body: { name: "가족 여행", goalIds: ["nope"] } })).status).toBe(400);
    const res = await api(c, "/projects", { method: "POST", body: { name: "가족 여행", repos: [{ host: "mbp", path: "/p/trip" }], goalIds: ["g1"] } });
    expect(res.status).toBe(201);
    const p = (await res.json()) as ProjectView;
    expect(p).toMatchObject({ name: "가족 여행", kind: "manual", createdBy: "user", goalTags: [{ goalId: "g1", suggested: false }] });
    expect((await api(c, "/projects", { method: "POST", body: { name: " " } })).status).toBe(400);

    expect((await api(c, `/projects/${p.id}/repos`, { method: "POST", body: { host: "mini", path: "/p/trip-photos" } })).status).toBe(200);
    expect((await api(c, `/projects/${p.id}/repos`, { method: "POST", body: { host: "mini", path: "rel" } })).status).toBe(400);
    let room = (await (await api(c, `/projects/${encodeURIComponent("가족 여행")}`)).json()) as ProjectView;
    expect(room.repos.map((r) => `${r.host}:${r.path}`)).toEqual(["mbp:/p/trip", "mini:/p/trip-photos"]);

    const patched = (await (await api(c, `/projects/${p.id}`, { method: "PATCH", body: { name: "여행", goalTags: [{ goalId: "g2", suggested: true }] } })).json()) as ProjectView;
    expect(patched.name).toBe("여행");
    expect(patched.goalTags).toEqual([
      { goalId: "g1", suggested: false },
      { goalId: "g2", suggested: true },
    ]);
    expect((await api(c, `/projects/${p.id}/goals/g1`, { method: "DELETE" })).status).toBe(200);
    expect((await api(c, `/projects/${p.id}/repos?host=mini&path=${encodeURIComponent("/p/trip-photos")}`, { method: "DELETE" })).status).toBe(200);
    room = (await (await api(c, `/projects/${p.id}`)).json()) as ProjectView;
    expect(room.repos).toHaveLength(1);
    expect(room.goalTags.map((g) => g.goalId)).toEqual(["g2"]);

    expect((await api(c, `/projects/${p.id}/archive`, { method: "POST" })).status).toBe(200);
    let b = (await (await api(c, "/projects?archived=1")).json()) as ProjectBoard;
    expect(b.projects.map((x) => x.id)).not.toContain(p.id);
    expect(b.archived!.map((x) => x.id)).toEqual([p.id]);
    expect((await api(c, `/projects/${p.id}/unarchive`, { method: "POST" })).status).toBe(200);
    b = (await (await api(c, "/projects")).json()) as ProjectBoard;
    expect(b.projects.map((x) => x.id)).toContain(p.id);
    expect(b.archived).toBeUndefined();

    expect((await api(c, "/projects/nope")).status).toBe(404);
    expect((await api(c, "/projects/nope/archive", { method: "POST" })).status).toBe(404);
    expect(c.ctx.repo.listAudit(50).map((a) => a.action)).toEqual(expect.arrayContaining(["project.create", "project.repo.add", "project.archive", "project.unarchive"]));
  });

  it("CURRENT.md 「## 요약」 칸(core 맥의 임시 저장소 — relay 가 못 읽으면 로컬로)", async () => {
    const c = await start();
    c.ctx.repo.setKv("projects.localHost", "mbp"); // 이 맥의 relay 는 꺼져 있다(전에 붙었던 이름)
    const dir = mkdtempSync(path.join(tmpdir(), "otto-proj-repo-"));
    writeFileSync(path.join(dir, "CURRENT.md"), "# 상태\n\n## 요약\n- 가짜 일 끝냄\n");
    const p = (await (await api(c, "/projects", { method: "POST", body: { name: "임시", repos: [{ host: "mbp", path: dir }] } })).json()) as ProjectView;
    const room = (await (await api(c, `/projects/${p.id}`)).json()) as ProjectView;
    expect(room.summary?.lines).toEqual(["가짜 일 끝냄"]);
    // 다른 기기의 경로는 이 맥에 같은 폴더가 있어도 읽지 않는다
    const far = (await (await api(c, "/projects", { method: "POST", body: { name: "먼 것", repos: [{ host: "air", path: `${dir}-far` }] } })).json()) as ProjectView;
    mkdirSync(`${dir}-far`);
    writeFileSync(path.join(`${dir}-far`, "CURRENT.md"), "## 요약\n- 남의 글\n");
    expect(((await (await api(c, `/projects/${far.id}`)).json()) as ProjectView).summary).toBeNull();
  });

  it("묶기 API: 이름만 같은 다른 기기의 프로젝트는 joinable 로 권하고, 누르면 하나가 된다. 권하지 않은 것은 409", async () => {
    const c = await start();
    const make = async (name: string, host: string) => (await (await api(c, "/projects", { method: "POST", body: { name, repos: [{ host, path: `/p/${name}` }] } })).json()) as ProjectView;
    const a = await make("notes", "mbp");
    const b = await make("notes", "air");
    const other = await make("etc", "air");
    const room = (await (await api(c, `/projects/${a.id}`)).json()) as ProjectView;
    expect(room.joinable).toEqual([{ id: b.id, name: "notes", hosts: ["air"], same: "name" }]);
    expect((await api(c, `/projects/${a.id}/join`, { method: "POST", body: { from: other.id } })).status).toBe(409);
    expect((await api(c, `/projects/${a.id}/join`, { method: "POST", body: { from: "nope" } })).status).toBe(404);
    expect((await api(c, `/projects/${a.id}/join`, { method: "POST", body: {} })).status).toBe(400);
    const joined = (await (await api(c, `/projects/${a.id}/join`, { method: "POST", body: { from: b.id } })).json()) as ProjectView;
    expect(joined.repos.map((r) => r.host).sort()).toEqual(["air", "mbp"]);
    expect(joined.joinable).toBeUndefined();
    expect(c.ctx.services.get("projects")!.get(b.id)!.archived_at).not.toBeNull();
  });
});

describe("도구 등록(U04 레지스트리)", () => {
  it("projects 묶음(project_list read·project_create direct)이 안내와 함께, cc 묶음에 cc_projects(read)", async () => {
    const c = await start();
    const reg = c.ctx.services.get("agent")!.tools;
    expect(reg.names()).toEqual(expect.arrayContaining([PROJECTS_GROUP, CC_GROUP]));
    expect(Object.fromEntries(reg.tools(PROJECTS_GROUP).map((t) => [t.name, t.kind]))).toEqual({ project_list: "read", project_create: "direct" });
    expect(reg.guides().find((g) => g.name === PROJECTS_GROUP)?.guide).toContain("project_list");
    expect(reg.tools(CC_GROUP).find((t) => t.name === "cc_projects")?.kind).toBe("read");
    expect(toolPolicy("mcp__projects__project_list", reg, c.ctx.policy)).toEqual({ kind: "allow" });
    expect(toolPolicy("mcp__claude_code__cc_projects", reg, c.ctx.policy)).toEqual({ kind: "allow" });
  });

  it("project_create 는 만들고(created_by otto, 감사 로그 agent) 같은 이름이면 만들지 않는다, project_list 에 나온다", async () => {
    const c = await start();
    const reg = c.ctx.services.get("agent")!.tools;
    const made = await reg.invoke(PROJECTS_GROUP, "project_create", { name: "블로그 개편" }, { threadId: "t" });
    expect(made.isError).toBeUndefined();
    expect(made.content[0]!.text).toContain("만들었어요");
    const again = await reg.invoke(PROJECTS_GROUP, "project_create", { name: "블로그 개편" }, { threadId: "t" });
    expect(again.content[0]!.text).toContain("이미 있는");
    expect(c.ctx.repo.db.prepare("SELECT created_by FROM projects").all()).toEqual([{ created_by: "otto" }]);
    expect(c.ctx.repo.listAudit(10).find((a) => a.action === "project.create")).toMatchObject({ actor: "agent" });
    const listed = await reg.invoke(PROJECTS_GROUP, "project_list", {}, { threadId: "t" });
    expect(listed.content[0]!.text).toContain("- 블로그 개편 (id: ");
    expect(c.ctx.repo.listApprovals({ limit: 10 })).toHaveLength(0);
  });

  it("project_create 는 다른 프로젝트에 붙은 저장소를 옮기지 않고 알려 주기만 한다", async () => {
    const c = await start();
    const reg = c.ctx.services.get("agent")!.tools;
    const svc = c.ctx.services.get("projects")!;
    const owner = svc.create({ name: "가짜 기존", by: "user", repos: [{ host: "mbp", path: "/p/taken" }] });
    const made = await reg.invoke(PROJECTS_GROUP, "project_create", { name: "새 묶음", repos: [{ host: "mbp", path: "/p/taken" }, { host: "mbp", path: "/p/free" }] }, { threadId: "t" });
    expect(made.isError).toBeUndefined();
    expect(made.content[0]!.text).toContain("저장소 1개 붙임");
    expect(made.content[0]!.text).toContain("옮기지 않았어요");
    expect(made.content[0]!.text).toContain(`mbp:/p/taken → 가짜 기존(id: ${owner.id})`);
    expect(svc.repos(owner.id).map((r) => r.path)).toEqual(["/p/taken"]);
  });
});
