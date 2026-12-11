// 시키기 모듈(U42a) 시험: 실제 core(포트 0·임시 데이터·메모리 비밀·뒤 작업 끔 — 모델·relay·Aside 없음)에서
// POST /api/projects/:id/dispatch·/api/dispatch(dryRun·404 비슷한 이름·400)와 GET /api/projects/:id/oneline 을 본다.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { startCore, type RunningCore } from "../core.ts";
import type { DispatchResult } from "../projects/dispatch.ts";
import { MODULES } from "./index.ts";

const running: RunningCore[] = [];
afterEach(async () => {
  for (const c of running.splice(0)) await c.stop();
});

async function start(): Promise<RunningCore> {
  const env = {
    OTTO_DATA_DIR: mkdtempSync(path.join(tmpdir(), "otto-dispatch-")),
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

const api = (c: RunningCore, p: string, body?: unknown) =>
  c.web.request(`/api${p}`, body === undefined ? {} : { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

async function withProject() {
  const c = await start();
  const r = await api(c, "/projects", { name: "otto", repos: [{ host: "mbp", path: "/w/otto" }] });
  expect(r.status).toBe(201);
  const id = ((await r.json()) as { id: string }).id;
  return { c, id };
}

describe("POST /api/projects/:id/dispatch · /api/dispatch", () => {
  it("dryRun: 웹 일은 Aside, '#otto 코드 일' 은 저장소 새 세션 — 보내지 않고 감사 로그는 plan", async () => {
    const { c, id } = await withProject();
    const a = (await (await api(c, `/projects/${id}/dispatch`, { text: "쿠팡에서 영수증 받아줘", dryRun: true })).json()) as DispatchResult;
    expect(a).toMatchObject({ dryRun: true, sent: null, confident: true, project: { id, name: "otto" } });
    expect(a.options.map((o) => o.target)).toEqual(["aside"]);

    const r = await api(c, "/dispatch", { text: "#otto 테스트 고쳐줘", dryRun: true });
    expect(r.status).toBe(200);
    const b = (await r.json()) as DispatchResult;
    expect(b.text).toBe("테스트 고쳐줘");
    expect(b.confident).toBe(true);
    expect(b.options[0]).toMatchObject({ target: "session", newSession: { host: "mbp", cwd: "/w/otto" } });

    const audits = c.ctx.repo.db.prepare("SELECT actor, action FROM audit_log WHERE action LIKE 'project.dispatch%' OR action LIKE 'cc.%' OR action LIKE 'aside.%' ORDER BY id").all();
    expect(audits).toEqual([
      { actor: "me", action: "project.dispatch.plan" },
      { actor: "me", action: "project.dispatch.plan" },
    ]);
  });

  it("없는 프로젝트 이름 → 404 와 비슷한 이름, '#' 없는 글은 400", async () => {
    const { c, id } = await withProject();
    const r = await api(c, "/dispatch", { text: "#ottto 테스트 고쳐줘", dryRun: true });
    expect(r.status).toBe(404);
    expect(await r.json()).toMatchObject({ error: "not_found", similar: [{ id, name: "otto", archived: false }] });
    expect((await api(c, "/projects/nothing-like-it/dispatch", { text: "고쳐줘" })).status).toBe(404);
    expect((await api(c, "/dispatch", { text: "테스트 고쳐줘" })).status).toBe(400);
  });

  it("뒤 작업이 꺼져 Aside 가 없으면 맡기기는 409(서비스 오류 → 글)", async () => {
    const { c, id } = await withProject();
    const r = await api(c, `/projects/${id}/dispatch`, { text: "쿠팡에서 영수증 받아줘" });
    expect(r.status).toBe(409);
    expect(((await r.json()) as { message: string }).message).toContain("뒤 작업");
  });
});

describe("GET /api/projects/:id/oneline", () => {
  it("요약도 모델도 없으면 from null, 없는 프로젝트는 404", async () => {
    const { c, id } = await withProject();
    expect(await (await api(c, `/projects/${id}/oneline`)).json()).toEqual({ projectId: id, summary: null, oneLine: null, from: null });
    expect((await api(c, "/projects/nope/oneline")).status).toBe(404);
  });
});

describe("GET /api/projects/:id/brief · POST …/brief/refresh(O-30)", () => {
  it("모델이 없으면 규칙 문장(사실만), 모름 말 없음, 원문 doc 칸, 없는 프로젝트는 404", async () => {
    const { c, id } = await withProject();
    const v = (await (await api(c, `/projects/${id}/brief`)).json()) as { projectId: string; sentences: string[]; from: string; refreshing: boolean; doc: unknown; at: number };
    expect(v).toMatchObject({ projectId: id, from: "rule", refreshing: false, doc: null });
    expect(v.sentences[0]).toBe("아직 이 프로젝트에서 돈 세션이 없어요.");
    expect(v.sentences.join(" ")).not.toMatch(/알 수 없|모르/);
    const r = (await (await api(c, `/projects/${id}/brief/refresh`, {})).json()) as { from: string };
    expect(r.from).toBe("rule");
    expect((await api(c, "/projects/nope/brief")).status).toBe(404);
    // 목록 한 문장은 모델 글만 — 규칙 문장은 목록에 안 나온다
    const board = (await (await api(c, "/projects")).json()) as { projects: { id: string; brief: string | null }[] };
    expect(board.projects.find((p) => p.id === id)?.brief ?? null).toBeNull();
  });
});
