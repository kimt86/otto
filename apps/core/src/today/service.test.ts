// 오늘 한 장(TodayService) 시험 — 가짜 재료로 칸 모양·차례·느린 Google·「그 밖」을 본다. 시험 자료는 모두 가짜.
import { describe, expect, it } from "vitest";
import type { Approval } from "../db/repo.ts";
import type { CalItem } from "../calendar-pick.ts";
import type { Goal } from "../plan/store.ts";
import type { ProjectBoard, ProjectView } from "../projects/service.ts";
import type { Briefing } from "../rhythm/briefing.ts";
import { g2Brief, ladderLevels, recordCalItems, stripKind, todayEvents, TodayService, type RecordEventRow, type TodayDeps } from "./service.ts";

const KST = (s: string) => Date.parse(`${s}+09:00`);
const NOW = KST("2026-12-08T10:00:00"); // 화요일

const goal = (id: string, level: Goal["level"], text: string, p: Goal["progress"], status: Goal["status"] = "active"): Goal => ({
  id,
  level,
  periodStart: "2026-12-07",
  periodEnd: "2026-12-13",
  text,
  parentId: null,
  source: null,
  fromId: null,
  obstacle: null,
  measure: { kind: "check" } as unknown as Goal["measure"],
  explain: "",
  status,
  doneAt: null,
  sort: 0,
  createdAt: "",
  updatedAt: "",
  progress: p,
});
const count = (current: number, target: number) => ({ kind: "count" as const, current, target, direction: "atLeast" as const, achieved: current >= target, over: false, text: `${current}/${target}` });

const LEVELS = {
  year: { period: { start: "2026-01-01", end: "2026-12-31" }, goals: [goal("y1", "year", "책 24권", count(20, 24))] },
  month: { period: { start: "2026-12-01", end: "2026-12-31" }, goals: [goal("m1", "month", "이사 준비", { kind: "check", done: true }), goal("m2", "month", "저축", { kind: "check", done: false })] },
  week: { period: { start: "2026-12-07", end: "2026-12-13" }, goals: [goal("w1", "week", "운동 4번", count(1, 4)), goal("w2", "week", "글 2편", count(2, 2))] },
};

const briefing = (kind: "morning" | "evening"): Briefing => ({
  id: kind === "morning" ? 1 : 2,
  kind,
  date: "2026-12-08",
  title: kind === "morning" ? "아침 브리핑" : "저녁 정리",
  body: "가짜 글",
  suggestions: kind === "morning" ? [{ key: "s0000aaaa", title: "점심 전 달리기", goalId: "w1", todoId: null }] : [],
  material:
    kind === "morning"
      ? { kind: "morning", date: "2026-12-08", events: [], todos: [], weekGoals: [], approvals: [] }
      : {
          kind: "evening",
          date: "2026-12-08",
          reached: [{ id: 1, title: "달리기", goalId: "w1", goalText: "운동 4번" }],
          notReached: [{ id: 2, title: "장보기", goalId: null, goalText: null }],
          left: 0,
          candidates: { count: 9, items: [] },
          gaps: [{ app: "diary", label: "일기" }],
          deferred: [],
          review: { slot: false, week: false, month: false, draft: null },
        },
  by: "rules",
  final: false,
  createdAt: "",
  updatedAt: "",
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
  repos: [],
  goalTags: [],
  summary: { lines: ["요약 첫 줄", "둘째 줄"], at: null },
  cwd: null,
  doing: null,
  doingFrom: null,
  counts: { working: 0, waiting: 0, needsYou: 0, done: 0 },
  approvals: 0,
  brief: null,
  sessions: [],
  folded: false,
  ...o,
});

const BOARD: ProjectBoard = {
  now: NOW,
  projects: [
    proj("p-mine", "가짜앱", {
      approvals: 1,
      sessions: [
        { host: "mbp", sessionId: "s-1", name: "화면 고치기", state: "needs_attention", cwd: null },
        { host: "mbp", sessionId: "s-2", name: "시험", state: "working", cwd: null },
      ],
    }),
    proj("p-quiet", "조용한일", { folded: true }),
  ],
  quietOver30d: [],
};

