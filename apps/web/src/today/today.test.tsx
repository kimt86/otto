// 오늘 탭(U35a) 받아들임: 위에서부터 띠 → 사다리 → 보고판 → 일정, 사다리 연·월·주 한 줄씩(누르면 펼침),
// 후보 줄(0 이면 없음, 2 면 「후보 2」가 오늘 할 일 바로 아래), 내 차례 프로젝트가 보고판 맨 위·세션 줄은 세션 화면으로,
// 프로젝트 줄 회의록 표시, 띠 머리 개수 없음, 아침 제안 단추 1~3개(누르면 할 일 만들기 API), 저녁 닿은/안 닿은 묶음·
// 모두 넣기/버리기(후보 일괄 API)·기록 빈 곳 줄(#/records/<앱>), 일요일 저녁 「돌아보기」(#/plan/review/week/<주 시작일>).
// DOM 이 없는 시험 환경이라 그리기는 renderToStaticMarkup(가짜 API 의 한 장), 단추 일은 todayActions 로 본다. 시험 자료는 모두 가짜.
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { parseHash } from "../nav.ts";
import { todayApi, type BoardProject, type TodayStrip, type TodayView } from "./today-api.ts";
import { levelKey, projectKey, stripSwapTarget, toggleOpen, TODAY_PARTS, withoutCandidates } from "./today-model.ts";
import { rememberToday, TodayBody, todayActions, todayLive, todayLoader, TodayScreen, type TodayActions } from "./today-view.tsx";
import { CAND_KEY, DONE_KEY, UPCOMING_KEY, emptyPane, todoActions, type TodoPane } from "./todo-view.tsx";
import type { Todo } from "./todos-api.ts";
import { relayData, type DataEvent } from "../live-data.ts";
import { manualTimers } from "../test-timers.ts";

afterEach(() => {
  vi.unstubAllGlobals();
  rememberToday(null);
});

const noop: TodayActions = { accept: async () => {}, bulk: async () => {}, toggle: () => {} };

const morning = (n = 3): TodayStrip => ({
  kind: "morning",
  auto: "morning",
  date: "2026-12-08",
  id: 5,
  title: "아침 브리핑",
  body: "오늘은 10:00 팀 회의가 있어요.\n\n운동은 1/4 예요.\n\n## 제안\n- 점심 전 달리기",
  by: "rules",
  final: false,
  suggestions: [
    { key: "s0000aaa1", title: "점심 전 달리기", goalId: "w1", todoId: null },
    { key: "s0000aaa2", title: "회의 자료 훑기", goalId: null, todoId: null },
    { key: "s0000aaa3", title: "저녁 스트레칭", goalId: "w1", todoId: null },
  ].slice(0, n),
  reached: [],
  notReached: [],
  candidates: { count: 0, items: [] },
  gaps: [],
  review: null,
});

const evening = (review: TodayStrip["review"] = null): TodayStrip => ({
  ...morning(0),
  kind: "evening",
  id: 6,
  title: "저녁 정리",
  body: "오늘 목표에 닿은 일 하나, 안 닿은 일 하나예요.",
  reached: [{ id: 1, title: "달리기 30분", goalId: "w1", goalText: "운동 4번" }],
  notReached: [{ id: 2, title: "장보기", goalId: null, goalText: null }],
  candidates: { count: 2, items: [{ id: 11, kind: "todo", text: "가짜 후보 하나" }, { id: 12, kind: "todo", text: "가짜 후보 둘" }] },
  gaps: [{ app: "diary", label: "일기" }],
  review,
});

const proj = (id: string, name: string, o: Partial<BoardProject> = {}): BoardProject => ({
  id,
  name,
  myTurn: 0,
  folded: false,
  doing: null,
  summary: "가짜 요약",
  notes: null,
  asideRunning: 0,
  sessions: [],
  ...o,
});

