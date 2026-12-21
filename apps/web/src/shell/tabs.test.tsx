// 하나의 OTTO(O-77) 화면 쪽: 주소·대상·맥락(비밀 보관함 제외) · 탭 줄 · 더하기 시트 · 문서가 보낸 말 검사
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it } from "vitest";
import type { Message } from "../api.ts";
import { contextEyebrow } from "../otto/conversation-model.ts";
import { sentContext } from "../otto/conversation.tsx";
import { cleanSay, HEIGHT_MAX, HEIGHT_MIN, readDocMessage, SAY_MAX } from "../otto/doc-bridge.ts";
import { docsOf, docViewUrl, lastShown } from "../otto/docs-api.ts";
import { OttoLine } from "../otto/turn.tsx";
import { filterPages } from "../pages/pages-screen.tsx";
import { homeHash, isBlankHash, isDeep, parentHash, parseHash } from "../nav.ts";
import { askContext, joinLine } from "./line-events.ts";
import { addGroups } from "./tab-add.tsx";
import { TabStrip } from "./tab-strip.tsx";
import { dropKey, moveKey, pushTarget, recentTargets, tabWhy, waitingIn, type TabItem } from "./tabs.ts";
import { lineToken } from "./use-line.ts";
import { hashOfTarget, rememberName, targetKey, targetOf } from "./view-target.ts";

const route = (h: string) => parseHash(h).route;
const tab = (o: Partial<TabItem>): TabItem => ({ key: "project:p1", kind: "project", ref: "p1", by: "me", why: "", at: "", name: "OTTO", ...o });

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
    expect(targetOf(route("#/records"))).toEqual({ kind: "record", id: "all" });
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
  const draw = (tabs: TabItem[], active: string | null, waiting = {}) => renderToStaticMarkup(<TabStrip tabs={tabs} active={active} talkOn={active === null} waiting={waiting} onAdd={() => {}} onClose={() => {}} onOrder={() => {}} />);
  it("맨 앞 「OTTO」는 늘 있고 닫기 단추가 없다", () => {
    const h = draw([], null);
    expect(h).toMatch(/href="#\/otto" aria-current="page"/);
    expect(h).not.toContain("tabs__close");
    expect(h).toContain('aria-label="탭 더하기"');
  });
  it("이름 · 기다리는 수(화면 읽기 글) · 닫기 이름 · OTTO 가 올린 까닭", () => {
    const h = draw([tab({}), tab({ key: "record:money", kind: "record", ref: "money", name: null, by: "otto", why: "이번 달 지출을 이야기해서" })], "record:money", { "project:p1": 2 });
    expect(h).toContain("기다리는 질문·승인 2건");
    expect(h).toContain('aria-label="OTTO 탭 닫기"');
    expect(h).toMatch(/href="#\/records\/money"[^>]*aria-current="page"[^>]*title="가계부 — 이번 달 지출을 이야기해서"/);
    expect(h).toMatch(/tabs__why[^>]*>이번 달 지출을 이야기해서</);
  });
  it("까닭: 내가 더한 것은 없음, 저절로 올린 것은 화면 말", () => {
    expect(tabWhy({ by: "me", why: "x" })).toBe("");
    expect(tabWhy({ by: "auto", why: "x" })).toBe("지금 가장 활발한 프로젝트예요");
  });
  it("차례 옮기기 · 끌어 놓기", () => {
    expect(moveKey(["a", "b", "c"], "c", -1)).toEqual(["a", "c", "b"]);
    expect(moveKey(["a", "b"], "a", -1)).toEqual(["a", "b"]);
    expect(dropKey(["a", "b", "c"], "a", "c")).toEqual(["b", "c", "a"]);
    expect(dropKey(["a", "b", "c"], "c", "a")).toEqual(["c", "a", "b"]);
  });
  it("기다리는 수는 세션마다 하나(질문·승인)", () => {
    expect(waitingIn([{ host: "m", sessionId: "1", state: "needs_attention" }, { host: "m", sessionId: "2", state: "working" }] as never, new Map([["m/2", "question"]]))).toBe(2);
  });
});

describe("탭 더하기", () => {
  const base = { open: ["project:p1"], now: "record:money", recent: ["page:3", "project:p1", "vault:1"], projects: [{ id: "p1", name: "OTTO" }, { id: "p2", name: "이사 준비" }], pages: [{ id: 3, title: "제주 여행" }], docs: [{ id: "abcde12345", title: "여행 예산" }], q: "" };
  it("지금 보는 화면 · 최근 먼저, 이미 연 것과 모르는 것은 빠진다", () => {
    const g = addGroups(base);
    expect(g.map((x) => x.id)).toEqual(["now", "recent", "projects", "records", "pages", "docs", "places"]);
    expect(g[1]!.items.map((x) => x.name)).toEqual(["제주 여행"]);
    expect(g[2]!.items.map((x) => x.name)).toEqual(["이사 준비"]);
    // 비밀 보관함은 고를 것에 없다
    expect(g.flatMap((x) => x.items).some((x) => x.key.includes("vault"))).toBe(false);
  });
  it("찾기는 묶음을 가로질러 이름으로", () => {
    expect(addGroups({ ...base, q: "여행" }).flatMap((x) => x.items.map((i) => i.name))).toEqual(["여행", "제주 여행", "여행 예산"]);
  });
  it("최근은 겹치지 않게 앞에 쌓인다", () => {
    const m = new Map<string, string>();
    const s = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
    pushTarget("a", s), pushTarget("b", s), pushTarget("a", s);
    expect(recentTargets(s)).toEqual(["a", "b"]);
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
  it("띄울 말은 문서 칸과 크게 보기·탭에 두기, 앞의 말은 한 줄", () => {
    const live = renderToStaticMarkup(<OttoLine m={m("2", d(2))} docs={new Set(["abcde12345"])} />);
    expect(live).toContain("doc-frame");
    expect(live).toContain('href="#/doc/abcde12345"');
    expect(live).toContain("탭에 두기");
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
