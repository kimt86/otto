// 하나의 OTTO(O-77) 화면 쪽: 주소·대상·맥락(비밀 보관함 제외) · 위쪽 탭(O-79) · 문서가 보낸 말 검사
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Message } from "../api.ts";
import { contextEyebrow } from "../otto/conversation-model.ts";
import { sentContext } from "../otto/conversation.tsx";
import { cleanSay, HEIGHT_MAX, HEIGHT_MIN, readDocMessage, SAY_MAX } from "../otto/doc-bridge.ts";
import { docsOf, docViewUrl, lastShown } from "../otto/docs-api.ts";
import { OttoLine } from "../otto/turn.tsx";
import { filterPages } from "../pages/pages-screen.tsx";
import { homeHash, isBlankHash, isDeep, parentHash, parseHash } from "../nav.ts";
import { askContext, joinLine } from "./line-events.ts";
import { screenTitle, tabTitle } from "./screen-title.ts";
import { firstTab, wantsNewTab } from "./tab-nav.ts";
import { TabStrip } from "./tab-strip.tsx";
import { closeTab, dropKey, goTab, moveKey, neighborTab, openTab, refreshTabs, setActiveTab, storedHash, tabStore, waitingIn, type TabItem } from "./tabs.ts";
import { lineToken } from "./use-line.ts";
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
  it("빈 주소의 첫 화면: 폰은 오늘 그대로, 넓으면 대화", () => {
    expect(["", "#", "#/"].every(isBlankHash)).toBe(true);
    expect(isBlankHash("#/today")).toBe(false);
    expect(homeHash(true)).toBe("#/today");
    expect(homeHash(false)).toBe("#/otto");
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
  it("프로젝트 방의 줄: 넓은 화면은 OTTO 에게가 기본, 「시키기」를 눌러야 #이름. 폰은 예전대로", () => {
    const r = { id: "p1" };
    expect(lineToken(r, { off: false, toOtto: true, picked: null })).toBeNull();
    expect(lineToken(r, { off: false, toOtto: true, picked: "order" })).toBe(r);
    expect(lineToken(r, { off: false, toOtto: false, picked: null })).toBe(r);
    expect(lineToken(r, { off: true, toOtto: false, picked: null })).toBeNull();
  });
  it("대상 → 주소 → 같은 대상", () => {
    for (const [k, id] of [["project", "p1"], ["record", "all"], ["record", "topics"], ["record", "food"], ["page", "3"], ["doc", "abcde12345"], ["today", "today"], ["plan", "plan"]] as const)
      expect(targetKey(targetOf(route(hashOfTarget(k, id)))!)).toBe(`${k}:${id}`);
  });
});

describe("탭 줄", () => {
  const draw = (tabs: TabItem[], active: string | null, waiting = {}) => renderToStaticMarkup(<TabStrip tabs={tabs} active={active} nameOf={(x) => tabTitle(x, [])} waiting={waiting} onSelect={() => {}} onAdd={() => {}} onClose={() => {}} onOrder={() => {}} />);
  it("어느 탭이나 닫을 수 있다 — 하나 남은 OTTO 탭만 빼고", () => {
    expect(draw([tab({})], "a")).not.toContain("tabs__close");
    expect(draw([tab({ hash: "#/plan" })], "a")).toContain('aria-label="계획 탭 닫기"');
    expect(draw([tab({}), tab({ id: "b", hash: "#/plan" })], "a").match(/tabs__close/g)).toHaveLength(2);
    expect(draw([], null)).toContain('aria-label="새 탭"');
  });
  it("같은 화면을 연 두 탭 중 켜진 하나만 켜진다 · 기다리는 수(화면 읽기 글)", () => {
    const h = draw([tab({ hash: "#/records/money" }), tab({ id: "b", hash: "#/records/money" })], "b", { b: 2 });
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
  it("기다리는 수는 세션마다 하나(질문·승인)", () => {
    expect(waitingIn([{ host: "m", sessionId: "1", state: "needs_attention" }, { host: "m", sessionId: "2", state: "working" }] as never, new Map([["m/2", "question"]]))).toBe(2);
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
