// 작업실(U42b 논리 + docs/design.md §5.4 얼굴) 받아들임: 프로젝트 방 띠(세션 · 맡긴 일 · 회의록 · 문서 · 할 일 순, 띠 안은 받은 차례, 띠 머리에 개수 없음,
// 상태는 사실 낱말 「승인 기다림」「도는 중」「끝남」 — O-30 「내 차례」 없음), 요약 인용문, OTTO 권함 목표 태그(점선 밑줄 「+ …?」 → 태그 API), 시키기 5초 셈(OTTO 점 고리 + 「… 세션으로 보냅니다 · 취소」),
// 작업실 목록(display 「작업실」, 움직이는 것 → 조용한 것은 이름만, 「⌘K」 문장 없음, 빈 상태 「아직 벌인 일이 없어요.」),
// 보관한 프로젝트는 목록에 없고 ⌘K 에 나옴, 오늘 탭 입력칸 「#otto …」 → 대화 시트 대신 시키기 화면 + POST /api/projects/:id/dispatch(dryRun).
// DOM 이 없는 시험 환경이라 그리기는 renderToStaticMarkup, 단추 일은 같은 함수(roomActions·DispatchFlow·startDispatch)로 본다. 시험 자료는 모두 가짜.
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { TaskChat } from "../api.ts";
import type { RoomDoc } from "./room-model.ts";
import { CHAT_SHEET_EVENT, DISPATCH_EVENT, onChatSheet, onDispatch, sendAsk, type ChatSheetOpen, type DispatchOpen } from "../shell/line-events.ts";
import { parseHash } from "../nav.ts";
import { projectItems, searchPalette } from "../palette.ts";
import { workshopPane } from "../workshop.tsx";
import { DISPATCH_COUNTDOWN_S, DispatchFlow, isDispatchText, splitDispatch, type DispatchState } from "./dispatch-model.ts";
import { DispatchCountdown, startDispatch } from "./dispatch-countdown.tsx";
import type { DispatchReply, DispatchResult, ProjectBoard, ProjectBrief, ProjectNote, ProjectView, TodoBrief } from "./projects-api.ts";
import { editOf, leavingSessions } from "./edit-project.tsx";
import { BriefBlock, bandEmpty, ProjectRoomView, roomActions, type RoomActions } from "./room.tsx";
import { askRowFace } from "./ask-row.tsx";
import { cardSessions, groupProjects, plates, ProjectListView, projectLine } from "./workshop-list.tsx";
import { BANDS, projectHash, roomBands } from "./room-model.ts";

const NOW = Date.parse("2026-12-08T03:00:00.000Z");

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const proj = (id: string, name: string, o: Partial<ProjectView> = {}): ProjectView => ({
  id,
  key: id,
  name,
  kind: "repo",
  createdBy: "auto",
  createdAt: "2026-11-01T00:00:00.000Z",
  lastActiveAt: null,
  lastAt: NOW - 3_600_000,
  archivedAt: null,
  repos: [{ host: "mbp", path: `/Users/name/Projects/${name}`, workspace: null }],
  goalTags: [],
  summary: { lines: ["가짜 요약 한 줄"], at: null },
  cwd: null,
  doing: null,
  doingFrom: null,
  counts: { working: 0, waiting: 0, needsYou: 0, done: 0 },
  approvals: 0,
  sessions: [],
  folded: false,
  ...o,
});

const chat = (id: string, title: string, status: TaskChat["status"]): TaskChat => ({
  id,
  asideId: null,
  account: null,
  source: "otto",
  projectId: "p1",
  title,
  status,
  error: null,
  progress: null,
  turnAt: null,
  createdAt: "2026-12-07T00:00:00.000Z",
  updatedAt: "2026-12-07T00:00:00.000Z",
});
const note = (groupId: number, title: string, waiting: boolean): ProjectNote => ({ groupId, startedAt: "2026-12-06T01:00:00.000Z", endedAt: null, title, meeting: true, live: false, pending: waiting ? 2 : 0 });
const doc = (path: string, title: string): RoomDoc => ({ path, title, mtime: "2026-12-07T00:00:00.000Z" });
const todo = (id: number, title: string, dueDate: string | null): TodoBrief => ({ id, title, dueDate, dueTime: null, status: "open", overdue: false });

const noopAct: RoomActions = {
  confirmTag: async () => {},
  dismissTag: async () => {},
  removeTag: async () => {},
  addTag: async () => {},
  archive: async () => {},
  unarchive: async () => {},
  join: async () => {},
};

const BRIEF: ProjectBrief = {
  projectId: "p1",
  sentences: ["짧은 영상 시리즈를 만드는 프로젝트예요.", "6편까지 대본이 승인됐어요.", "지금은 1편 영상을 그리고 있어요."],
  from: "otto",
  at: Date.parse("2026-12-11T05:20:00Z"),
  refreshing: false,
  doc: { name: "CURRENT.md", text: "## 요약\n- 가짜 요약 한 줄", mtime: null },
};

/** 방 하나: 띠마다 손이 필요한 줄이 뒤에 오게 넣는다(차례를 바꾸지 않고 그대로 그려야 한다 — O-30) */
function roomHtml(o: { room?: ProjectView; act?: RoomActions; brief?: ProjectBrief | null } = {}) {
  const room =
    o.room ??
    proj("p1", "otto", {
      sessions: [
        { host: "mbp", sessionId: "s1", name: "main", state: "working", cwd: null },
        { host: "mbp", sessionId: "s2", name: "리뷰", state: "needs_attention", cwd: null },
      ],
    });
  const bands = roomBands({
    sessions: room.sessions,
    aside: [chat("c1", "가짜 조사", "done"), chat("c2", "가짜 예약", "failed")],
    notes: [note(1, "지난 회의", false), note(2, "결정 회의", true)],
    docs: { items: [doc("CURRENT.md", "지금 상태"), doc("docs/plan.md", "계획")], at: { host: "mbp", sessionId: "s1" } },
    todos: [todo(1, "나중 일", "2026-12-20"), todo(2, "오늘 일", "2026-12-08")],
    now: NOW,
  });
  return renderToStaticMarkup(<ProjectRoomView room={room} brief={o.brief === undefined ? BRIEF : o.brief} goals={[]} bands={bands} hosts={[]} act={o.act ?? noopAct} />);
}

