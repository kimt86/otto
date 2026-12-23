// 앱 뼈대(D1-F2 — docs/design.md §4): OTTO 줄은 늘 대화(route-line) · 데스크 · 자리 줄 · 목차 단 · 세 단 틀 · 스크롤 접힘 · 렌즈 약속.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { parseHash, TABS, type Route } from "../nav.ts";
import { lensList, mergeEntries, type LensDef } from "../records/lens-types.ts";
import type { CcSession } from "../api.ts";
import { ContentsColumn, hereOf } from "./contents-column.tsx";
import { sessionPicks } from "./recommend.ts";
import { deskState, dotState, meDotLabel, Desk } from "./desk.tsx";
import { Frame, layoutOf, navKey, placeTransition, placeVtMode, REVEAL_EVENT, revealAfterNav, revealSelector, VT_ATTR, watchNav } from "./frame.tsx";
import { recordDayHash, recordItems, recordLineIds } from "../otto/find.tsx";
import { askContext, onChatSheet, sendAsk, type ChatSheetOpen } from "./line-events.ts";
import { plainLead, todaysWords } from "./margin-column.tsx";
import { neighborPlace, PlaceRow, placeAlerts } from "./place-row.tsx";
import { routeLine } from "./route-line.ts";
import { StatusDotView, MeRows } from "./status-dot.tsx";
import { DeskUsage, UsageLine } from "./usage-glance.tsx";
import { orderProjects, summariesOf } from "./summaries.ts";
import type { LineController } from "./use-line.ts";
import type { TodayView } from "../today/today-api.ts";

const route = (h: string): Route => parseHash(h).route;

/** 가짜 fetch: 부른 주소·몸을 적고 정해 둔 답을 준다 */
function fakeFetch(answer: (url: string, init: RequestInit) => { status: number; body: unknown }) {
  const calls: { url: string; method: string; body: unknown }[] = [];
  const f = vi.fn(async (url: string, init: RequestInit = {}) => {
    calls.push({ url, method: init.method ?? "GET", body: init.body ? JSON.parse(String(init.body)) : null });
    const a = answer(url, init);
    return new Response(JSON.stringify(a.body), { status: a.status, headers: { "content-type": "application/json" } });
  });
  vi.stubGlobal("fetch", f);
  return calls;
}
afterEach(() => vi.unstubAllGlobals());

const projects = [{ id: "p1", name: "OTTO 새 화면", archivedAt: null }];

describe("OTTO 줄은 늘 대화(route-line — O-84)", () => {
  const send = (text: string, at = "#/today") => {
    const calls = fakeFetch(() => ({ status: 200, body: {} }));
    const got: ChatSheetOpen[] = [];
    return { o: routeLine(text, { route: route(at), projects }, (d) => got.push(d)), got, calls };
  };
  it("할 일·기록·명령·부탁처럼 읽히는 말도 모두 대화로만 — 다른 API 를 부르지 않는다", () => {
    for (const at of ["#/today", "#/plan", "#/records", "#/records/money", "#/records/all/day", "#/workshop/projects/p1", "#/heard", "#/otto"])
      for (const text of ["내일 오전 10시 세탁소 들르기", "할 일: 우유 사기", "점심 김치찌개 12,000원", "5km 32분 뛰었어", "일기: 좋았다", "내일 3시 치과", "오토야 내일 3시 치과", "이번 주 러닝 몇 번 했어?", "그림자 줄여 줘"]) {
        const { o, got, calls } = send(text, at);
        expect(o?.kind).toBe("chat");
        expect(got).toEqual([{ text, context: askContext(route(at)), routed: true }]);
        expect(calls).toEqual([]);
      }
  });
  it("아는 프로젝트의 #이름 만 시키기, 모르는 이름은 대화로", () => {
    const { o, got } = send("#OTTO 새 화면 데스크 그림자 줄여 줘");
    expect(o).toEqual({ kind: "dispatch", key: "p1", name: "OTTO 새 화면", body: "데스크 그림자 줄여 줘" });
    expect(got).toEqual([]);
    expect(send("#1 번은 빼고 해 줘").o?.kind).toBe("chat");
  });
  it("기본은 대화 이벤트를 낸다", () => {
    const got: ChatSheetOpen[] = [];
    const target = new EventTarget();
    vi.stubGlobal("window", target);
    const off = onChatSheet((d) => got.push(d), target);
    routeLine("이번 달 어디까지 왔어?", { route: route("#/plan"), projects });
    off();
    expect(got).toEqual([{ text: "이번 달 어디까지 왔어?", context: { tab: "plan", screen: "plan", target: { kind: "plan", id: "plan" } }, routed: true }]);
  });
  it("빈 글은 아무것도 하지 않는다", () => {
    const { o, got } = send("   ");
    expect([o, got]).toEqual([null, []]);
  });
  it("화면 안 단추의 바로 보내기(sendAsk): #이름 은 시키기 이벤트, 그 밖은 대화 이벤트", () => {
    const t = new EventTarget();
    expect(sendAsk("#otto 고쳐 줘", route("#/today"), t)).toMatchObject({ dispatch: true });
    expect(sendAsk("안녕", route("#/heard"), t)).toEqual({ text: "안녕", context: { tab: "heard", screen: "heard" } });
  });
});

