// 하나의 OTTO(O-77) 화면 쪽: 주소·대상·맥락(비밀 보관함 제외) · 위쪽 탭(O-79) · 문서가 보낸 말 검사
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Message } from "../api.ts";
import { contextEyebrow } from "../otto/conversation-model.ts";
import { sentContext } from "../otto/conversation.tsx";
import { cleanSay, HEIGHT_MAX, HEIGHT_MIN, readDocMessage, SAY_MAX } from "../otto/doc-bridge.ts";
import { docsOf, docViewUrl, lastShown } from "../otto/docs-api.ts";
import { OttoLine } from "../otto/turn.tsx";
import { filterPages } from "../pages/pages-screen.tsx";
import { HOME_HASH, isBlankHash, isDeep, parentHash, parseHash } from "../nav.ts";
import { askContext, joinLine } from "./line-events.ts";
import { screenTitle, tabTitle } from "./screen-title.ts";
import { arrangeTabs, extraTabs, groupOf, groupShapes, placeTab, screenKey, shortNames } from "./tab-group.ts";
import { firstTab, jumpTo, wantsNewTab } from "./tab-nav.ts";
import { askLines, tabState } from "./tab-state.ts";
import { TabCard } from "./tab-mark.tsx";
import { EDGE_FADE, edgeFade, TabStrip } from "./tab-strip.tsx";
import { closeTab, dragIndex, dropKey, goTab, moveKey, neighborTab, openTab, refreshTabs, setActiveTab, storedHash, tabStore, type TabItem } from "./tabs.ts";
import { hashOfTarget, rememberName, targetKey, targetOf } from "./view-target.ts";

const route = (h: string) => parseHash(h).route;
const tab = (o: Partial<TabItem>): TabItem => ({ id: "a", hash: "#/otto", title: "", by: "me", at: "", name: null, ...o });

describe("주소", () => {
  it("대화 · 주제 · 문서", () => {
    expect(route("#/otto")).toEqual({ view: "talk" });
    expect(route("#/pages")).toEqual({ view: "pages" });
    expect(route("#/pages/12")).toEqual({ view: "pages", id: 12 });
    expect(route("#/doc/abcde12345")).toEqual({ view: "doc", id: "abcde12345" });
    // 꼴이 아닌 문서 번호는 받지 않는다
    expect(route("#/doc/../x").view).toBe("tab");
    expect(isDeep(route("#/otto"))).toBe(false);
    expect(parentHash(route("#/pages/12"))).toBe("#/pages");
    expect(parentHash(route("#/doc/abcde12345"))).toBe("#/otto");
  });
  it("빈 주소의 첫 화면은 어느 폭이든 대화", () => {
    expect(["", "#", "#/"].every(isBlankHash)).toBe(true);
    expect(isBlankHash("#/today")).toBe(false);
    expect(HOME_HASH).toBe("#/otto");
  });
});

describe("보고 있는 것(맥락)", () => {
  it("화면마다 대상 하나, 고른 날도 함께", () => {
    expect(askContext(route("#/records/money/month/2026-12"))).toEqual({ tab: "records", screen: "records/money/month/2026-12", target: { kind: "record", id: "money", date: "2026-12" } });
    expect(targetOf(route("#/records"))).toEqual({ kind: "record", id: "shelf" });
    expect(targetOf(route("#/records/all/day"))).toEqual({ kind: "record", id: "all" });
    expect(targetOf(route("#/board/abcde12345"))).toEqual({ kind: "board", id: "abcde12345" });
    expect(targetOf(route("#/records/diary"))).toMatchObject({ id: "words" });
    expect(targetOf(route("#/pages"))).toEqual({ kind: "record", id: "topics" });
    expect(targetOf(route("#/otto"))).toBeNull();
    expect(targetOf(route("#/errands"))).toBeNull();
  });
  it("이름은 읽은 뒤에 함께 간다", () => {
    const r = route("#/workshop/projects/px");
    expect(targetOf(r)).toEqual({ kind: "project", id: "px" });
    rememberName("project", "px", " 러닝 홈페이지 ");
    expect(targetOf(r)).toEqual({ kind: "project", id: "px", name: "러닝 홈페이지" });
    expect(contextEyebrow(askContext(r))).toBe("보는 중 · 러닝 홈페이지");
  });
  it("비밀 보관함은 화면 이름까지만 — 항목 번호·이름·대상을 싣지 않는다", () => {
    expect(askContext(route("#/records/vault/37"))).toEqual({ tab: "records", screen: "records/vault" });
    expect(targetOf(route("#/records/vault/37"))).toBeNull();
  });
  it("대화 한 장에서는 맥락을 싣지 않는다", () => {
    expect(sentContext(askContext(route("#/otto")))).toBeUndefined();
    expect(sentContext(askContext(route("#/plan")))).toMatchObject({ target: { kind: "plan" } });
  });
  it("대상 → 주소 → 같은 대상", () => {
    for (const [k, id] of [["project", "p1"], ["record", "all"], ["record", "topics"], ["record", "food"], ["page", "3"], ["doc", "abcde12345"], ["today", "today"], ["plan", "plan"]] as const)
      expect(targetKey(targetOf(route(hashOfTarget(k, id)))!)).toBe(`${k}:${id}`);
  });
});

