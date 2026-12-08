// 후보함 모듈·API 시험(U27): 실제 모듈 목록으로 core 를 만들고(뒤 작업 끔) 정리 저장 알림 → 후보함, /api/candidates 넣기·버리기,
// /api/talks/:id/candidates·project, /api/heard/mode(기본 일상)를 부른다. 시험 자료는 모두 가짜.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { buildCore, type Core } from "../core.ts";
import { MODULES } from "./index.ts";

let core: Core | null = null;
afterEach(() => {
  core?.ctx.repo.db.close();
  core = null;
});

async function make(): Promise<Core> {
  const dir = mkdtempSync(path.join(tmpdir(), "otto-cands-"));
  core = await buildCore({
    env: { OTTO_DATA_DIR: dir, OTTO_SECRETS: "memory", OTTO_TEST_MODE: "1", OTTO_ACCESS: "off", OTTO_BACKGROUND: "off", OTTO_POLICY_FILE: path.join(dir, "policy.yaml") },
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

function summarized(c: Core, todos: string[]): number {
  const { repo, bus } = c.ctx;
  const at = new Date().toISOString();
  const conv = repo.createConversation("dev-cand0001", at);
  repo.addSegment(conv.id, { startAt: at, endAt: at, text: "가짜 문장", speaker: "1", stream: 1, lang: "ko" });
  repo.closeConversation(conv.id, at);
  const ins = { v: 2, kind: "meeting", title: "가짜 회의", points: [], decisions: [], todos: todos.map((text) => ({ text, who: "me", due: null, refs: [1] })), questions: [], truncated: false, events: [], theirs: [], nanalog: [] };
  repo.saveTalkSummary({ firstConversationId: conv.id, lastConversationId: conv.id, startedAt: at, endedAt: at, summary: "가짜 요약", model: "fake", insights: JSON.stringify(ins) }, at);
  bus.publish("g2.talk_summarized", { groupId: conv.id });
  return conv.id;
}

describe("후보함 API", () => {
  it("정리 저장 알림 → 대기 목록, 프로젝트 고르기 → 넣기는 할 일(같은 프로젝트)·버리기는 dropped", async () => {
    const c = await make();
    expect(c.modules.map((m) => m.name)).toContain("candidates");
    const g = summarized(c, ["가짜 할 일 하나", "가짜 할 일 둘"]);
    const list = await call(c, "GET", "/candidates");
    expect(list.status).toBe(200);
    expect(list.body.pending).toBe(2);
    expect(list.body.candidates.map((x: { talkRef: string; status: string }) => [x.talkRef, x.status])).toEqual([
      [`talk:${g}`, "pending"],
      [`talk:${g}`, "pending"],
    ]);
    expect(list.body.candidates[0].talk).toMatchObject({ id: g, title: "가짜 회의" });

    c.ctx.repo.db.prepare("INSERT INTO projects (id, name, kind, created_by, created_at) VALUES ('p-x', '가짜 프로젝트', 'manual', 'user', ?)").run(new Date().toISOString());
    expect((await call(c, "POST", `/talks/${g}/project`, { projectId: "p-x" })).body).toMatchObject({ projectId: "p-x", projectName: "가짜 프로젝트" });
    expect((await call(c, "POST", `/talks/${g}/project`, { projectId: 3 })).status).toBe(400);
    expect((await call(c, "POST", `/talks/99999/project`, { projectId: null })).status).toBe(404);

    const [a, b] = list.body.candidates as { id: number }[];
    const acc = await call(c, "POST", `/candidates/${a!.id}/accept`);
    expect(acc.status).toBe(200);
    expect(acc.body.candidate.status).toBe("accepted");
    expect(acc.body.todo).toMatchObject({ projectId: "p-x", source: "candidate" });
    expect((await call(c, "GET", `/todos/${acc.body.todo.id}`)).status).toBe(200);
    expect((await call(c, "POST", `/candidates/${a!.id}/accept`)).status).toBe(409);
    expect((await call(c, "POST", `/candidates/${b!.id}/drop`)).body.candidate.status).toBe("dropped");
    expect((await call(c, "GET", "/candidates")).body.pending).toBe(0);
    expect((await call(c, "GET", `/talks/${g}/candidates`)).body.candidates.map((x: { status: string }) => x.status).sort()).toEqual(["accepted", "dropped"]);
    expect((await call(c, "POST", "/candidates/999/drop")).status).toBe(404);
    expect(c.ctx.repo.listAudit().filter((x) => x.action === "candidates.accepted" || x.action === "candidates.dropped").every((x) => x.actor === "me")).toBe(true);
  });

  it("손으로 넣기·record 넣기(U28 한 줄 갈라 넣기에 이어짐 — 자세한 것은 record-lines.test)·잘못된 값", async () => {
    const c = await make();
    const made = await call(c, "POST", "/candidates", { kind: "record", text: "커피 4,500원" });
    expect(made.status).toBe(201);
    const acc = await call(c, "POST", `/candidates/${made.body.candidate.id}/accept`);
    expect(acc.status).toBe(200);
    expect(acc.body).toMatchObject({ todo: null, candidate: { status: "accepted" } });
    expect(typeof acc.body.recordLineId).toBe("number");
    expect((await call(c, "POST", "/candidates", { kind: "nope", text: "x" })).status).toBe(400);
    expect((await call(c, "GET", "/candidates?status=nope")).status).toBe(400);
  });

  it("들은 것 처리 기본은 일상(회의록 쓰기 끔), 뒤 작업 끔이면 회의 권함이 없다", async () => {
    const c = await make();
    const mode = await call(c, "GET", "/heard/mode");
    expect(mode.body).toMatchObject({ mode: "daily", meetings: [] });
    expect(mode.body.liveNotes === null || mode.body.liveNotes === false).toBe(true);
    expect((await call(c, "POST", "/heard/meetings/1/accept")).status).toBe(404);
  });
});