describe("프로젝트 방 띠", () => {
  it("띠가 세션 · 맡긴 일 · 회의록 · 문서 · 할 일 순이다", () => {
    const h = roomHtml();
    expect([...h.matchAll(/data-band="([a-z]+)"/g)].map((m) => m[1])).toEqual(["sessions", "aside", "notes", "docs", "todos"]);
    expect(BANDS.map((b) => b.label)).toEqual(["세션", "맡긴 일", "회의록", "문서", "할 일"]);
  });
  it("띠 안은 받은 차례 그대로다 — 「내 차례」 판단은 없다(O-30). 세션 띠만 승인 기다림이 맨 위(O-47), 인주 물은 그 줄에만", () => {
    const h = roomHtml();
    const bands = h.split('<section class="ws-band ').slice(1);
    expect(bands).toHaveLength(5);
    expect(bands[0]).toMatch(/data-ask="1"[^]*리뷰[^]*data-ask="0"[^]*main/);
    expect(bands[1]).toMatch(/가짜 조사[^]*가짜 예약/);
    expect(bands[2]).toMatch(/지난 회의[^]*결정 회의/);
    expect(bands[4]).toMatch(/나중 일[^]*오늘 일/);
    for (const b of bands.slice(1)) expect(b).not.toContain('data-ask="1"');
    expect(h).not.toContain("내 차례");
    expect(h).toContain("후보 2개 기다림");
  });
  it("띠 머리에는 이름만 — 개수가 없다", () => {
    const heads = [...roomHtml().matchAll(/<h2 class="t-title ws-band__title"[^>]*>([^<]*)<\/h2>/g)].map((m) => m[1]!);
    expect(heads.slice(0, 5)).toEqual(["세션", "맡긴 일", "회의록", "문서", "할 일"]);
    for (const x of heads) expect(x).not.toMatch(/\d/);
  });
  it("세션 줄은 세션 화면, 문서 줄은 대표 세션 문서 탭, 회의록 줄은 들은 것 대화로 간다", () => {
    const h = roomHtml();
    expect(h).toContain('href="#/workshop/session/mbp/s2"');
    expect(h).toContain('href="#/workshop/session/mbp/s1/files/CURRENT.md"');
    expect(h).toContain('href="#/heard/talks/2"');
  });
  it("상태는 사실 낱말: 승인 기다림(공통 낱말 표 — O-68) · 도는 중(숨쉬는 점) · 끝남 · 실패, 띠 이름 줄로 뛴다", () => {
    const h = roomHtml();
    const words = [...h.matchAll(/data-state="([a-z]+)">(?:<span[^>]*><\/span>)?([^<]+)</g)].map((m) => `${m[1]}:${m[2]}`);
    expect(h).toMatch(/<li class="ws-line ws-line--ask ask-hl" data-ask="1">[^]*data-ask-kind="approval"[^]*>승인</);
    expect(words).toContain("failed:실패");
    expect(h).toContain("승인 기다림 1");
    expect(h).toMatch(/<li class="ws-line run-hl"[^]*class="run-ring"[^]*도는 중</);
    expect(words).toContain("done:끝남");
    expect(h).toMatch(/<nav class="ws-index" aria-label="띠">/);
    // 상자·알약 없음
    expect(h).not.toMatch(/badge|pill|card/);
  });
  it("「지금 상황」은 왼쪽 세로선 인용문(첫 문장 lead, 나머지 body), 이름은 display — CURRENT.md 요약 원문을 그대로 늘어놓지 않는다(O-30)", () => {
    const h = roomHtml();
    expect(h).toMatch(/<h1 class="t-display ws-room__name">otto<\/h1>/);
    expect(h).toMatch(/<blockquote class="ws-quote ws-brief__quote"><p class="t-lead ws-quote__line">짧은 영상 시리즈를 만드는 프로젝트예요.<\/p><p class="t-body ws-brief__line">6편까지 대본이 승인됐어요.<\/p>/);
    expect(h).not.toContain("가짜 요약 한 줄");
    expect(h).toContain("12월 11일 14:20 기준");
    expect(h).toContain(">CURRENT.md 원문<");
    expect(roomHtml({ brief: null })).not.toContain("ws-brief");
  });
  it("아직 못 읽은 띠는 「읽는 중」, 세션이 없으면 문서 띠는 그 까닭", () => {
    const b = roomBands({ sessions: [], docs: { items: [], at: null }, now: NOW });
    expect(b.map((x) => x.note)).toEqual([undefined, "읽는 중", "읽는 중", "세션이 없어 문서를 못 읽어요", "읽는 중"]);
  });
});

