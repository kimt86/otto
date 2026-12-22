// 오늘 「오늘호」(docs/design.md §5.1·§6-2·§6-3) 받아들임.
// 제호(날짜 숫자·365 눈금) → 리드(아침·저녁판) → 사다리 한 줄 → 하루 줄(일정 + 할 일 한 시간축, 지금 선, 「언제든」) → 후보 → 작업실 소식.
// 「목표 없음」 줄·접이 화살표·테두리 카드 없음. 빈 DB 는 리드 한 문장뿐(인터뷰 권함은 계획 화면 — O-42).
// 닿음: 목표에 묶인 할 일을 끝내면 (다시 받은 core 셈으로) 그 목표 숫자가 오르고, 안 묶인 것·기록으로 세는 목표는 그대로.
// DOM 이 없는 시험 환경이라 그리기는 renderToStaticMarkup, 단추 일은 todayActions 를 가짜 API 로 부른다. 시험 자료는 모두 지어낸 것.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { BoardProject, BriefingKind, TodayStrip, TodayView } from "./today-api.ts";
import { dayPlan, keepDoneInPlace, ladderWords, leadSentences, mastheadOf, planEmpty, revealDelta } from "./today-model.ts";
import type { DeskReceiptOpen } from "../shell/line-events.ts";
import { emptyUi, eveningLetter, eveningLines, nativeCount, receiptLine, TodayBody, todayActions, todayLoader, type TodayActions, type TodayDeps, type TodayUi } from "./today.tsx";
import type { Todo } from "./todos-api.ts";

// 2026-12-08 10:00 KST
const NOW = Date.parse("2026-12-08T01:00:00.000Z");

const morning = (): TodayStrip => ({
  kind: "morning",
  auto: "morning",
  date: "2026-12-08",
  id: 5,
  title: "아침 브리핑",
  body: "좋은 아침이에요. 오늘은 회의가 하나 있어요.\n\n- 가짜 목록 줄\n\n## 제안\n- 점심 전 달리기",
  by: "rules",
  final: false,
  suggestions: [
    { key: "s1", title: "점심 전 달리기", goalId: "w1", todoId: null },
    { key: "s2", title: "회의 자료 훑기", goalId: null, todoId: null },
  ],
  reached: [],
  notReached: [],
  candidates: { count: 0, items: [] },
  gaps: [],
  review: null,
});

const proj = (id: string, name: string, o: Partial<BoardProject> = {}): BoardProject => ({
  id,
  name,
  approvals: 0,
  folded: false,
  doing: null,
  summary: "가짜 요약 한 문장",
  notes: null,
  asideRunning: 0,
  sessions: [],
  ...o,
});

function view(o: Partial<TodayView> = {}): TodayView {
  return {
    now: new Date(NOW).toISOString(),
    date: "2026-12-08",
    weekday: 2,
    strip: morning(),
    ladder: {
      levels: [
        { level: "year", label: "올해", period: { start: "2026-01-01", end: "2026-12-31" }, count: 5, reached: 2, goals: [{ id: "y1", text: "책 24권", progress: "20/24", done: false }] },
        { level: "month", label: "이번 달", period: { start: "2026-12-01", end: "2026-12-31" }, count: 3, reached: 1, goals: [{ id: "m1", text: "몸 다시 만들기", progress: "체크 전", done: false }] },
        {
          level: "week",
          label: "이번 주",
          period: { start: "2026-12-07", end: "2026-12-13" },
          count: 4,
          reached: 3,
          goals: [
            { id: "w1", text: "운동 4번", progress: "2/4", done: false },
            { id: "w2", text: "러닝 3번", progress: "1/3", done: false },
          ],
        },
      ],
      todos: [
        { id: 7, title: "가짜 보고서 쓰기", overdue: false, dueDate: "2026-12-08", dueTime: null, goalId: null, projectId: "p1", projectName: "가짜앱" },
        { id: 8, title: "가짜 달리기 5km", overdue: false, dueDate: "2026-12-08", dueTime: "18:00", goalId: "w1", projectId: null, projectName: null },
        { id: 9, title: "가짜 밀린 일", overdue: true, dueDate: "2026-12-06", dueTime: null, goalId: null, projectId: null, projectName: null },
        { id: 10, title: "가짜 러닝 8km", overdue: false, dueDate: "2026-12-08", dueTime: "07:00", goalId: "w2", projectId: null, projectName: null },
      ],
      candidates: 2,
    },
    board: {
      projects: [proj("p-quiet", "조용한일", { folded: true }), proj("p2", "움직이는일"), proj("p-mine", "가짜앱", { approvals: 1, sessions: [{ host: "mbp", sessionId: "s-mine", name: "화면 고치기", state: "needs_attention" }] })],
      others: { aside: { total: 1, running: 1, failed: 0, latest: null }, approvals: { count: 1, latest: null } },
    },
    events: [
      { title: "가짜 팀 회의", start: "2026-12-07T23:30:00.000Z", end: "2026-12-08T00:30:00.000Z", allDay: false, now: false, ended: true },
      { title: "가짜 치과", start: "2026-12-08T06:00:00.000Z", end: "2026-12-08T06:40:00.000Z", allDay: false, now: false, ended: false },
    ],
    g2: null,
    errors: {},
    ...o,
  };
}