function view(o: Partial<TodayView> & { candidates?: number } = {}): TodayView {
  const { candidates = 0, ...rest } = o;
  return {
    now: "2026-12-08T01:00:00.000Z",
    date: "2026-12-08",
    weekday: 2,
    strip: morning(),
    ladder: {
      levels: [
        { level: "year", label: "올해", period: { start: "2026-01-01", end: "2026-12-31" }, count: 1, reached: 0, goals: [{ id: "y1", text: "책 24권", progress: "20/24", done: false }] },
        { level: "month", label: "이번 달", period: { start: "2026-12-01", end: "2026-12-31" }, count: 0, reached: 0, goals: [] },
        { level: "week", label: "이번 주", period: { start: "2026-12-07", end: "2026-12-13" }, count: 2, reached: 1, goals: [{ id: "w1", text: "운동 4번", progress: "1/4", done: false }, { id: "w2", text: "글 2편", progress: "2/2", done: true }] },
      ],
      todos: [{ id: 7, title: "보고서 쓰기", overdue: false, dueDate: "2026-12-08", dueTime: null, goalId: null, projectId: "p-quiet", projectName: "조용한일" }],
      candidates,
    },
    board: {
      projects: [
        // 일부러 내 차례 프로젝트를 뒤에 — 화면은 맨 위로 올려야 한다
        proj("p-quiet", "조용한일", { folded: true }),
        proj("p-notes", "회의많은일", { notes: { count: 2, live: false, pending: 1 } }),
        proj("p-mine", "가짜앱", {
          myTurn: 1,
          sessions: [
            { host: "mbp", sessionId: "s-work", name: "시험 돌리기", state: "working", myTurn: false },
            { host: "mbp", sessionId: "s-mine", name: "화면 고치기", state: "needs_attention", myTurn: true },
          ],
        }),
      ],
      others: { aside: { total: 1, running: 1, failed: 0, latest: "가짜 조사" }, approvals: { count: 1, latest: "가짜 카드" } },
    },
    events: [
      { title: "팀 회의", start: "2026-12-08T01:00:00.000Z", end: "2026-12-08T02:00:00.000Z", allDay: false, now: true, ended: false },
      { title: "가족 생일", start: "2026-12-08", end: "2026-12-09", allDay: true, now: true, ended: false },
    ],
    g2: null,
    errors: {},
    ...rest,
  };
}

const html = (v: TodayView, open: Set<string> = new Set(), act: TodayActions = noop) => renderToStaticMarkup(<TodayBody view={v} open={open} act={act} />);
const at = (s: string, needle: string) => {
  const i = s.indexOf(needle);
  expect(i, needle).toBeGreaterThanOrEqual(0);
  return i;
};
/** data-part 블록 하나의 그린 글 */
const part = (s: string, name: string) => {
  const from = at(s, `data-part="${name}"`);
  const next = TODAY_PARTS.map((p) => s.indexOf(`data-part="${p}"`, from + 1)).filter((i) => i > from);
  return s.slice(from, next.length ? Math.min(...next) : undefined);
};

describe("오늘 화면 차례", () => {
  it("위에서부터 띠 → 사다리 → 보고판 → 일정", () => {
    const s = html(view());
    const idx = TODAY_PARTS.map((p) => at(s, `data-part="${p}"`));
    expect(TODAY_PARTS).toEqual(["strip", "ladder", "board", "events"]);
    expect([...idx].sort((a, b) => a - b)).toEqual(idx);
  });

  it("기록 캘린더 일정은 「기록」 표시(기록 캘린더 링크), Google 을 못 읽었으면 까닭 한 줄도(G1-2)", () => {
    const s = part(
      html(
        view({
          events: [{ title: "가짜 치과", source: "record", recordId: 3, start: "2026-12-08T15:00:00+09:00", end: null, allDay: false, now: false, ended: false }],
          errors: { events: "Google 연결 없음" },
        }),
      ),
      "events",
    );
    expect(s).toContain("가짜 치과");
    expect(s).toContain('data-source="record"');
    expect(s).toContain('href="#/records/calendar"');
    expect(s).toContain("Google 연결 없음");
    expect(part(html(view()), "events")).not.toContain("today-event__src");
  });

  it("칸이 비어도(실패) 자리는 같은 차례로 남고 까닭이 보인다", () => {
    const s = html(view({ strip: null, board: null, events: null, errors: { strip: "브리핑 연결 없음", board: "보고판 응답이 늦습니다", events: "Google 연결 없음" } }));
    const idx = TODAY_PARTS.map((p) => at(s, `data-part="${p}"`));
    expect([...idx].sort((a, b) => a - b)).toEqual(idx);
    expect(s).toContain("Google 연결 없음");
    expect(s).toContain("보고판 응답이 늦습니다");
  });
});