/** 가짜 묶음 자료: p1 에 s1·s2, 프로젝트 없는 w1·w2 는 같은 워크스페이스 */
const G = {
  sessions: ["w1", "w2"].map((sessionId) => ({ host: "m", sessionId, workspace: "실험" })) as never[],
  projects: [{ id: "p1", name: "별빛앱", sessions: ["s1", "s2"].map((sessionId) => ({ host: "m", sessionId })) }],
};
const S = (id: string) => `#/workshop/session/m/${id}`;

describe("같은 화면은 있는 탭으로(O-85)", () => {
  it("같은 화면: 세션의 파일, 가계부의 달, 설정의 묶음은 한 화면이다", () => {
    const same = (a: string, b: string) => screenKey(a) === screenKey(b);
    expect(same(S("s1"), `${S("s1")}/files/a.ts?l=3`)).toBe(true);
    expect(same("#/records/money", "#/records/money/month/2026-11")).toBe(true);
    expect(same("#/settings", "#/settings/account")).toBe(true);
    expect(same("#/workshop", "#/workshop/projects")).toBe(true);
    const all = [S("s1"), S("s2"), "#/otto", "#/today", "#/plan", "#/errands", "#/heard", "#/inbox", "#/settings", "#/tools", "#/workshop", "#/workshop/drafts", "#/workshop/projects/p1", "#/workshop/projects/p2", "#/records", "#/records/money", "#/records/all/day", "#/records/vault", "#/pages", "#/pages/3", "#/doc/abcde12345", "#/board/abcde12345"];
    expect(new Set(all.map(screenKey)).size).toBe(all.length);
  });
  it("다른 탭에 열려 있으면 그 탭, 켜진 탭 안에서 옮긴 것과 처음 여는 화면은 그대로", () => {
    const l = [tab({ hash: "#/plan" }), tab({ id: "b", hash: `${S("s1")}/files` }), tab({ id: "c", hash: "#/records/money" })];
    expect(jumpTo(l, "a", S("s1"))).toBe("b");
    expect(jumpTo(l, "c", "#/records/money/month/2026-11")).toBeNull();
    expect(jumpTo(l, "a", "#/inbox")).toBeNull();
    expect(jumpTo(l, "없음", "#/plan")).toBeNull();
  });
  it("겹친 탭은 켜진 것만 남기고 닫는다. `+` 로 연 OTTO 탭은 켜 둔 동안만 둘", () => {
    const l = [tab({}), tab({ id: "b", hash: S("s1") }), tab({ id: "c", hash: `${S("s1")}/files` }), tab({ id: "d" }), tab({ id: "e", hash: "#/plan" }), tab({ id: "f" })];
    expect(extraTabs(l, "e", true)).toEqual(["c", "d", "f"]);
    expect(extraTabs(l, "c", true)).toEqual(["b", "d", "f"]);
    expect(extraTabs(l, "f", true)).toEqual(["c", "d"]);
    expect(extraTabs(l, "없음", true)).toEqual([]);
    expect(extraTabs([tab({}), tab({ id: "b" })], "b", true)).toEqual([]);
    expect(extraTabs([tab({}), tab({ id: "b" })], "b", false)).toEqual(["a"]);
  });
});