const noop = new Proxy({}, { get: (_t, k) => (k === "cand" ? { accept: async () => {}, drop: async () => {} } : () => {}) }) as TodayActions;
const html = (v: TodayView, ui: TodayUi = emptyUi()) => renderToStaticMarkup(<TodayBody view={v} ui={ui} act={noop} nowMs={NOW} />);
const at = (s: string, needle: string) => {
  const i = s.indexOf(needle);
  expect(i, needle).toBeGreaterThanOrEqual(0);
  return i;
};

describe("제호", () => {
  it("label 「2026 · 화요일 · 342번째 날」 + 큰 숫자 「12.8」 + 365 눈금", () => {
    const m = mastheadOf("2026-12-08");
    expect(m.eyebrow).toBe("2026 · 화요일 · 342번째 날");
    expect(m.numeral).toBe("12.8");
    const s = html(view());
    expect(s).toContain("t-numeral-xl");
    expect(s).toContain(">12.8<");
    expect(s).toContain("365일 중 342번째 날");
  });
});

describe("차례와 꼴", () => {
  it("제호 → 리드 → 사다리 → 하루 → 후보 → 작업실(DOM 은 두 단: 하루 단 먼저)", () => {
    const s = html(view());
    const head = at(s, 'data-part="masthead"');
    expect(head).toBeLessThan(at(s, 'data-part="lead"'));
    expect(at(s, 'data-part="lead"')).toBeLessThan(at(s, 'data-part="day"'));
    expect(at(s, 'data-part="day"')).toBeLessThan(at(s, 'data-part="candidates"'));
    expect(at(s, 'data-part="ladder"')).toBeLessThan(at(s, 'data-part="workshop"'));
  });

  it("「목표 없음」 줄·접이 화살표·옛 카드 꼴이 없다", () => {
    const s = html(view());
    expect(s).not.toContain("목표 없음");
    expect(s).not.toMatch(/chevron|⌄|card/i);
  });

  it("리드는 띠 글 첫 문단 두세 문장(목록 줄·「## 제안」은 빼고), 제안은 줄 + 낱말 링크 하나", () => {
    expect(leadSentences(morning().body)).toEqual(["좋은 아침이에요.", "오늘은 회의가 하나 있어요."]);
    const s = html(view());
    expect(s).toContain("d-lead");
    expect(s).not.toContain("가짜 목록 줄");
    expect(s).toContain('data-suggest="s1"');
    expect(s).toContain("이 둘을 오늘 할 일로");
  });
});

describe("사다리 줄", () => {
  it("한 줄 「올해 2/5 · 12월 1/3 · 이번 주 3/4」, 목표가 없는 층은 빠진다", () => {
    expect(ladderWords(view().ladder!.levels, "2026-12-08").map((w) => `${w.word} ${w.reached}/${w.count}`)).toEqual(["올해 2/5", "12월 1/3", "이번 주 3/4"]);
    const v = view();
    v.ladder!.levels[1] = { ...v.ladder!.levels[1]!, count: 0, reached: 0, goals: [] };
    expect(ladderWords(v.ladder!.levels, v.date).map((w) => w.word)).toEqual(["올해", "이번 주"]);
  });

  it("층을 누르면 그 자리에서 목표 문장과 진척 선이 펼쳐진다", () => {
    const closed = html(view());
    expect(closed).not.toContain("data-goals");
    const s = html(view(), { ...emptyUi(), level: "week" });
    expect(s).toContain('data-goals="week"');
    expect(s).toContain("운동 4번");
    expect(s).toContain('role="progressbar"');
  });
});

describe("하루 줄", () => {
  it("일정과 할 일이 한 시간축: 지난 일정 → 지금 선 → 언제든(밀린 것 먼저) → 이따가(시각 있는 할 일·다가오는 일정)", () => {
    const v = view();
    const p = dayPlan(v.events!, v.ladder!.todos, 600);
    expect(p.before.filter((x) => x.kind === "event").map((x) => x.key)).toEqual([expect.stringContaining("e0")]);
    expect(p.anytime.map((x) => (x.kind === "todo" ? x.todo.id : 0))).toEqual([9, 7]);
    expect(p.before.some((x) => x.kind === "todo" && x.todo.id === 10)).toBe(true);
    expect(p.after.map((x) => (x.kind === "todo" ? `t${x.todo.id}` : x.event.title))).toEqual(["가짜 치과", "t8"]);
    const s = html(v);
    const now = at(s, 'data-now="10:00"');
    expect(at(s, "가짜 팀 회의")).toBeLessThan(now);
    expect(now).toBeLessThan(at(s, "언제든"));
    expect(at(s, "언제든")).toBeLessThan(at(s, "가짜 치과"));
    expect(s).toContain("↑ 운동 4번");
    // 밀린 것은 「밀린 것 1」 한 줄로 묶이고, 펼치면 「밀림 12.6」 줄이 보인다
    expect(s).toContain('data-group="late"');
    expect(s).not.toContain("밀림 12.6");
    expect(html(v, { ...emptyUi(), day: { ...emptyUi().day, lateOpen: true } })).toContain("밀림 12.6");
  });

  it("「언제든」은 3줄까지, 나머지는 「N개 더」로 접힌다", () => {
    const v = view();
    v.ladder!.todos = Array.from({ length: 6 }, (_, i) => ({ id: 100 + i, title: `가짜 언제든 ${i}`, overdue: false, dueDate: "2026-12-08", dueTime: null, goalId: null, projectId: null, projectName: null }));
    const s = html(v);
    expect(s).toContain("가짜 언제든 2");
    expect(s).not.toContain('data-todo="103"');
    expect(s).toContain("3개 더");
  });

  it("「내일부터 · 밀린 것」 낱말 링크는 화면 맨 아래(작업실 뒤)", () => {
    const s = html(view());
    expect(at(s, 'data-part="workshop"')).toBeLessThan(at(s, "밀린 것 1"));
  });

  it("일정·할 일이 없으면 지금 선 아래 「오늘은 비어 있어요.」", () => {
    const v = view({ events: [] });
    v.ladder!.todos = [];
    const s = html(v);
    expect(s).toContain("data-now");
    expect(s).toContain("오늘은 비어 있어요.");
  });
});