const EVENTS: CalItem[] = [
  { summary: "어제 종일", start: { date: "2026-12-07" }, end: { date: "2026-12-08" } },
  { summary: "오늘 종일", start: { date: "2026-12-08" }, end: { date: "2026-12-09" } },
  { summary: "아침 회의", start: { dateTime: "2026-12-08T09:00:00+09:00" }, end: { dateTime: "2026-12-08T09:30:00+09:00" } },
  { summary: "치과", start: { dateTime: "2026-12-08T14:00:00+09:00" }, end: { dateTime: "2026-12-08T15:00:00+09:00" } },
  { summary: "취소됨", status: "cancelled", start: { dateTime: "2026-12-08T16:00:00+09:00" }, end: { dateTime: "2026-12-08T17:00:00+09:00" } },
  { summary: "내일", start: { dateTime: "2026-12-09T10:00:00+09:00" }, end: { dateTime: "2026-12-09T11:00:00+09:00" } },
];

const approval = (id: string, source: Approval["source"], payload: unknown, summary: string): Approval =>
  ({ id, source, threadId: null, action: "x", summary, detail: "", payload, status: "pending", decidedBy: null, createdAt: "", expiresAt: "", decidedAt: null, execStatus: null, execResult: null, executedAt: null, notified: false }) as Approval;

function setup(o: Partial<TodayDeps> & { kv?: Record<string, string> } = {}) {
  let now = o.now ? o.now() : NOW;
  const calls = { events: 0, board: 0, strip: 0 };
  const deps: TodayDeps = {
    now: () => now,
    repo: { getKv: (k: string) => o.kv?.[k] },
    briefings: () => ({ preview: async (kind) => (calls.strip++, briefing(kind)) }),
    plan: () => ({ overview: () => ({ levels: LEVELS }) }),
    todos: () => ({
      listToday: () => [
        { id: 7, title: "보고서 쓰기", overdue: false, dueDate: "2026-12-08", dueTime: null, goalId: null, projectId: "p-mine", projectName: "가짜앱" } as never,
      ],
    }),
    candidates: () => ({ pendingCount: () => 2, list: () => [{ id: 11, kind: "todo", text: "후보 하나" }, { id: 12, kind: "todo", text: "후보 둘" }] }),
    gaps: () => [{ app: "diary", label: "일기" }, { app: "meal", label: "식사" }],
    projects: () => ({ list: async () => (calls.board++, BOARD) }),
    notes: (id) => (id === "p-mine" ? [{ live: false, pending: 1 }, { live: true, pending: 0 }] : []),
    asideRunning: () => new Map([["p-mine", 1]]),
    asideOthers: () => ({ total: 1, running: 1, failed: 0, latest: { title: "가짜 조사" } }),
    approvals: () => [approval("a1", "cc", { host: "mbp", sessionId: "s-1" }, "Claude Code 권한 · 화면 고치기: Bash"), approval("a2", "agent", {}, "일정 만들기: 가짜 회의")],
    events: async () => (calls.events++, EVENTS),
    timeoutMs: 50,
    ...o,
  };
  return { svc: new TodayService(deps), calls, advance: (ms: number) => void (now += ms) };
}