describe("목표 태그(OTTO 권함 확인·버리기)", () => {
  const tagged = proj("p1", "otto", {
    goalTags: [
      { goalId: "g-ok", suggested: false },
      { goalId: "g-sug", suggested: true },
    ],
  });
  const goals = [
    { id: "g-ok", level: "month" as const, text: "가짜 확인 목표", status: "active" },
    { id: "g-sug", level: "week" as const, text: "가짜 권함 목표", status: "active" },
  ];
  it("권함 태그는 점선 밑줄 낱말 「+ …?」(누르면 확정)과 「아니요」, 확인한 태그는 「↑ …」 label", () => {
    const h = renderToStaticMarkup(<ProjectRoomView room={tagged} brief={null} goals={goals} bands={roomBands({ sessions: [], now: NOW })} hosts={[]} act={noopAct} />);
    const sug = /<li class="ws-tag ws-tag--suggested" data-goal="g-sug">[^]*?<\/li>/.exec(h)?.[0] ?? "";
    expect(sug).toContain("d-word--suggested");
    expect(sug).toContain("+ 이번 주 · 가짜 권함 목표?");
    expect(sug).toContain("OTTO 권함");
    expect(sug).toContain(">아니요<");
    const ok = /<li class="ws-tag" data-goal="g-ok">[^]*?<\/li>/.exec(h)?.[0] ?? "";
    expect(ok).toContain("↑ 이달 · 가짜 확인 목표");
    expect(ok).not.toContain("<button");
  });
  it("「확인」을 누르면 POST /api/plan/tags/confirm {projectId, goalId} 를 부르고 방을 다시 읽는다", async () => {
    const calls: { url: string; init: RequestInit | undefined }[] = [];
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
      calls.push({ url, init });
      return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { "content-type": "application/json" } });
    });
    let reloaded = 0;
    const act = roomActions(tagged, { reload: () => reloaded++, onError: (e) => { throw e; } });
    await act.confirmTag("g-sug");
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe("/api/plan/tags/confirm");
    expect(calls[0]!.init?.method).toBe("POST");
    expect(JSON.parse(String(calls[0]!.init?.body))).toEqual({ projectId: "p1", goalId: "g-sug" });
    expect(reloaded).toBe(1);
    await act.dismissTag("g-sug");
    expect(calls[1]!.url).toBe("/api/plan/tags/dismiss");
  });
});

// ── 시키기 ─────────────────────────────

const plan = (o: Partial<DispatchResult>): DispatchResult => ({
  project: { id: "p-otto", name: "otto" },
  text: "테스트 고쳐줘",
  confident: true,
  score: 0.85,
  via: "rule",
  reason: "코드 일(테스트·고쳐)",
  options: [{ target: "session", session: { host: "mbp", sessionId: "s1", name: "main", state: "done" }, newSession: null, label: "세션 main" }],
  dryRun: true,
  sent: null,
  ...o,
});

/** 가짜 시키기 API: dryRun 이면 고른 결과, 아니면 보냄 */
function fakeDispatch(result: DispatchResult) {
  const calls: { key: string; text: string; o: { dryRun?: boolean; choice?: unknown } | undefined }[] = [];
  const fn = async (key: string, text: string, o?: { dryRun?: boolean; choice?: unknown }): Promise<DispatchReply> => {
    calls.push({ key, text, o });
    return { ok: true, result: o?.dryRun ? result : { ...result, dryRun: false, sent: { target: "session", host: "mbp", sessionId: "s1", how: "sent" } } };
  };
  return { calls, fn };
}

const flush = async () => {
  for (let i = 0; i < 5; i++) await Promise.resolve();
};

const viewOf = (s: DispatchState) => renderToStaticMarkup(<DispatchCountdown state={s} onCancel={() => {}} onNow={() => {}} onPick={() => {}} onSimilar={() => {}} onClose={() => {}} />);

describe("시키기 화면", () => {
  it("확신이면 5초 셈이 보이고, 취소를 누르면 보내지 않는다", async () => {
    vi.useFakeTimers();
    const api = fakeDispatch(plan({}));
    const states: DispatchState[] = [];
    const flow = new DispatchFlow({ dispatch: api.fn, onState: (s) => states.push(s) });
    await flow.plan("p-otto", "otto", "테스트 고쳐줘");
    await flush();
    expect(flow.current).toMatchObject({ phase: "countdown", left: DISPATCH_COUNTDOWN_S });
    expect(DISPATCH_COUNTDOWN_S).toBe(5);
    const h = viewOf(flow.current!);
    expect(h).toContain("5초");
    expect(h).toContain("main 세션으로 보냅니다");
    expect(h).toContain(">취소<");
    // OTTO 점 둘레 5초 고리(한 바퀴 5000ms)
    expect(h).toMatch(/data-state="countdown"[^>]*--count:5000ms/);
    expect(h).toContain("d-otto__ring");
    vi.advanceTimersByTime(2000);
    expect(flow.current).toMatchObject({ phase: "countdown", left: 3 });
    flow.cancel();
    vi.advanceTimersByTime(10_000);
    await flush();
    expect(flow.current!.phase).toBe("cancelled");
    expect(api.calls).toHaveLength(1);
    expect(api.calls[0]!.o).toEqual({ dryRun: true });
  });
  it("확신이면 셈이 끝날 때 첫 후보로 보낸다(dryRun 아님, choice 그 세션)", async () => {
    vi.useFakeTimers();
    const api = fakeDispatch(plan({}));
    const flow = new DispatchFlow({ dispatch: api.fn, onState: () => {} });
    await flow.plan("p-otto", "otto", "테스트 고쳐줘");
    vi.advanceTimersByTime(4900);
    expect(api.calls).toHaveLength(1);
    vi.advanceTimersByTime(200);
    await flush();
    expect(api.calls).toHaveLength(2);
    expect(api.calls[1]).toEqual({ key: "p-otto", text: "테스트 고쳐줘", o: { choice: { target: "session", host: "mbp", sessionId: "s1" } } });
    expect(flow.current!.phase).toBe("sent");
  });
  it("낮은 확신이면 셈 없이 후보 둘이 보이고, 누른 후보로 보낸다", async () => {
    vi.useFakeTimers();
    const api = fakeDispatch(
      plan({
        confident: false,
        score: 0.5,
        options: [
          { target: "session", session: null, newSession: { host: "mbp", cwd: "/Users/name/Projects/otto" }, label: "새 세션" },
          { target: "aside", label: "Aside" },
        ],
      }),
    );
    const flow = new DispatchFlow({ dispatch: api.fn, onState: () => {} });
    await flow.plan("p-otto", "otto", "화면 좀 봐줘");
    vi.advanceTimersByTime(10_000);
    expect(flow.current!.phase).toBe("choose");
    expect(api.calls).toHaveLength(1);
    const h = viewOf(flow.current!);
    expect(h).not.toContain("ws-dsp__sec");
    const opts = [...h.matchAll(/ws-dsp__opt[^>]*>(?:<[^>]+>)*([^<]+)</g)].map((m) => m[1]);
    expect(opts).toEqual(["새 세션", "Aside"]);
    if (flow.current!.phase !== "choose") throw new Error("choose 아님");
    await flow.pick(flow.current!.plan.options[1]!);
    expect(api.calls[1]!.o).toEqual({ choice: { target: "aside" } });
  });
  it("없는 이름이면 비슷한 이름을 단추로", async () => {
    const flow = new DispatchFlow({
      dispatch: async () => ({ ok: false, status: 404, message: "없는 프로젝트: ott", similar: [{ id: "p-otto", name: "otto", archived: false }] }),
      onState: () => {},
    });
    await flow.plan("ott", "ott", "고쳐줘");
    expect(flow.current!.phase).toBe("not_found");
    expect(viewOf(flow.current!)).toContain("otto");
  });
  it("「#이름 」 가르기: 띄어쓰기 든 이름은 길게 맞춘다, 이름만 있으면 시키기가 아니다", () => {
    expect(isDispatchText("#otto 테스트 고쳐줘")).toBe(true);
    expect(isDispatchText("#otto")).toBe(false);
    expect(isDispatchText("otto 테스트")).toBe(false);
    expect(splitDispatch("#my app 버튼 고쳐줘", ["my app", "my"])).toEqual({ name: "my app", body: "버튼 고쳐줘" });
    expect(splitDispatch("#otto 테스트 고쳐줘", [])).toEqual({ name: "otto", body: "테스트 고쳐줘" });
  });
});