describe("작업실 소식", () => {
  it("차례는 core 그대로(끌어올리지 않음 — O-30), 승인 기다리는 프로젝트는 인주 낱말 「승인 기다림」, 누르면 그 세션. 조용한 것은 한 줄", () => {
    const s = html(view());
    const ws = s.slice(at(s, 'data-part="workshop"'));
    expect(ws.indexOf("움직이는일")).toBeLessThan(ws.indexOf("가짜앱"));
    expect(ws).toContain("today-ws__proj--ask");
    expect(ws).toContain("승인 기다림");
    expect(ws).not.toContain("내 차례");
    // O-47: 줄 몸통은 프로젝트 방, 승인 기다리는 세션은 줄 아래 한 줄이 연다
    expect(ws).toMatch(/<a class="ws-ask-row" href="#\/workshop\/session\/mbp\/s-mine"[^>]*>[^]*화면 고치기/);
    expect(ws).toContain('class="today-ws__link" href="#/workshop/projects/p-mine"');
    expect(ws).toContain("조용한 프로젝트");
    expect(ws).not.toContain("조용한일");
    expect(ws.indexOf("그 밖")).toBeLessThan(ws.indexOf("가짜앱"));
  });

  it("세션 줄은 이름을 늘어놓지 않고 「세션 1 · 승인 기다림 1」로 줄인다", () => {
    const s = html(view());
    expect(s).toContain("세션 1 · 승인 기다림 1");
    expect(s).not.toContain("화면 고치기 · 승인 기다림");
  });

  it("프로젝트가 없으면 장을 그리지 않는다", () => {
    expect(html(view({ board: { projects: [], others: null } }))).not.toContain('data-part="workshop"');
  });
});

describe("빈 상태", () => {
  it("빈 DB: 제호 + 리드 한 문장뿐 — 인터뷰 권함은 계획 화면으로 옮겼다(O-42)", () => {
    const v = view({ strip: null, events: [], board: { projects: [], others: null } });
    v.ladder = { levels: v.ladder!.levels.map((l) => ({ ...l, count: 0, reached: 0, goals: [] })), todos: [], candidates: 0 };
    expect(planEmpty(v)).toBe(true);
    const s = html(v);
    expect(s).toContain("오늘은 비어 있어요.");
    expect(s).not.toContain("아직 계획이 없어요");
    expect(s).not.toContain("인터뷰 시작");
    expect(s).not.toContain("#/plan/interview");
    for (const p of ["ladder", "day", "candidates", "workshop"]) expect(s).not.toContain(`data-part="${p}"`);
  });

  it("계획만 비고 판이 있으면 오늘은 제 판(아침판)을 그대로 낸다 — 인터뷰 권함 없음", () => {
    const v = view({ strip: morning() });
    v.ladder = { ...v.ladder!, levels: v.ladder!.levels.map((l) => ({ ...l, count: 0, reached: 0, goals: [] })) };
    expect(planEmpty(v)).toBe(true);
    const s = html(v);
    expect(s).not.toContain("아직 계획이 없어요");
    expect(s).not.toContain("#/plan/interview");
    expect(s).toContain('data-part="lead"');
    expect(s).not.toContain("오늘은 비어 있어요.");
  });
});