describe("오늘 한 장 — 칸 모양", () => {
  it("사다리: 연 → 월 → 주 한 줄씩 목표 수·닿은 수, 오늘 할 일에 프로젝트 이름, 후보 수", async () => {
    const t = await setup().svc.get();
    expect(t.ladder!.levels.map((l) => [l.level, l.label, l.count, l.reached])).toEqual([
      ["year", "올해", 1, 0],
      ["month", "이번 달", 2, 1],
      ["week", "이번 주", 2, 1],
    ]);
    expect(t.ladder!.levels[2]!.goals).toEqual([
      { id: "w1", text: "운동 4번", progress: "1/4", done: false },
      { id: "w2", text: "글 2편", progress: "2/2", done: true },
    ]);
    expect(t.ladder!.todos).toEqual([expect.objectContaining({ id: 7, title: "보고서 쓰기", projectName: "가짜앱" })]);
    expect(t.ladder!.candidates).toBe(2);
    expect(t.date).toBe("2026-12-08");
    expect(t.weekday).toBe(2);
  });

  it("띠: 정리 시각 전이면 아침 브리핑(제안 단추), 뒤면 저녁 정리(닿은/안 닿은, 지금 후보·기록 빈 곳)", async () => {
    const m = await setup().svc.get();
    expect(m.strip).toEqual(expect.objectContaining({ kind: "morning", id: 1, suggestions: [expect.objectContaining({ key: "s0000aaaa", title: "점심 전 달리기" })] }));
    const e = await setup({ now: () => KST("2026-12-08T21:40:00") }).svc.get();
    expect(e.strip!.kind).toBe("evening");
    expect(e.strip!.suggestions).toEqual([]);
    expect(e.strip!.reached.map((x) => x.title)).toEqual(["달리기"]);
    expect(e.strip!.notReached.map((x) => x.title)).toEqual(["장보기"]);
    // 받아 둔 브리핑의 후보 9개가 아니라 지금 후보함 값
    expect(e.strip!.candidates).toEqual({ count: 2, items: [{ id: 11, kind: "todo", text: "후보 하나" }, { id: 12, kind: "todo", text: "후보 둘" }] });
    expect(e.strip!.gaps).toEqual([{ app: "diary", label: "일기" }, { app: "meal", label: "식사" }]);
    expect(e.strip!.review).toBeNull();
  });

  it("띠 차례는 리듬 시각(kv)을 따른다 — 정리 시각을 20:00 으로 당기면 20:30 은 저녁", () => {
    expect(stripKind(KST("2026-12-08T20:30:00"), { getKv: () => undefined })).toBe("morning");
    expect(stripKind(KST("2026-12-08T20:30:00"), { getKv: (k) => (k === "rhythm.weekday.wrap" ? "20:00" : undefined) })).toBe("evening");
  });

  it("보고판: core 차례 그대로, 승인 기다림 수·세션 상태, 회의록 수·하는 중 맡긴 일, 조용하면 접힘", async () => {
    const t = await setup().svc.get();
    const [mine, quiet] = t.board!.projects;
    expect(mine).toEqual(
      expect.objectContaining({ id: "p-mine", approvals: 1, folded: false, summary: "요약 첫 줄", notes: { count: 2, live: true, pending: 1 }, asideRunning: 1 }),
    );
    expect(mine!.sessions.map((s) => [s.sessionId, s.state])).toEqual([
      ["s-1", "needs_attention"],
      ["s-2", "working"],
    ]);
    expect(mine!.sessions[0]).not.toHaveProperty("myTurn");
    expect(quiet).toEqual(expect.objectContaining({ id: "p-quiet", folded: true, notes: null, asideRunning: 0 }));
  });

  it("「그 밖」: 프로젝트 없는 맡긴 일 + 세션에 안 묶인 확인 카드만(세션 권한 카드는 뺌), 둘 다 없으면 null", async () => {
    const t = await setup().svc.get();
    expect(t.board!.others).toEqual({ aside: { total: 1, running: 1, failed: 0, latest: "가짜 조사" }, approvals: { count: 1, latest: "일정 만들기: 가짜 회의" } });
    const none = await setup({ asideOthers: () => ({ total: 0, running: 0, failed: 0, latest: null }), approvals: () => [] }).svc.get();
    expect(none.board!.others).toBeNull();
  });

  it("「그 밖」: 프로젝트 없는 세션(보고판에 줄이 없는 세션)의 카드는 「그 밖」에 센다", async () => {
    const t = await setup({
      asideOthers: () => ({ total: 0, running: 0, failed: 0, latest: null }),
      approvals: () => [approval("a1", "cc", { host: "mbp", sessionId: "s-1" }, "보고판 세션 카드"), approval("a3", "cc", { host: "mbp", sessionId: "s-loose" }, "프로젝트 없는 세션 카드")],
    }).svc.get();
    expect(t.board!.others!.approvals).toEqual({ count: 1, latest: "프로젝트 없는 세션 카드" });
  });

  it("띠: 아침 제안의 누른 표시(todoId)는 받아 둔 띠가 아니라 지금 브리핑 값", async () => {
    let accepted: number | null = null;
    const { svc } = setup({
      briefings: () => ({
        preview: async (kind) => briefing(kind),
        get: (id) => {
          const b = briefing("morning");
          return { ...b, id, suggestions: b.suggestions.map((x) => ({ ...x, todoId: accepted })) };
        },
      }),
    });
    expect((await svc.get()).strip!.suggestions[0]!.todoId).toBeNull();
    accepted = 5; // 그 사이 누름 — 띠 Slot(30초)은 아직 옛 값
    expect((await svc.get()).strip!.suggestions[0]!.todoId).toBe(5);
  });

  it("오늘 일정: 오늘에 걸친 것만 시작 순, 취소·어제·내일 빼고, 끝남·하는 중 표시", () => {
    expect(todayEvents(EVENTS, NOW).map((e) => [e.title, e.ended, e.now])).toEqual([
      ["오늘 종일", false, true],
      ["아침 회의", true, false],
      ["치과", false, false],
    ]);
  });

  it("안경 한 줄: 듣는 중 / 멈춤 / 소리 없음 / 연결 안 됨(모모 g2Brief 그대로)", () => {
    const at = (ms: number) => new Date(NOW - ms).toISOString();
    expect(g2Brief({ lastFrameAt: at(5000), stat: { micOn: true, battery: 72 } }, 3, NOW)).toEqual({ state: "listening", battery: 72, talksToday: 3 });
    expect(g2Brief({ lastFrameAt: at(5000), stat: { micOn: false } }, 0, NOW).state).toBe("paused");
    expect(g2Brief({ lastFrameAt: at(60_000), stat: null }, 0, NOW).state).toBe("quiet");
    expect(g2Brief(undefined, 0, NOW)).toEqual({ state: "off", battery: null, talksToday: 0 });
  });

  it("ladderLevels 는 늘 연·월·주 셋(목표가 없으면 0)", () => {
    const empty = { year: { ...LEVELS.year, goals: [] }, month: { ...LEVELS.month, goals: [] }, week: { ...LEVELS.week, goals: [] } };
    expect(ladderLevels(empty).map((l) => l.count)).toEqual([0, 0, 0]);
  });
});