const fakeLine = (o: Partial<LineController> = {}): LineController => ({
  text: "",
  setText: () => {},
  focused: false,
  setFocused: () => {},
  receipt: null,
  clearReceipt: () => {},
  fail: () => {},
  undo: () => {},
  dispatch: null,
  cancelDispatch: () => {},
  pickOption: () => {},
  pickSimilar: () => {},
  closeDispatch: () => {},
  send: () => {},
  inputRef: { current: null },
  ...o,
});
const none = { home: null, momo: null, ccWorking: 0, ccWaiting: 0, ccError: false, g2Off: false, nanalog: 0, settingsDot: false };
const hashOf = (t: string) => `#/${t}`;

describe("데스크(§4.2)", () => {
  it("상태: 듣는 중 > 셈 > 쓰는 중 > 영수증 > 쉼", () => {
    const base = { listening: false, dispatch: null, focused: false, text: "", receipt: null };
    expect(deskState(base)).toBe("idle");
    expect(deskState({ ...base, receipt: { key: 1, what: "x" } })).toBe("receipt");
    expect(deskState({ ...base, focused: true, receipt: { key: 1, what: "x" } })).toBe("writing");
    expect(deskState({ ...base, listening: true, focused: true })).toBe("listening");
  });
  it("OTTO 점의 쓰는 중 세로선은 글자가 있을 때만(빈 줄 초점이면 커서가 둘로 보이지 않게)", () => {
    expect(dotState("writing", null, "")).toBe("idle");
    expect(dotState("writing", null, "점")).toBe("typing");
    expect(dotState("idle", null, "")).toBe("idle");
    const lineOf = (h: string) => (h.match(/class="d-otto[^"]*" data-state="(\w+)"/)?.[1] ?? "") + (h.includes("d-otto__line") ? "+line" : "");
    // 빈 채 초점 → 세로선 없음
    expect(lineOf(renderToStaticMarkup(<Desk line={fakeLine({ focused: true, text: "" })} onOpen={() => {}} />))).toBe("idle");
    // 한 글자 입력 → 세로선
    expect(lineOf(renderToStaticMarkup(<Desk line={fakeLine({ focused: true, text: "점" })} onOpen={() => {}} />))).toBe("typing+line");
    // 보낸 뒤(글이 비고 초점은 남음, 영수증) → 사라짐
    expect(lineOf(renderToStaticMarkup(<Desk line={fakeLine({ focused: true, text: "", receipt: { key: 1, what: "넣었어요" } })} onOpen={() => {}} />))).toBe("idle");
  });
  it("폰 OTTO 점 = 「전체 메뉴」 단추(O-46): 연결·확인할 것을 달고, 마이크 왼쪽에 말로 조작 켜기", () => {
    let opened = 0;
    const h = renderToStaticMarkup(
      <Desk line={fakeLine()} places={<p>자리</p>} onOpen={() => {}} me={{ onOpen: () => opened++, conn: "reconnecting", alert: true }} voice={<button className="voice-toggle voice-toggle--dot">v</button>} />,
    );
    expect(h).toMatch(/<button type="button" class="shell-line__dot shell-line__me" data-conn="reconnecting" data-alert="true" aria-label="전체 메뉴 열기 — 끊김 · 다시 붙는 중, 확인할 것 있음"/);
    expect(h).toContain('aria-haspopup="dialog"');
    // 차례: OTTO 점 단추 · 입력 · 말로 조작 · 마이크
    const order = ["shell-line__me", "shell-line__input", "voice-toggle--dot", "shell-line__mic"].map((k) => h.indexOf(k));
    expect(order.every((x, i) => x > -1 && (i === 0 || x > order[i - 1]!))).toBe(true);
    expect(meDotLabel("open", false)).toBe("전체 메뉴 열기 — 이어짐");
    expect(opened).toBe(0);
    // 넓은 화면(여백 단·시트 안 줄)은 표식만
    const dock = renderToStaticMarkup(<Desk line={fakeLine()} onOpen={() => {}} variant="dock" />);
    expect(dock).toContain('<span class="shell-line__dot">');
    expect(dock).not.toContain("shell-line__me");
    // 말로 조작 듣는 중이면 빈 줄 자리표시가 바뀐다
    expect(renderToStaticMarkup(<Desk line={fakeLine()} onOpen={() => {}} voiceOn />)).toContain('placeholder="말로 조작 듣는 중"');
  });
  it("쉼: OTTO 점 + 명조 자리표시 + 마이크, 아래 자리 줄 낱말 여섯(아이콘 탭 없음)", () => {
    const places = <PlaceRow current="records" alerts={placeAlerts(none)} hashOf={hashOf as never} />;
    const h = renderToStaticMarkup(<Desk line={fakeLine()} places={places} onOpen={() => {}} />);
    expect(h).toContain('data-state="idle"');
    expect(h).toContain('class="d-otto"');
    expect(h).toContain('placeholder="OTTO 에게"');
    expect(h).toContain("shell-line__mic");
    const words = [...h.matchAll(/class="shell-place__word">([^<]+)</g)].map((m) => m[1]);
    expect(words).toEqual(["오늘", "계획", "대시보드", "ASIDE", "WORK", "LIVE"]);
    expect(h).toMatch(/class="shell-place shell-place--on" href="#\/records" aria-current="page"/);
    expect(h).not.toContain("<svg class=\"d-icon\" width=\"21\"");
  });
  it("쓰는 중에도 줄 아래는 자리 줄 그대로 — 뜻 칩·갈래 미리보기가 없다(O-84), 글이 있으면 마이크가 보내기로", () => {
    const h = renderToStaticMarkup(<Desk line={fakeLine({ focused: true, text: "점심 김치찌개 12,000원" })} places={<p>자리</p>} onOpen={() => {}} />);
    expect(h).toContain('data-state="writing"');
    expect(h).toContain("<p>자리</p>");
    expect(h).toContain('aria-label="보내기"');
    expect(h).not.toMatch(/role="radio"|할 일|시키기|type="file"/);
    // 넓은 화면은 줄만
    expect(renderToStaticMarkup(<Desk line={fakeLine({ focused: true, text: "가" })} onOpen={() => {}} variant="dock" />)).not.toContain("shell-desk__under");
  });
  it("영수증: 넣은 것 + 되돌리기, 실패는 「확인 필요 · 다시」", () => {
    const ok = renderToStaticMarkup(<Desk line={fakeLine({ receipt: { key: 1, what: "돈·먹은 것에 넣었어요", undo: () => {} } })} onOpen={() => {}} />);
    expect(ok).toContain('data-state="receipt"');
    expect(ok).toContain("돈·먹은 것에 넣었어요");
    expect(ok).toContain("되돌리기");
    const bad = renderToStaticMarkup(<Desk line={fakeLine({ receipt: { key: 2, what: "못 넣었어요", fail: true, retry: "x" } })} onOpen={() => {}} />);
    expect(bad).toContain("확인 필요");
    expect(bad).toContain("다시");
  });
  it("영수증과 데스크는 한 장(J2-5): 영수증 칸과 OTTO 줄이 같은 장 안, 틈 없이 괘선 하나로 나뉜다", () => {
    const h = renderToStaticMarkup(<Desk line={fakeLine({ receipt: { key: 1, what: "돈·먹은 것에 넣었어요", undo: () => {} } })} places={<p>자리</p>} onOpen={() => {}} />);
    const sheet = h.indexOf("shell-desk__sheet");
    expect(sheet).toBeGreaterThan(-1);
    expect(h.indexOf("shell-desk__above")).toBeGreaterThan(sheet);
    expect(h.indexOf("shell-desk__card")).toBeGreaterThan(h.indexOf("돈·먹은 것에 넣었어요"));
    const css = readFileSync(join(import.meta.dirname, "shell.css"), "utf8");
    // 면·모서리·그림자는 장 하나에만, 안쪽 카드·영수증은 맨면
    expect(css).toMatch(/\.shell-desk--float \.shell-desk__sheet \{[^}]*background: var\(--paper-raised\);[^}]*border-radius: var\(--r-4\);[^}]*box-shadow: var\(--lift-desk\);[^}]*overflow: hidden/);
    expect(css).toMatch(/\.shell-desk--float \.shell-desk__card,[^{]*\{[^}]*background: transparent;[^}]*box-shadow: none/);
    // 틈 0 · 괘선 하나
    expect(css).toMatch(/\.shell-desk--float \.shell-desk__above \{[^}]*gap: 0;[^}]*margin-bottom: 0;[^}]*border-bottom: 1px solid var\(--rule\)/);
    expect(css).toMatch(/\.shell-desk--float \.shell-desk__above > \* \{[^}]*background: transparent;[^}]*box-shadow: none/);
    // 폰: 데스크 뒤 --paper 페이드가 화면 아래 끝(safe-area 포함)까지 — 데스크 아래로 본문 조각이 비치지 않게
    const fade = css.match(/\.shell-desk--float::before \{[^}]*\}/)?.[0] ?? "";
    expect(fade).toContain("var(--paper)");
    expect(fade).toContain("pointer-events: none");
    expect(fade).toMatch(/bottom: calc\(-1 \* \(var\(--s-2\) \+ env\(safe-area-inset-bottom\)\)\)/);
  });
  it("셈: OTTO 점 countdown + 「main 세션으로 보냅니다 · 취소」", () => {
    const plan = { project: { id: "p1", name: "otto" }, text: "x", confident: true, score: 1, via: "rule" as const, reason: "", dryRun: true, sent: null, options: [{ target: "session" as const, session: { host: "h", sessionId: "s", name: "main", state: "idle" }, newSession: null, label: "" }] };
    const h = renderToStaticMarkup(<Desk line={fakeLine({ dispatch: { phase: "countdown", plan, left: 5 } })} onOpen={() => {}} />);
    expect(h).toContain('data-state="countdown"');
    expect(h).toContain('data-state="countdown"');
    expect(h).toContain("main 세션으로 보냅니다");
    expect(h).toContain("취소");
    // 고리는 줄의 OTTO 점 하나만(알림 줄에는 고리 없음)
    expect(h.match(/class="d-otto__ring"/g)?.length).toBe(1);
    expect(h).not.toContain(">지금<");
  });
});

