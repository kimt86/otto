// 「프로젝트에 시키기」 라우터(U42a) 시험: 가짜 프로젝트·세션·모델·cc·aside 로 고르기·후보·보내기·dryRun·404 비슷한 이름을 본다.
import { describe, expect, it, vi } from "vitest";
import { ProjectRouter, type RouteSession } from "../cc/route.ts";
import { classifyByRule, matchHashName, parseHashCommand, similarNames } from "./dispatch-rules.ts";
import { DispatchError, DispatchService, parseDispatchAnswer, type DispatchModel, type DispatchProject } from "./dispatch.ts";

const T0 = Date.parse("2026-12-08T03:00:00Z");
const iso = (minAgo: number) => new Date(T0 - minAgo * 60_000).toISOString();

const session = (id: string, over: Partial<RouteSession> = {}): RouteSession =>
  ({
    host: "mbp",
    sessionId: id,
    state: "waiting_input",
    stateAt: iso(5),
    lastPrompt: "시험 돌려줘",
    lastPromptAt: iso(10),
    lastMessage: "끝",
    lastMessageAt: iso(5),
    startedAt: iso(60),
    viaHerdr: true,
    situation: null,
    taskLine: null,
    cwd: "/w/otto",
    hostConnected: true,
    name: `otto · ${id}`,
    ...over,
  }) as RouteSession;

const ALL: DispatchProject[] = [
  { id: "p-otto", name: "otto", archived: false, aliases: [], repos: [{ host: "mbp", path: "/w/otto" }], summary: null },
  { id: "p-shop", name: "가게 장부", archived: false, aliases: ["shop-ledger"], repos: [], summary: null },
  { id: "p-old", name: "ottoman", archived: true, aliases: [], repos: [], summary: null },
];

function setup(o: { connected?: (h: string) => boolean; projects?: DispatchProject[]; model?: DispatchModel | null; sessions?: RouteSession[]; routeAnswer?: string | null } = {}) {
  const sessions = o.sessions ?? [session("s1")];
  const PROJECTS = o.projects ?? ALL;
  const routeAsk = vi.fn(async () => o.routeAnswer ?? JSON.stringify({ session: "s1", reason: "이어 가는 일", confident: true, candidates: ["s1"] }));
  const cc = {
    sendPrompt: vi.fn(async () => ({ ok: true as const })),
    startSession: vi.fn(async () => ({ ok: true as const, sessionId: "s9", pane: "w9:p1" })),
    proposePrompt: vi.fn(async () => ({ id: "card-1" })),
    proposeStartSession: vi.fn(async () => ({ id: "card-2" })),
  };
  const aside = { start: vi.fn(() => ({ id: "chat-1" })) };
  const audit = vi.fn();
  const svc = new DispatchService({
    projects: {
      find: (k) => PROJECTS.find((p) => p.id === k || p.name.toLowerCase() === k.toLowerCase() || p.aliases.includes(k)) ?? null,
      all: () => PROJECTS,
      sessions: (id) => (id === "p-otto" ? sessions : []),
    },
    router: new ProjectRouter({ ask: o.routeAnswer === null ? null : routeAsk, now: () => T0 }),
    model: o.model === undefined ? null : o.model,
    cc,
    aside,
    audit,
    ...(o.connected ? { connected: o.connected } : {}),
  });
  return { svc, cc, aside, audit, routeAsk };
}

