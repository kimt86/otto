// 계획 손질 — 처음부터 다시 · 지난 계획(O-41) 받아들임.
// 손질 줄은 지면 맨 아래 조용한 낱말(단추 아님), 확인은 지면 안 시트(브라우저 confirm 없음): 비우는 것 셈 · 보관 이름 · 건드리지 않는 것 · 「처음부터 다시」(인주) · 「그만두기」.
// 비우면 영수증 「되돌리기」, 지난 계획 줄마다 「되살리기」 — 지금 계획이 있으면 그 줄에서 한 번 더 묻고 바꾼다(replace).
// DOM 이 없는 시험 환경이라 그리기는 renderToStaticMarkup, 단추 일은 upkeepActions 로 본다. 자료는 모두 가짜.
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { ConflictError } from "../api.ts";
import type { PlanApi, PlanArchive, PlanOverview, ResetCounts, ResetPreview } from "./plan-api.ts";
import { emptyAdd, emptyUi, loadPlan, PlanBody, type PlanActions } from "./plan-view.tsx";
import { archiveMeta, clip, emptyUpkeep, PlanUpkeep, resetLines, ResetSheetBody, upkeepActions, type UpkeepState } from "./reset-view.tsx";

const COUNTS: ResetCounts = { year: 3, month: 1, week: 2, direction: true, areas: 4, interviews: 1, todos: 2, tags: 1 };
const ZERO: ResetCounts = { year: 0, month: 0, week: 0, direction: false, areas: 0, interviews: 0, todos: 0, tags: 0 };
const P = { week: { start: "2026-12-07", end: "2026-12-13" }, month: { start: "2026-12-01", end: "2026-12-31" }, year: { start: "2026-01-01", end: "2026-12-31" } };

function overview(goals: number): PlanOverview {
  const g = (i: number) => ({
    id: `g${i}`,
    level: "week" as const,
    periodStart: P.week.start,
    periodEnd: P.week.end,
    text: `가짜 목표 ${i}`,
    parentId: null,
    measure: { source: "check" as const },
    explain: "완료 체크",
    status: "active" as const,
    doneAt: null,
    sort: i,
    createdAt: "x",
    updatedAt: "x",
    progress: { kind: "check" as const, done: false },
    source: null,
    fromId: null,
  });
  const lv = (l: "week" | "month" | "year", gs: ReturnType<typeof g>[]) => ({ level: l, period: P[l], goals: gs, cap: 5, count: gs.length, overCap: false });
  return { date: "2026-12-11", levels: { week: lv("week", Array.from({ length: goals }, (_, i) => g(i))), month: lv("month", []), year: lv("year", []) }, upcoming: {}, life: { direction: "", areas: [], updatedAt: null } };
}

/** 가짜 core: 지금 계획(목표 수) + 지난 계획 목록. 지금 계획이 있는데 replace 가 아니면 409 */
function fakeCore(live: number, archived: PlanArchive[] = []) {
  const s = { live, archives: [...archived], n: 0 };
  const reset = vi.fn(async (): Promise<{ archive: PlanArchive }> => {
      const a: PlanArchive = { id: `a${++s.n}`, at: "2026-12-11T08:00:00.000Z", day: "2026-12-11", label: "12월 11일까지의 계획", counts: { ...COUNTS, week: s.live }, lines: ["가짜 방향"] };
      s.archives.unshift(a);
      s.live = 0;
      return { archive: a };
  });
  const api = {
    resetPreview: vi.fn(async (): Promise<ResetPreview> => ({ counts: s.live ? { ...COUNTS, week: s.live } : ZERO, empty: !s.live, label: "12월 11일까지의 계획" })),
    reset,
    archives: vi.fn(async () => ({ archives: [...s.archives] })),
    restore: vi.fn(async (id: string, replace = false): Promise<{ restored: PlanArchive; replaced: string | null }> => {
      const a = s.archives.find((x) => x.id === id);
      if (!a) throw new Error("없음");
      if (s.live && !replace) throw new ConflictError("지금 계획이 있어요", null);
      let replaced: string | null = null;
      if (s.live) replaced = (await reset()).archive.id;
      s.archives = s.archives.filter((x) => x.id !== id);
      s.live = a.counts.week;
      return { restored: a, replaced };
    }),
  } satisfies Pick<PlanApi, "resetPreview" | "reset" | "archives" | "restore">;
  return { api, s };
}