describe("자리 줄(§4.2)", () => {
  it("알림: 작업실 = 승인을 기다리는 세션 수(caption 숫자 — 사실만, O-30), 들은 것 = 듣는 중 숨쉼, 오늘 = 승인·소식 점", () => {
    const a = placeAlerts({ ...none, ccWaiting: 2, home: { n: 5, label: "승인 기다림 5개", warn: true }, momo: { n: 1, label: "승인 대기 1건" } }, { listening: true });
    expect(a.workshop).toEqual({ kind: "count", n: 2, label: "승인 기다림 2" });
    expect(a.heard).toEqual({ kind: "breathe", label: "듣는 중" });
    expect(a.today).toEqual({ kind: "dot", label: "승인 대기 1건" });
    expect(a.plan).toBeNull();
    const h = renderToStaticMarkup(<PlaceRow current="today" alerts={a} hashOf={hashOf as never} />);
    expect(h).toContain('<span class="shell-place__count" aria-hidden="true">2</span>');
    expect(h).toContain("shell-place__alert--breathe");
  });
  it("켜진 자리에는 알림 점을 그리지 않는다 — 켜짐 점 하나만(J1-5). 낭독에는 알림이 남는다", () => {
    const a = placeAlerts({ ...none, momo: { n: 1, label: "승인 대기 1건" } }, { listening: true });
    const on = renderToStaticMarkup(<PlaceRow current="today" alerts={a} hashOf={hashOf as never} />);
    const today = on.match(/<a[^>]*aria-current="page"[^>]*>.*?<\/a>/)![0];
    expect(today).not.toContain("shell-place__alert");
    expect(today).toContain('aria-label="오늘 — 승인 대기 1건"');
    // 꺼진 자리(들은 것)는 그대로 숨쉼 점
    expect(on).toContain("shell-place__alert--breathe");
    const off = renderToStaticMarkup(<PlaceRow current="plan" alerts={a} hashOf={hashOf as never} />);
    expect(off).toMatch(/<\/svg><span class="shell-place__alert"/);
    // 자리마다 아이콘 + 낱말(O-73)
    expect(off).toContain('<span class="shell-place__word">오늘</span>');
  });
  it("좌우로 밀면 옆 자리(끝이면 없음)", () => {
    expect(neighborPlace("today", 1)).toBe("plan");
    expect(neighborPlace("today", -1)).toBeNull();
    expect(neighborPlace("heard", 1)).toBeNull();
    expect(neighborPlace("settings", 1)).toBeNull();
  });
});