describe("여러 기기에 폴더가 있는 프로젝트", () => {
  const both: DispatchProject[] = [{ id: "p-otto", name: "otto", archived: false, aliases: [], repos: [{ host: "mbp", path: "/w/otto" }, { host: "air", path: "/h/otto" }], summary: null }];
  const fresh = async (o: Parameters<typeof setup>[0]) => (await setup({ projects: both, ...o }).svc.plan("otto", "테스트 고쳐줘")).options[0];

  it("새 세션은 켜진 기기의 폴더에서 연다 — 꺼진 기기의 첫 폴더를 고르지 않는다", async () => {
    expect(await fresh({ sessions: [], connected: (h) => h === "air" })).toMatchObject({ newSession: { host: "air", cwd: "/h/otto" }, label: expect.stringContaining("air") });
    expect(await fresh({ sessions: [], connected: () => true })).toMatchObject({ newSession: { host: "mbp", cwd: "/w/otto" } });
    // 다 꺼졌으면 첫 폴더(보낼 때 그 기기가 꺼졌다는 오류)
    expect(await fresh({ sessions: [], connected: () => false })).toMatchObject({ newSession: { host: "mbp", cwd: "/w/otto" } });
  });

  it("가장 최근 세션이 홈에서 돈 것이면 그 기기의 프로젝트 폴더로", async () => {
    const ended = (over: Partial<RouteSession>) => session("e1", { state: "ended", ...over });
    expect(await fresh({ sessions: [ended({ host: "air", cwd: "/h" })], connected: () => true })).toMatchObject({ newSession: { host: "air", cwd: "/h/otto" } });
    expect(await fresh({ sessions: [ended({ host: "air", cwd: "/h/otto/apps" })], connected: () => true })).toMatchObject({ newSession: { host: "air" } });
  });

  it("세션 후보에도 기기 이름을 붙이고, 한 기기뿐이면 붙이지 않는다", async () => {
    const at = async (projects: DispatchProject[]) => (await setup({ projects }).svc.plan("otto", "테스트 고쳐줘")).options[0]!.label;
    expect(await at(both)).toContain("mbp");
    expect(await at(ALL)).not.toContain("mbp");
  });
});

describe("규칙", () => {
  it("'#이름 …' 가르기 — 첫 낱말, 띄어쓰기 든 이름은 목록으로 길게", () => {
    expect(parseHashCommand("#otto 테스트 고쳐줘")).toEqual({ name: "otto", body: "테스트 고쳐줘" });
    expect(parseHashCommand("otto 테스트")).toBeNull();
    expect(matchHashName("#가게 장부 영수증 받아줘", ["otto", "가게 장부"])).toEqual({ name: "가게 장부", body: "영수증 받아줘" });
    expect(matchHashName("#가게 영수증", ["가게 장부"])).toEqual({ name: "가게", body: "영수증" });
  });

  it("코드 낱말은 세션, 웹 낱말은 Aside, 둘 다면 확신 낮음, 없으면 null", () => {
    expect(classifyByRule("테스트 고쳐줘", { hasCodePlace: true })).toMatchObject({ target: "session" });
    expect(classifyByRule("테스트 고쳐줘", { hasCodePlace: true }).score).toBeGreaterThanOrEqual(0.75);
    expect(classifyByRule("쿠팡에서 영수증 받아줘", { hasCodePlace: true })).toMatchObject({ target: "aside" });
    expect(classifyByRule("테스트 고쳐줘", { hasCodePlace: false }).score).toBeLessThan(0.75);
    expect(classifyByRule("사이트 버그 고쳐줘", { hasCodePlace: true }).score).toBeLessThan(0.75);
    expect(classifyByRule("이거 좀 봐줘", { hasCodePlace: true }).target).toBeNull();
  });

  it("비슷한 이름: 앞붙음·편집 거리·별칭, 보관 안 한 것 먼저, 안 닮으면 없음", () => {
    const targets = ALL.map((p) => ({ id: p.id, name: p.name, aliases: p.aliases, archived: p.archived }));
    expect(similarNames("ottto", targets).map((x) => x.name)).toEqual(["otto"]);
    expect(similarNames("ott", targets).map((x) => x.name)).toEqual(["otto", "ottoman"]);
    expect(similarNames("shop", targets).map((x) => x.name)).toEqual(["가게 장부"]);
    expect(similarNames("zzzzzz", targets)).toEqual([]);
  });

  it("모델 답 풀기: 모르는 target 은 null, confidence 는 0~1", () => {
    expect(parseDispatchAnswer('```json\n{"target":"aside","confidence":1.7,"reason":"웹"}\n```')).toEqual({ target: "aside", confidence: 1, reason: "웹" });
    expect(parseDispatchAnswer('{"target":"x","confidence":0.3}')).toEqual({ target: null, confidence: 0.3 });
    expect(parseDispatchAnswer("모르겠음")).toBeNull();
  });
});