describe("탭 묶음(O-85)", () => {
  const hs = (l: string[]) => arrangeTabs(l.map((hash) => ({ hash })), G).map((x) => x.hash);
  it("같은 프로젝트의 세션·프로젝트 화면, 보통 화면, 대시보드끼리 붙는다. 묶음은 처음 나온 차례", () => {
    expect(hs([S("s2"), "#/otto", "#/records/money", S("w1"), "#/plan", S("s1"), "#/board/abcde12345", "#/workshop/projects/p1", S("w2"), S("모름")])).toEqual(["#/workshop/projects/p1", S("s2"), S("s1"), "#/otto", "#/plan", "#/records/money", "#/board/abcde12345", S("w1"), S("w2"), S("모름")]);
    expect(hs([])).toEqual([]);
  });
  it("끌기: 묶음 안이면 그 탭만, 밖이면 묶음이 통째로 — 다른 묶음을 가르지 않는다", () => {
    const ids = ["a", "b", "c", "d", "e"], keys = ["x", "x", "y", "y", "z"];
    expect(placeTab(ids, keys, "a", 1)).toEqual(["b", "a", "c", "d", "e"]);
    expect(placeTab(ids, keys, "a", 2)).toEqual(["c", "d", "a", "b", "e"]);
    expect(placeTab(ids, keys, "e", 3)).toEqual(["a", "b", "e", "c", "d"]);
    expect(placeTab(ids, keys, "d", 0)).toEqual(["c", "d", "a", "b", "e"]);
    expect(placeTab(ids, keys, "a", -1)).toEqual(ids);
    expect(placeTab(ids, keys, "e", 5)).toEqual(ids);
  });
  const look = (l: string[]) => groupShapes(l.map((h) => groupOf(h, G)));
  it("꼴: 탭이 둘 이상인 프로젝트만 색실, 하나뿐이면 조용하다", () => {
    const shapes = (l: string[]) => look(l).map((x) => `${x.gap ? "|" : ""}${x.edge ?? "-"}${x.hue === null ? "" : "~"}`);
    expect(shapes(["#/otto", "#/plan", "#/records", S("s1"), S("s2"), S("w1")])).toEqual(["-", "-", "|-", "|first~", "last~", "|-"]);
    expect(shapes(["#/workshop/projects/p1", S("s1"), S("s2")])).toEqual(["first~", "mid~", "last~"]);
    expect(shapes(["#/workshop/projects/p1", S("모름")])).toEqual(["-", "-"]);
  });
  it("색: 묶음의 차례를 바꿔도 그대로, 넷까지는 서로 다르다", () => {
    const g = (k: string) => [0, 1].map(() => ({ key: `project:${k}`, label: k, lead: false }));
    const hue = (ks: string[]) => Object.fromEntries(ks.map((k, i) => [k, groupShapes(ks.flatMap(g))[i * 2]!.hue]));
    expect(hue(["가", "나", "다", "라"])).toEqual(hue(["라", "나", "가", "다"]));
    expect(new Set(Object.values(hue(["가", "나", "다", "라"]))).size).toBe(4);
    expect(Object.values(hue(["가", "나", "다", "라", "마"])).every((h) => h !== null)).toBe(true);
  });
  it("이름: 되풀이되는 묶음 이름은 처음 한 번만 보인다", () => {
    const short = (label: string, names: string[]) => {
      const gs = names.map(() => ({ key: "project:x", label, lead: false }));
      return shortNames(names, gs, groupShapes(gs)).map((x) => (x.hide ? "" : x.head && `(${x.head})`) + x.rest);
    };
    expect(short("pocoling", ["pocoling-app", "pocoling-lab", "Pocoling production"])).toEqual(["(pocoling-)app", "lab", "production"]);
    expect(short("pocoling", ["pocoling", "pocoling-lab"])).toEqual(["pocoling", "lab"]);
    expect(short("otto", ["화면 점검", "otto-web", "ottoman", "otto-"])).toEqual(["화면 점검", "(otto-)web", "ottoman", "otto-"]);
    expect(short("pocoling", ["pocoling-app"])).toEqual(["pocoling-app"]);
  });
});