describe("틀(§4.1·§4.3) — 머리 막대·아이콘 탭·레일 없음", () => {
  const picks = sessionPicks([{ host: "mbp", sessionId: "s1", state: "working", stateAt: "2026-12-22T00:00:00Z", updatedAt: "2026-12-22T00:00:00Z", name: "새 화면", title: "", workspace: "otto", cwd: null } as CcSession], new Map(), {}, Date.parse("2026-12-22T00:05:00Z"));
  const contents = <ContentsColumn here="workshop" alerts={placeAlerts(none, { planDue: true })} picks={picks} todayNote="할 일 3 · 일정 2" inboxUnseen={2} talkWaiting={1} hashOf={hashOf as never} onFind={() => {}} findKey="⌘K" alert />;
  it("폰: 지면 + 상태 점 + 데스크, 목차 단·여백 단 없음", () => {
    const h = renderToStaticMarkup(
      <Frame route={route("#/today")} layout="phone" onBack={() => {}} contents={contents} margin={<p>여백</p>} desk={<div className="shell-desk" />} status={<StatusDotView state="open" />}>
        <p>지면</p>
      </Frame>,
    );
    expect(h).toContain('data-layout="phone"');
    expect(h).toContain("shell-status");
    expect(h).not.toContain("shell-contents");
    expect(h).not.toContain("여백");
    for (const old of ["topbar", "tabbar", "rail", "snav", "askbar"]) expect(h).not.toContain(`class="${old}`);
  });
  it("넓은 화면: 목차 단 · 본문 단 · OTTO 여백 단, 떠 있는 입력 없음. 세션 화면은 여백 단 없이", () => {
    const h = renderToStaticMarkup(
      <Frame route={route("#/today")} layout="wide" onBack={() => {}} contents={contents} margin={<p>여백</p>}>
        <p>지면</p>
      </Frame>,
    );
    expect(h).toContain("data-margin");
    expect(h).toContain('<nav class="shell-contents" aria-label="목차">');
    expect(h).toContain('<aside class="shell-margin" aria-label="OTTO">');
    expect(h).not.toContain("shell-desk--float");
    expect(h).not.toContain("shell-main__status");
    const s = renderToStaticMarkup(
      <Frame route={route("#/workshop/session/mbp/a1")} layout="wide" onBack={() => {}} contents={contents} margin={<p>여백</p>} bare>
        <p>세션</p>
      </Frame>,
    );
    expect(s).not.toContain("shell-margin");
    expect(s).toContain("data-session");
  });
  it("왼쪽 단(O-79): 큰 메뉴 다섯 → 자주 가는 줄 넷 → 지금 → 맨 아래 드물게 가는 둘", () => {
    const h = renderToStaticMarkup(contents);
    const links = (cls: string) => [...h.matchAll(new RegExp(`<a class="${cls}[^"]*" href="([^"]+)"[^>]*>(?:<span[^>]*>)?([^<]+)`, "g"))].map((m) => [m[2], m[1]]);
    const texts = (html: string, cls: string) => [...html.matchAll(new RegExp(`class="${cls}">([^<]+)`, "g"))].map((m) => m[1]);
    expect(texts(h, "shell-big__name")).toEqual(["OTTO", "ASIDE", "WORK", "LIVE", "TOOL"]);
    expect(links("shell-often__in")).toEqual([["오늘", hashOf("today")], ["계획", hashOf("plan")], ["대시보드", hashOf("records")], ["알림함", "#/inbox"]]);
    expect(links("shell-seldom")).toEqual([["자료실", "#/workshop/drafts"], ["설정", "#/settings"]]);
    const order = ["shell-big", "shell-often", "shell-picks", "shell-contents__dock", "shell-seldom"].map((c) => h.indexOf(`class="${c}"`));
    expect(order).toEqual([...order].sort((a, b) => a - b));
    for (const w of ["할 일 3 · 일정 2", "돌아볼 때", "새 알림 <b>2</b>", "승인 기다림 <b>1</b>", "도는 중 5분", "⌘K", "확인할 것 있음"]) expect(h).toContain(w);
    expect(h).not.toContain("나와 OTTO");
    // 켜진 줄은 하나
    expect(h.match(/aria-current="page"/g)).toHaveLength(1);
    // 볼 것이 없으면 묶음째 없다
    const empty = renderToStaticMarkup(<ContentsColumn here="talk" alerts={placeAlerts(none, { listening: true })} hashOf={hashOf as never} alert={false} />);
    expect(empty).not.toContain("shell-picks");
    // 둘째 줄은 지금 상태, 없으면 그 자리의 우리말 이름(O-91)
    expect(texts(empty, "shell-big__now")).toEqual(["대화", "맡긴 일", "작업 세션", "작은 도구"]);
    expect(empty).toMatch(/shell-big__ask--breathe"><span class="shell-big__asktext">듣는 중</);
    // 숫자 배지는 없다(O-93): 수는 상태 줄 안에만
    expect(h.match(/승인 기다림/g)).toHaveLength(1);
  });
  it("어느 줄이 켜지나: 자료실은 WORK 가 아니고, 주제 쪽은 기록, 문서는 아무 줄도 아니다", () => {
    const at = (x: string) => hereOf(route(x));
    expect(["#/otto", "#/workshop/session/m/1", "#/workshop/drafts/abcdef12", "#/pages/3", "#/records/money", "#/inbox", "#/tools/youtube", "#/settings/app", "#/doc/abcde12345"].map(at)).toEqual(["talk", "workshop", "library", "records", "records", "inbox", "tools", "settings", null]);
  });
  it("깊이 1 화면은 지면 안 「← 자리」 한 줄(세션처럼 제 머리를 그리면 없음)", () => {
    const h = renderToStaticMarkup(<Frame route={route("#/plan/review")} layout="phone" onBack={() => {}} />);
    expect(h).toContain("shell-back");
    expect(h).toContain("<span>계획</span>");
    // 기록장은 렌즈·줌도 한 지면(깊이 0)
    expect(renderToStaticMarkup(<Frame route={route("#/records/money/month/2026-12")} layout="phone" onBack={() => {}} />)).not.toContain("shell-back");
    expect(renderToStaticMarkup(<Frame route={route("#/records")} layout="phone" onBack={() => {}} />)).not.toContain("shell-back");
  });
  it("꼴 나눔: 700 아래 폰, 1100 아래 중간, 그 위 넓은", () => {
    expect([390, 699, 700, 1099, 1100, 1440].map(layoutOf)).toEqual(["phone", "phone", "mid", "mid", "wide", "wide"]);
  });
  it("자리 줄은 스크롤로 접지 않는다(O-46)", () => {
    // 틀에도 데스크에도 접힘 표시가 없다
    const h = renderToStaticMarkup(<Frame route={route("#/today")} layout="phone" onBack={() => {}} desk={<Desk line={fakeLine()} places={<p>자리</p>} onOpen={() => {}} />} />);
    expect(h).not.toContain("data-folded");
    expect(h).toContain("<p>자리</p>");
    const css = readFileSync(join(import.meta.dirname, "shell.css"), "utf8");
    expect(css).not.toContain("[data-folded]");
  });
  it("긴 영수증도 되돌리기는 화면 안(320·390): 데스크 위 칸이 minmax(0,1fr) 이고 글만 말줄임", () => {
    const css = readFileSync(join(import.meta.dirname, "shell.css"), "utf8");
    const above = css.match(/\.shell-desk__above \{[^}]*\}/)?.[0] ?? "";
    expect(above).toContain("grid-template-columns: minmax(0, 1fr)");
    const rec = css.match(/\.shell-desk__above > \.d-receipt--floating \{[^}]*\}/)?.[0] ?? "";
    expect(rec).toContain("min-width: 0");
    expect(rec).toContain("max-width: 100%");
    expect(css).toMatch(/\.shell-desk__above \.d-receipt__what > \.t-ui \{[^}]*text-overflow: ellipsis/);
    // 여백 단 OTTO 줄은 패인 홈(O-88)
    expect(css).toMatch(/\.shell-desk--dock \.shell-desk__card \{[^}]*background: var\(--paper-sunk\);[^}]*box-shadow: var\(--in\)/);
  });

  it("넓은 화면 CSS: 목차 단 264 · 여백 단 360(토큰 변수, 색 값 직접 쓰기 없음)", () => {
    const css = readFileSync(join(import.meta.dirname, "shell.css"), "utf8");
    expect(css).toContain("--contents-w: 264px");
    expect(css).toContain("--margin-w: 360px");
    expect(css).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(css).not.toMatch(/font-weight:(?!\s*(?:400|700|inherit)\b)/);
  });
});