describe("오늘 탭 입력칸 「#otto …」", () => {
  it("대화 시트가 열리지 않고 시키기 화면이 열리며 POST /api/projects/:id/dispatch(dryRun) 를 부른다", async () => {
    const target = new EventTarget();
    const chats: ChatSheetOpen[] = [];
    const dispatches: DispatchOpen[] = [];
    onChatSheet((d) => chats.push(d), target);
    onDispatch((d) => dispatches.push(d), target);
    const today = parseHash("#/today").route;
    const r = sendAsk("#otto 테스트 고쳐줘", today, target);
    expect(r).toMatchObject({ dispatch: true });
    expect(chats).toEqual([]);
    expect(dispatches).toEqual([{ dispatch: true, text: "#otto 테스트 고쳐줘", context: { tab: "today", screen: "today", target: { kind: "today", id: "today" } } }]);
    expect(CHAT_SHEET_EVENT).not.toBe(DISPATCH_EVENT);

    // 시키기 화면(DispatchHost 가 받는 것과 같은 함수): 이름 → id, dryRun 으로 고르기
    const calls: { url: string; body: unknown }[] = [];
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
      calls.push({ url, body: JSON.parse(String(init?.body)) });
      return new Response(JSON.stringify(plan({ confident: false, options: [{ target: "aside", label: "Aside" }] })), { status: 200, headers: { "content-type": "application/json" } });
    });
    const states: DispatchState[] = [];
    const flow = new DispatchFlow({ onState: (s) => states.push(s) });
    const started = startDispatch(dispatches[0]!.text, [proj("p-otto", "otto"), proj("p-other", "다른 것")], flow);
    expect(started).toEqual({ key: "p-otto", name: "otto", body: "테스트 고쳐줘" });
    await flush();
    await new Promise((r) => setTimeout(r, 0));
    expect(calls).toEqual([{ url: "/api/projects/p-otto/dispatch", body: { text: "테스트 고쳐줘", dryRun: true } }]);
    expect(states.map((s) => s.phase)).toEqual(["planning", "choose"]);
    flow.close();
  });
  it("「#」 없는 글은 대화 시트로 간다(시키기 화면 아님)", () => {
    const target = new EventTarget();
    const chats: ChatSheetOpen[] = [];
    const dispatches: DispatchOpen[] = [];
    onChatSheet((d) => chats.push(d), target);
    onDispatch((d) => dispatches.push(d), target);
    sendAsk("테스트 고쳐줘", parseHash("#/today").route, target);
    expect(dispatches).toEqual([]);
    expect(chats).toEqual([{ text: "테스트 고쳐줘", context: { tab: "today", screen: "today", target: { kind: "today", id: "today" } } }]);
  });
});

// ── 목록·보관·⌘K ─────────────────────────────