describe("저녁판", () => {
  it("저녁이면 label 이 「저녁판」, 지면 색은 바꾸지 않는다(d-dark 없음 — 앱 전체가 「시간 따라」, O-44)", () => {
    const ev: TodayStrip = { ...morning(), kind: "evening", auto: "evening", suggestions: [], reached: [{ id: 1, title: "가짜 달리기", goalId: "w1", goalText: "운동 4번" }], gaps: [{ app: "diary", label: "일기" }] };
    const s = renderToStaticMarkup(<TodayBody view={view({ strip: ev })} act={noop} nowMs={NOW} rhythm={{ morning: "07:30", evening: "21:30" }} />);
    expect(s).toContain("저녁판 · 21:30");
    expect(s).not.toContain("d-dark");
    expect(s).toContain('data-edition="evening"');
    expect(s).toContain("목표에 닿은 일");
    expect(s).toContain("d-slot");
    // 오늘 화면이 shell 뿌리에 d-dark 를 거는 코드도 없다
    const src = readFileSync(join(import.meta.dirname, "today.tsx"), "utf8");
    expect(src).not.toMatch(/classList\.(toggle|add)\("d-dark"/);
    expect(src).not.toContain("evenColors");
  });

  it("하루 접기(§6-4): 저녁판 끝에 「오늘 닫기」(인주 낱말), 닫으면 하루 줄 대신 날 머리 + 요약 한 줄 + 「기록에서 보기 · 다시 펼치기」", () => {
    const ev: TodayStrip = { ...morning(), kind: "evening", auto: "evening", suggestions: [], body: "잘 닫은 하루예요. 내일은 조금 일찍.", reached: [], gaps: [] };
    const fold = { closed: false, close: () => {}, open: () => {} };
    const s = renderToStaticMarkup(<TodayBody view={view({ strip: ev })} act={noop} nowMs={NOW} fold={fold} />);
    expect(s).toMatch(/today-lead__close[^>]*><button[^>]*d-word--seal[^>]*><span class="d-word__text">오늘 닫기/);
    expect(s).toContain('data-part="day"');
    const closed = renderToStaticMarkup(<TodayBody view={view({ strip: ev })} act={noop} nowMs={NOW} fold={{ ...fold, closed: true }} />);
    expect(closed).not.toContain("오늘 닫기");
    expect(closed).not.toContain('data-part="day"');
    expect(closed).toContain('data-part="day-folded"');
    expect(closed).toContain("닫은 하루");
    expect(closed).toMatch(/today-fold__line">[^<]*끝낸 일 0[^<]*\.</);
    expect(closed).toContain('href="#/records/all/day"');
    expect(closed).toContain("다시 펼치기");
    // 아침판에는 닫기가 없다
    expect(renderToStaticMarkup(<TodayBody view={view({ strip: morning() })} act={noop} nowMs={NOW} fold={fold} />)).not.toContain("오늘 닫기");
  });
});

// ── 닿음(§6-3) ─────────────────────────────

const todo = (id: number, goalId: string | null): Todo => ({
  id,
  title: "가짜",
  notes: "",
  dueDate: "2026-12-08",
  dueTime: null,
  remindAt: null,
  repeat: null,
  repeatText: null,
  repeatFrom: null,
  goalId,
  projectId: null,
  projectName: null,
  status: "done",
  doneAt: null,
  source: "user",
  sourceRef: null,
  sort: 0,
  createdAt: "",
  updatedAt: "",
  overdue: false,
});

function harness(desk?: (r: DeskReceiptOpen) => boolean) {
  let v: TodayView | null = view();
  // 가짜 core: 할 일로 세는 목표(w1)는 끝낸 할 일 수만큼 오르고, 기록으로 세는 목표(w2)는 그대로
  const server = { w1: 2 };
  let ui = emptyUi();
  const calls: string[] = [];
  const landed: string[] = [];
  const deps: TodayDeps = {
    today: { acceptSuggestion: async () => ({}) as never, bulkCandidates: async () => ({ results: [], pending: 0 }) },
    todos: {
      create: async () => ({}) as never,
      update: async (id, patch) => (calls.push(`update:${id}:${patch.dueDate ?? "null"}`), { todo: { ...todo(id, null), dueDate: patch.dueDate ?? null } }),
      done: async (id) => {
        calls.push(`done:${id}`);
        if (id === 8) server.w1 += 1;
        return { todo: todo(id, null), next: null };
      },
      reopen: async (id) => (calls.push(`reopen:${id}`), { todo: { ...todo(id, null), status: "open" } }),
      link: async () => ({}) as never,
      suggest: async () => ({ goals: [], projects: [], by: "rules" }),
      open: async () => ({ todos: [] }),
    },
    candidates: { pending: async () => ({ candidates: [], pending: 0 }), accept: async () => ({}) as never, drop: async () => ({}) as never },
  };
  const act = todayActions(deps, {
    view: (f) => (v = v ? f(v) : v),
    ui: (f) => (ui = f(ui)),
    get: () => v,
    reload: async () => {
      calls.push("reload");
      const levels = v!.ladder!.levels.map((l) => ({ ...l, goals: l.goals.map((g) => (g.id === "w1" ? { ...g, progress: `${server.w1}/4` } : g)) }));
      v = { ...v!, ladder: { ...v!.ladder!, levels } };
    },
    onError: (e) => {
      throw e;
    },
    land: (id, level) => void landed.push(`${id}→${level}`),
    ...(desk ? { desk } : {}),
  });
  return { act, calls, landed, v: () => v!, ui: () => ui };
}

const weekGoal = (v: TodayView, i = 0) => v.ladder!.levels.find((l) => l.level === "week")!.goals[i]!;

describe("닿음 — 묶인 할 일을 끝내면 주 목표 숫자가 오른다", () => {
  it("묶인 할 일(↑ 운동 4번) 끝냄 → 다시 받은 core 셈으로 2/4 → 3/4, 인주 점이 이번 주로 land, 영수증에 되돌리기", async () => {
    const h = harness();
    const t = h.v().ladder!.todos.find((x) => x.id === 8)!;
    await h.act.done(t);
    expect(h.calls).toEqual(["done:8", "reload"]);
    expect(h.landed).toEqual(["8→week"]);
    expect(weekGoal(h.v()).progress).toBe("3/4");
    expect(h.ui().reach).toMatchObject({ level: "week", goalId: "w1", goalText: "운동 4번", from: "2/4", landed: true });
    expect(h.ui().day.done[8]).toBeTruthy();
    expect(h.v().ladder!.todos.some((x) => x.id === 8)).toBe(false);
    expect(h.ui().receipt?.where).toContain("운동 4번");
    expect(h.ui().receipt?.undo).toBeTypeOf("function");
  });

  it("닿음 한 줄 숫자 = 펼친 목표 줄 숫자(둘 다 다시 받은 진행값)", async () => {
    const h = harness();
    await h.act.done(h.v().ladder!.todos.find((x) => x.id === 8)!);
    const s = html(h.v(), { ...h.ui(), level: "week" });
    const reach = /class="today-ladder__reach[^"]*"[^>]*data-progress="([^"]+)"/.exec(s)?.[1];
    const line = /data-goal-line="w1"[\s\S]*?data-progress="([^"]+)"/.exec(s)?.[1];
    expect(reach).toBe("3/4");
    expect(line).toBe(reach);
  });

  it("기록으로 세는 목표(↑ 러닝 3번)에 묶인 할 일 끝냄 → core 셈이 그대로라 숫자를 올려 보이지 않는다", async () => {
    const h = harness();
    await h.act.done(h.v().ladder!.todos.find((x) => x.id === 10)!);
    expect(weekGoal(h.v(), 1).progress).toBe("1/3");
    expect(h.landed).toEqual([]);
    expect(h.ui().reach).toBeNull();
    expect(h.ui().day.done[10]).toBeTruthy();
  });

  it("안 묶인 할 일 끝냄 → 줄만 그어지고 숫자·사다리는 그대로", async () => {
    const h = harness();
    const before = JSON.stringify(h.v().ladder!.levels);
    await h.act.done(h.v().ladder!.todos.find((x) => x.id === 7)!);
    expect(h.landed).toEqual([]);
    expect(JSON.stringify(h.v().ladder!.levels)).toBe(before);
    expect(h.ui().reach).toBeNull();
    expect(h.ui().day.done[7]).toBeTruthy();
  });

  it("닿음 한 줄은 사다리 줄 자리에 겹친다(흐름에 끼지 않음 — 띠 안)", async () => {
    const h = harness();
    await h.act.done(h.v().ladder!.todos.find((x) => x.id === 8)!);
    const s = html(h.v(), h.ui());
    const band = s.slice(at(s, "today-ladder__band"));
    expect(band.indexOf("today-ladder__line")).toBeLessThan(band.indexOf("today-ladder__reach"));
    expect(s).toContain("today-ladder__band is-reach");
  });

  it("되돌리기 → 되살리기 API, 그은 줄이 다시 열린다", async () => {
    const h = harness();
    await h.act.done(h.v().ladder!.todos.find((x) => x.id === 7)!);
    h.ui().receipt!.undo!();
    await new Promise((r) => setTimeout(r, 0));
    expect(h.calls.filter((c) => c !== "reload")).toEqual(["done:7", "reopen:7"]);
    expect(h.ui().day.done[7]).toBeUndefined();
  });
});

describe("영수증 — 데스크 윗단 한 자리(OTTO 줄 영수증과 같은 줄)", () => {
  const tick = () => new Promise((r) => setTimeout(r, 0));
  /** 가짜 데스크: 한 번에 하나만 들고 있다(새 것이 옛 것을 바꾼다) */
  const fakeDesk = () => {
    const got: DeskReceiptOpen[] = [];
    let now: DeskReceiptOpen | null = null;
    return { got, now: () => now, desk: (r: DeskReceiptOpen) => (got.push(r), (now = r), true) };
  };

  it("끝냄 → 데스크에 「무엇 · 어디」 한 줄 + 되돌리기, 화면 안 영수증은 없다", async () => {
    const d = fakeDesk();
    const h = harness(d.desk);
    await h.act.done(h.v().ladder!.todos.find((x) => x.id === 7)!);
    expect(d.got).toHaveLength(1);
    expect(d.now()!.where).toBe("끝냄");
    expect(d.now()!.ttl).toBe(4000);
    expect(d.now()!.onUndo).toBeTypeOf("function");
    expect(h.ui().receipt).toBeNull();
    const s = html(h.v(), h.ui());
    expect(s).not.toContain("today-receipt");
    expect(s).not.toContain("d-receipt");
    d.now()!.onUndo!();
    await tick();
    expect(h.calls.filter((c) => c !== "reload")).toEqual(["done:7", "reopen:7"]);
    expect(h.ui().day.done[7]).toBeUndefined();
  });

  it("내일로 → 「무엇 · 내일로」, 되돌리기는 옮기기 전 날짜로", async () => {
    const d = fakeDesk();
    const h = harness(d.desk);
    const t = h.v().ladder!.todos.find((x) => x.id === 7)!;
    await h.act.tomorrow(t);
    expect(d.now()!.where).toBe("내일로");
    d.now()!.onUndo!();
    await tick();
    expect(h.calls.filter((c) => c.startsWith("update"))).toEqual(["update:7:2026-12-09", `update:7:${t.dueDate ?? "null"}`]);
  });

  it("날짜 바꿈 → 「무엇 · 12월 15일로」 + 되돌리기", async () => {
    const d = fakeDesk();
    const h = harness(d.desk);
    await h.act.setDate(h.v().ladder!.todos.find((x) => x.id === 7)!, "2026-12-15");
    expect(d.now()!.where).toBe("12월 15일로");
    expect(d.now()!.onUndo).toBeTypeOf("function");
    expect(h.ui().receipt).toBeNull();
  });

  it("한 번에 하나: 잇달아 끝내면 데스크의 한 자리가 새 영수증으로 바뀐다", async () => {
    const d = fakeDesk();
    const h = harness(d.desk);
    await h.act.done(h.v().ladder!.todos.find((x) => x.id === 7)!);
    await h.act.tomorrow(h.v().ladder!.todos.find((x) => x.id === 8)!);
    expect(d.got).toHaveLength(2);
    expect(d.now()!.where).toBe("내일로");
    expect(h.ui().receipt).toBeNull();
  });

  it("데스크가 없으면(받는 쪽 없음) 제자리 한 줄 — 떠 있는 알약 꼴이 아니다", async () => {
    const h = harness(() => false);
    await h.act.done(h.v().ladder!.todos.find((x) => x.id === 7)!);
    expect(h.ui().receipt?.where).toBe("끝냄");
    expect(html(h.v(), h.ui())).toContain("today-receipt");
    const css = readFileSync(new URL("./today.css", import.meta.url), "utf8");
    const own = /\.today-receipt \{[^}]*\}/.exec(css)?.[0] ?? "";
    expect(own).not.toMatch(/sticky|fixed/);
    expect(/\.today-receipt \.d-receipt--floating \{[^}]*\}/.exec(css)?.[0]).toMatch(/box-shadow: none/);
  });

  it("receiptLine: 「무엇」「어디」를 나눠 넘기고 제목은 글자 수로 자르지 않는다(데스크가 실제 폭으로 자른다)", () => {
    expect(receiptLine("빨래", "끝냄")).toEqual({ what: "빨래", where: "끝냄" });
    expect(receiptLine("빨래")).toEqual({ what: "빨래" });
    const longTitle = "동네 도서관에 빌린 책 세 권 돌려주고 새 책 빌리기";
    expect(receiptLine(longTitle, "내일로")).toEqual({ what: longTitle, where: "내일로" });
    // 목표에 닿은 끝냄: 「끝냄 ↑」은 다 보이고 목표 글만 12자쯤으로
    expect(receiptLine("기록 화면 시안 하나 고르기", "끝냄 ↑ 기록 화면 시안 확정하고 공유하기")).toEqual({ what: "기록 화면 시안 하나 고르기", where: "끝냄 ↑ 기록 화면 시안 확정…" });
    expect(receiptLine("빨래", "끝냄 ↑ 집안일")).toEqual({ what: "빨래", where: "끝냄 ↑ 집안일" });
  });
});