describe("주소가 바뀌면 덮개를 닫는다(J4-6)", () => {
  /** 가짜 창: 주소와 hashchange·popstate 를 손으로 일으킨다 */
  const fakeWindow = (hash: string) => {
    const t = new EventTarget();
    const w = { t, hash, go: (h: string, ev: "hashchange" | "popstate" = "hashchange") => ((w.hash = h), t.dispatchEvent(new Event(ev))) };
    return w;
  };

  it("주소 열쇠: 앞 #/·끝 / 를 떼고, 빈 주소는 오늘", () => {
    expect(navKey("#/records")).toBe("records");
    expect(navKey("#/records/")).toBe("records");
    expect(navKey("")).toBe("today");
    expect(navKey("#/")).toBe("today");
    expect(navKey("#/today?thread=7")).toBe("today?thread=7");
  });

  it("찾기를 연 채 주소가 #/records 로 바뀌면(알림·결과 줄) 닫는다 — 같은 주소로 다시 쓴 것은 닫지 않는다", () => {
    const w = fakeWindow("#/today");
    let find = true;
    let me = true;
    const seen: [string, string][] = [];
    const off = watchNav(w.t, () => w.hash, (from, to) => {
      seen.push([from, to]);
      find = false;
      me = false;
    });
    w.go("#/today/");
    expect(find && me).toBe(true);
    w.go("#/records");
    expect(find).toBe(false);
    expect(me).toBe(false);
    expect(seen).toEqual([["today", "records"]]);
    off();
    find = true;
    w.go("#/plan");
    expect(find).toBe(true);
  });

  it("뒤로 가기(popstate)·조각만 바뀐 주소(#/records → #/records/money)도 닫는다", () => {
    const w = fakeWindow("#/records");
    let closed = 0;
    watchNav(w.t, () => w.hash, () => closed++);
    w.go("#/records/money");
    w.go("#/today", "popstate");
    // 같은 바뀜에 hashchange 가 뒤따라 와도 한 번만
    w.t.dispatchEvent(new Event("hashchange"));
    expect(closed).toBe(2);
  });

  it("찾기 결과의 기록 줄: 기록장 그 날의 주소로 가고, 기록장 줄 id 후보로 그 줄을 찾는다", () => {
    const today = "2026-12-09";
    expect(recordDayHash("2026-12-03", today)).toBe("#/records/all/day/2026-12-03");
    expect(recordDayHash(today, today)).toBe("#/records/all/day");
    expect(recordDayHash("", today)).toBe("#/records/all/day");
    const [it1] = recordItems([{ app: "ledger", label: "가계부", titleField: "memo", dateField: "date" }], {
      ledger: [{ id: 7, sourceLineId: null, extId: null, createdAt: "2026-12-03T03:00:00.000Z", updatedAt: "2026-12-03T03:00:00.000Z", memo: "동네 빵집 식빵", amount: 4500, date: "2026-12-03" } as never],
    }, today);
    expect(it1!.href).toBe("#/records/all/day/2026-12-03");
    expect(parseHash(it1!.href!).route).toMatchObject({ view: "tab", tab: "records", path: ["all", "day", "2026-12-03"] });
    expect(recordLineIds(it1!.id)).toEqual(["ledger:7", "money:7", "ledger-7"]);
    expect(recordLineIds("r:diary/3")).toEqual(["diary:3", "words:3", "diary-3"]);
    expect(recordLineIds("p:1")).toEqual([]);
    expect(revealSelector(["ledger:7", 'x"y'])).toBe('[data-entry="ledger:7"],[data-entry="x\\"y"]');
  });

  it("줄 보이기 요청은 창 사건으로 간다(빈 목록은 보내지 않는다)", () => {
    const t = new EventTarget();
    vi.stubGlobal("window", t);
    const got: unknown[] = [];
    t.addEventListener(REVEAL_EVENT, (e) => got.push((e as CustomEvent).detail));
    revealAfterNav([]);
    revealAfterNav(["ledger:7"]);
    expect(got).toEqual([["ledger:7"]]);
  });

  it("인주 물 CSS: data-entry 줄에만, 옆으로 넓힌 바탕은 box-shadow(괘선은 그대로)", () => {
    const css = readFileSync(join(import.meta.dirname, "shell.css"), "utf8");
    expect(css).toContain("[data-entry][data-reveal]");
    expect(css).toMatch(/@keyframes shell-reveal[\s\S]*box-shadow/);
  });
});

