// OTTO 앱 틀(docs/migration.md U17): 왼쪽 아이콘 줄 · 모든 탭 아래 입력칸과 대화 시트 열림 이벤트 · ⌘K 찾기 · 아이콘 줄 상자 없음(모모 NOTES 23행).
// 모모 frame.test 의 아이콘 줄·사용량·찾기 시험을 OTTO 틀로 옮겼다(홈 화면·today-model 시험은 U35a).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { Thread } from "./api.ts";
import { Frame, TabScreen, type FrameProps } from "./App.tsx";
import { askContext, CHAT_SHEET_EVENT, hasAskBar, onChatSheet, openChatSheet, openThreadSheet, sendAsk, type ChatSheetOpen } from "./ask-bar.tsx";
import type { SpaceBadges } from "./badges.ts";
import { CommandPalette, isPaletteKey, paletteAfterKey } from "./command-palette.tsx";
import { parseHash, TABS, type Route } from "./nav.ts";
import { actionList, convItems, loadRecent, paletteIdOf, pushRecent, RECENT_KEY, recentItems, screenItems, searchPalette, sessionItems } from "./palette.ts";
import { Rail, RingMark, UsageRingView } from "./rail.tsx";
import { usageRing } from "./usage.ts";
import type { CcSession } from "./api.ts";

const now = Date.parse("2026-12-08T03:00:00Z");
const none: SpaceBadges = { home: null, momo: null, ccWorking: 0, ccWaiting: 0, ccError: false, g2Off: false, nanalog: 0, settingsDot: false };
const route = (h: string): Route => parseHash(h).route;
const frame = (h: string, o: Partial<FrameProps> = {}) =>
  renderToStaticMarkup(
    <Frame route={route(h)} wide={false} badges={none} keyLabel="⌘K" now={now} usageKey={0} onSearch={() => {}} onMore={() => {}} onBack={() => {}} onError={() => {}} {...o} />,
  );