describe("받기", () => {
  it("판 바꾸기: 고른 판을 api.today 에 넘기고, null 이면 인자 없이", async () => {
    const args: (string | undefined)[] = [];
    const l = todayLoader({ today: async (k) => (args.push(k), view()) }, { seq: { current: 0 }, onView: () => {}, onError: () => {} });
    l.swap("evening");
    l.swap(null);
    await new Promise((r) => setTimeout(r, 0));
    expect(args).toEqual(["evening", undefined]);
  });
  it("미리 보기 뒤 다시 열어도 먼저 그린 판과 받은 판이 같다(J5-2: 계획→오늘에서 먹지→종이로 튀지 않게)", async () => {
    // 가짜 core: 고른 판이 있으면 그 판, 없으면 저절로(아침)
    const api = { today: async (k?: BriefingKind) => view({ strip: { ...morning(), kind: k ?? "morning" } }) };
    const pick = { current: null as BriefingKind | null };
    let last: TodayView | null = null;
    const first = todayLoader(api, { seq: { current: 0 }, onView: (v) => (last = v), onError: () => {}, pick });
    first.swap("evening");
    await new Promise((r) => setTimeout(r, 0));
    const drawn = last as TodayView | null;
    expect(drawn?.strip?.kind).toBe("evening");
    // 자리를 다녀와 새 화면이 같은 pick 칸으로 다시 받는다
    let got: TodayView | null = null;
    await todayLoader(api, { seq: { current: 0 }, onView: (v) => (got = v), onError: () => {}, pick }).reload();
    expect((got as TodayView | null)?.strip?.kind).toBe(drawn?.strip?.kind);
    // 아침판으로 되돌리면 다음 열기도 아침
    first.swap(null);
    await new Promise((r) => setTimeout(r, 0));
    await todayLoader(api, { seq: { current: 0 }, onView: (v) => (got = v), onError: () => {}, pick }).reload();
    expect((got as TodayView | null)?.strip?.kind).toBe("morning");
  });
});