describe("상태 점 · 폰 「전체 메뉴」", () => {
  it("줄 = 이름 + 오른쪽 지금 값(연결은 낱말)", () => {
    const usage = { percent: 46, stage: "ok" as never, title: "", time: "14:05 기준", windows: [{ label: "5시간", text: "46%", stage: "ok" as never, percent: 46, resetAt: "오후 4:20", short: "16:20" }] };
    const h = renderToStaticMarkup(<MeRows conn="reconnecting" usage={usage} accounts={null} accountValue={null} newBuild googleReconnect={false} open="usage" onToggle={() => {}} onSearch={() => {}} onSettings={() => {}} onUpdate={() => {}} />);
    for (const w of ["새 버전이 있어요", "찾기", "연결", "끊김 · 다시 붙는 중", "사용량", "5시간 46%", "오후 4:20 초기화", "설정", "자료실"]) expect(h).toContain(w);
    expect(h).not.toContain("Claude 계정");
    // 대화는 하나(O-69) — 「지난 대화」 줄 없음
    expect(h).not.toContain("지난 대화");
  });
});

describe("살아 있는 요약(/api/today)", () => {
  it("할 일·일정 · 이번 주 n/m · 기록 빈 곳 · 승인 기다림 · 듣는 중", () => {
    const v = {
      events: [{ ended: false }, { ended: true }, { ended: false }],
      ladder: { todos: [{}, {}, {}], levels: [{ level: "week", count: 4, reached: 2 }], candidates: 0 },
      strip: { gaps: [{ app: "diary", label: "일기" }, { app: "meal", label: "식사" }, { app: "x", label: "운동" }], review: null },
      board: { projects: [{ id: "a", name: "조용", approvals: 0, folded: true }, { id: "b", name: "내것", approvals: 1, folded: false }, { id: "c", name: "움직임", approvals: 0, folded: false }], others: null },
      g2: { state: "listening", battery: null, talksToday: 2 },
    } as unknown as TodayView;
    const s = summariesOf(v);
    expect(s.lines).toEqual({ today: "할 일 3 · 일정 2", plan: "이번 주 2/4", records: "아직 일기 · 식사 외 1", errands: "", workshop: "승인 기다림 1", heard: "듣는 중" });
    expect(s.projects.map((p) => p.name)).toEqual(["내것", "움직임", "조용"]);
    expect(s.listening).toBe(true);
    expect(orderProjects([])).toEqual([]);
  });
});