describe("오늘 일정 — 기록 캘린더 일정도(G1-2)", () => {
  const ROWS: RecordEventRow[] = [
    { id: 1, title: "가짜 병원", date: "2026-12-08", startTime: "15:00", endTime: "16:00" },
    { id: 2, title: "주간 모임", date: "2026-11-24", startTime: "19:00", repeat: "weekly" }, // 화요일마다
    { id: 3, title: "어제 일", date: "2026-12-07" },
    { id: 4, title: "출장", date: "2026-12-07", endDate: "2026-12-09" },
    { id: 5, title: "다음 주 모임", date: "2026-12-15", repeat: "weekly" },
    { id: 6, title: "월요 모임", date: "2026-11-30", repeat: "weekly" }, // 월요일 — 오늘(화) 아님
  ];
  it("오늘 줄·매주 반복·기간이 Google 일정과 한데 시작 순, 출처가 갈린다", async () => {
    const t = await setup({ recordEvents: (day) => (day === "2026-12-08" ? ROWS : []) }).svc.get();
    expect(t.events!.map((e) => [e.title, e.source, e.recordId ?? null])).toEqual([
      ["출장", "record", 4],
      ["오늘 종일", "google", null],
      ["아침 회의", "google", null],
      ["치과", "google", null],
      ["가짜 병원", "record", 1],
      ["주간 모임", "record", 2],
    ]);
    const weekly = t.events!.find((e) => e.recordId === 2)!;
    expect(weekly).toMatchObject({ start: "2026-12-08T19:00:00+09:00", end: null, allDay: false, now: false, ended: false });
    expect(t.events!.find((e) => e.recordId === 4)).toMatchObject({ start: "2026-12-07", end: "2026-12-10", allDay: true, now: true });
    expect(t.errors.events).toBeUndefined();
  });
  it("Google 이 연결 안 됐어도 기록 일정은 나온다(까닭은 errors 에), 기록도 없으면 null 그대로", async () => {
    const fail = async (): Promise<CalItem[]> => {
      throw new Error("Google 연결 없음");
    };
    const t = await setup({ events: fail, recordEvents: () => ROWS }).svc.get();
    expect(t.events!.map((e) => [e.title, e.source])).toEqual([
      ["출장", "record"],
      ["가짜 병원", "record"],
      ["주간 모임", "record"],
    ]);
    expect(t.errors.events).toBe("Google 연결 없음");
    const none = await setup({ events: fail, recordEvents: () => [] }).svc.get();
    expect(none.events).toBeNull();
  });
  it("기록 읽기가 터져도 Google 일정은 그대로", async () => {
    const t = await setup({
      recordEvents: () => {
        throw new Error("DB 오류");
      },
    }).svc.get();
    expect(t.events!.map((e) => e.source)).toEqual(["google", "google", "google"]);
  });
  it("recordCalItems: 끝 시각이 시작보다 이르면 끝 없음, 날짜가 아니면 뺌", () => {
    expect(recordCalItems([{ id: 9, title: "", date: "2026-12-08", startTime: "10:00", endTime: "09:00" }, { id: 10, date: "언젠가" }], "2026-12-08")).toEqual([
      { id: "record-9-2026-12-08", summary: "(제목 없음)", source: "record", recordId: 9, start: { dateTime: "2026-12-08T10:00:00+09:00" } },
    ]);
  });
});