describe("왼쪽 아이콘 줄", () => {
  const html = (o: Partial<SpaceBadges> = {}, current: Parameters<typeof Rail>[0]["current"] = "today") =>
    renderToStaticMarkup(<Rail current={current} badges={{ ...none, ...o }} keyLabel="⌘K" now={now} usageKey={0} onSearch={() => {}} onError={() => {}} />);
  it("맨 위 OTTO 표지(누르면 오늘) · 탭 다섯(이름은 title·aria-label, 지금 탭 켜짐) · 찾기(⌘K) · 사용량 · 설정 톱니", () => {
    const h = html({}, "workshop");
    const logo = h.slice(h.indexOf('class="rail__logo"'), h.indexOf("</a>", h.indexOf('class="rail__logo"')));
    expect(logo).toContain('href="#/today"');
    expect(logo).toContain("rail__mark");
    const tabs = [...h.matchAll(/class="rail__btn rail__space[^"]*" href="([^"]+)" title="([^"]+)" aria-label="([^"]+)"/g)].map((m) => [m[1], m[2]]);
    expect(tabs).toEqual([
      ["#/today", "오늘"],
      ["#/plan", "계획"],
      ["#/records", "기록"],
      ["#/workshop", "작업실"],
      ["#/heard", "들은 것"],
    ]);
    expect(h).toMatch(/rail__space rail__btn--on" href="#\/workshop" title="작업실" aria-label="작업실" aria-current="page"/);
    expect(h.match(/aria-current="page"/g)).toHaveLength(1);
    expect(h).toContain("찾아 가기 (⌘K)");
    expect(h).toContain('href="#/workshop/usage"');
    expect(h).toContain('href="#/settings"');
    // 아이콘만 — 탭 이름 글자는 그리지 않는다, 모모 공간은 없다
    expect(h).not.toMatch(/>(오늘|계획|기록|작업실|들은 것)</);
    expect(h).not.toMatch(/#\/(cc|g2|nanalog|youtube|tasks)\b/);
  });
  it("배지(숫자는 여기와 폰 아래 탭에서만): 오늘 = 내 차례 수 · 작업실 = 답 기다림 수(없으면 오류 점 → 일하는 중 점) · 들은 것 끊김 점", () => {
    const h = html({ home: { n: 4, label: "내 차례 4개", warn: true }, ccWorking: 2, ccWaiting: 1, g2Off: true });
    expect(h).toContain('class="rail__count rail__count--warn" role="img" aria-label="내 차례 4개">4<');
    expect(h).toContain('title="오늘 — 내 차례 4개"');
    expect(h).toContain('title="작업실 — 답 기다림 1, 2 일하는 중"');
    expect(h).toContain('aria-label="안경 연결 끊김"');
    expect(html({ ccWorking: 2, ccError: true })).toContain("오류 난 세션 있음");
    const quiet = html();
    expect(quiet).not.toContain("rail__count");
    expect(quiet).not.toContain("rail__dot");
  });
  it("설정 화면이면 톱니가 켜지고 탭은 꺼진다(확인할 것이 있으면 점)", () => {
    const h = html({ settingsDot: true }, "settings");
    expect(h).toContain('rail__gear rail__btn--on" href="#/settings" aria-label="설정" title="설정" aria-current="page"');
    expect(h.match(/aria-current="page"/g)).toHaveLength(1);
    expect(h).toContain("확인할 것 있음");
  });
  it("사용량 칸: 7일·5시간 % 를 글로, 누르면 작업실 › 사용량, 고리는 7일 사용률", () => {
    const at = new Date(now).toISOString();
    const m = usageRing({ at, fiveHour: { percent: 46, resetsAt: new Date(now + 2 * 3600_000).toISOString() }, sevenDay: { percent: 71, resetsAt: new Date(now + 3 * 86400_000).toISOString() } } as Parameters<typeof usageRing>[0], { now, failed: false });
    const h = renderToStaticMarkup(<UsageRingView windows={m.windows} stage={m.stage} title={m.title} />);
    expect(h).toContain('href="#/workshop/usage"');
    expect(h).toMatch(/rail__use-num">71%<.*rail__use-label">7일<.*rail__use-num">46%<.*rail__use-label">5시간</);
    expect(h).not.toContain("rail__use-bar");
    expect(renderToStaticMarkup(<RingMark percent={m.percent} stage={m.stage} />)).toMatch(/class="rail__ring rail__ring--ok" style="--p:71"/);
  });
});

describe("아이콘 줄에 상자 없음(모모 NOTES 23행 — 테두리 상자·구분선·막대를 더하지 않는다)", () => {
  const h = renderToStaticMarkup(<Rail current="today" badges={{ ...none, home: { n: 2, label: "x", warn: true }, g2Off: true, settingsDot: true }} keyLabel="⌘K" now={now} usageKey={0} onSearch={() => {}} onError={() => {}} />);
  // 아이콘 줄 안 요소의 class(.ruc 는 마우스를 올릴 때만 뜨는 초기화 카드 — 줄 위 상자가 아니라 뜨는 창이라 뺀다). 줄 자신(.rail)의 오른쪽 경계선은 화면과의 가름이라 뺀다
  const classes = new Set([...h.matchAll(/class="([^"]+)"/g)].flatMap((m) => m[1]!.split(/\s+/)).filter((c) => c && c !== "rail" && !c.startsWith("ruc")));
  it("상자 꼴 공용 class(카드·띠·상자)를 쓰지 않는다", () => {
    expect([...classes].filter((c) => /^(ui-card|ui-banner|hband|box|card)/.test(c))).toEqual([]);
  });
  /** css 에서 그 class 를 맨 끝 조각으로 고르는 규칙 중 보이는 테두리를 가진 것(규칙 수, 걸린 것) */
  const boxRules = (css: string) => {
    const bad: string[] = [];
    let seen = 0;
    for (const m of css.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      // :hover·:focus 같은 잠깐 상태는 상자가 아니다
      const hits = m[1]!
        .split(",")
        .map((x) => x.trim())
        .filter((x) => !/:(hover|focus|focus-visible|active)/.test(x))
        .filter((x) => [...(x.split(/[\s>+~]+/).pop() ?? "").matchAll(/\.([\w-]+)/g)].some((c) => classes.has(c[1]!)));
      if (!hits.length) continue;
      seen++;
      for (const d of m[2]!.split(";")) {
        const [k, ...v] = d.split(":");
        const prop = k?.trim() ?? "";
        const val = v.join(":").trim();
        if (!/^(border(-(top|right|bottom|left))?(-width)?|outline)$/.test(prop)) continue;
        if (/^(0|none|0px)\b/.test(val) || /transparent/.test(val)) continue;
        // 배지·점의 둘레(바탕색과 같은 띠 — 겹침 가르기)는 상자가 아니다
        if (/var\(--(surface|bg|rail-bg)\)/.test(val)) continue;
        bad.push(`${hits.join(", ")} { ${prop}: ${val} }`);
      }
    }
    return { seen, bad };
  };
  it("그 class 들의 css 규칙에 보이는 테두리(border·outline 상시)가 없다", () => {
    const css = ["design/legacy/legacy.css", "design/legacy/legacy-cover.css", "accounts.css"].map((f) => readFileSync(join(import.meta.dirname, f), "utf8")).join("\n");
    const { seen, bad } = boxRules(css);
    expect(seen).toBeGreaterThan(10);
    expect(bad).toEqual([]);
    // 거르개가 실제로 잡는지: 아이콘 단추에 상자를 더하면 걸린다
    expect(boxRules(".rail__btn { border: 1px solid var(--line); }").bad).toEqual([".rail__btn { border: 1px solid var(--line) }"]);
    expect(boxRules(".rail .rail__space:hover { border: 1px solid red; }").bad).toEqual([]);
  });
});

describe("모든 탭 아래 입력칸 — 보내면 대화 시트 열림 이벤트에 맥락 {tab, screen}", () => {
  it("다섯 탭 화면 모두(첫 화면·안쪽 화면)에 입력칸이 있고 그 탭·화면 id 를 단다", () => {
    for (const t of TABS) {
      const h = frame(t.hash);
      expect(h, t.hash).toContain('class="composer askbar"');
      expect(h, t.hash).toContain(`data-tab="${t.tab}"`);
      expect(h).toContain('aria-label="OTTO 에게 보낼 글"');
    }
    expect(frame("#/records/memo")).toMatch(/class="composer askbar"[^>]*data-tab="records" data-screen="records\/memo"/);
    expect(frame("#/workshop")).toMatch(/data-tab="workshop" data-screen="workshop\/projects"/);
  });
  it("설정·코드 세션 화면에는 없다(세션은 제 입력창)", () => {
    expect(frame("#/settings")).not.toContain("askbar");
    expect(frame("#/workshop/session/mbp/s1")).not.toContain("askbar");
    expect(hasAskBar(route("#/heard/talks"))).toBe(true);
  });
  it("보내면 시트 열림 이벤트(otto:chat-sheet)가 글과 맥락 {tab, screen} 을 싣는다 — 다섯 탭 모두", () => {
    const target = new EventTarget();
    const got: ChatSheetOpen[] = [];
    const off = onChatSheet((d) => got.push(d), target);
    for (const t of TABS) expect(sendAsk(`  ${t.label} 에서 물어요 `, route(t.hash), target)).not.toBeNull();
    sendAsk("가계부 이번 달 얼마?", route("#/records/expense"), target);
    expect(got.map((d) => d.context)).toEqual([
      { tab: "today", screen: "today" },
      { tab: "plan", screen: "plan" },
      { tab: "records", screen: "records" },
      { tab: "workshop", screen: "workshop/projects" },
      { tab: "heard", screen: "heard" },
      { tab: "records", screen: "records/expense" },
    ]);
    expect(got[0]!.text).toBe("오늘 에서 물어요");
    // 빈 글은 보내지 않는다
    expect(sendAsk("   ", route("#/today"), target)).toBeNull();
    expect(got).toHaveLength(6);
    off();
    sendAsk("끈 뒤", route("#/today"), target);
    expect(got).toHaveLength(6);
  });
  it("이벤트 이름과 모양(CustomEvent.detail) — 받는 쪽(U18 시트)이 기댈 약속", () => {
    const target = new EventTarget();
    let raw: Event | null = null;
    target.addEventListener(CHAT_SHEET_EVENT, (e) => (raw = e));
    openChatSheet({ threadId: "t-1", context: askContext(route("#/plan")) }, target);
    expect(CHAT_SHEET_EVENT).toBe("otto:chat-sheet");
    expect((raw as unknown as CustomEvent<ChatSheetOpen>).detail).toEqual({ threadId: "t-1", context: { tab: "plan", screen: "plan" } });
  });
  it("지난 대화 하나 열기(승인 카드 「이 요청이 나온 대화 보기」): 맥락은 지금 주소의 화면 — 시트 안은 chat-sheet.test(U18)", () => {
    const target = new EventTarget();
    const got: ChatSheetOpen[] = [];
    onChatSheet((d) => got.push(d), target);
    openThreadSheet("t-9", "#/records/meal", target);
    expect(got).toEqual([{ threadId: "t-9", context: { tab: "records", screen: "records/meal" } }]);
  });
});

describe("탭 화면 자리(빈 틀)와 머리", () => {
  it("탭 화면 자리는 그 탭·화면 id 를 단 빈 칸 — 뒤 단위가 채운다", () => {
    expect(renderToStaticMarkup(<TabScreen route={route("#/plan")} />)).toMatch(/^<section class="tabscreen tabscreen--plan" data-tab="plan" data-screen="plan" aria-label="계획">/);
  });
  it("폰: 머리 오른쪽 더보기 · 아래 탭 다섯 / 넓은 화면: 아이콘 줄, 아래 탭 없음", () => {
    const phone = frame("#/today");
    expect(phone).toContain('aria-label="더보기"');
    expect(phone.match(/class="tabbar__tab /g)).toHaveLength(5);
    expect(phone).not.toContain('class="rail"');
    const wide = frame("#/today", { wide: true });
    expect(wide).toContain('class="rail"');
    expect(wide).not.toContain("tabbar");
  });
  it("넓은 화면 작업실·기록 안쪽은 옆 목록 칸 + 폭 손잡이, 그 밖은 없다", () => {
    expect(frame("#/workshop/session/mbp/s1", { wide: true })).toContain('aria-label="작업실 목록"');
    expect(frame("#/workshop/session/mbp/s1", { wide: true })).toContain('role="separator"');
    expect(frame("#/today", { wide: true })).not.toContain("snav");
  });
  it("깊이 1 화면은 ‹ 뒤로", () => {
    expect(frame("#/records/memo")).toContain('aria-label="뒤로"');
    expect(frame("#/records")).not.toContain('aria-label="뒤로"');
  });
});

describe("⌘K 찾기 — 지난 대화 · 세션 · 화면", () => {
  it("⌘K 는 어디서나 찾기 창을 연다(다시 누르면 닫음), Ctrl+K 는 터미널(xterm) 밖에서만", () => {
    const k = { key: "k", metaKey: true, ctrlKey: false, altKey: false, shiftKey: false };
    expect(paletteAfterKey(k, null, false)).toBe(true);
    expect(paletteAfterKey(k, null, true)).toBe(false);
    expect(paletteAfterKey({ ...k, key: "j" }, null, false)).toBe(false);
    const term = { closest: (s: string) => (s === ".xterm" ? {} : null) } as unknown as Element;
    expect(isPaletteKey({ ...k, metaKey: false, ctrlKey: true }, term)).toBe(false);
    expect(isPaletteKey({ ...k, metaKey: false, ctrlKey: true }, null)).toBe(true);
    expect(isPaletteKey({ ...k, isComposing: true }, null)).toBe(false);
  });
  it("열린 찾기 창은 글 칸과 목록을 그린다", () => {
    const h = renderToStaticMarkup(<CommandPalette open items={screenItems()} onClose={() => {}} onAction={() => {}} />);
    expect(h).toContain('class="pal"');
    expect(h).toContain('role="combobox"');
    expect(h).toContain("지난 대화, 세션, 화면 찾기");
    expect(renderToStaticMarkup(<CommandPalette open={false} items={[]} onClose={() => {}} onAction={() => {}} />)).not.toContain("combobox");
  });
  it("지난 대화는 주소가 아니라 시트로 여는 일(action thread), 묶음 순서는 지난 대화 · 세션 · 화면 · 하기", () => {
    const threads: Thread[] = [{ id: "t1", title: "치과 예약", createdAt: "2026-12-07T01:00:00Z", updatedAt: "2026-12-07T01:00:00Z" }];
    const sessions = [{ host: "mbp", sessionId: "s1", state: "working", name: "치과 앱", cwd: "/p/dental", updatedAt: "2026-12-08T00:00:00Z" } as unknown as CcSession];
    const items = [...convItems(threads, now), ...sessionItems(sessions, new Map()), ...screenItems(), ...actionList(true)];
    const conv = items.find((x) => x.id === "c:t1")!;
    expect(conv).toMatchObject({ kind: "conv", title: "치과 예약", action: { type: "thread", id: "t1" } });
    expect(conv.href).toBeUndefined();
    expect(searchPalette(items, "치과").map((x) => x.kind)).toEqual(["conv", "session"]);
    expect(items.find((x) => x.kind === "session")!.href).toBe("#/workshop/session/mbp/s1");
  });
  it("화면 이름: 탭 다섯(작업실은 목록) · 작업실 사용량·아티팩트 · 설정 묶음 — 모모 공간은 없다", () => {
    const hrefs = screenItems().map((x) => x.href);
    expect(hrefs.slice(0, 5)).toEqual(["#/today", "#/plan", "#/records", "#/workshop/projects", "#/heard"]);
    expect(hrefs).toContain("#/workshop/usage");
    expect(hrefs).toContain("#/settings/app");
    expect(hrefs.some((h) => /#\/(cc|g2|nanalog|youtube|tasks|news|memory)\b/.test(h ?? ""))).toBe(false);
  });
  it("최근에 간 곳: 맨 앞에 넣고 같은 것은 한 번, 지금 있는 것 중 5개. 열쇠는 otto.recentGo", () => {
    const data = new Map<string, string>();
    const s = { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v) };
    pushRecent("v:#/plan", s);
    pushRecent("v:#/today", s);
    pushRecent("v:#/plan", s);
    expect(RECENT_KEY).toBe("otto.recentGo");
    expect(loadRecent(s)).toEqual(["v:#/plan", "v:#/today"]);
    expect(recentItems(screenItems(), [...loadRecent(s), "s:gone/x"]).map((x) => x.title)).toEqual(["계획", "오늘"]);
  });
  it("화면 → 최근 id", () => {
    expect(paletteIdOf(route("#/today"))).toBe("v:#/today");
    expect(paletteIdOf(route("#/workshop"))).toBe("v:#/workshop/projects");
    expect(paletteIdOf(route("#/workshop/session/mbp/s1"))).toBe("s:mbp/s1");
    expect(paletteIdOf(route("#/settings/app"))).toBe("v:#/settings/app");
    expect(paletteIdOf(route("#/records/memo"))).toBeNull();
  });
});