describe("탭 줄", () => {
  const draw = (tabs: TabItem[], active: string | null, states = {}) => renderToStaticMarkup(<TabStrip tabs={tabs} active={active} nameOf={(x) => tabTitle(x, [])} states={states} groupOf={(x) => groupOf(x.hash, G)} onSelect={() => {}} onAdd={() => {}} onClose={() => {}} onOrder={() => {}} />);
  it("어느 탭이나 닫을 수 있다 — 하나 남은 OTTO 탭만 빼고", () => {
    expect(draw([tab({})], "a")).not.toContain("tabs__close");
    expect(draw([tab({ hash: "#/plan" })], "a")).toContain('aria-label="계획 탭 닫기"');
    expect(draw([tab({}), tab({ id: "b", hash: "#/plan" })], "a").match(/tabs__close/g)).toHaveLength(2);
    expect(draw([], null)).toContain('aria-label="새 탭"');
  });
  it("같은 화면을 연 두 탭 중 켜진 하나만 켜진다 · 기다리는 수(화면 읽기 글)", () => {
    const h = draw([tab({ hash: "#/records/money" }), tab({ id: "b", hash: "#/records/money" })], "b", { b: { kind: "asks", n: 2 } });
    expect(h.match(/aria-current="page"/g)).toHaveLength(1);
    expect(h).toContain("기다리는 질문·승인 2건");
    expect(h).toContain(">가계부<");
  });
  it("이름: 화면마다 제 이름, 세션·프로젝트는 읽은 이름 → core 가 푼 이름 → 적어 둔 제목", () => {
    const name = (o: Partial<TabItem>) => tabTitle(tab(o), [{ host: "m", sessionId: "s1", name: "로그인 고치기", workspace: "otto", cwd: null } as never]);
    expect(["#/otto", "#/today", "#/workshop/projects", "#/errands", "#/workshop/drafts", "#/inbox", "#/tools", "#/settings", "#/records", "#/pages", "#/heard"].map((hash) => name({ hash }))).toEqual(["OTTO", "오늘", "WORK", "ASIDE", "자료실", "알림함", "TOOL", "설정", "대시보드", "주제로 보기", "LIVE"]);
    expect(name({ hash: "#/workshop/session/m/s1", title: "옛 이름" })).toBe("로그인 고치기");
    expect(name({ hash: "#/workshop/session/m/없음", title: "옛 이름" })).toBe("옛 이름");
    expect(name({ hash: "#/workshop/projects/p77", name: "별빛앱" })).toBe("별빛앱");
    expect(name({ hash: "#/records/vault/37", title: "은행" })).toBe("비밀 보관함");
    expect(screenTitle(route("#/doc/abcde12345"))).toBe("문서");
  });
  it("차례 옮기기 · 끌어 놓기 · 닫은 뒤 켤 탭(오른쪽, 없으면 왼쪽)", () => {
    expect(moveKey(["a", "b", "c"], "c", -1)).toEqual(["a", "c", "b"]);
    expect(moveKey(["a", "b"], "a", -1)).toEqual(["a", "b"]);
    expect(dropKey(["a", "b", "c"], "a", "c")).toEqual(["b", "c", "a"]);
    expect(dropKey(["a", "b", "c"], "c", "a")).toEqual(["c", "a", "b"]);
    expect(neighborTab(["a", "b", "c"], ["a", "c"], "b")).toBe("c");
    expect(neighborTab(["a", "b", "c"], ["a", "b"], "c")).toBe("b");
    expect(neighborTab(["a"], [], "a")).toBeNull();
  });
  it("끄는 탭이 설 자리: 앞쪽 가장자리가 옆 탭 가운데를 넘으면", () => {
    const at = [{ left: 0, width: 100 }, { left: 100, width: 60 }, { left: 160, width: 200 }];
    expect([0, 29, 31, 159, 161, 260].map((dx) => dragIndex(at, 0, dx))).toEqual([0, 0, 1, 1, 2, 2]);
    expect([0, -29, -31, -109, -111].map((dx) => dragIndex(at, 2, dx))).toEqual([2, 2, 1, 1, 0]);
  });
  it("세션 상태(O-82): 모든 세션 탭에 표시 하나, 프로젝트는 상태마다 수, 급한 것부터", () => {
    const now = Date.parse("2026-12-22T07:00:00Z");
    const s = (sessionId: string, state: string, o: object = {}) => ({ host: "m", sessionId, name: `세션${sessionId}`, title: "", workspace: "w", cwd: null, state, stateAt: "2026-12-22T06:48:00Z", lastPrompt: "요금제 글 고치기", ...o });
    const card = { source: "cc", action: "claude_code.ask", status: "pending", summary: "요약", payload: { host: "m", sessionId: "2", questions: [{ question: "커밋할까요?" }] } };
    const d = {
      sessions: [s("1", "idle"), s("2", "working"), s("3", "working", { taskLine: "시안 그리는 중" }), s("4", "done"), s("5", "error", { lastError: "한도에 닿음" }), s("6", "ended"), s("7", "done")] as never,
      projects: [{ id: "p1", sessions: ["1", "2", "3", "4", "5", "6"].map((sessionId) => ({ host: "m", sessionId })) }],
      kinds: new Map([["m/2", "question"]]) as never,
      asks: askLines([card] as never),
      seen: { "m/7": now },
      now,
      ottoAsks: 0,
    };
    const one = (id: string) => {
      const x = tabState(`#/workshop/session/m/${id}`, d);
      return x?.kind === "session" ? [x.row.kind, x.row.line] : x;
    };
    expect(["1", "2", "3", "5", "6", "7", "없음"].map(one)).toEqual([["rest", "요금제 글 고치기"], ["question", "커밋할까요?"], ["running", "시안 그리는 중"], ["error", "한도에 닿음"], ["ended", "요금제 글 고치기"], ["rest", "요금제 글 고치기"], null]);
    expect(one("4")).toEqual(["done", ""]);
    const p = tabState("#/workshop/projects/p1", d)!;
    expect(p).toMatchObject({ kind: "project", counts: { ask: 1, error: 1, running: 1, done: 1, rest: 1 } });
    expect(p.kind === "project" && p.rows.map((r) => r.kind)).toEqual(["question", "error", "running", "done", "rest"]);
    expect(tabState("#/plan", d)).toBeNull();
    expect(tabState("#/otto", d)).toBeNull();
    expect(tabState("#/otto", { ...d, ottoAsks: 3 })).toEqual({ kind: "asks", n: 3 });

    const h = draw([tab({ hash: "#/workshop/session/m/3" }), tab({ id: "b", hash: "#/workshop/projects/p1" })], "a", { a: tabState("#/workshop/session/m/3", d), b: p });
    expect(h).toContain("run-ring");
    expect(h).toContain('<span class="tabs__time">12분</span>');
    expect(h).toContain("끝났는데 안 본 세션 1");
    const c = renderToStaticMarkup(<TabCard name="w" state={p as never} />);
    expect(c).toContain("프로젝트 · 세션 5개");
    expect(c).toContain("커밋할까요?");
  });
  it("새 탭으로 여는 누르기: ⌘클릭·가운데 단추. 맥의 Ctrl 클릭(오른쪽 단추)·Shift 는 아니다", () => {
    const k = (o: object) => ({ button: 0, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, ...o });
    expect(wantsNewTab(k({}), true)).toBe(false);
    expect(wantsNewTab(k({ metaKey: true }), true)).toBe(true);
    expect(wantsNewTab(k({ button: 1 }), true)).toBe(true);
    expect(wantsNewTab(k({ ctrlKey: true }), true)).toBe(false);
    expect(wantsNewTab(k({ ctrlKey: true }), false)).toBe(true);
    expect(wantsNewTab(k({ metaKey: true, shiftKey: true }), true)).toBe(false);
  });
  it("처음 켤 탭: 이 창이 보던 탭 → 같은 화면 → 없음", () => {
    const l = [tab({}), tab({ id: "b", hash: "#/plan" })];
    expect(firstTab(l, "a", "#/plan")).toBe("a");
    expect(firstTab(l, "닫힘", "#/plan")).toBe("b");
    expect(firstTab(l, null, "#/inbox")).toBeNull();
  });
});