describe("오늘 한 장 — 띠 바꾸기(F2-5)", () => {
  const seen: string[] = [];
  const mk = (now: number) =>
    setup({
      now: () => now,
      briefings: () => ({ preview: async (kind, day) => (seen.push(`${kind}:${day}`), briefing(kind)) }),
    }).svc;

  it("정리 시각 전(18:00): 기본은 morning, strip=evening 이면 저녁 미리 보기 재료(final=false)", async () => {
    seen.length = 0;
    const svc = mk(KST("2026-12-08T18:00:00"));
    const d = await svc.get();
    expect(d.strip).toEqual(expect.objectContaining({ kind: "morning", auto: "morning" }));
    const e = await svc.get({ strip: "evening" });
    expect(e.strip).toEqual(expect.objectContaining({ kind: "evening", auto: "morning", final: false, suggestions: [] }));
    expect(e.strip!.reached.map((x) => x.title)).toEqual(["달리기"]);
    expect(e.strip!.notReached.map((x) => x.title)).toEqual(["장보기"]);
    expect(e.strip!.candidates.count).toBe(2);
    expect(e.strip!.gaps.length).toBe(2);
    // 미리 보기(preview)만 부른다 — 확정·compose 길이 deps 에 없다
    expect(seen).toEqual(["morning:2026-12-08", "evening:2026-12-08"]);
    expect((await svc.get({ strip: "morning" })).strip!.kind).toBe("morning");
  });

  it("정리 시각 뒤: 기본이 evening(auto=evening)", async () => {
    const d = await mk(KST("2026-12-08T21:40:00")).get();
    expect(d.strip).toEqual(expect.objectContaining({ kind: "evening", auto: "evening" }));
  });

  it("옵션 없는 get() 은 이전 요청의 바꾸기를 기억하지 않는다", async () => {
    const svc = mk(KST("2026-12-08T18:00:00"));
    await svc.get({ strip: "evening" });
    expect((await svc.get()).strip!.kind).toBe("morning");
  });
});

describe("오늘 한 장 — 받아 둔 값 먼저", () => {
  it("Google 이 느려도 받아 둔 일정을 바로 준다(5분 지나도 기다리지 않고 뒤에서 받음)", async () => {
    let slow = false;
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    let loads = 0;
    const s = setup({ events: async () => (loads++, slow && (await gate), EVENTS) });
    expect((await s.svc.get()).events).toHaveLength(3);
    slow = true;
    s.advance(6 * 60_000);
    const t0 = performance.now();
    const t = await s.svc.get();
    expect(performance.now() - t0).toBeLessThan(40);
    expect(t.events).toHaveLength(3);
    expect(t.errors.events).toBeUndefined();
    expect(loads).toBe(2);
    release();
  });

  it("처음부터 Google 이 늦으면 일정만 null + 늦음 까닭, 나머지 칸은 온다", async () => {
    const s = setup({ events: () => new Promise<CalItem[]>(() => {}) });
    const t = await s.svc.get();
    expect(t.events).toBeNull();
    expect(t.errors.events).toContain("늦습니다");
    expect(t.strip).not.toBeNull();
    expect(t.ladder).not.toBeNull();
    expect(t.board).not.toBeNull();
  });

  it("칸 하나가 터져도 나머지는 온다: 보고판·띠 실패", async () => {
    const t = await setup({
      projects: () => ({ list: async () => Promise.reject(new Error("상태 문서 실패")) }),
      briefings: () => undefined,
    }).svc.get();
    expect(t.board).toBeNull();
    expect(t.errors.board).toBe("상태 문서 실패");
    expect(t.strip).toBeNull();
    expect(t.errors.strip).toBe("브리핑 연결 없음");
    expect(t.events).toHaveLength(3);
  });

  it("보고판·띠도 ttl 안에는 다시 부르지 않는다", async () => {
    const s = setup();
    await s.svc.get();
    s.advance(5_000);
    await s.svc.get();
    expect([s.calls.board, s.calls.strip, s.calls.events]).toEqual([1, 1, 1]);
  });
});
