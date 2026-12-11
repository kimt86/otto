// 맡긴 일 모듈(U34) 시험: 실제 모듈 목록으로 core 를 만들고(buildCore — 리스너·background 안 띄움) 맡긴 일 모듈만 가짜 Aside CLI 를 쥔 것으로 바꾼다.
// 프로젝트 묶기(골라서 맡기기 → aside_chats.project_id, 없으면 「그 밖」), 권하기, 감사 로그(exec·resume·stop), 뒤 작업 끔이면 Aside 를 안 부르는 것을 본다.
// 시험 자료는 모두 가짜(프로젝트 이름 otto·가짜 저장소 경로).
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { buildCore, type Core } from "../core.ts";
import { MemorySecrets } from "../memory-secrets.ts";
import { asideOpenRouterKey, MASTER_KEY_ITEM } from "../tasks/master-key.ts";
import type { AsideCli, AsideInspect, AsideProfiles, AsideTurn } from "../tasks/aside-cli.ts";
import type { AsideChat } from "../tasks/service.ts";
import { createAsideModule } from "./aside.ts";
import { MODULES } from "./index.ts";

/** 가짜 Aside: 부른 것만 적는다. exec·resume 은 timed_out(하는 중)으로 돌려 멈추기를 시험할 수 있게 */
class FakeCli implements AsideCli {
  calls: string[] = [];
  outcome: AsideTurn["outcome"] = "completed";
  inspectState: AsideInspect = { status: "idle", answer: "끝", error: null, title: null };
  async exec(prompt: string): Promise<AsideTurn> {
    this.calls.push(`exec ${prompt}`);
    return { id: `ses_${this.calls.length}`, outcome: this.outcome, answer: this.outcome === "completed" ? "답" : null, error: null };
  }
  async resume(id: string, prompt: string): Promise<AsideTurn> {
    this.calls.push(`resume ${id} ${prompt}`);
    return { id, outcome: this.outcome, answer: this.outcome === "completed" ? "또 답" : null, error: null };
  }
  async inspect(id: string): Promise<AsideInspect> {
    this.calls.push(`inspect ${id}`);
    return this.inspectState;
  }
  async steer(id: string) {
    this.calls.push(`steer ${id}`);
  }
  async stop(id: string) {
    this.calls.push(`stop ${id}`);
    this.inspectState = { status: "idle", answer: null, error: null, title: null };
  }
  async archive() {}
  async repl() {
    return { ok: true, output: "", error: null, ms: 1 };
  }
  async profiles(): Promise<AsideProfiles> {
    this.calls.push("profiles");
    return { profiles: [{ account: "u0:aaaaaaaa-0000-4000-8000-000000000000", label: "가짜 (fake)", email: "fake@example.test", connected: true }], defaultAccount: "u0:aaaaaaaa-0000-4000-8000-000000000000" };
  }
  async sessions() {
    return [];
  }
  killAll() {}
}

let core: Core | null = null;
afterEach(async () => {
  for (const m of core?.modules ?? []) await m.close?.();
  core?.ctx.repo.db.close();
  core = null;
});

