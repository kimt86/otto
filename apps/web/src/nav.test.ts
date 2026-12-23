// OTTO 탭·주소(nav.ts) — docs/migration.md U17 받아들임: 탭 순서·경로, 모르는 주소는 오늘, 작업실 탭 규칙(마지막 화면 · 다시 누르면 목록).
// 모모 nav.test 의 공간·예전 주소 시험은 OTTO 틀로 바꿈(옛 모모 꼴 알림 주소 옮겨 적기만 남김).
import { describe, expect, it } from "vitest";
import { openChatThreadFromHash } from "./shell/line-events.ts";
import {
  chatThreadHash,
  chatThreadOfHash,
  filesHash,
  isDeep,
  LAST_SCREEN_MS,
  loadTabMemory,
  parentHash,
  parseHash,
  parseTabMemory,
  rememberTab,
  restoreHash,
  saveTabMemory,
  screenOf,
  sessionHash,
  TAB_LAST_KEY,
  tabLinkHash,
  tabOf,
  TABS,
  WORKSHOP_LIST_HASH,
  type Route,
} from "./nav.ts";

const tab = (t: Extract<Route, { view: "tab" }>["tab"], ...path: string[]): Route => ({ view: "tab", tab: t, path });

describe("탭 여섯(O-12·O-13 + O-31 심부름)", () => {
  it("순서는 오늘 · 계획 · 대시보드 · 심부름 · 작업실 · 들은 것, 경로는 #/today · #/plan · #/records · #/errands · #/workshop · #/heard", () => {
    expect(TABS.map((t) => t.label)).toEqual(["오늘", "계획", "대시보드", "ASIDE", "WORK", "LIVE"]);
    expect(TABS.map((t) => t.hash)).toEqual(["#/today", "#/plan", "#/records", "#/errands", "#/workshop", "#/heard"]);
    expect(TABS.map((t) => t.tab)).toEqual(["today", "plan", "records", "errands", "workshop", "heard"]);
  });
  it("탭 주소는 그 탭 화면(작업실 #/workshop 은 목록 #/workshop/projects 로 옮겨 적는다)", () => {
    for (const t of ["today", "plan", "records", "errands", "heard"] as const) expect(parseHash(`#/${t}`)).toEqual({ route: tab(t), canonical: null });
    expect(parseHash("#/workshop")).toEqual({ route: tab("workshop", "projects"), canonical: WORKSHOP_LIST_HASH });
    expect(parseHash(WORKSHOP_LIST_HASH)).toEqual({ route: tab("workshop", "projects"), canonical: null });
  });
  it("탭 안 조각은 풀어서 path 로(깨진 % 꼴은 탭 첫 화면), 끝 / 는 뗀다", () => {
    expect(parseHash("#/records/memo/e/%ED%95%9C").route).toEqual(tab("records", "memo", "e", "한"));
    expect(parseHash("#/heard/talks/day/2026-12-08/").route).toEqual(tab("heard", "talks", "day", "2026-12-08"));
    expect(parseHash("#/plan/%E0%A4")).toEqual({ route: tab("plan"), canonical: "#/plan" });
  });
});

describe("심부름 주소(O-31)", () => {
  it("옛 작업실 안 맡긴 일 #/workshop/aside(/…)·모모 #/tasks 는 심부름으로 옮겨 적는다(하위 주소 그대로)", () => {
    const id = "0f0e0d0c-0b0a-4908-8706-050403020100";
    expect(parseHash("#/workshop/aside")).toEqual({ route: tab("errands"), canonical: "#/errands" });
    expect(parseHash(`#/workshop/aside/c/${id}`)).toEqual({ route: tab("errands", "c", id), canonical: `#/errands/c/${id}` });
    expect(parseHash("#/workshop/aside/master")).toEqual({ route: tab("errands"), canonical: "#/errands" });
    expect(parseHash("#/tasks/x")).toEqual({ route: tab("errands"), canonical: "#/errands" });
    expect(parseHash(`#/errands/c/${id}`)).toEqual({ route: tab("errands", "c", id), canonical: null });
  });
  it("심부름 대화는 깊이 1(‹ 뒤로는 심부름 첫 화면), 첫 화면은 깊이 0", () => {
    expect(isDeep(tab("errands"))).toBe(false);
    expect(isDeep(tab("errands", "c", "x"))).toBe(true);
    expect(parentHash(tab("errands", "c", "x"))).toBe("#/errands");
  });
});