// ── J1-7 잔손질 ─────────────────────────────

describe("저녁판 리드 — 셈 나열 대신 편지(J1-7)", () => {
  it("끝낸 둘·닿은 것 없음·남은 열둘 → 두 문장, 「0개」·쌍점·대시 없음", () => {
    expect(eveningLetter({ reached: 0, notReached: 2, left: 12 })).toEqual(["오늘은 두 가지를 끝냈어요.", "목표에 닿은 일은 없었고, 열두 가지가 내일로 넘어가요."]);
  });
  it("여러 경우 모두 세 문장 안, 0 은 말하지 않는다", () => {
    for (const reached of [0, 1, 3])
      for (const notReached of [0, 2])
        for (const left of [0, 1, 20, 140]) {
          const l = eveningLetter({ reached, notReached, left });
          expect(l.length).toBeGreaterThan(0);
          expect(l.length).toBeLessThanOrEqual(3);
          expect(l.join(" ")).not.toMatch(/(^|[^\d])0 ?(개|가지)|[:：]|—|–/);
        }
    expect(eveningLetter({ reached: 3, notReached: 0, left: 0 })).toEqual(["오늘은 세 가지를 끝냈고, 모두 목표에 닿았어요.", "남은 일 없이 깨끗하게 닫혀요."]);
    expect(eveningLetter({ reached: 2, notReached: 3, left: 7 })).toEqual(["오늘은 다섯 가지를 끝냈어요.", "그중 두 가지가 목표에 닿았어요.", "일곱 가지가 내일로 넘어가요."]);
    expect(eveningLetter({ reached: 0, notReached: 0, left: 4 })).toEqual(["오늘은 끝낸 일 없이 하루를 닫아요.", "네 가지는 내일 다시 펼쳐요."]);
    expect(nativeCount(1)).toBe("한");
    expect(nativeCount(20)).toBe("스무");
    expect(nativeCount(21)).toBe("스물한");
    expect(nativeCount(140)).toBe("140");
    expect(eveningLetter({ reached: 0, notReached: 1, left: 140 })[1]).toBe("목표에 닿은 일은 없었고, 140가지가 내일로 넘어가요.");
  });
  it("규칙 글(셈 나열)이면 화면이 편지를 쓰고, 모델 글이면 그 글을 쓴다", () => {
    const rules: TodayStrip = {
      ...morning(),
      kind: "evening",
      auto: "evening",
      suggestions: [],
      by: "rules",
      body: "오늘 끝낸 일 2개 — 목표에 닿은 일 0개, 안 닿은 일 2개예요.\n남은 할 일 12개예요.\n남은 후보 10개가 있어요.",
      notReached: [
        { id: 1, title: "가짜 하나", goalId: null, goalText: null },
        { id: 2, title: "가짜 둘", goalId: null, goalText: null },
      ],
    };
    const s = renderToStaticMarkup(<TodayBody view={view({ strip: rules })} act={noop} nowMs={NOW} />);
    expect(s).toContain("오늘은 두 가지를 끝냈어요.");
    expect(s).toContain("열두 가지가 내일로 넘어가요.");
    expect(s).not.toContain("0개");
    expect(eveningLines({ ...rules, by: "model", body: "잘 닫은 하루예요. 내일은 조금 일찍." }, view())).toEqual(["잘 닫은 하루예요.", "내일은 조금 일찍."]);
  });
});

