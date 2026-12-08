// 할 일 모듈·API·도구 시험(U21): 실제 모듈 목록으로 core 를 만들고(정책 파일 없음 = 쓰기는 ask) /api/todos 와 도구 묶음 todos 를 부른다.
// 시험 자료는 모두 가짜.
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { toolPolicy } from "../agent/tool-gate.ts";
import { buildCore, type Core } from "../core.ts";
import { ACTION_TODO_ADD, TODOS_GROUP } from "../todos/tools.ts";
import { insertFakeGoal } from "../plan/fake-goal.ts";
import { MODULES } from "./index.ts";

let core: Core | null = null;
afterEach(() => {
  core?.ctx.repo.db.close();
  core = null;
});

async function make(policyYaml?: string): Promise<Core> {
  const dir = mkdtempSync(path.join(tmpdir(), "otto-todos-"));
  const policyFile = path.join(dir, "policy.yaml");
  if (policyYaml) writeFileSync(policyFile, policyYaml);
  core = await buildCore({
    env: { OTTO_DATA_DIR: dir, OTTO_SECRETS: "memory", OTTO_TEST_MODE: "1", OTTO_ACCESS: "off", OTTO_BACKGROUND: "off", OTTO_POLICY_FILE: policyFile },
    modules: MODULES,
    log: () => {},
  });
  return core;
}