describe("탭 저장(core 와 주고받기)", () => {
  /** 가짜 core: 받은 차례대로 고치고, 답은 풀어 줄 때까지 붙든다 */
  function core(rows: TabItem[], fail: (url: string) => boolean = () => false) {
    const seen: string[] = [];
    let gate: Promise<void> = Promise.resolve();
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
      const m = init?.method ?? "GET";
      seen.push(`${m} ${url}`);
      const b = init?.body ? (JSON.parse(init.body as string) as { id: string; hash: string; title: string }) : null;
      await gate;
      if (fail(url)) return new Response("{}", { status: 409 });
      if (m === "DELETE") rows = rows.filter((x) => !url.endsWith(`/${x.id}`));
      else if (url.endsWith("/go")) rows = rows.map((x) => (url.includes(`/${x.id}/`) ? { ...x, hash: b!.hash, title: b!.title } : x));
      else if (m === "POST") rows = [...rows, tab({ id: b!.id, hash: b!.hash })];
      return new Response(JSON.stringify({ tabs: rows }), { status: 200, headers: { "content-type": "application/json" } });
    });
    return { seen, hold: () => { let go = () => {}; gate = new Promise((r) => (go = r)); return () => go(); } };
  }
  const hashes = () => tabStore().tabs!.map((x) => x.hash);
  it("먼저 그리고 차례로 보낸다. 보내는 동안 온 옛 목록은 화면을 되돌리지 않는다", async () => {
    const c = core([tab({})]);
    await refreshTabs();
    const free = c.hold();
    const { id, done } = openTab("#/plan");
    const went = goTab(id, "#/today", "오늘");
    expect(hashes()).toEqual(["#/otto", "#/today"]);
    await refreshTabs();
    expect(hashes()).toEqual(["#/otto", "#/today"]);
    free();
    await Promise.all([done, went]);
    await vi.waitFor(() => expect(tabStore().tabs![1]).toMatchObject({ id, hash: "#/today", title: "오늘" }));
    expect(c.seen.filter((x) => x.startsWith("POST"))).toEqual(["POST /api/tabs", `POST /api/tabs/${id}/go`]);
    await closeTab(id);
    expect(hashes()).toEqual(["#/otto"]);
  });
  it("실패하면 알리고 core 의 목록으로 돌아간다", async () => {
    core([tab({})]);
    await refreshTabs();
    core([tab({})], (u) => u === "/api/tabs/a");
    await expect(closeTab("a")).rejects.toBeTruthy();
    await vi.waitFor(() => expect(hashes()).toEqual(["#/otto"]));
  });
  it("비밀 보관함 항목 번호는 보내지 않는다. 켜진 탭은 이 창의 것", async () => {
    expect(storedHash("#/records/vault/37")).toBe("#/records/vault");
    expect(storedHash("#/records/money")).toBe("#/records/money");
    setActiveTab("a");
    expect(tabStore().active).toBe("a");
  });
});