describe("OTTO 여백 단 빈 상태", () => {
  it("오늘 OTTO 가 한 말만 새 것부터 셋, 마크다운 걷어냄", () => {
    const now = Date.parse("2026-12-09T03:00:00Z");
    const m = (id: string, at: string, content: string, role: "user" | "assistant" = "assistant") => ({ id, threadId: "t", role, content, status: "complete" as const, model: null, meta: null, createdAt: at });
    const w = todaysWords([m("0", "2026-12-08T10:00:00Z", "어제"), m("1", "2026-12-08T22:31:00Z", "**좋은 아침**이에요. 일정이 셋. 넷째 문장. 다섯째."), m("2", "2026-12-09T01:00:00Z", "나", "user")], now);
    expect(w).toEqual([{ id: "1", at: "07:31", text: "좋은 아침이에요. 일정이 셋. 넷째 문장." }]);
    expect(plainLead("- [링크](http://x) 하나")).toBe("링크 하나");
  });
});

describe("기록장 렌즈 약속(records/lens-types.ts)", () => {
  const lens = (id: string, order: number, hidden = false): LensDef => ({ id, label: id, grain: `--grain-${id}`, order, load: async () => [], Line: () => null, ...(hidden ? { hidden } : {}) });
  it("glob 결과를 order 차례로, 같은 id 는 하나", () => {
    expect(lensList({ "./lenses/b/lens.tsx": { default: lens("body", 2) }, "./lenses/m/lens.tsx": { default: lens("money", 1) }, "./lenses/m2/lens.tsx": { default: lens("money", 0) } }).map((l) => l.id)).toEqual(["money", "body"]);
  });
  it("전부 렌즈는 날짜·시각 새 것 먼저, 보관함은 섞지 않는다", () => {
    const e = (id: string, date: string, time?: string) => ({ id, lens: "x", date, title: id, raw: null, ...(time ? { time } : {}) });
    const out = mergeEntries([
      { lens: lens("money", 1), entries: [e("a", "2026-12-08", "09:00"), e("b", "2026-12-09", "08:00")] },
      { lens: lens("body", 2), entries: [e("c", "2026-12-09", "19:00")] },
      { lens: lens("vault", 9, true), entries: [e("v", "2026-12-09", "23:00")] },
    ]);
    expect(out.map((x) => x.id)).toEqual(["c", "b", "a"]);
  });
});