describe("고르기", () => {
  it("'#otto 테스트 고쳐줘' → 세션(라우터가 고른 그 프로젝트 세션), 확신", async () => {
    const { svc } = setup();
    const r = await svc.dispatch("otto", "#otto 테스트 고쳐줘", { dryRun: true });
    expect(r.text).toBe("테스트 고쳐줘");
    expect(r.confident).toBe(true);
    expect(r.via).toBe("rule");
    expect(r.options).toHaveLength(1);
    expect(r.options[0]).toMatchObject({ target: "session", session: { host: "mbp", sessionId: "s1" } });
  });

  it("'#otto 쿠팡에서 영수증 받아줘' → Aside, 확신(세션 라우터는 불러도 Aside 로)", async () => {
    const { svc } = setup();
    const r = await svc.dispatch("otto", "#otto 쿠팡에서 영수증 받아줘", { dryRun: true });
    expect(r.confident).toBe(true);
    expect(r.options).toEqual([{ target: "aside", label: expect.any(String) }]);
  });

  it("애매한 글(가짜 모델 낮은 확신) → 후보 둘(세션·Aside), 모델은 한 번", async () => {
    const classify = vi.fn(async () => ({ target: "session" as const, confidence: 0.4, reason: "잘 모르겠음" }));
    const { svc } = setup({ model: { classify } });
    const r = await svc.dispatch("otto", "#otto 이거 좀 봐줘", { dryRun: true });
    expect(classify).toHaveBeenCalledTimes(1);
    expect(r.via).toBe("model");
    expect(r.confident).toBe(false);
    expect(r.options.map((o) => o.target)).toEqual(["session", "aside"]);
  });

  it("지시에 세션 이름이 들면(「main 에서 …」) 갈래 낱말·모델 없이도 그 세션으로 확신(D2-6)", async () => {
    const { svc } = setup({ model: null, sessions: [session("s1", { name: "otto · main" }), session("s2", { name: "otto · 리뷰" })] });
    const r = await svc.plan("otto", "main 에서 그림자 줄여 줘");
    expect(r.confident).toBe(true);
    expect(r.via).toBe("rule");
    expect(r.options).toEqual([expect.objectContaining({ target: "session", session: expect.objectContaining({ sessionId: "s1" }) })]);
    // 웹·앱 일로 규칙이 확신하면 이름이 있어도 Aside
    const web = await svc.plan("otto", "main 에서 쿠팡 영수증 받아줘");
    expect(web.options[0]!.target).toBe("aside");
  });

  it("규칙 낱말이 있으면 모델을 부르지 않는다", async () => {
    const classify = vi.fn(async () => null);
    const { svc } = setup({ model: { classify } });
    await svc.plan("otto", "테스트 고쳐줘");
    expect(classify).not.toHaveBeenCalled();
  });

  it("모델이 없거나 실패하면 후보 둘(fallback)", async () => {
    const { svc } = setup({ model: { classify: async () => { throw new Error("한도"); } } });
    const r = await svc.plan("otto", "이거 좀 봐줘");
    expect(r.via).toBe("fallback");
    expect(r.confident).toBe(false);
    expect(r.options).toHaveLength(2);
  });

  it("코드 일은 확실한데 세션이 애매하면 후보 둘 = 그 세션·새 세션", async () => {
    const { svc } = setup({ routeAnswer: JSON.stringify({ session: null, reason: "새 일", confident: false, candidates: ["s1"] }) });
    const r = await svc.plan("otto", "테스트 고쳐줘");
    expect(r.confident).toBe(false);
    expect(r.options).toMatchObject([
      { target: "session", session: { sessionId: "s1" } },
      { target: "session", newSession: { host: "mbp", cwd: "/w/otto" } },
    ]);
  });

  it("세션이 하나도 없으면 붙은 저장소에 새 세션(확신)", async () => {
    const { svc, routeAsk } = setup({ sessions: [] });
    const r = await svc.plan("otto", "테스트 고쳐줘");
    expect(routeAsk).not.toHaveBeenCalled();
    expect(r.confident).toBe(true);
    expect(r.options[0]).toMatchObject({ target: "session", newSession: { host: "mbp", cwd: "/w/otto" } });
  });

  it("저장소·세션 없는 프로젝트의 코드 일 → 확신 없음, Aside 만", async () => {
    const { svc } = setup();
    const r = await svc.plan("가게 장부", "테스트 고쳐줘");
    expect(r.confident).toBe(false);
    expect(r.options.map((o) => o.target)).toEqual(["aside"]);
  });

  it("없는 프로젝트 이름 → 404 와 비슷한 이름", async () => {
    const { svc } = setup();
    const e = await svc.plan("ottto", "테스트 고쳐줘").catch((x: unknown) => x);
    expect(e).toBeInstanceOf(DispatchError);
    expect((e as DispatchError).status).toBe(404);
    expect((e as DispatchError).similar.map((s) => s.name)).toEqual(["otto"]);
  });
});