const call = async (c: Core, method: string, url: string, body?: unknown) => {
  const r = await c.web.request(`/api${url}`, {
    method,
    headers: { "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: r.status, body: (await r.json()) as Record<string, any> };
};

describe("할 일 API", () => {
  it("모듈이 등록되고, 만들기 → 오늘 목록 → 완료 → 끝낸 목록 → 되살리기 → 지우기", async () => {
    const c = await make();
    expect(c.modules.map((m) => m.name)).toContain("todos");
    const made = await call(c, "POST", "/todos", { title: "가짜 할 일" });
    expect(made.status).toBe(201);
    const id = made.body.todo.id as number;
    expect((await call(c, "GET", "/todos")).body.todos.map((t: { id: number }) => t.id)).toEqual([id]);
    const done = await call(c, "POST", `/todos/${id}/done`);
    expect(done.body.todo.doneAt).toBeTruthy();
    expect(done.body.next).toBeNull();
    expect((await call(c, "GET", "/todos?view=today")).body.todos).toEqual([]);
    expect((await call(c, "GET", "/todos?view=done")).body.todos.map((t: { id: number }) => t.id)).toEqual([id]);
    expect((await call(c, "POST", `/todos/${id}/reopen`)).body.todo.status).toBe("open");
    expect((await call(c, "PATCH", `/todos/${id}`, { title: "고친 할 일", dueDate: "2020-01-01" })).body.todo).toMatchObject({ title: "고친 할 일", overdue: true });
    expect((await call(c, "GET", "/todos")).body.todos[0].overdue).toBe(true);
    expect((await call(c, "DELETE", `/todos/${id}`)).status).toBe(200);
    expect((await call(c, "GET", `/todos/${id}`)).status).toBe(404);
    expect((await call(c, "POST", `/todos/${id}/done`)).status).toBe(404);
    expect(c.ctx.repo.listAudit().filter((a) => a.target === `todo:${id}`).every((a) => a.actor === "me")).toBe(true);
  });

  it("검사: 틀린 칸 400, 없는 view 400, 같은 (source, sourceRef) 는 200 으로 같은 줄", async () => {
    const c = await make();
    expect((await call(c, "POST", "/todos", { notes: "제목 없음" })).status).toBe(400);
    expect((await call(c, "POST", "/todos", { title: "x", repeat: "FREQ=YEARLY" })).status).toBe(400);
    expect((await call(c, "POST", "/todos", { title: "x", source: "weird" })).status).toBe(400);
    expect((await call(c, "GET", "/todos?view=weird")).status).toBe(400);
    const a = await call(c, "POST", "/todos", { title: "가져옴", source: "google", sourceRef: "t-1" });
    const b = await call(c, "POST", "/todos", { title: "가져옴", source: "google", sourceRef: "t-1" });
    expect([a.status, b.status]).toEqual([201, 200]);
    expect(b.body).toMatchObject({ created: false, todo: { id: a.body.todo.id } });
  });

  it("link: 프로젝트 하나(배열은 400)·목표, suggest: 낱말 겹치는 프로젝트를 권한다", async () => {
    const c = await make();
    const p = (await call(c, "POST", "/projects", { name: "가짜 이사 준비" })).body;
    const t = (await call(c, "POST", "/todos", { title: "이사 견적 받기" })).body.todo;
    const s = (await call(c, "GET", `/todos/${t.id}/suggest`)).body;
    expect(s.projects.map((x: { id: string }) => x.id)).toEqual([p.id]);
    expect(s.goals).toEqual([]);
    expect((await call(c, "POST", `/todos/${t.id}/link`, { projectId: [p.id, p.id] })).status).toBe(400);
    expect((await call(c, "POST", `/todos/${t.id}/link`, { projectId: "nope" })).status).toBe(400);
    expect((await call(c, "POST", `/todos/${t.id}/link`, { goalId: "g-1" })).status).toBe(400);
    insertFakeGoal(c.ctx.repo.db, "g-1");
    const linked = await call(c, "POST", `/todos/${t.id}/link`, { projectId: p.id, goalId: "g-1" });
    expect(linked.body.todo).toMatchObject({ projectId: p.id, projectName: "가짜 이사 준비", goalId: "g-1" });
    expect((await call(c, "GET", `/todos?view=open&project=${p.id}`)).body.todos.map((x: { id: number }) => x.id)).toEqual([t.id]);
    expect((await call(c, "GET", "/todos/999/suggest")).status).toBe(404);
  });
});

describe("할 일 도구", () => {
  it("묶음 todos 에 네 도구가 등록되고, 쓰기 셋은 정책 ask", async () => {
    const c = await make();
    const tools = c.ctx.services.get("agent")!.tools;
    expect(tools.tools(TODOS_GROUP).map((t) => [t.name, t.kind])).toEqual([
      ["todo_list", "read"],
      ["todo_add", "write"],
      ["todo_done", "write"],
      ["todo_link", "write"],
    ]);
    for (const n of ["todo_add", "todo_done", "todo_link"]) expect(toolPolicy(`mcp__todos__${n}`, tools, c.ctx.policy).kind).toBe("ask");
    expect(toolPolicy("mcp__todos__todo_list", tools, c.ctx.policy).kind).toBe("allow");
    expect(c.ctx.approvals.listActions().filter((a) => a.id.startsWith("todos.")).map((a) => [a.id, a.mode])).toEqual([
      ["todos.add", "ask"],
      ["todos.done", "ask"],
      ["todos.link", "ask"],
    ]);
  });

  it("todo_add 는 승인 없이 실행되지 않는다 — 승인 카드만, 승인하면 만들어진다(출처 agent)", async () => {
    const c = await make();
    const tools = c.ctx.services.get("agent")!.tools;
    const threadId = c.ctx.repo.createThread("시험").id;
    const out = await tools.invoke(TODOS_GROUP, "todo_add", { title: "가짜 장보기", due_date: "2026-12-09", repeat: "weekdays" }, { threadId }, { approvals: c.ctx.approvals });
    expect(out.isError).toBeFalsy();
    expect(out.content[0]!.text).toContain("승인 요청을 올렸어요");
    expect(c.ctx.services.get("todos")!.listOpen()).toEqual([]);
    const pending = c.ctx.repo.listApprovals({ status: "pending", limit: 10 });
    expect(pending).toHaveLength(1);
    expect(pending[0]).toMatchObject({ action: ACTION_TODO_ADD, summary: "할 일 만들기: 가짜 장보기", payload: { title: "가짜 장보기", dueDate: "2026-12-09", repeat: "FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR" } });
    const a = await c.ctx.approvals.approve(pending[0]!.id);
    expect(a.execStatus).toBe("succeeded");
    const list = c.ctx.services.get("todos")!.listOpen();
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ title: "가짜 장보기", source: "agent", repeatText: "평일" });

    // todo_done·todo_link 도 카드만
    const id = list[0]!.id;
    const d = await tools.invoke(TODOS_GROUP, "todo_done", { id }, { threadId }, { approvals: c.ctx.approvals });
    expect(d.content[0]!.text).toContain("승인 요청을 올렸어요");
    expect(c.ctx.services.get("todos")!.get(id)!.status).toBe("open");
    // 틀린 반복·없는 할 일·없는 프로젝트는 도구 오류(카드 안 올림)
    expect((await tools.invoke(TODOS_GROUP, "todo_add", { title: "x", repeat: "FREQ=YEARLY" }, { threadId }, { approvals: c.ctx.approvals })).isError).toBe(true);
    expect((await tools.invoke(TODOS_GROUP, "todo_done", { id: 999 }, { threadId }, { approvals: c.ctx.approvals })).isError).toBe(true);
    expect((await tools.invoke(TODOS_GROUP, "todo_link", { id, project: "없는 프로젝트" }, { threadId }, { approvals: c.ctx.approvals })).isError).toBe(true);
    expect(c.ctx.repo.listApprovals({ status: "pending", limit: 10 })).toHaveLength(1);

    const l = await tools.invoke(TODOS_GROUP, "todo_list", { which: "open" }, { threadId });
    expect(l.content[0]!.text).toContain("가짜 장보기");
  });

  it("정책 auto_approve 에 todos.add 를 적으면 바로 만든다", async () => {
    const c = await make("auto_approve:\n  - todos.add\n");
    const threadId = c.ctx.repo.createThread("시험").id;
    const out = await c.ctx.services.get("agent")!.tools.invoke(TODOS_GROUP, "todo_add", { title: "가짜" }, { threadId }, { approvals: c.ctx.approvals });
    expect(out.content[0]!.text).toContain("자동 실행됨");
    expect(c.ctx.services.get("todos")!.listToday().map((t) => t.title)).toEqual(["가짜"]);
  });
});