describe("모르는 주소는 오늘로", () => {
  it("빈 주소·#/·모르는 주소·탭 이름 비슷한 것", () => {
    for (const h of ["", "#", "#/", "#/nope", "#/todayx", "#/workshopping/a", "#/x/y/z", "#/heard-x"]) {
      expect(parseHash(h), h).toEqual({ route: tab("today"), canonical: "#/today" });
    }
  });
  it("core 가 아직 내는 모모 꼴 알림 주소는 새 자리로 옮겨 적는다", () => {
    // 모모 코드 첫 자리 #/cc 는 작업실 세션 첫 자리(U41), 없앤 승인함은 세션 목록(카드가 있으면 그 카드), 자료실은 작업실 첫 화면(O-106)
    expect(parseHash("#/cc").canonical).toBe("#/workshop/sessions");
    expect(parseHash("#/cc/approvals").canonical).toBe("#/workshop/sessions");
    expect(parseHash("#/workshop/approvals").canonical).toBe("#/workshop/sessions");
    expect(parseHash("#/workshop/approvals?card=a%201")).toEqual({ route: tab("workshop", "sessions"), canonical: "#/workshop/sessions?card=a%201" });
    expect(parseHash("#/workshop/sessions?card=a1").canonical).toBeNull();
    for (const h of ["#/workshop/drafts", "#/workshop/drafts/abcdef12", "#/cc/drafts", "#/cc/drafts/abcdef12", "#/draft-view/abcdef12"]) expect(parseHash(h), h).toEqual({ route: tab("workshop", "projects"), canonical: "#/workshop/projects" });
    expect(parseHash("#/cc/usage")).toEqual({ route: tab("workshop", "usage"), canonical: "#/workshop/usage" });
    expect(parseHash("#/g2/device")).toEqual({ route: tab("heard", "device"), canonical: "#/heard/device" });
    expect(parseHash("#/g2/talks/72").canonical).toBe("#/heard/talks/72");
    expect(parseHash("#/g2/talks").canonical).toBe("#/heard");
    expect(parseHash("#/nanalog/memo").canonical).toBe("#/records");
    for (const h of ["#/news", "#/approvals", "#/t/abc", "#/c/abc"]) expect(parseHash(h).canonical, h).toBe("#/today");
  });
});