describe("보내기", () => {
  it("dryRun 이면 cc·aside 서비스를 부르지 않는다(감사 로그는 plan 하나)", async () => {
    const { svc, cc, aside, audit } = setup();
    await svc.dispatch("otto", "#otto 테스트 고쳐줘", { dryRun: true });
    await svc.dispatch("otto", "#otto 쿠팡에서 영수증 받아줘", { dryRun: true });
    for (const f of [cc.sendPrompt, cc.startSession, cc.proposePrompt, cc.proposeStartSession, aside.start]) expect(f).not.toHaveBeenCalled();
    expect(audit.mock.calls.map((c) => c[1])).toEqual(["project.dispatch.plan", "project.dispatch.plan"]);
  });

  it("사용자가 직접(확신): 세션엔 actor me 로 보내고 감사 로그, Aside 는 프로젝트를 붙여 맡김", async () => {
    const { svc, cc, aside, audit } = setup();
    const a = await svc.dispatch("otto", "#otto 테스트 고쳐줘");
    expect(cc.sendPrompt).toHaveBeenCalledWith("mbp", "s1", "테스트 고쳐줘", "me");
    expect(a.sent).toEqual({ target: "session", host: "mbp", sessionId: "s1", how: "sent" });
    const b = await svc.dispatch("otto", "#otto 쿠팡에서 영수증 받아줘");
    expect(aside.start).toHaveBeenCalledWith("쿠팡에서 영수증 받아줘", null, { projectId: "p-otto" });
    expect(b.sent).toEqual({ target: "aside", chatId: "chat-1", how: "started" });
    expect(cc.proposePrompt).not.toHaveBeenCalled();
    expect(audit.mock.calls.map((c) => [c[0], c[1]])).toEqual([
      ["me", "project.dispatch"],
      ["me", "project.dispatch"],
    ]);
  });

  it("확신이 없으면 choice 없이 못 보냄(409 needs_choice + plan), choice 로 고르면 보냄", async () => {
    const { svc, aside } = setup({ model: { classify: async () => ({ target: null, confidence: 0.2 }) } });
    const e = await svc.dispatch("otto", "이거 좀 봐줘").catch((x: unknown) => x);
    expect((e as DispatchError).code).toBe("needs_choice");
    expect((e as DispatchError).plan?.options).toHaveLength(2);
    const r = await svc.dispatch("otto", "이거 좀 봐줘", { choice: { target: "aside" } });
    expect(r.sent).toMatchObject({ target: "aside" });
    expect(aside.start).toHaveBeenCalledTimes(1);
  });

  it("choice 새 세션 → startSession(actor me), 다른 프로젝트 세션은 고를 수 없음", async () => {
    const { svc, cc } = setup();
    const r = await svc.dispatch("otto", "테스트 고쳐줘", { choice: { target: "session", newSession: true } });
    expect(cc.startSession).toHaveBeenCalledWith("mbp", "/w/otto", { prompt: "테스트 고쳐줘" }, "me");
    expect(r.sent).toMatchObject({ how: "started", sessionId: "s9" });
    const e = await svc.dispatch("otto", "테스트 고쳐줘", { choice: { target: "session", host: "mbp", sessionId: "남의-세션" } }).catch((x: unknown) => x);
    expect((e as DispatchError).code).toBe("bad_choice");
  });

  it("비서가 시키면 세션 쪽은 승인 카드(보내지 않음), Aside 는 하지 않음", async () => {
    const { svc, cc, aside } = setup();
    const r = await svc.dispatch("otto", "테스트 고쳐줘", { actor: "agent", threadId: "th-1" });
    expect(cc.proposePrompt).toHaveBeenCalledWith("th-1", "mbp", "s1", "테스트 고쳐줘");
    expect(cc.sendPrompt).not.toHaveBeenCalled();
    expect(r.sent).toEqual({ target: "session", approvalId: "card-1", how: "card" });
    const e = await svc.dispatch("otto", "쿠팡에서 영수증 받아줘", { actor: "agent", threadId: "th-1" }).catch((x: unknown) => x);
    expect((e as DispatchError).code).toBe("agent_aside");
    expect(aside.start).not.toHaveBeenCalled();
  });
});