describe("자리 바꿈 전환(J5-2) — 본문 단 한 장이 통째로, 판 색이 넘어가면 --m-turn", () => {
  /** 가짜 문서: .shell 바탕색을 bg 로 돌려주고, startViewTransition 은 콜백을 바로 부른다 */
  function fakeDoc(bg: { now: string }, vt = true) {
    const attrs = new Map<string, string>();
    let done: () => void = () => {};
    const finished = new Promise<void>((r) => (done = r));
    const doc = {
      documentElement: {
        setAttribute: (k: string, v: string) => attrs.set(k, v),
        removeAttribute: (k: string) => attrs.delete(k),
      },
      querySelector: (s: string) => (s === ".shell" ? { bg } : null),
      ...(vt ? { startViewTransition: (f: () => void) => (f(), { finished }) } : {}),
    };
    vi.stubGlobal("document", doc);
    vi.stubGlobal("getComputedStyle", (el: { bg: { now: string } }) => ({ backgroundColor: el.bg.now }));
    return { attrs, done: () => done() };
  }

  it("판 색이 바뀌면 turn, 같거나 모르면 없음(순수)", () => {
    expect(placeVtMode("rgb(27, 25, 21)", "rgb(246, 242, 234)")).toBe("turn");
    expect(placeVtMode("rgb(246, 242, 234)", "rgb(246, 242, 234)")).toBeNull();
    expect(placeVtMode("", "rgb(246, 242, 234)")).toBeNull();
  });

  it("저녁판(먹지) → 계획(종이): 바뀐 뒤 색을 재서 <html data-vt=turn> 을 달고, 전환이 끝나면 뗀다", async () => {
    const bg = { now: "rgb(27, 25, 21)" };
    const { attrs, done } = fakeDoc(bg);
    let changed = false;
    placeTransition(() => {
      changed = true;
      bg.now = "rgb(246, 242, 234)";
    }, "today", "plan");
    expect(changed).toBe(true);
    expect(attrs.get(VT_ATTR)).toBe("turn");
    done();
    await new Promise((r) => setTimeout(r, 0));
    expect(attrs.has(VT_ATTR)).toBe(false);
  });

  it("같은 판 색끼리(밝은 오늘 → 계획)는 turn 이 아니다 · 같은 자리면 전환 없이 바로 바꾼다", () => {
    const { attrs } = fakeDoc({ now: "rgb(246, 242, 234)" });
    placeTransition(() => {}, "today", "plan");
    expect(attrs.has(VT_ATTR)).toBe(false);
    let n = 0;
    placeTransition(() => n++, "plan", "plan");
    expect(n).toBe(1);
  });

  it("View Transitions 가 없으면 바로 바꾼다", () => {
    fakeDoc({ now: "x" }, false);
    let n = 0;
    placeTransition(() => n++, "today", "plan");
    expect(n).toBe(1);
  });

  it("CSS: 본문 단이 제 바탕을 칠하고, 두 장을 plus-lighter 로 더하며, turn 은 --m-turn 제자리 페이드, 줄인 움직임은 120ms 페이드만", () => {
    const css = readFileSync(join(import.meta.dirname, "shell.css"), "utf8");
    // 스냅샷이 글만 든 투명 판이면 바탕 칠한 줄만 네모로 떴다 — 본문 단 자체가 --paper 한 장
    expect(css).toMatch(/\.shell-main \{[^}]*background: var\(--paper\);[^}]*view-transition-name: shell-main;/);
    expect(css).toMatch(/::view-transition-old\(shell-main\) \{[^}]*shell-vt-out var\(--m-settle\)[^}]*mix-blend-mode: plus-lighter/);
    expect(css).toMatch(/::view-transition-new\(shell-main\) \{[^}]*shell-vt-in var\(--m-settle\)[^}]*mix-blend-mode: plus-lighter/);
    // 판 색이 넘어갈 때: 뿌리·데스크도 같은 --m-turn, 본문 단은 어긋남 없이 페이드
    expect(css).toMatch(/:root\[data-vt="turn"\]::view-transition-group\(\*\),[^{]*::view-transition-new\(shell-desk\) \{[^}]*animation-duration: var\(--m-turn-d\);[^}]*animation-timing-function: var\(--m-turn-e\)/);
    expect(css).toMatch(/:root\[data-vt="turn"\]::view-transition-old\(shell-main\) \{[^}]*shell-vt-fade-out var\(--m-turn\)/);
    expect(css).toMatch(/:root\[data-vt="turn"\]::view-transition-new\(shell-main\) \{[^}]*d-fade var\(--m-turn\)/);
    expect(css).toMatch(/@keyframes shell-vt-fade-out \{\s*to \{ opacity: 0; \}/);
    // 줄인 움직임: 이름 붙은 규칙까지 모두 120ms 페이드(이동 없음)
    const reduce = css.slice(css.indexOf("/* 줄인 움직임: 이동 없이 120ms 페이드만"));
    for (const n of ["*", "root", "shell-main", "shell-desk"]) {
      expect(reduce).toContain(`:root[data-vt="turn"]::view-transition-old(${n})`);
      expect(reduce).toContain(`::view-transition-new(${n})`);
    }
    expect(reduce).toMatch(/::view-transition-old\(shell-desk\) \{\s*animation: shell-vt-fade-out var\(--m-quick-d\) linear both;/);
    expect(reduce).toMatch(/::view-transition-new\(shell-desk\) \{\s*animation: d-fade var\(--m-quick-d\) linear both;/);
    expect(reduce).toMatch(/::view-transition-group\(\*\),[^{]*\{\s*animation: none;/);
  });
});

describe("늘 보이는 사용량(O-40)", () => {
  const m = (percent: number, stage: "ok" | "warn") => ({ percent, stage, text: "5시간 42% · 7일 61%", reset: "초기화 17:20 · 목 9:00", short: "5시간 84%", title: "사용량 5시간 42%, 17:20 초기화", windows: [{ label: "5시간", text: "42%", percent: 42, stage: "ok" as const, reset: "17:20" }, { label: "7일", text: `${percent}%`, percent, stage, reset: "목 9:00" }] });
  it("목차 단 한 줄: 작업실 사용량으로, 막대 폭 = 높은 쪽, 80% 넘으면 data-high", () => {
    const h = renderToStaticMarkup(<UsageLine m={m(61, "ok")} />);
    expect(h).toContain('href="#/workshop/usage"');
    expect(h).toContain("scaleX(0.61)");
    expect(h).toContain("17:20 초기화");
    for (const at of ["17:20", "목 9:00"]) expect(h).toContain(`shell-use__reset">${at}<`);
    // 모르면 빈 홈을 그리지 않는다(O-93)
    expect(renderToStaticMarkup(<UsageLine m={{ ...m(0, "ok"), stage: "unknown", percent: null, windows: [] }} />)).toBe("");
    expect(h).not.toContain("data-high");
    expect(renderToStaticMarkup(<UsageLine m={m(84, "warn")} />)).toContain("data-high");
  });
  it("폰 데스크 괘선: 평소 한마디 없음, 높을 때만 「5시간 84%」", () => {
    expect(renderToStaticMarkup(<DeskUsage m={m(61, "ok")} />)).not.toContain("5시간 84%");
    expect(renderToStaticMarkup(<DeskUsage m={m(61, "ok")} />)).toContain("inset(0 39% 0 0)");
    expect(renderToStaticMarkup(<DeskUsage m={m(84, "warn")} />)).toContain("5시간 84%");
  });
  it("폰 데스크 괘선: 평소엔 보기만(누름 칸 없음), 높을 때만 한마디가 작업실 사용량 링크(O-49)", () => {
    expect(renderToStaticMarkup(<DeskUsage m={m(61, "ok")} />)).not.toContain("href=");
    expect(renderToStaticMarkup(<DeskUsage m={m(84, "warn")} />)).toContain('href="#/workshop/usage"');
  });
});