describe("문서가 보낸 말", () => {
  const frame = {};
  const read = (data: unknown, o: { source?: unknown; origin?: string } = {}) => readDocMessage({ source: "source" in o ? o.source : frame, origin: o.origin ?? "null", data }, frame);
  it("그 문서의 창이 아니거나 출처가 null 이 아니면 버린다", () => {
    const ok = { otto: "height", height: 300 };
    expect(read(ok)).toEqual({ kind: "height", height: 300 });
    expect(read(ok, { source: {} })).toBeNull();
    expect(read(ok, { origin: "https://example.com" })).toBeNull();
    expect(readDocMessage({ source: undefined, origin: "null", data: ok }, undefined)).toBeNull();
  });
  it("꼴과 크기", () => {
    for (const bad of [null, 1, "x", {}, { otto: "eval", text: "x" }, { otto: "height", height: "9" }, { otto: "height", height: Number.NaN }, { otto: "state", state: [] }, { otto: "state", state: { a: "가".repeat(3000) } }, { otto: "say", text: 1 }, { otto: "say", text: " " }]) expect(read(bad)).toBeNull();
    expect(read({ otto: "height", height: 1e9 })).toEqual({ kind: "height", height: HEIGHT_MAX });
    expect(read({ otto: "height", height: -5 })).toEqual({ kind: "height", height: HEIGHT_MIN });
    expect(read({ otto: "state", state: { a: 1 } })).toEqual({ kind: "state", state: { a: 1 } });
  });
  it("말하기: 한 줄로, 짧게, 말 명령·시키기 머리는 떼고", () => {
    expect(cleanSay("  둘째 날\n비우자 ")).toBe("둘째 날 비우자");
    expect(cleanSay("오토야, #otto 배포해 줘")).toBe("otto 배포해 줘");
    expect(cleanSay("# @ 오토야 오토야")).toBeNull();
    expect(cleanSay("오토바이 사기")).toBe("오토바이 사기");
    expect(cleanSay("a".repeat(900))).toHaveLength(SAY_MAX);
  });
  it("쓰던 글은 지우지 않고 뒤에 붙인다", () => {
    expect(joinLine("", "가자")).toBe("가자");
    expect(joinLine("그리고 ", "가자")).toBe("그리고 가자");
  });
});