describe("프로젝트 목록과 보관", () => {
  const board: ProjectBoard = {
    now: NOW,
    // core 의 approvals 는 needs_attention 세션 수 — 그 세션이 sessions 에 함께 온다
    projects: [proj("p1", "otto", { approvals: 1, sessions: [{ host: "mbp", sessionId: "q1", name: "otto · 리뷰", state: "needs_attention", cwd: null }] }), proj("p2", "atelier")],
    quietOver30d: [proj("p3", "옛 일", { lastAt: NOW - 40 * 86_400_000 })],
    archived: [proj("p4", "보관한 일", { archivedAt: "2026-12-01T00:00:00.000Z" })],
  };
  it("목록: display 「작업실」, 움직이는 것 → 조용한 것(「내 차례」 묶음 없음), 승인 기다림은 카드의 표, 조용한 것은 이름만, 보관한 것은 없음, ⌘K 문장 없음", () => {
    const h = renderToStaticMarkup(<ProjectListView board={board} now={NOW} />);
    expect(h).toMatch(/<h1 class="t-display ws-list__title">WORK<\/h1>/);
    const order = [...h.matchAll(/<h2 class="t-label ws-group__label[^"]*"[^>]*>([^<]+)</g)].map((m) => m[1]!.trim());
    expect(order).toEqual(["움직이는 것", "조용한 것"]);
    expect(h).not.toContain("내 차례");
    expect(h).toMatch(/<li class="ws-proj ws-proj--ask ask-hl" data-ask="1"><a class="ws-proj__in" href="#\/workshop\/projects\/p1">/);
    // 기다림은 카드 오른쪽 위 표 하나로만 말한다(O-93)
    expect(h).not.toContain("승인 기다림 1");
    // 카드가 아닌 줄은 한 판에 모인다
    expect(h).toMatch(/<ul class="ws-group__list"><li class="ws-proj ws-proj--ask[^]*<\/ul><ul class="ws-group__list d-plate"><li class="ws-proj"/);
    // 조용한 것은 이름만(요약·메타 없음)
    expect(h).toMatch(/<li class="ws-quiet__item"><a class="ws-quiet__name t-ui" href="#\/workshop\/projects\/p3"><span class="ws-quiet__word">옛 일<\/span>/);
    expect(h).not.toContain("보관한 일");
    expect(h).not.toContain("⌘K");
    expect(h).toContain(">모든 세션<");
    expect(h).toContain(">보관함 1<");
  });
  it("판 나누기(O-93): 차례는 그대로, 카드는 하나씩, 이어진 조용한 줄은 한 판", () => {
    expect(plates([1, 2, 10, 3, 4, 11, 12, 5], (x) => x >= 10)).toEqual([[1, 2], [10], [3, 4], [11], [12], [5]]);
    expect(plates([], () => true)).toEqual([]);
  });
  it("묶음 나누기: 24시간 안 움직인 것(승인 기다림 포함, 최근 순) → 조용한 것(30일 조용 포함)", () => {
    const g = groupProjects(
      { now: NOW, projects: [proj("a", "a", { lastAt: NOW - 2 * 86_400_000 }), proj("b", "b"), proj("c", "c", { approvals: 2, lastAt: NOW - 3 * 86_400_000 })], quietOver30d: [proj("d", "d", { lastAt: null })] },
      NOW,
    );
    expect([g.moving, g.quiet].map((x) => x.map((p) => p.id))).toEqual([["b", "c"], ["a", "d"]]);
  });
  it("목록 한 문장: 「지금 상황」 첫 문장(받아 둔 모델 글) → 진행 한 줄 → 요약 첫 줄", () => {
    expect(projectLine(proj("x", "x", { brief: "짧은 영상 시리즈를 만드는 프로젝트예요.", doing: "U42a 단위" }))).toBe("짧은 영상 시리즈를 만드는 프로젝트예요.");
    expect(projectLine(proj("x", "x", { brief: null, doing: "보고판 띠" }))).toBe("보고판 띠");
    expect(projectLine(proj("x", "x", { brief: null, doing: null }))).toBe("가짜 요약 한 줄");
  });
  it("빈 작업실: 「아직 벌인 일이 없어요.」 + 예시 한 줄", () => {
    const h = renderToStaticMarkup(<ProjectListView board={{ now: NOW, projects: [], quietOver30d: [] }} now={NOW} />);
    expect(h).toContain("아직 벌인 일이 없어요.");
    expect(h).toContain("저장소에서 세션을 띄우면 저절로 생겨요.");
    expect(h).toContain("오토야, 이사 준비 프로젝트 만들어");
  });
  it("보관한 프로젝트는 ⌘K 찾기에 나온다(「보관함」)", () => {
    const items = projectItems([...board.projects, ...board.quietOver30d, ...board.archived!]);
    const hit = searchPalette(items, "보관한");
    expect(hit.map((x) => x.title)).toEqual(["보관한 일"]);
    expect(hit[0]).toMatchObject({ kind: "project", sub: "보관함", href: "#/workshop/projects/p4" });
    // 저장소 폴더로도 찾는다
    expect(searchPalette(items, "Projects/atelier").map((x) => x.id)).toEqual(["p:p2"]);
  });
  it("방 주소 #/workshop/projects/<id> → 프로젝트 방 칸", () => {
    expect(workshopPane(parseHash("#/workshop/projects/p4").route)).toEqual({ kind: "project", id: "p4" });
  });
  it("보관한 방은 「되살리기」, 보관 안 한 방은 「보관」 — 방에 따로 입력칸이 없다(OTTO 줄이 시키기)", () => {
    const archived = renderToStaticMarkup(
      <ProjectRoomView room={board.archived![0]!} brief={null} goals={[]} bands={roomBands({ sessions: [], now: NOW })} hosts={[]} act={noopAct} />,
    );
    expect(archived).toContain(">되살리기<");
    expect(archived).not.toContain(">보관<");
    const live = renderToStaticMarkup(<ProjectRoomView room={board.projects[0]!} brief={null} goals={[]} bands={roomBands({ sessions: [], now: NOW })} hosts={[]} act={noopAct} />);
    expect(live).toContain(">보관<");
    expect(live).not.toMatch(/<input|<textarea/);
  });
  it("「지금 상황」 caption: 기준 시각 · 다시 쓰기(쓰는 중이면 막힘) · 원문 접힘, 사실만 모은 글은 그렇다고", () => {
    const rule = { ...BRIEF, from: "rule" as const, sentences: ["최근 3일 동안 세션 2개가 움직였어요.", "마지막 지시: 「1편 영상 뽑아 줘」"], doc: null };
    const h = renderToStaticMarkup(<BriefBlock brief={rule} onRewrite={() => {}} />);
    expect(h).toContain("12월 11일 14:20 기준 · 사실만 모음");
    expect(h).toContain(">다시 쓰기<");
    expect(h).not.toContain("원문");
    const busy = renderToStaticMarkup(<BriefBlock brief={{ ...BRIEF, refreshing: true }} onRewrite={() => {}} />);
    expect(busy).toMatch(/disabled=""[^>]*><span class="d-word__text">다시 쓰는 중…</);
    expect(busy).not.toContain("ws-brief__raw");
    expect(renderToStaticMarkup(<BriefBlock brief={{ ...BRIEF, sentences: [] }} />)).toBe("");
  });
});

describe("모든 세션 — 승인 기다림 둘째 줄(J1-4 다듬기)", () => {
  it("허락 요청은 명령 대신 사람 말 「Bash 허락을 기다려요 · 방금」", async () => {
    const { waitLine } = await import("./sessions-page.tsx");
    const now = Date.parse("2026-12-09T03:00:00Z");
    const s = { host: "mbp", sessionId: "s1", workspace: "otto-ui", cwd: "/p/otto-ui", name: "기록 화면 시안", updatedAt: "2026-12-09T02:59:40Z" };
    const card = {
      id: "a1",
      source: "cc",
      action: "claude_code.permission",
      summary: "Claude Code 권한 · otto-ui · 기록 화면 시안: Bash rm -rf apps/web/dist",
      detail: "세션: otto-ui · 기록 화면 시안 (w1:p1)\n도구: Bash\n\nrm -rf apps/web/dist",
      payload: { host: "mbp", sessionId: "s1", toolName: "Bash", danger: true },
      createdAt: "2026-12-09T02:59:50Z",
    };
    const line = waitLine({ key: "mbp/s1", s } as never, [card as never], now);
    expect(line).toMatch(/Bash 허락을 기다려요 · 방금$/);
    expect(line).not.toContain("rm -rf");
  });
});

describe("방에서 새 세션 · 목록에서 새 프로젝트(2026-12-10 — 사용자 「프로젝트 화면에서 추가할 수 있게」)", () => {
  const hosts = [{ name: "mbp", connected: true }] as never[];
  const bands = roomBands({ sessions: [], now: NOW });
  it("세션 띠 머리에 낱말 「+ 새 세션」 — 연결된 맥이 있고 보관하지 않은 방만", () => {
    const room = proj("p1", "otto");
    const h = renderToStaticMarkup(<ProjectRoomView room={room} brief={null} goals={[]} bands={bands} hosts={hosts} act={noopAct} onNewSession={() => {}} />);
    const band = h.slice(h.indexOf('data-band="sessions"'), h.indexOf('data-band="aside"'));
    expect(band).toContain("+ 새 세션");
    expect(band).toContain("d-word");
    // 다른 띠에는 없다
    expect(h.split("+ 새 세션").length - 1).toBe(1);
    expect(renderToStaticMarkup(<ProjectRoomView room={room} brief={null} goals={[]} bands={bands} hosts={[]} act={noopAct} onNewSession={() => {}} />)).not.toContain("+ 새 세션");
    const archived = proj("p2", "옛것", { archivedAt: "2026-12-01T00:00:00.000Z" });
    expect(renderToStaticMarkup(<ProjectRoomView room={archived} brief={null} goals={[]} bands={bands} hosts={hosts} act={noopAct} onNewSession={() => {}} />)).not.toContain("+ 새 세션");
  });
  it("sessionStartOf: 연결된 맥에 있는 첫 저장소, 없으면 null", async () => {
    const { sessionStartOf } = await import("./room.tsx");
    const repos = [
      { host: "mini", path: "/Users/name/Projects/a", workspace: null },
      { host: "mbp", path: "/Users/name/Projects/b", workspace: null },
      { host: "mbp", path: "/Users/name/Projects/c", workspace: null },
    ];
    const places = repos.map(({ host, path }) => ({ host, path }));
    expect(sessionStartOf({ repos }, [{ name: "mbp" }])).toEqual({ host: "mbp", path: "/Users/name/Projects/b", places });
    expect(sessionStartOf({ repos }, [{ name: "mini" }, { name: "mbp" }])).toEqual({ host: "mini", path: "/Users/name/Projects/a", places });
    // 가장 최근 세션의 기기 먼저(꺼졌으면 다음)
    const sessions = [{ host: "gone" }, { host: "mbp" }, { host: "mini" }].map((s) => ({ ...s, sessionId: "x", name: "", state: "done", cwd: null }));
    expect(sessionStartOf({ repos, sessions }, [{ name: "mini" }, { name: "mbp" }])).toMatchObject({ host: "mbp" });
    expect(sessionStartOf({ repos: [] }, [{ name: "mbp" }])).toBeNull();
    expect(sessionStartOf({ repos }, [{ name: "other" }])).toBeNull();
  });
  it("presetFolder: 미리 고른 맥일 때만 그 폴더(끝 / 뗌)", async () => {
    const { presetFolder } = await import("../new-session.tsx");
    expect(presetFolder("mbp", "mbp", "/Users/name/Projects/b/")).toBe("/Users/name/Projects/b");
    expect(presetFolder("mini", "mbp", "/Users/name/Projects/b")).toBeNull();
    expect(presetFolder("mbp", undefined, undefined)).toBeNull();
  });
  it("기기 고르기: 프로젝트의 폴더가 있는 기기만, 꺼진 것은 못 고른다. 기기를 바꾸면 그 기기의 폴더", async () => {
    const { deviceChoices, presetFolders } = await import("../new-session.tsx");
    const places = [{ host: "mini", path: "/h/a/" }, { host: "mbp", path: "/p/b" }, { host: "mbp", path: "/p/c" }];
    expect(deviceChoices(["mbp", "etc"], places)).toEqual([{ name: "mini", off: true }, { name: "mbp", off: false }]);
    expect(deviceChoices(["mbp", "etc"], undefined)).toEqual([{ name: "mbp", off: false }, { name: "etc", off: false }]);
    expect(presetFolders("mbp", "mbp", "/p/c", places)).toEqual(["/p/c", "/p/b"]);
    expect(presetFolders("mini", "mbp", "/p/c", places)).toEqual(["/h/a"]);
    expect(presetFolders("mbp", undefined, undefined, undefined)).toEqual([]);
  });
  it("폴더가 여러 기기에 있을 때만 세션 줄에 기기 이름, 폴더 있는 기기가 꺼졌으면 「+ 새 세션」 대신 그 말", () => {
    const line = (host: string, id: string) => ({ host, sessionId: id, name: `otto · ${id}`, state: "done", cwd: null });
    const sessions = [line("mbp", "s1"), line("mini", "s2")];
    const html = (room: ProjectView, on = hosts) => renderToStaticMarkup(<ProjectRoomView room={room} brief={null} goals={[]} bands={roomBands({ sessions: room.sessions, now: NOW })} hosts={on} act={noopAct} onNewSession={() => {}} />);
    const repos = [{ host: "mbp", path: "/p/b", workspace: null }, { host: "mini", path: "/h/a", workspace: null }];
    expect(html(proj("p1", "otto", { repos, sessions })).split("ws-line__at").length - 1).toBe(2);
    const one = html(proj("p1", "otto", { sessions: [line("mbp", "s1")] }));
    expect(one).not.toContain("ws-line__at");
    expect(one).not.toContain(">mbp<");
    const away = html(proj("p1", "otto", { repos: [repos[1]!] }));
    expect(away).not.toContain("+ 새 세션");
    expect(away).toContain("폴더가 있는 기기(mini)가 꺼져 있어");
  });
  it("다른 기기의 같은 이름 프로젝트는 방 머리에서 한 번 눌러 묶는다", async () => {
    const h = renderToStaticMarkup(<ProjectRoomView room={proj("p1", "otto", { joinable: [{ id: "p9", name: "Otto", hosts: ["mini"], same: "name" }, { id: "p8", name: "o2", hosts: ["mini"], same: "repo" }] })} brief={null} goals={[]} bands={bands} hosts={hosts} act={noopAct} />);
    expect(h).toContain("mini에도 「Otto」 프로젝트가 있어요");
    expect(h).toContain("「o2」 프로젝트는 같은 저장소예요");
    expect(h.split("하나로 묶기").length - 1).toBe(2);
    expect(renderToStaticMarkup(<ProjectRoomView room={proj("p1", "otto")} brief={null} goals={[]} bands={bands} hosts={hosts} act={noopAct} />)).not.toContain("하나로 묶기");
  });
  it("목록 머리 첫 줄에 「+ 새 프로젝트」(맨 아래 「+ 프로젝트」도 그대로), 빈 상태에도 「새 프로젝트 만들기」", () => {
    const board: ProjectBoard = { now: NOW, projects: [proj("p1", "otto")], quietOver30d: [] };
    const h = renderToStaticMarkup(<ProjectListView board={board} now={NOW} onCreate={() => {}} />);
    const head = h.slice(h.indexOf("ws-list__head"), h.indexOf("</header>"));
    expect(head).toContain("+ 새 프로젝트");
    expect(h.indexOf("+ 새 프로젝트")).toBeLessThan(h.indexOf(">WORK<"));
    expect(h.slice(h.indexOf("ws-list__foot"))).toContain("+ 프로젝트");
    const empty = renderToStaticMarkup(<ProjectListView board={{ now: NOW, projects: [], quietOver30d: [] }} now={NOW} onCreate={() => {}} />);
    expect(empty).toContain("새 프로젝트 만들기");
    // onCreate 가 없으면 낱말도 없다
    expect(renderToStaticMarkup(<ProjectListView board={board} now={NOW} />)).not.toContain("새 프로젝트");
  });
  it("folderChoices: 찾기 글이 든 폴더, 최근 먼저, 여섯 개까지", async () => {
    const { folderChoices } = await import("./folder-pick.tsx");
    const fs = [
      { path: "/Users/name/Projects/alpha", recent: false },
      { path: "/Users/name/Projects/beta", recent: true },
      ...Array.from({ length: 8 }, (_, i) => ({ path: `/Users/name/w/x${i}`, recent: false })),
    ];
    expect(folderChoices(fs, "").map((f) => f.path)[0]).toBe("/Users/name/Projects/beta");
    expect(folderChoices(fs, "")).toHaveLength(6);
    expect(folderChoices(fs, "~/Projects/al").map((f) => f.path)).toEqual(["/Users/name/Projects/alpha"]);
    expect(folderChoices(null, "")).toEqual([]);
  });
  it("⌘K 하기에 「새 프로젝트」", async () => {
    const { actionList } = await import("../palette.ts");
    expect(actionList(false, true).map((a) => a.id)).toEqual(["a:proj-new"]);
    expect(actionList(true, true).map((a) => a.title)).toEqual(["새 Claude Code 세션", "새 프로젝트"]);
    const hit = searchPalette(actionList(false, true), "프로젝트 만들");
    expect(hit[0]?.action).toEqual({ type: "newProject" });
  });
});

describe("폰 밀도 · 승인까지 2탭(O-47)", () => {
  const S = (id: string, state: string, name = id) => ({ host: "mbp", sessionId: id, name, state, cwd: null });
  it("askRowFace: 승인 기다리는 첫 세션 이름(저장소 앞머리 뗌) · 주소 · 외 N, 없으면 null", () => {
    expect(askRowFace([S("a", "working"), S("b", "needs_attention", "otto-ui · 기록 화면 시안"), S("c", "needs_attention")])).toEqual({ title: "기록 화면 시안", href: "#/workshop/session/mbp/b", more: 1, kind: "approval" });
    // 판정을 주면 질문을 기다리는 세션이 먼저 선다(O-68)
    expect(askRowFace([S("b", "needs_attention", "승인 쪽"), S("c", "working", "질문 쪽")], undefined, (s) => (s.sessionId === "c" ? "question" : s.state === "needs_attention" ? "approval" : null))).toMatchObject({ title: "질문 쪽", more: 1, kind: "question" });
    expect(askRowFace([S("a", "working")])).toBeNull();
    expect(askRowFace([S("b", "needs_attention", "옛 이름")], () => "바꾼 이름")?.title).toBe("바꾼 이름");
  });
  it("작업실 목록: 승인 기다리는 줄 아래 「승인 기다림 · 세션 →」 한 줄, 「모든 세션」은 머리에", () => {
    const board: ProjectBoard = { now: NOW, projects: [proj("p1", "otto", { approvals: 1, sessions: [S("s1", "working", "main"), S("s2", "needs_attention", "리뷰")] }), proj("p2", "조용")], quietOver30d: [] };
    const h = renderToStaticMarkup(<ProjectListView board={board} now={NOW} onCreate={() => {}} />);
    expect(h).toMatch(/<a class="ws-ask-row" href="#\/workshop\/session\/mbp\/s2"[^>]*>[^]*data-ask-kind="approval"[^]*승인[^]*리뷰[^]*→/);
    expect(h.match(/ws-ask-row"/g)).toHaveLength(1);
    const head = h.slice(h.indexOf("ws-list__head"), h.indexOf("</header>"));
    expect(head).toContain(">모든 세션<");
    expect(h.slice(h.indexOf("ws-list__foot"))).not.toContain("모든 세션");
  });
  it("빈 띠 표시: 읽었는데 비면 data-empty(폰이 숨김), 읽는 중·실패는 아님. 세션 띠 목차 낱말은 늘 보인다", () => {
    expect(bandEmpty({}, [])).toBe(true);
    expect(bandEmpty({ note: "읽는 중" }, [])).toBe(false);
    expect(bandEmpty({ note: "읽지 못했어요" }, [])).toBe(false);
    const h = renderToStaticMarkup(<ProjectRoomView room={proj("p1", "otto")} brief={null} goals={[]} bands={roomBands({ sessions: [], aside: [], now: NOW })} hosts={[]} act={noopAct} />);
    expect(h).toMatch(/data-band="aside" data-empty=""/);
    expect(h).toMatch(/<span class="ws-index__item"><a|<span class="ws-index__item"><button/);
    expect(h).toMatch(/ws-index__item" data-empty="">/);
  });
  it("「지금 상황」은 머리 밖(폰은 세션 띠 뒤로), 문장이 둘 이상이면 「더 보기」 낱말(넓은 화면은 CSS 로 숨김)", () => {
    const h = renderToStaticMarkup(<BriefBlock brief={BRIEF} />);
    expect(h).toContain("ws-brief__more");
    expect(h).toContain(">더 보기<");
    const one = renderToStaticMarkup(<BriefBlock brief={{ ...BRIEF, sentences: ["한 문장."] }} />);
    expect(one).not.toContain("ws-brief__more");
    const room = roomHtml();
    expect(room.indexOf("</header>")).toBeLessThan(room.indexOf('class="ws-brief"'));
  });
});

describe("둘러보기 첫 폴더", () => {
  it("칸에 쓴 경로가 있으면 거기, 없으면 ~/Projects", async () => {
    const { browseStart } = await import("../folder-browser.tsx");
    expect(browseStart("")).toBe("~/Projects");
    expect(browseStart(" ~/Desk ")).toBe("~/Desk");
    expect(browseStart("/Users/me/x")).toBe("/Users/me/x");
    expect(browseStart("app")).toBe("~/Projects");
  });
});

describe("프로젝트 수정", () => {
  const room = proj("p1", "otto", {
    repos: [{ host: "mbp", path: "/p/old", workspace: null }, { host: "mbp", path: "/p/ws", workspace: "w" }],
    sessions: [
      { host: "mbp", sessionId: "s1", name: "a", state: "working", cwd: "/p/old/web" },
      { host: "mbp", sessionId: "s2", name: "b", state: "working", cwd: "/p/older" },
      { host: "mbp", sessionId: "s3", name: "c", state: "working", cwd: "/p/ws" },
    ],
  });
  const keep = { host: "mbp", path: "/p/ws" };
  it("editOf: 고친 것만 보낸다 — 바꾸기는 떼기 + 붙이기, 끝 빗금만 다르면 그대로", () => {
    expect(editOf(room, "otto", [{ host: "mbp", path: "/p/old/" }, keep])).toBeNull();
    expect(editOf(room, " 새 이름 ", [{ host: "mbp", path: "/p/old" }, keep])).toEqual({ name: "새 이름" });
    expect(editOf(room, "otto", [{ host: "mbp", path: "/p/new/" }, keep])).toEqual({ addRepos: [{ host: "mbp", path: "/p/new" }], removeRepos: [{ host: "mbp", path: "/p/old" }] });
  });
  it("leavingSessions: 뗀 폴더 안의 세션만 센다(이름이 비슷한 폴더·워크스페이스 폴더는 빼고)", () => {
    expect(leavingSessions(room, [{ host: "mbp", path: "/p/old" }, keep])).toBe(0);
    expect(leavingSessions(room, [{ host: "mbp", path: "/p/new" }])).toBe(1);
    expect(leavingSessions(room, [{ host: "mbp", path: "/p" }])).toBe(0);
  });
  it("방 이름 아래에 「수정」이 있고, 보관한 방에는 없다", () => {
    expect(roomHtml({ room })).toContain('aria-label="프로젝트 수정"');
    expect(roomHtml({ room: { ...room, archivedAt: "2026-12-01T00:00:00.000Z" } })).not.toContain("프로젝트 수정");
  });
});

describe("넓은 화면의 프로젝트 카드(O-107)", () => {
  it("카드의 세션은 기다리는 것 → 도는 것 → 나머지, 끝난 것은 뺀다", () => {
    const s = (id: string, state: string) => ({ id, state });
    const all = [s("a", "idle"), s("b", "working"), s("c", "ended"), s("d", "needs_attention"), s("e", "idle")];
    expect(cardSessions(all, (x) => x.state === "needs_attention", (x) => x.state === "working").map((x) => x.id)).toEqual(["d", "b", "a", "e"]);
  });
});