async function make(o: { background: boolean; cli?: FakeCli }): Promise<Core> {
  const dir = mkdtempSync(path.join(tmpdir(), "otto-aside-mod-"));
  const modules = MODULES.map((m) => (m.name === "aside" ? createAsideModule(o.cli ? { cli: o.cli } : {}) : m));
  core = await buildCore({
    env: {
      OTTO_DATA_DIR: dir,
      OTTO_SECRETS: "memory",
      OTTO_TEST_MODE: "1",
      OTTO_ACCESS: "off",
      OTTO_BACKGROUND: o.background ? "on" : "off",
      OTTO_POLICY_FILE: path.join(dir, "policy.yaml"),
      OTTO_CC_POLICY_FILE: path.join(dir, "cc-policy.yaml"),
      OTTO_ASIDE_BIN: "off",
    },
    modules,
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

/** 가짜 프로젝트 둘: otto(저장소 ~/Projects/otto)·가계부 앱 */
async function projects(c: Core): Promise<{ otto: string; other: string }> {
  const a = await call(c, "POST", "/projects", { name: "otto", repos: [{ host: "mbp", path: "/Users/fake/Projects/otto" }] });
  const b = await call(c, "POST", "/projects", { name: "가계부 앱" });
  expect(a.status).toBe(201);
  expect(b.status).toBe(201);
  return { otto: a.body.id as string, other: b.body.id as string };
}

const projectCol = (c: Core, chatId: string) => (c.ctx.repo.db.prepare("SELECT project_id FROM aside_chats WHERE id = ?").get(chatId) as { project_id: string | null }).project_id;

describe("맡긴 일 모듈 — 프로젝트 묶기", () => {
  it("프로젝트를 골라 맡기면 aside_chats.project_id 가 저장되고 방 띠에 든다, 없이 맡기면 「그 밖」", async () => {
    const cli = new FakeCli();
    const c = await make({ background: true, cli });
    const p = await projects(c);
    const a = await call(c, "POST", "/aside/chats", { text: "otto 저장소 정리", projectId: p.otto });
    expect(a.status).toBe(201);
    const chatA = a.body.chat as AsideChat;
    expect(chatA.projectId).toBe(p.otto);
    expect(projectCol(c, chatA.id)).toBe(p.otto);
    const b = await call(c, "POST", "/aside/chats", { text: "택배 조회해 줘" });
    expect(b.status).toBe(201);
    const chatB = b.body.chat as AsideChat;
    expect(projectCol(c, chatB.id)).toBeNull();

    const strip = await call(c, "GET", `/aside/projects/${p.otto}`);
    expect(strip.body.chats.map((x: AsideChat) => x.id)).toEqual([chatA.id]);
    expect((await call(c, "GET", `/aside/projects/${p.other}`)).body.chats).toEqual([]);
    const others = await call(c, "GET", "/aside/others");
    expect(others.body.chats.map((x: AsideChat) => x.id)).toEqual([chatB.id]);
    expect(others.body.line).toMatchObject({ total: 1 });
    // 서비스 조회 함수(보고판·방 띠가 쓰는 것)도 같은 결과
    const svc = c.ctx.services.get("aside")!;
    expect(svc.others().map((x) => x.id)).toEqual([chatB.id]);
    expect(svc.byProject(p.otto).map((x) => x.id)).toEqual([chatA.id]);

    // 없는 프로젝트는 400, 옮기기는 감사 로그와 함께
    expect((await call(c, "POST", "/aside/chats", { text: "x", projectId: "nope" })).status).toBe(400);
    const moved = await call(c, "PUT", `/aside/chats/${chatB.id}/project`, { projectId: p.other });
    expect(moved.status).toBe(200);
    expect(projectCol(c, chatB.id)).toBe(p.other);
    expect(svc.others()).toEqual([]);
    expect(c.ctx.repo.listAudit().some((x) => x.action === "aside.project" && x.target === chatB.id)).toBe(true);
    await call(c, "PUT", `/aside/chats/${chatB.id}/project`, { projectId: null });
    expect(svc.others().map((x) => x.id)).toEqual([chatB.id]);
  });

  it("권하기: 'otto 저장소 정리' 에 otto 프로젝트를 권하고, 겹침이 없으면 빈 목록", async () => {
    const c = await make({ background: false });
    const p = await projects(c);
    const r = await call(c, "POST", "/aside/project-suggest", { text: "otto 저장소 정리" });
    expect(r.status).toBe(200);
    expect(r.body.picks[0]).toMatchObject({ id: p.otto, name: "otto" });
    expect(r.body.picks.map((x: { id: string }) => x.id)).not.toContain(p.other);
    expect((await call(c, "POST", "/aside/project-suggest", { text: "택배 조회" })).body.picks).toEqual([]);
    // 보관한 프로젝트는 권하지 않는다
    expect((await call(c, "POST", `/projects/${p.otto}/archive`)).status).toBe(200);
    expect(c.ctx.services.get("projects")!.get(p.otto)?.archived_at).toBeTruthy();
    expect(c.ctx.services.get("aside")!.suggestProjects("otto 저장소 정리")).toEqual([]);
  });

  it("exec·resume·stop 이 모두 감사 로그에 남는다(말은 길이만)", async () => {
    const cli = new FakeCli();
    const c = await make({ background: true, cli });
    const svc = c.ctx.services.get("aside")!;
    const a = (await call(c, "POST", "/aside/chats", { text: "가짜 사이트 제목 읽기" })).body.chat as AsideChat;
    await vi.waitFor(() => expect(svc.chat(a.id)!.status).toBe("done"));
    // 이어 말하기 — 하는 중으로 두고 멈춘다
    cli.outcome = "timed_out";
    cli.inspectState = { status: "running", answer: null, error: null, title: null };
    expect((await call(c, "POST", `/aside/chats/${a.id}/say`, { text: "한 번 더" })).status).toBe(200);
    await vi.waitFor(() => expect(cli.calls.some((x) => x.startsWith("resume"))).toBe(true));
    expect((await call(c, "POST", `/aside/chats/${a.id}/stop`)).status).toBe(200);
    await vi.waitFor(() => expect(svc.chat(a.id)!.status).toBe("stopped"), { timeout: 5000 });
    const audit = c.ctx.repo.listAudit().filter((x) => x.target === a.id);
    const actions = audit.map((x) => x.action);
    for (const w of ["aside.exec", "aside.resume", "aside.stop"]) expect(actions).toContain(w);
    expect(JSON.stringify(audit)).not.toContain("가짜 사이트");
    expect(JSON.stringify(audit)).not.toContain("한 번 더");
  });

  it("OTTO_BACKGROUND=off 면 Aside 를 붙이지 않는다 — 목록은 보이고 맡기기는 409, 가짜 CLI 는 한 번도 안 불림", async () => {
    const cli = new FakeCli();
    const c = await make({ background: false, cli });
    const list = await call(c, "GET", "/aside");
    expect(list.status).toBe(200);
    expect(list.body).toMatchObject({ available: false, chats: [], master: null });
    const r = await call(c, "POST", "/aside/chats", { text: "가짜 일" });
    expect(r.status).toBe(409);
    expect(r.body.message).toContain("OTTO_BACKGROUND=off");
    expect(cli.calls).toEqual([]);
    expect(c.modules.map((m) => m.name)).toContain("aside");
  });
});

describe("마스터 키(otto-aside-openrouter)", () => {
  it("비밀 저장소에서 읽고 5분 캐시, 없으면 10초만 기억", async () => {
    expect(MASTER_KEY_ITEM).toBe("otto-aside-openrouter");
    const secrets = new MemorySecrets();
    let t = 0;
    const get = asideOpenRouterKey(secrets, { now: () => t });
    expect(await get()).toBeUndefined();
    await secrets.set(MASTER_KEY_ITEM, "fake-key");
    t += 11_000;
    expect(await get()).toBe("fake-key");
    await secrets.set(MASTER_KEY_ITEM, "fake-key-2");
    t += 60_000;
    expect(await get()).toBe("fake-key");
  });
});

describe("심부름 알림(O-31)", () => {
  it("OTTO 에서 맡긴 심부름이 끝나면 알림 엔진에 한 번(끝남은 live 아님, ref 로 같은 차례 한 번), 물음으로 끝나면 live", async () => {
    const cli = new FakeCli();
    const c = await make({ background: true, cli });
    const sent: { title: string; live?: boolean; ref?: string; url?: string }[] = [];
    const orig = c.ctx.notify.notify.bind(c.ctx.notify);
    c.ctx.notify.notify = async (i) => {
      sent.push({ title: i.title, ...(i.live !== undefined ? { live: i.live } : {}), ...(i.ref ? { ref: i.ref } : {}), ...(i.url ? { url: i.url } : {}) });
      return orig(i);
    };
    const a = await call(c, "POST", "/aside/chats", { text: "택배 조회해 줘" });
    const id = (a.body.chat as AsideChat).id;
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toMatchObject({ title: "심부름 · 끝났어요", live: false, url: `/#/errands/c/${id}` });
    expect(sent[0]!.ref).toMatch(new RegExp(`^errand:${id}:`));
    // 같은 차례를 다시 알려도 알림은 하나(ref UNIQUE)
    const n = (c.ctx.repo.db.prepare("SELECT COUNT(*) AS n FROM notifications WHERE ref LIKE 'errand:%'").get() as { n: number }).n;
    expect(n).toBe(1);
    // 물음으로 끝나는 답은 확인 필요 — live
    cli.exec = async (prompt: string) => {
      cli.calls.push(`exec ${prompt}`);
      return { id: "ses_q", outcome: "completed", answer: "장바구니에 담았어요.\n\n결제할까요?", error: null };
    };
    await call(c, "POST", "/aside/chats", { text: "기저귀 주문해 줘" });
    await vi.waitFor(() => expect(sent).toHaveLength(2));
    expect(sent[1]).toMatchObject({ title: "심부름 · 승인이 필요해요", live: true });
    expect((await call(c, "GET", "/aside/errands")).body).toMatchObject({ check: 1, running: 0 });
  });
});