describe("세션·설정", () => {
  it("세션 주소(sessions.tsx 꼴)는 작업실 안 깊이 1, 문서 탭 경로는 풀어 둔다", () => {
    expect(parseHash(sessionHash("mbp", "s 1"))).toEqual({ route: { view: "session", host: "mbp", sessionId: "s 1" }, canonical: null });
    expect(parseHash(filesHash("mbp", "s1", "docs/한글.md")).route).toEqual({ view: "session", host: "mbp", sessionId: "s1", file: "docs/한글.md" });
    expect(parseHash(filesHash("mbp", "s1")).route).toEqual({ view: "session", host: "mbp", sessionId: "s1", file: "" });
    // 파일 탭 줄(?l=) — O-24
    expect(filesHash("mbp", "s1", "a b/c.ts", 12)).toBe("#/workshop/session/mbp/s1/files/a%20b/c.ts?l=12");
    expect(parseHash(filesHash("mbp", "s1", "a b/c.ts", 12)).route).toEqual({ view: "session", host: "mbp", sessionId: "s1", file: "a b/c.ts", line: 12 });
    expect(parseHash("#/workshop/session/mbp/s1/files/a.ts?l=0").route).toEqual({ view: "session", host: "mbp", sessionId: "s1", file: "a.ts" });
    const r = parseHash("#/workshop/session/mbp/s1").route;
    expect(tabOf(r)).toBe("workshop");
    expect(isDeep(r)).toBe(true);
    expect(parentHash(r)).toBe(WORKSHOP_LIST_HASH);
  });
  it("세션 주소는 #/workshop/session/<호스트>/<세션>(U41) — 모모 꼴 #/sessions/… 는 같은 자리로 옮겨 적는다", () => {
    expect(sessionHash("mbp", "s1")).toBe("#/workshop/session/mbp/s1");
    expect(parseHash("#/sessions/mbp/s1")).toEqual({ route: { view: "session", host: "mbp", sessionId: "s1" }, canonical: "#/workshop/session/mbp/s1" });
    // 옛 문서 탭 주소(…/docs/…)는 새 파일 탭 주소로 옮겨 적는다(O-24)
    expect(parseHash("#/sessions/mbp/s1/docs/a%20b.md")).toEqual({ route: { view: "session", host: "mbp", sessionId: "s1", file: "a b.md" }, canonical: "#/workshop/session/mbp/s1/files/a%20b.md" });
    expect(parseHash("#/workshop/session/mbp/s1/docs")).toEqual({ route: { view: "session", host: "mbp", sessionId: "s1", file: "" }, canonical: "#/workshop/session/mbp/s1/files" });
    expect(parseHash("#/workshop/session/mbp/s1/files").canonical).toBeNull();
    // 깨진 세션 id 는 작업실 탭 안 주소로(세션 화면이 아님)
    expect(parseHash("#/workshop/session/mbp/%E0%A4%A").route.view).toBe("tab");
  });
  it("설정은 탭이 아니다(켜지는 탭 없음): #/settings/<묶음>, 모르는 묶음은 설정 첫 화면", () => {
    const s = parseHash("#/settings/app");
    expect(s.canonical).toBeNull();
    expect(tabOf(s.route)).toBe("settings");
    expect(screenOf(s.route)).toBe("settings/app");
    expect(isDeep(s.route)).toBe(false); // 나와 OTTO 는 한 장 — 옛 묶음 주소는 그 줄을 펼칠 뿐(D2-9)
    expect(parseHash("#/settings/nope").canonical).toBe("#/settings");
    expect(parseHash("#/settings?section=push").canonical).toBe("#/settings/push");
    expect(isDeep(parseHash("#/settings").route)).toBe(false);
  });
});

describe("화면 id(입력칸 맥락)와 깊이", () => {
  it("탭/조각, 세션, 설정", () => {
    expect(screenOf(tab("today"))).toBe("today");
    expect(screenOf(tab("records", "expense"))).toBe("records/expense");
    expect(screenOf({ view: "session", host: "mbp", sessionId: "s1" })).toBe("workshop/session/mbp/s1");
  });
  it("탭 첫 화면·작업실 목록은 깊이 0, 그 밖 탭 안 화면은 깊이 1(‹ 뒤로는 탭 첫 화면)", () => {
    expect(isDeep(tab("today"))).toBe(false);
    expect(isDeep(tab("workshop", "projects"))).toBe(false);
    expect(isDeep(tab("workshop", "usage"))).toBe(true);
    expect(isDeep(tab("records", "money", "month"))).toBe(false); // 기록장은 렌즈·줌도 한 지면
    expect(isDeep(tab("plan", "review"))).toBe(true);
    expect(parentHash(tab("records", "memo"))).toBe("#/records");
    expect(parentHash(tab("workshop", "drafts", "abcdef12"))).toBe(WORKSHOP_LIST_HASH);
  });
});