function harness(f: ReturnType<typeof fakeCore>) {
  const st = { up: emptyUpkeep() as UpkeepState, reloads: 0 };
  const errors: unknown[] = [];
  const act = upkeepActions(f.api, {
    get: () => st.up,
    set: (u) => (st.up = u),
    planEmpty: () => f.s.live === 0,
    reload: () => {
      st.reloads += 1;
    },
    onError: (e) => errors.push(e),
  });
  return { st, act, errors };
}

const noop = new Proxy({}, { get: () => () => {} }) as PlanActions;
const body = (ov: PlanOverview, up: UpkeepState, act: ReturnType<typeof upkeepActions>) =>
  renderToStaticMarkup(<PlanBody view={ov} add={emptyAdd()} board={null} act={noop} ui={emptyUi()} upkeep={up} up={act} />);

describe("계획 손질 — 입구", () => {
  it("계획이 있으면 지면 맨 아래 「계획 손질」 낱말 줄(단추 아님): 지난 계획 · 계획 처음부터 다시", () => {
    const h = harness(fakeCore(2));
    const html = body(overview(2), h.st.up, h.act);
    expect(html).toContain('data-upkeep="true"');
    expect(html).toContain("계획 손질");
    expect(html).toContain("계획 처음부터 다시");
    expect(html).toContain("지난 계획");
    // 주 단추는 늘지 않는다(손질은 낱말 링크)
    expect(html.match(/class="d-button/g)).toBeNull();
    // 맨 아래: 층들 뒤
    expect(html.indexOf("data-upkeep")).toBeGreaterThan(html.indexOf('data-layer="week"'));
  });

  it("빈 계획: 보관한 것이 없으면 손질 줄도 없고, 있으면 「지난 계획」 낱말만", () => {
    const h = harness(fakeCore(0));
    expect(body(overview(0), h.st.up, h.act)).not.toContain("data-upkeep");
    const withArchive = { ...h.st.up, archives: [{ id: "a1", at: "x", day: "2026-12-11", label: "12월 11일까지의 계획", counts: COUNTS, lines: [] }] };
    const html = body(overview(0), withArchive, h.act);
    expect(html).toContain("어디로 가고 싶으세요?");
    expect(html).toContain("지난 계획");
    expect(html).not.toContain("계획 처음부터 다시");
  });

  it("목표·인생 층은 비었어도 core 셈에 마치지 않은 인터뷰가 있으면: 주 단추는 「인터뷰 이어서 하기」, 빈 상태 아래 손질 줄에 「계획 처음부터 다시」(O-42)", () => {
    const h = harness(fakeCore(0));
    const up: UpkeepState = { ...h.st.up, archives: [], current: { counts: { ...ZERO, interviews: 1 }, empty: false, label: "12월 11일까지의 계획" } };
    const html = body(overview(0), up, h.act);
    expect(html).toContain("어디로 가고 싶으세요?");
    expect(html).toContain("인터뷰 이어서 하기");
    expect(html).not.toContain("OTTO 와 인터뷰로 세우기");
    expect(html).toContain("계획 처음부터 다시");
    // 손질 줄은 빈 상태 바로 아래
    expect(html.indexOf("data-upkeep")).toBeGreaterThan(html.indexOf("data-empty"));
    // 셈이 비었다고 하면(보관할 것 없음) 처음부터 다시는 없다
    const none = body(overview(0), { ...up, current: { counts: ZERO, empty: true, label: "x" } }, h.act);
    expect(none).toContain("OTTO 와 인터뷰로 세우기");
    expect(none).not.toContain("data-upkeep");
  });

  it("목표는 없고 인생 층만 있으면(운영과 같은 꼴): 층들 위에 「아직 목표가 없어요」 + 인터뷰 단추, 그 바로 아래 계획 손질 줄 — 맨 아래에 또 두지 않는다(O-42)", () => {
    const h = harness(fakeCore(0));
    const ov = overview(0);
    ov.life = { direction: "가짜 방향", areas: [{ id: 1, name: "몸", vision: "가짜", sort: 0 }], updatedAt: "x" };
    const up: UpkeepState = { ...h.st.up, archives: [], current: { counts: { ...ZERO, direction: true, areas: 1, interviews: 1 }, empty: false, label: "12월 11일까지의 계획" } };
    const html = body(ov, up, h.act);
    expect(html).not.toContain("어디로 가고 싶으세요?");
    expect(html).toContain("아직 목표가 없어요.");
    expect(html).toContain("인터뷰 이어서 하기");
    expect(html).toContain("계획 처음부터 다시");
    expect(html.match(/data-upkeep/g)).toHaveLength(1);
    expect(html.indexOf("data-upkeep")).toBeLessThan(html.indexOf('data-layer="week"'));
    expect(html.indexOf('data-empty="goals"')).toBeLessThan(html.indexOf("data-upkeep"));
  });
});

describe("계획 손질 — 확인 시트", () => {
  it("셈 줄: 0 인 줄은 빼고, 할 일은 묶음만 풀린다고 말한다", () => {
    expect(resetLines(COUNTS)).toEqual([
      "올해 목표 3개 · 이번 달 목표 1개 · 이번 주 목표 2개와 세는 법·장애물",
      "인생 방향 · 영역 4개",
      "마치지 않은 인터뷰 1개",
      "목표에 묶인 할 일 2개는 묶음만 풀려요",
      "프로젝트에 붙인 목표 표시 1개가 빠져요",
    ]);
    expect(resetLines({ ...ZERO, week: 1 })).toEqual(["이번 주 목표 1개와 세는 법·장애물"]);
    expect(archiveMeta(COUNTS)).toBe("올해 목표 3 · 이번 달 1 · 이번 주 2 · 영역 4");
  });

  it("시트 몸: 보관 이름 · 되살릴 수 있음 · 건드리지 않는 것 · 「처음부터 다시」(인주) · 「그만두기」", () => {
    const h = harness(fakeCore(2));
    const html = renderToStaticMarkup(<ResetSheetBody preview={{ counts: COUNTS, empty: false, label: "12월 11일까지의 계획" }} busy={false} act={h.act} />);
    expect(html).toContain("「12월 11일까지의 계획」으로 보관돼요");
    expect(html).toContain("지난 계획에서 언제든 되살릴 수 있어요");
    expect(html).toContain("기록·매일 질문 답·일기·할 일은 그대로예요");
    expect(html).toMatch(/d-word--seal"><span class="d-word__text">처음부터 다시</);
    expect(html).toContain("그만두기");
    expect(renderToStaticMarkup(<ResetSheetBody preview={null} busy={false} act={h.act} />)).toContain("세는 중");
  });

  it("열기 → 셈을 받고, 그만두기는 아무것도 안 지우고, 처음부터 다시는 보관 → 비움 → 영수증", async () => {
    const f = fakeCore(2);
    const h = harness(f);
    await h.act.openReset();
    expect(h.st.up).toMatchObject({ sheet: true, preview: { empty: false, counts: { week: 2 } } });
    h.act.closeReset();
    expect(h.st.up.sheet).toBe(false);
    expect(f.api.reset).not.toHaveBeenCalled();

    await h.act.openReset();
    await h.act.reset();
    expect(f.api.reset).toHaveBeenCalledTimes(1);
    expect(f.s.live).toBe(0);
    expect(h.st.up).toMatchObject({ sheet: false, busy: false, receipt: { id: "a1", label: "12월 11일까지의 계획" } });
    expect(h.st.reloads).toBe(1);
    // 영수증 되돌리기 = 되살리기
    await h.act.undo();
    expect(f.api.restore).toHaveBeenCalledWith("a1", false);
    expect(f.s.live).toBe(2);
    expect(h.st.up.receipt).toBeNull();
    expect(h.errors).toEqual([]);
  });
});

describe("계획 손질 — 지난 계획", () => {
  const A: PlanArchive = { id: "old", at: "2026-11-30T00:00:00.000Z", day: "2026-11-30", label: "11월 30일까지의 계획", counts: { ...COUNTS, week: 4 }, lines: ["가짜 방향 한 줄"] };

  it("목록 펼치기 → 줄마다 「되살리기」, 빈 계획이면 바로 되살린다", async () => {
    const f = fakeCore(0, [A]);
    const h = harness(f);
    await h.act.toggleArchives();
    expect(h.st.up.open).toBe(true);
    const html = renderToStaticMarkup(<PlanUpkeep s={h.st.up} act={h.act} empty />);
    expect(html).toContain("11월 30일까지의 계획");
    expect(html).toContain("올해 목표 3 · 이번 달 1 · 이번 주 4 · 영역 4");
    expect(html).toContain("가짜 방향 한 줄");
    expect(clip("몸과 마음이 가벼운 사람으로 오래 일한다. 만드는 일로 하루를 채우고", 24)).toBe("몸과 마음이 가벼운 사람으로 오래 일한다.");
    expect(clip("아주 긴 문장이라서 스물두 자를 넘기면 말줄임표가 붙는다", 10)).toBe("아주 긴 문장이라…");
    expect(html).toContain('aria-label="11월 30일까지의 계획 되살리기"');
    await h.act.restore("old");
    expect(f.api.restore).toHaveBeenCalledWith("old", false);
    expect(f.s.live).toBe(4);
    expect(h.st.up).toMatchObject({ open: false, sure: null });
  });

  it("지금 계획이 있으면 그 줄에서 한 번 더 묻고(지금 것도 보관), 「바꾸기」에 replace — 「그만두기」는 그대로", async () => {
    const f = fakeCore(2, [A]);
    const h = harness(f);
    await h.act.toggleArchives();
    await h.act.restore("old");
    expect(f.api.restore).not.toHaveBeenCalled();
    expect(h.st.up.sure).toBe("old");
    const html = renderToStaticMarkup(<PlanUpkeep s={h.st.up} act={h.act} empty={false} />);
    expect(html).toContain("지금 계획은 지난 계획으로 보관되고 이것으로 바뀌어요.");
    expect(html).toMatch(/d-word--seal"><span class="d-word__text">바꾸기</);
    h.act.cancelRestore();
    expect(h.st.up.sure).toBeNull();
    await h.act.restore("old");
    await h.act.restore("old");
    expect(f.api.restore).toHaveBeenCalledWith("old", true);
    expect(f.s.live).toBe(4);
    expect(f.s.archives.map((a) => a.id)).toEqual(["a1"]);
  });

  it("화면이 모르는 지금 계획(마치지 않은 인터뷰) 때문에 core 가 409 면 오류 대신 그 줄에서 묻는다", async () => {
    const f = fakeCore(0, [A]);
    const h = harness(f);
    f.s.live = 1; // 화면은 빈 계획으로 알지만 core 에는 무엇이 있다
    const act = upkeepActions(f.api, { get: () => h.st.up, set: (u) => (h.st.up = u), planEmpty: () => true, reload: () => {}, onError: (e) => h.errors.push(e) });
    await act.restore("old");
    expect(h.errors).toEqual([]);
    expect(h.st.up).toMatchObject({ open: true, sure: "old" });
    expect(h.st.up.archives?.map((a) => a.id)).toEqual(["old"]);
  });
});

// 계획 화면 첫 그림: 지금 계획 셈이 개요보다 늦게 와도 셈을 기다렸다가 한 번에 그린다 —
// 따로 그리면 「OTTO 와 인터뷰로 세우기」가 먼저 보였다가 「인터뷰 이어서 하기」로 바뀌어 화면이 튀었다.
describe("loadPlan(첫 그림을 한 번에)", () => {
  const later = <T,>(ms: number, v: T) => new Promise<T>((r) => setTimeout(() => r(v), ms));
  const PREVIEW: ResetPreview = { counts: { ...ZERO, areas: 7, direction: true, interviews: 1 }, empty: false, label: "12월 11일까지의 계획" };

  it("셈이 늦게 와도 개요와 함께 돌려준다 → 첫 그림부터 「인터뷰 이어서 하기」", async () => {
    const api = { overview: vi.fn(() => later(5, overview(0))), resetPreview: vi.fn(() => later(40, PREVIEW)), archives: vi.fn(() => later(20, { archives: [] as PlanArchive[] })) };
    const r = await loadPlan(api);
    expect(r.current).toEqual(PREVIEW);
    expect(r.archives).toEqual([]);
    const up: UpkeepState = { ...emptyUpkeep(), current: r.current, archives: r.archives };
    const html = renderToStaticMarkup(<PlanBody view={r.view} add={emptyAdd()} board={null} act={{} as PlanActions} ui={emptyUi()} upkeep={up} up={{} as never} />);
    expect(html).toContain("인터뷰 이어서 하기");
    expect(html).not.toContain("OTTO 와 인터뷰로 세우기");
  });

  it("셈·지난 계획이 실패해도 개요는 온다(null)", async () => {
    const api = { overview: vi.fn(async () => overview(0)), resetPreview: vi.fn(async () => Promise.reject(new Error("x"))), archives: vi.fn(async () => Promise.reject(new Error("y"))) };
    const r = await loadPlan(api);
    expect(r.view.date).toBeTruthy();
    expect(r.current).toBeNull();
    expect(r.archives).toBeNull();
  });

  it("개요가 실패하면 던진다", async () => {
    const api = { overview: vi.fn(async () => Promise.reject(new Error("개요 실패"))), resetPreview: vi.fn(async () => PREVIEW), archives: vi.fn(async () => ({ archives: [] as PlanArchive[] })) };
    await expect(loadPlan(api)).rejects.toThrow("개요 실패");
  });
});