describe("사다리", () => {
  it("연·월·주는 각 한 줄(목표 수·닿은 수)이고 처음엔 접혀 있다", () => {
    const s = part(html(view()), "ladder");
    expect(s.match(/data-level="/g)).toHaveLength(3);
    expect(s.match(/class="today-line today-ladder__row"/g)).toHaveLength(3);
    expect(at(s, 'data-level="year"')).toBeLessThan(at(s, 'data-level="month"'));
    expect(at(s, 'data-level="month"')).toBeLessThan(at(s, 'data-level="week"'));
    expect(s).toContain("목표 2, 1 닿음");
    expect(s).toContain("목표 없음");
    expect(s).not.toContain("운동 4번");
    expect(s).toContain('aria-expanded="false"');
  });

  it("한 줄을 누르면 그 층이 펼쳐진다(토글 단추 → 펼침 열쇠)", () => {
    const toggled: string[] = [];
    const act = { ...noop, toggle: (k: string) => void toggled.push(k) };
    // 단추 일: 줄의 data-toggle 열쇠로 toggle
    expect(part(html(view()), "ladder")).toContain(`data-toggle="${levelKey("week")}"`);
    act.toggle(levelKey("week"));
    expect(toggled).toEqual(["level:week"]);
    const open = toggleOpen(new Set(), levelKey("week"));
    const s = part(html(view(), open), "ladder");
    expect(s).toContain("운동 4번");
    expect(s).toContain("1/4");
    expect(s).not.toContain("책 24권"); // 연은 그대로 접힘
    expect(toggleOpen(open, levelKey("week")).has(levelKey("week"))).toBe(false);
  });

  it("오늘 할 일은 펼친 목록이고 프로젝트 이름이 작게 붙는다", () => {
    const s = part(html(view()), "ladder");
    expect(s).toMatch(/보고서 쓰기<\/span><small class="today-small today-todo__proj">조용한일<\/small>/);
  });

  it("후보가 0 이면 후보 줄이 없고, 2 면 「후보 2」 줄이 오늘 할 일 바로 아래", () => {
    expect(part(html(view({ candidates: 0 })), "ladder")).not.toContain('data-block="candidates"');
    const s = part(html(view({ candidates: 2 })), "ladder");
    expect(s).toContain("후보 2");
    // 오늘 할 일 목록이 끝난 바로 뒤
    expect(s).toMatch(/<\/ul><button type="button" class="today-line today-cand" data-block="candidates"[^>]*><span>후보 2<\/span>/);
    expect(at(s, "보고서 쓰기")).toBeLessThan(at(s, "후보 2"));
  });
});

describe("보고판", () => {
  it("내 차례 프로젝트가 맨 위이고 그 세션 줄(내 차례 먼저)에 「내 차례」, 누르면 #/workshop/session/:호스트/:세션", () => {
    const s = part(html(view()), "board");
    const first = s.indexOf("data-project=");
    expect(s.slice(first, first + 30)).toContain('data-project="p-mine"');
    expect(at(s, 'data-session="s-mine"')).toBeLessThan(at(s, 'data-session="s-work"'));
    expect(s).toMatch(/href="#\/workshop\/session\/mbp\/s-mine" data-session="s-mine"><span class="today-sess__name">화면 고치기<\/span><b class="today-turn">내 차례<\/b>/);
    const r = parseHash("#/workshop/session/mbp/s-mine").route;
    expect(r).toEqual(expect.objectContaining({ view: "session", host: "mbp", sessionId: "s-mine" }));
  });

  it("프로젝트에 회의록이 있으면 그 프로젝트 줄에 회의록이 보인다", () => {
    const s = part(html(view()), "board");
    const from = at(s, 'data-project="p-notes"');
    const row = s.slice(from, s.indexOf("</li>", from));
    expect(row).toContain("회의록 2");
    expect(part(html(view()), "board").slice(at(s, 'data-project="p-mine"'), at(s, 'data-project="p-notes"'))).not.toContain("회의록");
  });

  it("24시간 조용한 프로젝트는 접힌 한 줄(세션·요약 없음), 누르면 펼침", () => {
    const quiet = proj("p-q", "조용한일", { folded: true, sessions: [{ host: "mbp", sessionId: "s-q", name: "옛 세션", state: "done", myTurn: false }] });
    const v = view({ board: { projects: [quiet], others: null } });
    const folded = part(html(v), "board");
    expect(folded).toContain("today-proj--folded");
    expect(folded).not.toContain("옛 세션");
    expect(folded).toContain(`data-toggle="${projectKey("p-q")}"`);
    expect(part(html(v, new Set([projectKey("p-q")])), "board")).toContain("옛 세션");
  });

  it("세션 안 묶인 맡긴 일·확인 카드는 「그 밖」 한 줄, 없으면 줄도 없다", () => {
    const s = part(html(view()), "board");
    expect(s).toMatch(/data-block="others"><span class="today-proj__name">그 밖<\/span><small class="today-small">맡긴 일 1, 하는 중 1, 확인 카드 1<\/small>/);
    expect(s.match(/data-block="others"/g)).toHaveLength(1);
    expect(part(html(view({ board: { projects: [], others: null } })), "board")).not.toContain("그 밖");
  });
});

describe("띠", () => {
  it("바꾸기 단추(F2-5): 아침 띠엔 「저녁 정리 미리 보기」, 미리 본 저녁 띠엔 「아침 브리핑」", () => {
    const m = part(html(view({ strip: morning() })), "strip");
    expect(m).toContain('data-strip-swap="evening"');
    expect(m).toContain("저녁 정리 미리 보기");
    const p = part(html(view({ strip: { ...evening(), final: false } })), "strip");
    expect(p).toContain('data-strip-swap="morning"');
    expect(p).toContain("아침 브리핑");
    expect(p).toMatch(/<h2 class="today-strip__head">저녁 정리<\/h2>/);
    expect(p).not.toContain("data-suggest");
  });

  it("바꾸기 단추를 누르면(F2-5): 보이는 종류의 반대로, 그것이 저절로 고른 띠면 null(고른 것 지움)", () => {
    // 시각 전 아침(저절로) → 저녁 미리 보기
    expect(stripSwapTarget({ kind: "morning", auto: "morning" })).toBe("evening");
    // 시각 전 미리 본 저녁 → 되돌리기(null — 「morning」을 남기면 21:30 을 넘겨도 저녁으로 안 바뀐다)
    expect(stripSwapTarget({ kind: "evening", auto: "morning" })).toBeNull();
    // 시각 뒤 저녁(저절로) → 아침 다시 보기
    expect(stripSwapTarget({ kind: "evening", auto: "evening" })).toBe("morning");
    // 시각 뒤 다시 본 아침 → 되돌리기
    expect(stripSwapTarget({ kind: "morning", auto: "evening" })).toBeNull();
  });

  it("바꾸기 뒤 받기(F2-5): swap 이 고른 띠를 api.today 에 넘기고, 되돌리면 인자 없이(저절로)", async () => {
    const today = vi.fn(async (_k?: string) => view());
    const seen: TodayView[] = [];
    const l = todayLoader({ today: today as never }, { seq: { current: 0 }, onView: (v) => seen.push(v), onError: () => {} });
    l.reload();
    const pre = { ...evening(), auto: "morning" as const };
    l.swap(stripSwapTarget(morning()));
    l.reload(); // 주기 받기도 고른 띠를 따른다
    l.swap(stripSwapTarget(pre));
    l.reload();
    l.swap(stripSwapTarget({ ...evening(), auto: "evening" }));
    expect(today.mock.calls.map((c) => c[0])).toEqual([undefined, "evening", "evening", undefined, undefined, "morning"]);
    await new Promise((r) => setTimeout(r, 0));
    expect(seen).toHaveLength(1); // 늦게 온 옛 응답은 버림(마지막 것만)
  });

  it("띠 머리에 개수가 없다(아침·저녁)", () => {
    for (const st of [morning(), evening()]) {
      const s = part(html(view({ strip: st })), "strip");
      const head = s.match(/<h2 class="today-strip__head">([^<]*)<\/h2>/)![1]!;
      expect(head).toBe(st.title);
      expect(head).not.toMatch(/\d/);
    }
  });

  it("아침 띠에 제안 단추가 1~3개, 「## 제안」 글은 단추로만", () => {
    for (const n of [1, 2, 3]) expect(part(html(view({ strip: morning(n) })), "strip").match(/data-suggest="/g)).toHaveLength(n);
    // core 가 3개를 넘겨도 3개까지
    const four = morning(3);
    four.suggestions.push({ key: "s0000aaa4", title: "넷째", goalId: null, todoId: null });
    expect(part(html(view({ strip: four })), "strip").match(/data-suggest="/g)).toHaveLength(3);
    expect(part(html(view()), "strip")).not.toContain("## 제안");
  });

  it("제안 단추를 누르면 할 일 만들기 API(브리핑 제안 accept → todos)를 부르고, 누른 것은 표시가 바뀐다", async () => {
    const calls: { url: string; method: string }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        calls.push({ url, method: init?.method ?? "GET" });
        return new Response(
          JSON.stringify({ briefing: { suggestions: morning().suggestions.map((x, i) => (i === 0 ? { ...x, todoId: 31 } : x)) }, todo: { id: 31, title: "점심 전 달리기" }, created: true }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }),
    );
    let v = view();
    let reloaded = 0;
    const act = todayActions(todayApi, { patch: (f) => void (v = f(v)), reload: () => void reloaded++, toggle: () => {}, onError: (e) => { throw e; } });
    await act.accept(5, "s0000aaa1");
    expect(calls).toEqual([{ url: "/api/briefings/5/suggestions/s0000aaa1/accept", method: "POST" }]);
    expect(v.strip!.suggestions[0]!.todoId).toBe(31);
    expect(reloaded).toBe(1);
    expect(part(html(v), "strip")).toMatch(/disabled=""[^>]*data-suggest="s0000aaa1"|data-suggest="s0000aaa1"[^>]*disabled=""/);
  });

  it("저녁 띠: 닿은/안 닿은 두 묶음, 남은 후보 「모두 넣기」·「모두 버리기」, 기록 빈 곳 줄은 #/records/<앱>", () => {
    const s = part(html(view({ strip: evening() })), "strip");
    expect(at(s, 'data-group="reached"')).toBeLessThan(at(s, 'data-group="not-reached"'));
    expect(s.slice(at(s, 'data-group="reached"'), at(s, 'data-group="not-reached"'))).toContain("달리기 30분");
    expect(s.slice(at(s, 'data-group="not-reached"'))).toContain("장보기");
    expect(s).toContain("모두 넣기");
    expect(s).toContain("모두 버리기");
    expect(s).toMatch(/href="#\/records\/diary" data-gap="diary"/);
    expect(parseHash("#/records/diary").route).toEqual(expect.objectContaining({ view: "tab", tab: "records", path: ["diary"] }));
    expect(s).not.toContain("data-review=");
  });

  it("남은 후보가 띠에 실린 것보다 많으면 「외 N개」를 보인다(일괄은 보인 것만)", () => {
    const base = evening();
    expect(part(html(view({ strip: base })), "strip")).not.toContain("data-more=");
    const many = part(html(view({ strip: { ...base, candidates: { count: 25, items: base.candidates.items } } })), "strip");
    expect(many).toContain(`data-more="${25 - base.candidates.items.length}"`);
    expect(many).toContain(`외 ${25 - base.candidates.items.length}개`);
  });

  it("「모두 넣기」·「모두 버리기」는 후보 일괄 API 를 부르고 띠·사다리 후보 수를 바로 고친다", async () => {
    const bodies: unknown[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        expect(url).toBe("/api/candidates/bulk");
        expect(init?.method).toBe("POST");
        const b = JSON.parse(String(init?.body)) as { ids: number[]; action: string };
        bodies.push(b);
        return new Response(JSON.stringify({ results: b.ids.map((id) => ({ id, ok: true })), pending: 0 }), { status: 200, headers: { "content-type": "application/json" } });
      }),
    );
    for (const action of ["accept", "drop"] as const) {
      let v = view({ strip: evening(), candidates: 2 });
      const act = todayActions(todayApi, { patch: (f) => void (v = f(v)), reload: () => {}, toggle: () => {}, onError: (e) => { throw e; } });
      await act.bulk([11, 12], action);
      expect(v.strip!.candidates).toEqual({ count: 0, items: [] });
      expect(v.ladder!.candidates).toBe(0);
    }
    expect(bodies).toEqual([
      { ids: [11, 12], action: "accept" },
      { ids: [11, 12], action: "drop" },
    ]);
    // 실패한 후보는 띠에 남는다
    expect(withoutCandidates(view({ strip: evening() }), [11], 1).strip!.candidates).toEqual({ count: 1, items: [{ id: 12, kind: "todo", text: "가짜 후보 둘" }] });
  });

  it("일요일 저녁 띠의 「돌아보기」가 #/plan 돌아보기(#/plan/review/week/<주 시작일>)를 연다, 말일이면 달도", () => {
    const sun = part(html(view({ weekday: 0, strip: evening({ week: true, month: false }) })), "strip");
    expect(sun).toMatch(/href="#\/plan\/review\/week\/2026-12-07" data-review="week"><span>돌아보기<\/span>/);
    expect(parseHash("#/plan/review/week/2026-12-07").route).toEqual(expect.objectContaining({ view: "tab", tab: "plan", path: ["review", "week", "2026-12-07"] }));
    const both = part(html(view({ strip: evening({ week: true, month: true }) })), "strip");
    expect(both).toContain('href="#/plan/review/month/2026-12-01"');
    // 사다리를 못 읽었으면 지금 기간(시작일 없이)
    expect(part(html(view({ ladder: null, strip: evening({ week: true, month: false }) })), "strip")).toContain('href="#/plan/review/week"');
  });
});

describe("받아 둔 값 먼저", () => {
  it("탭을 다시 열면 지난번 받은 한 장을 먼저 그린다(받기 전에도)", () => {
    const api = { ...todayApi, today: () => new Promise<TodayView>(() => {}) };
    expect(renderToStaticMarkup(<TodayScreen api={api} />)).toContain("불러오는 중");
    rememberToday(view());
    const s = renderToStaticMarkup(<TodayScreen api={api} />);
    expect(s).toContain('data-part="board"');
    expect(s).toContain("가짜앱");
  });
});

describe("열린 오늘 화면이 core 변경 이벤트에 다시 읽기(G3-2)", () => {
  const settle = () => new Promise((r) => setTimeout(r, 0));
  const fakeTodo = (id: number, title: string): Todo => ({
    id,
    title,
    notes: "",
    dueDate: null,
    dueTime: null,
    remindAt: null,
    repeat: null,
    repeatText: null,
    repeatFrom: null,
    goalId: null,
    projectId: null,
    projectName: null,
    status: "done",
    doneAt: "2026-12-08T01:00:00.000Z",
    source: "manual",
    sourceRef: null,
    sort: 0,
    createdAt: "2026-12-08T00:00:00.000Z",
    updatedAt: "2026-12-08T01:00:00.000Z",
    overdue: false,
  });

  /** 화면 상태를 들고 todayLoader·todoActions·todayLive 를 붙이는 작은 틀(React 없이) */
  function screen(o: { open?: string[] } = {}) {
    const server = { todos: [...view().ladder!.todos] };
    const api = { today: vi.fn(async () => view({ ladder: { ...view().ladder!, todos: [...server.todos] } })) };
    const todos = {
      create: vi.fn(),
      get: vi.fn(),
      update: vi.fn(),
      done: vi.fn(),
      reopen: vi.fn(),
      link: vi.fn(),
      suggest: vi.fn(),
      options: vi.fn(),
      finished: vi.fn(async () => ({ todos: [fakeTodo(3, "가짜 끝낸 일")] })),
      open: vi.fn(async () => ({ todos: [{ ...fakeTodo(4, "가짜 앞날 일"), status: "open" as const, dueDate: "2026-12-10" }, fakeTodo(5, "가짜 날짜 없음")].map((x) => (x.id === 5 ? { ...x, status: "open" as const } : x)) })),
    };
    const cands = { pending: vi.fn(async () => ({ candidates: [], pending: 0 })), accept: vi.fn(), drop: vi.fn() };
    const st = { view: view(), pane: emptyPane() as TodoPane, open: new Set(o.open ?? []) };
    const seq = { current: 0 };
    const loader = todayLoader(api, { seq, onView: (v) => void (st.view = v), onError: (e) => { throw e; } });
    const tact = todoActions(todos, cands, { view: (f) => void (st.view = f(st.view)), pane: (f) => void (st.pane = f(st.pane)), reload: loader.reload, onError: (e) => { throw e; }, date: () => "2026-12-08" });
    const target = new EventTarget();
    const vis = new EventTarget();
    let visible = true;
    const t = manualTimers();
    const live = todayLive({ reload: loader.reload, tact, open: () => st.open, pane: () => st.pane, target, visibility: { target: vis, visible: () => visible }, setTimer: t.setTimer, clearTimer: t.clearTimer });
    const send = (type: DataEvent["type"], data: Record<string, unknown> = {}) => relayData({ type, data }, target);
    const setVisible = (v: boolean) => {
      visible = v;
      vis.dispatchEvent(new Event("visibilitychange"));
    };
    return { server, api, todos, cands, st, t, live, send, setVisible };
  }

  it("todos.changed 를 받으면 /api/today 를 다시 부르고 밖에서 만든 할 일(「우유 사기」)이 그려진다", async () => {
    const s = screen();
    expect(html(s.st.view)).not.toContain("우유 사기");
    s.server.todos.push({ id: 8, title: "우유 사기", overdue: false, dueDate: "2026-12-08", dueTime: null, goalId: null, projectId: null, projectName: null });
    s.send("todos.changed", { id: 8, op: "created" });
    expect(s.api.today).not.toHaveBeenCalled();
    s.t.flush();
    await settle();
    expect(s.api.today).toHaveBeenCalledTimes(1);
    expect(part(html(s.st.view), "ladder")).toContain("우유 사기");
  });

  it("「오토야」 명령 하나가 낸 이벤트 여럿(todos.changed·command.run·candidates.changed)은 묶여 한 번, 지난 할 일·후보함이 펼쳐 있으면 그것도", async () => {
    const s = screen({ open: [CAND_KEY, DONE_KEY, UPCOMING_KEY] });
    s.send("todos.changed");
    s.send("command.run", { status: "done" });
    s.send("candidates.changed");
    s.send("plan.changed");
    s.send("records.changed", { app: "ledger" });
    s.send("records.line", {}); // 오늘 탭은 records.changed 로 충분 — 받지 않음
    s.t.flush();
    await settle();
    expect(s.api.today).toHaveBeenCalledTimes(1);
    expect(s.todos.finished).toHaveBeenCalledTimes(1);
    expect(s.todos.open).toHaveBeenCalledTimes(1);
    expect(s.st.pane.upcoming?.map((x) => x.title)).toEqual(["가짜 앞날 일"]);
    expect(s.cands.pending).toHaveBeenCalledTimes(1);
    expect(s.st.pane.done?.map((x) => x.title)).toEqual(["가짜 끝낸 일"]);
  });

  it("접혀 있으면 지난 할 일·후보함은 부르지 않는다", async () => {
    const s = screen();
    s.send("todos.changed");
    s.t.flush();
    await settle();
    expect(s.todos.finished).not.toHaveBeenCalled();
    expect(s.todos.open).not.toHaveBeenCalled();
    expect(s.cands.pending).not.toHaveBeenCalled();
  });

  it("누르는 중(넣기·체크)이면 끝난 뒤로 미루고, 열린 편집 시트는 그대로", async () => {
    const s = screen();
    const editing = { todo: fakeTodo(7, "보고서 쓰기"), options: null, suggest: [] };
    s.st.pane = { ...s.st.pane, busy: 7, editing };
    s.send("todos.changed");
    s.t.flush();
    await settle();
    expect(s.api.today).not.toHaveBeenCalled();
    s.st.pane = { ...s.st.pane, busy: null };
    s.t.flush();
    await settle();
    expect(s.api.today).toHaveBeenCalledTimes(1);
    expect(s.st.pane.editing).toBe(editing);
  });

  it("숨겨졌다 돌아오면 한 번 다시 읽고, 닫으면(stop) 더 받지 않는다", async () => {
    const s = screen();
    s.setVisible(false);
    s.setVisible(true);
    s.t.flush();
    await settle();
    expect(s.api.today).toHaveBeenCalledTimes(1);
    s.live.stop();
    s.send("todos.changed");
    expect(s.t.pending()).toBe(0);
  });
});