describe("답 아래 문서", () => {
  const m = (id: string, docs: unknown): Message => ({ id, threadId: "t", role: "assistant", content: "여기 있어요", meta: { docs }, createdAt: "2026-12-21T00:00:00Z" }) as unknown as Message;
  const d = (v: number) => [{ id: "abcde12345", v, title: "제주 이틀" }];
  beforeEach(() => rememberName("doc", "abcde12345", "제주 이틀"));
  it("꼴이 맞는 것만, 같은 문서는 마지막 말에만 띄운다", () => {
    expect(docsOf(m("1", [{ id: "../etc", v: 1, title: "x" }, ...d(1)]))).toHaveLength(1);
    expect(lastShown([m("1", d(1)), m("2", d(2))]).get("abcde12345")).toBe("2");
  });
  it("띄울 말은 문서 칸과 크게 보기, 앞의 말은 한 줄", () => {
    const live = renderToStaticMarkup(<OttoLine m={m("2", d(2))} docs={new Set(["abcde12345"])} />);
    expect(live).toContain("doc-frame");
    expect(live).toContain('href="#/doc/abcde12345"');
    const old = renderToStaticMarkup(<OttoLine m={m("1", d(1))} docs={new Set()} />);
    expect(old).not.toContain("doc-frame");
    expect(old).toContain("새 판은 아래에 있어요");
    expect(docViewUrl("abcde12345", 2, "night")).toBe("/api/docs/abcde12345/view?v=2&daylight=night");
  });
});

describe("주제로 보기", () => {
  it("갈래와 낱말로 거르고 받은 함은 뺀다", () => {
    const ps = [{ kind: "person", title: "지우", summary: "러닝 친구" }, { kind: "topic", title: "제주 여행", summary: "" }, { kind: "inbox", title: "받은 것", summary: "" }] as never[];
    expect(filterPages(ps, null, "")).toHaveLength(2);
    expect(filterPages(ps, "person", "러닝")).toHaveLength(1);
    expect(filterPages(ps, "topic", "러닝")).toHaveLength(0);
  });
});

describe("탭 이름의 굵기", () => {
  it("이름 앞부분에 굵기를 따로 주지 않는다 — 켜진 탭에서 이름이 반만 굵어지지 않게", async () => {
    const css = (await import("node:fs")).readFileSync(new URL("./tabs.css", import.meta.url), "utf8");
    const rules = [...css.matchAll(/[^{}]*\.tabs__head[^{}]*\{([^}]*)\}/g)].map((m) => m[1]!);
    expect(rules).toHaveLength(2);
    for (const r of rules) expect(r).not.toContain("font-weight");
  });
});

describe("파일·시안을 보던 탭", () => {
  it("맨 위 누름 처리(파일 창·시안 창)는 탭을 건너뛴다 — 탭을 누르면 새 창만 뜨던 버그", async () => {
    const { readFileSync } = await import("node:fs");
    const root = readFileSync(new URL("../root.tsx", import.meta.url), "utf8");
    const skip = root.indexOf('if (a?.closest("[data-tab-link]")) return;');
    expect(skip).toBeGreaterThan(0);
    expect(skip).toBeLessThan(root.indexOf("fileLinkOf(a.getAttribute"));
    expect(skip).toBeLessThan(root.indexOf("draftLinkId(a?.getAttribute"));
    expect(readFileSync(new URL("./tab-strip.tsx", import.meta.url), "utf8")).toMatch(/className="tabs__link"\s+href=\{x\.hash\}\s+data-tab-link=""/);
  });
});

describe("굴린 탭 줄의 끝(O-102)", () => {
  it("가려진 쪽만, 굴린 만큼 옅어진다", () => {
    const at = (scrollLeft: number) => edgeFade({ scrollLeft, scrollWidth: 1000, clientWidth: 600 });
    expect(at(0)).toEqual({ left: 0, right: EDGE_FADE });
    expect(at(5)).toEqual({ left: 5, right: EDGE_FADE });
    expect(at(200)).toEqual({ left: EDGE_FADE, right: EDGE_FADE });
    expect(at(400)).toEqual({ left: EDGE_FADE, right: 0 });
    // 고무줄처럼 넘어간 자리와 다 보이는 줄
    expect(at(-20).left).toBe(0);
    expect(edgeFade({ scrollLeft: 0, scrollWidth: 600, clientWidth: 600 })).toEqual({ left: 0, right: 0 });
  });
  it("켜진 탭은 옅은 끝 안쪽에 선다", () => {
    const css = readFileSync(new URL("./tabs.css", import.meta.url), "utf8");
    expect(css).toContain(`scroll-margin-inline: ${EDGE_FADE}px`);
  });
});