describe("펼친 줄·맨 아래 괘선(J1-7)", () => {
  const css = readFileSync(new URL("./today.css", import.meta.url), "utf8");
  it("할 일 밀기 줄은 스크롤 상자가 아니다(overflow: clip) — ⋯ 에 초점이 가도 시각이 옆으로 밀려 잘리지 않는다", () => {
    expect(css).toMatch(/\.today-todo \.d-swipe \{\s*overflow: clip;/);
    // ⋯ 누름 칸이 줄 밖으로 삐지지 않는다(오른쪽 음수 여백 없음)
    const more = /\.today-todo__more \{[^}]*\}/.exec(css)?.[0] ?? "";
    expect(more).not.toMatch(/margin:[^;]*-12px/);
  });
  it("맨 아래 낱말 링크 위에 괘선을 또 긋지 않는다(조용한 프로젝트 줄 뒤 빈 괘선 칸 0)", () => {
    const later = /\.today-later \{[^}]*\}/.exec(css)?.[0] ?? "";
    expect(later).not.toContain("border-top");
  });
});

describe("끝낸 할 일은 제자리에 그어진 채 남는다(J4-1)", () => {
  const anytimeTodos = () =>
    Array.from({ length: 6 }, (_, i) => ({ id: 100 + i, title: `가짜 언제든 ${i}`, overdue: false, dueDate: "2026-12-08", dueTime: null, goalId: null, projectId: null, projectName: null }));
  /** 하루 줄에 그려진 할 일 번호 차례 */
  const order = (s: string) => [...s.matchAll(/data-todo="(\d+)"/g)].map((m) => Number(m[1]));
  const doneIds = (s: string) => [...s.matchAll(/class="today-todo is-done[^"]*" data-todo="(\d+)"/g)].map((m) => Number(m[1]));
  const setup = () => {
    const h = harness();
    h.v().ladder!.todos = anytimeTodos();
    return h;
  };

  it("「언제든」 첫 줄을 끝내면 core 가 목록에서 빼도 그 줄은 같은 자리에 그어진 채 남고, 아래 줄 차례는 그대로", async () => {
    const h = setup();
    const before = order(html(h.v(), h.ui()));
    await h.act.done(h.v().ladder!.todos[0]!);
    expect(h.v().ladder!.todos.some((x) => x.id === 100)).toBe(false);
    const s = html(h.v(), h.ui());
    expect(order(s)).toEqual(before);
    expect(order(s).slice(0, 3)).toEqual([100, 101, 102]);
    expect(doneIds(s)).toEqual([100]);
  });

  it("잇달아 끝내도(둘째 → 첫째) 차례가 바뀌지 않는다", async () => {
    const h = setup();
    const before = order(html(h.v(), h.ui()));
    await h.act.done(h.v().ladder!.todos[1]!);
    await h.act.done(h.v().ladder!.todos[0]!);
    const s = html(h.v(), h.ui());
    expect(order(s)).toEqual(before);
    expect(doneIds(s)).toEqual([100, 101]);
  });

  it("「N개 더」의 수와 캡션 제목에 끝낸 일이 없다", async () => {
    const h = setup();
    await h.act.done(h.v().ladder!.todos[0]!);
    const s = html(h.v(), h.ui());
    const more = s.slice(at(s, "today-day__more"), at(s, "today-day__more") + 300).split("</li>")[0]!;
    expect(more).toContain("3개 더");
    expect(more).toContain("가짜 언제든 3 · 가짜 언제든 4 · 가짜 언제든 5");
    expect(more).not.toContain("가짜 언제든 0");
    // 접힌 줄 가운데 끝낸 것이 있어도(다른 데서 끝냄) 수·제목에서 빠진다
    const v = view();
    v.ladder!.todos = anytimeTodos().filter((t) => t.id !== 104);
    const t104 = anytimeTodos()[4]!;
    const s2 = html(v, { ...emptyUi(), day: { ...emptyUi().day, done: { 104: t104 }, after: { 104: 103 } } });
    expect(s2).toContain("2개 더");
    expect(s2.slice(at(s2, "today-day__more")).split("</li>")[0]).not.toContain("가짜 언제든 4");
  });

  it("되돌리기 → 선이 지워지고 그 줄은 맨 뒤로 튀지 않고 같은 자리", async () => {
    const h = setup();
    const before = order(html(h.v(), h.ui()));
    await h.act.done(h.v().ladder!.todos[0]!);
    h.ui().receipt!.undo!();
    await new Promise((r) => setTimeout(r, 0));
    const s = html(h.v(), h.ui());
    expect(doneIds(s)).toEqual([]);
    expect(order(s)).toEqual(before);
  });

  it("막 끝낸 밀린 것은 펼친 「밀린 것」 묶음 안 제자리에 남고, 묶음 수에서는 빠진다", async () => {
    const h = harness();
    h.v().ladder!.todos = [
      { id: 1, title: "가짜 밀린 하나", overdue: true, dueDate: "2026-12-05", dueTime: null, goalId: null, projectId: null, projectName: null },
      { id: 2, title: "가짜 밀린 둘", overdue: true, dueDate: "2026-12-06", dueTime: null, goalId: null, projectId: null, projectName: null },
      ...anytimeTodos().slice(0, 2),
    ];
    h.act.lateOpen();
    const before = order(html(h.v(), h.ui()));
    await h.act.done(h.v().ladder!.todos[0]!);
    const s = html(h.v(), h.ui());
    expect(order(s)).toEqual(before);
    expect(s).toMatch(/today-day__late-n">1</);
  });

  it("줄 긋기 꼴: 끝낸 줄은 글 위로 1px 선이 다 그어지고 글이 ink-3(§2.4)", () => {
    const css = readFileSync(new URL("./today.css", import.meta.url), "utf8");
    const rule = /\.today-todo\.is-done \.today-todo__strike \{([^}]*)\}/.exec(css)?.[1] ?? "";
    expect(rule).toContain("background-size: 100% 1px");
    expect(rule).toContain("var(--ink-3)");
  });

  it("keepDoneInPlace: 앞 할 일 뒤에 다시 넣고, 앞 할 일이 사라졌으면 맨 뒤", () => {
    const [a, b, c, d] = anytimeTodos();
    expect(keepDoneInPlace([a!, d!], { [b!.id]: b!, [c!.id]: c! }, { [b!.id]: a!.id, [c!.id]: b!.id }).map((t) => t.id)).toEqual([100, 101, 102, 103]);
    expect(keepDoneInPlace([b!, c!], { [a!.id]: a! }, { [a!.id]: null }).map((t) => t.id)).toEqual([100, 101, 102]);
    expect(keepDoneInPlace([a!, b!], { [d!.id]: d! }, { [d!.id]: 999 }).map((t) => t.id)).toEqual([100, 101, 103]);
  });
});

describe("사다리 펼침이 데스크 뒤에 숨지 않는다(J4-1)", () => {
  it("펼친 덩어리 아랫선이 데스크 윗선 16px 위에 오도록 내린다", () => {
    // 보이는 칸 0~844, 데스크 윗선 744, 펼친 사다리 600~1100 → 1100-(744-16)=372 만큼
    expect(revealDelta({ top: 600, bottom: 1100 }, 0, 744)).toBe(372);
  });
  it("다 보이면 그대로(0)", () => {
    expect(revealDelta({ top: 300, bottom: 700 }, 0, 744)).toBe(0);
  });
  it("덩어리가 보이는 칸보다 길면 사다리 줄(윗선)이 위로 넘지 않을 만큼만", () => {
    expect(revealDelta({ top: 600, bottom: 1600 }, 0, 744)).toBe(584);
  });
  it("사다리 줄 부품이 펼침 뒤 데스크까지 재어 스크롤한다(ref + revealLadder)", () => {
    const src = readFileSync(new URL("./ladder-line.tsx", import.meta.url), "utf8");
    expect(src).toContain("revealLadder(el)");
    expect(src).toContain(".shell-desk__card");
  });
});

describe("할 일 줄 누름 칸(O-48)", () => {
  it("고리 44×44 · ⋯ 는 ink-2 불투명 44×44(흐림 0.7 없음)", () => {
    const css = readFileSync(join(import.meta.dirname, "today.css"), "utf8");
    const block = (sel: string) => css.slice(css.indexOf(`${sel} {`), css.indexOf("}", css.indexOf(`${sel} {`)));
    const ring = block(".today-ring");
    expect(ring).toContain("width: var(--hit);");
    expect(ring).toContain("height: var(--hit);");
    const more = block(".today-todo__more");
    expect(more).toContain("width: var(--hit);");
    expect(more).toContain("color: var(--ink-2);");
    expect(more).not.toContain("opacity");
    expect(block(".today-todo__body")).toContain("min-height: var(--hit);");
  });
});