describe("작업실 탭 규칙 — 마지막 화면, 한 번 더 누르면 목록(nav 상태)", () => {
  const mem = rememberTab({}, "#/workshop/session/mbp/s1");
  it("작업실 탭이 이미 선택된 상태에서 다시 누르면 #/workshop/projects", () => {
    expect(tabLinkHash("workshop", "workshop", mem)).toBe("#/workshop/projects");
    expect(tabLinkHash("workshop", "workshop", {})).toBe("#/workshop/projects");
  });
  it("다른 탭에서 눌러도 첫 화면으로(O-73 — 마지막 경로로 가지 않는다)", () => {
    expect(tabLinkHash("workshop", "today", mem)).toBe("#/workshop/projects");
    expect(tabLinkHash("workshop", "settings", mem)).toBe("#/workshop/projects");
    expect(tabLinkHash("errands", "today", { errands: "#/errands/chat/x" })).toBe("#/errands");
    expect(tabLinkHash("workshop", "today", {})).toBe("#/workshop/projects");
  });
  it("마지막 작업실 경로는 localStorage(otto.tabLast)에 남고 다시 읽힌다", () => {
    const data = new Map<string, string>();
    const store = { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v) };
    saveTabMemory(rememberTab(rememberTab({}, "#/workshop/usage"), "#/records/memo"), store);
    expect(JSON.parse(data.get(TAB_LAST_KEY)!)).toEqual({ workshop: "#/workshop/usage", records: "#/records/memo" });
    const back = loadTabMemory(store);
    expect(back.workshop).toBe("#/workshop/usage");
    expect(tabLinkHash("records", "records", back)).toBe("#/records");
    // 저장이 막힌 브라우저면 빈 기억
    const broken = { getItem: () => { throw new Error("막힘"); }, setItem: () => { throw new Error("막힘"); } };
    expect(loadTabMemory(broken)).toEqual({});
    expect(() => saveTabMemory(back, broken)).not.toThrow();
  });
  it("설정·모르는 주소·옮겨 적는 주소는 적지 않는다, 깨진 기억은 버린다, 다른 탭 주소가 섞여 있으면 그 탭 첫 화면", () => {
    expect(rememberTab({}, "#/settings/app")).toEqual({});
    expect(rememberTab({}, "#/nope")).toEqual({});
    expect(rememberTab({}, "#/workshop")).toEqual({});
    expect(parseTabMemory("{깨짐")).toEqual({});
    expect(parseTabMemory(JSON.stringify({ workshop: "#/records/memo", plan: "#/plan/week" }))).toEqual({ plan: "#/plan/week" });
    expect(tabLinkHash("workshop", "today", { workshop: "#/records/memo" })).toBe("#/workshop/projects");
  });
});

describe("다시 열 때 마지막 화면(10분)", () => {
  const now = Date.parse("2026-12-08T03:00:00Z");
  it("빈 주소로 열렸고 10분 안이면 그 주소, 주소를 갖고 열렸으면 그대로", () => {
    expect(restoreHash("", { hash: "#/plan", at: now - 60_000 }, now)).toBe("#/plan");
    expect(restoreHash("#/heard", { hash: "#/plan", at: now - 60_000 }, now)).toBeNull();
    expect(restoreHash("", { hash: "#/plan", at: now - LAST_SCREEN_MS - 1 }, now)).toBeNull();
  });
});

describe("알림 주소 #/today?thread=<id> — 그 대화를 대화 시트로", () => {
  it("canonical 없이 오늘로 풀리고 대화 id 를 읽는다", () => {
    const h = chatThreadHash("th 1");
    expect(h).toBe("#/today?thread=th%201");
    expect(parseHash(h)).toEqual({ route: { view: "tab", tab: "today", path: [] }, canonical: null });
    expect(chatThreadOfHash(h)).toBe("th 1");
    expect(chatThreadOfHash("#/today")).toBeNull();
    expect(chatThreadOfHash("#/plan?thread=x")).toBeNull();
  });
  it("대화 시트 열림 이벤트가 그 threadId 로 난다", () => {
    const target = new EventTarget();
    const got: { threadId?: string }[] = [];
    target.addEventListener("otto:chat-sheet", (e) => got.push((e as CustomEvent).detail));
    expect(openChatThreadFromHash("#/today?thread=abc", { tab: "today", screen: "today" }, target)).toBe("abc");
    expect(got).toEqual([{ threadId: "abc", context: { tab: "today", screen: "today" } }]);
    expect(openChatThreadFromHash("#/today", { tab: "today", screen: "today" }, target)).toBeNull();
    expect(got).toHaveLength(1);
  });
  it("옛 꼴 주소는 여전히 옮겨 적힌다", () => {
    for (const h of ["#/approvals", "#/t/abc", "#/news"]) expect(parseHash(h).canonical, h).toBe("#/today");
    expect(parseHash("#/sessions/mbp/s1").canonical).toBe("#/workshop/session/mbp/s1");
  });
});
