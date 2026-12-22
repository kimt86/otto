// 세션 바꾸기(2026-12-10 「다른 프로젝트 세션으로 바로 이동」): 줄 차례 · 찾기 · 머리 이름 단추 · 넓은 화면 팝오버
import { act } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import { installMiniDom, type MiniElement } from "../design/mini-dom.ts";
import { SessionHeader } from "./session-header.tsx";
import { markOf, SessionSwitch, switchRows, SWITCH_LIMIT } from "./session-switch.tsx";
import { ses } from "./test-fixtures.ts";

const now = Date.parse("2026-10-21T02:00:00Z");
const at = (h: number) => new Date(now - h * 3600_000).toISOString();

describe("switchRows", () => {
  const listed = [
    ses("old-run", "waiting_input", { updatedAt: at(5), cwd: "/p/run-crew" }),
    ses("ask", "needs_attention", { updatedAt: at(9), cwd: "/p/otto" }),
    ses("work", "working", { updatedAt: at(1), cwd: "/p/otto", lastMessage: "타입 검사 도는 중" }),
    ses("card", "waiting_input", { updatedAt: at(20), cwd: "/p/momo" }),
  ];
  const pending = new Map([["mbp/card", 1]]);

  it("질문·승인 카드를 기다리는 세션이 맨 위(O-68), 그다음 최근 순. 프로젝트를 가리지 않는다. 점은 사실(승인 기다림·도는 중·쉬는 중)", () => {
    const rows = switchRows(listed, null, pending, now, "", "mbp/work");
    expect(rows.map((r) => r.key)).toEqual(["mbp/ask", "mbp/card", "mbp/work", "mbp/old-run"]);
    expect(rows.map((r) => r.mark)).toEqual(["ask", "ask", "working", "rest"]);
    expect(rows.map((r) => r.asking)).toEqual(["approval", "approval", null, null]);
    // 카드 종류를 알면 그 낱말(질문)
    expect(switchRows(listed, null, pending, now, "", null, new Map([["mbp/card", "question" as const]])).find((r) => r.key === "mbp/card")!.asking).toBe("question");
    expect(rows[2]).toMatchObject({ project: "otto", last: "타입 검사 도는 중", when: "1시간", current: true, href: "#/workshop/session/mbp/work" });
  });
  it("/recent 답(오래된·끝난 세션)과 합치고 같은 세션은 App 목록 값으로 한 번", () => {
    const found = [ses("ended-3d", "ended", { updatedAt: at(72) }), ses("work", "waiting_input", { updatedAt: at(30) })];
    const rows = switchRows(listed, found, new Map(), now, "", null);
    expect(rows.map((r) => r.key)).toEqual(["mbp/ask", "mbp/work", "mbp/old-run", "mbp/card", "mbp/ended-3d"]);
    expect(rows.find((r) => r.key === "mbp/work")!.mark).toBe("working");
    expect(rows.at(-1)!.mark).toBe("ended");
  });
  it("찾기 글자가 있으면 App 목록은 맞는 것만 더한다. 줄은 최대 50", () => {
    expect(switchRows(listed, [], new Map(), now, "run-crew", null).map((r) => r.key)).toEqual(["mbp/old-run"]);
    const many = Array.from({ length: 70 }, (_, i) => ses(`s${i}`, "ended", { updatedAt: at(i) }));
    expect(switchRows([], many, new Map(), now, "", null)).toHaveLength(SWITCH_LIMIT);
  });
  it("오류로 멈춘 세션은 「오류」 점(승인 기다림과 가름)", () => {
    expect(markOf(ses("e", "error"), 0)).toBe("error");
    expect(markOf(ses("d", "done"), 0)).toBe("rest");
  });
});

describe("머리 이름 단추", () => {
  const head = (onSwitch?: () => void, layout: "narrow" | "wide" = "narrow") =>
    renderToStaticMarkup(
      <SessionHeader session={ses("a1", "waiting_input", { name: "기록 화면 시안" })} now={now} layout={layout} back={layout === "narrow"} showHost={false} sendable onBack={() => {}} onInterrupt={() => {}} onMore={() => {}} onSwitch={onSwitch} />,
    );
  it("onSwitch 가 있으면 세션 이름이 「세션 바꾸기」 단추(넓은 화면은 ⌘K 안내), 없으면 글자만", () => {
    expect(head(() => {})).toMatch(/<h1 class="ccs-head__name"[^>]*><button type="button" class="ccs-head__switch" aria-haspopup="dialog" aria-expanded="false" aria-label="기록 화면 시안 — 세션 바꾸기" title="세션 바꾸기">/);
    expect(head(() => {}, "wide")).toContain('title="세션 바꾸기 (⌘K)"');
    expect(head()).not.toContain("ccs-head__switch");
  });
});

describe("SessionSwitch 넓은 화면", () => {
  it("열리면 찾기 칸 + 상태 점 + 이름 + 「프로젝트 · 마지막 한 줄」, 닫혀 있으면 아무것도 없다", () => {
    const props = { narrow: false, current: "mbp/b", sessions: [ses("a", "needs_attention", { name: "기록 화면 시안" }), ses("b", "working", { name: "main" })], pendingBySession: new Map(), now, onClose: () => {}, onError: () => {} };
    const html = renderToStaticMarkup(<SessionSwitch open {...props} />);
    expect(html).toContain('role="dialog" aria-label="세션 바꾸기"');
    expect(html).toContain('placeholder="세션·프로젝트 찾기"');
    expect([...html.matchAll(/ccs-switch__dot--(\w+)" role="img" aria-label="([^"]+)"/g)].map((m) => [m[1], m[2]])).toEqual([
      ["ask", "승인 기다림"],
    ]);
    // 도는 세션은 점 대신 도는 고리 + 줄 강조(O-78)
    expect(html).toMatch(/class="run-hl"[^]*class="run-ring ccs-switch__ring"[^>]*aria-label="도는 중"/);
    expect(html).toContain('<span class="ccs-switch__when">지금</span>');
    expect(html).toContain('<span class="ccs-switch__proj">otto</span> · 아직 대화가 없습니다');
    expect(renderToStaticMarkup(<SessionSwitch open={false} {...props} />)).toBe("");
  });
});

// 2026-12-11 「⌘K 뒤 키보드로 찾기·화살표가 안 된다」: 팝오버는 자리를 재기 전 visibility: hidden 인데 그때 찾기 칸에 focus() 를 불러
// 브라우저가 무시했다(headless Chrome 에서 activeElement 가 BODY 로 남음). 아래 시험의 focus 는 브라우저처럼 숨긴 조상이 있으면 먹지 않는다.
describe("SessionSwitch 넓은 화면 키보드(⌘K 뒤)", () => {
  type El = MiniElement & { style: Record<string, string> };
  const g = globalThis as Record<string, unknown>;
  let undo: Array<() => void> = [];
  afterEach(() => {
    for (const f of undo.reverse()) f();
    undo = [];
  });
  const findCls = (n: unknown, cls: string): El | null => {
    const el = n as El;
    if (el.nodeType === 1 && el.className.split(" ").includes(cls)) return el;
    for (const c of el.childNodes ?? []) {
      const f = findCls(c, cls);
      if (f) return f;
    }
    return null;
  };
  async function mount() {
    const dom = installMiniDom();
    undo.push(dom.restore);
    const proto = Object.getPrototypeOf(dom.doc.body) as { focus: () => void; querySelector?: () => null };
    const plain = proto.focus;
    proto.querySelector = () => null; // 줄 굴리기(scrollIntoView)는 여기서 보지 않는다
    undo.push(() => delete proto.querySelector);
    proto.focus = function (this: El) {
      for (let x: El | null = this; x; x = x.parentNode as El | null) if (x.style?.visibility === "hidden") return;
      plain.call(this);
    };
    undo.push(() => (proto.focus = plain));
    (dom.doc as unknown as { querySelector: () => null }).querySelector = () => null;
    const saved = { fetch: g.fetch, location: g.location };
    g.fetch = () => new Promise(() => {});
    g.location = { hash: "#/workshop/session/mbp/a" };
    undo.push(() => Object.assign(g, saved));
    let closed = 0;
    const sessions = [ses("a", "working", { name: "지금 세션", updatedAt: at(1) }), ses("b", "waiting_input", { name: "둘째", updatedAt: at(2) }), ses("c", "waiting_input", { name: "셋째", updatedAt: at(3) })];
    const root = createRoot(dom.doc.body as unknown as HTMLElement);
    await act(async () => root.render(<SessionSwitch open narrow={false} current="mbp/a" sessions={sessions} pendingBySession={new Map()} now={now} onClose={() => (closed += 1)} onError={() => {}} />));
    undo.push(() => void act(() => root.unmount()));
    const key = async (k: string, extra: Record<string, unknown> = {}) => {
      const e = { type: "keydown", key: k, target: dom.doc.activeElement, isComposing: false, keyCode: 0, metaKey: false, ctrlKey: false, altKey: false, defaultPrevented: false, preventDefault() { e.defaultPrevented = true; }, stopImmediatePropagation() {}, ...extra };
      await act(async () => void (g.window as { dispatchEvent: (e: unknown) => void }).dispatchEvent(e));
      return e;
    };
    return { dom, key, closed: () => closed, input: findCls(dom.doc.body, "ccs-switch__find")!, pop: findCls(dom.doc.body, "ccs-switch-pop")! };
  }

  it("열리면 팝오버가 보이게 된 뒤 찾기 칸에 초점이 간다(숨긴 채 focus 하지 않는다)", async () => {
    const m = await mount();
    expect(m.pop.style.visibility ?? "").not.toBe("hidden");
    expect(m.dom.doc.activeElement).toBe(m.input);
  });

  it("초점이 팝오버 밖이어도 ↓ ↓ Enter 로 셋째 세션에 간다 · 글자는 찾기 칸으로 초점을 옮긴다 · 한글 조합 중 키는 건드리지 않는다", async () => {
    const m = await mount();
    m.input.blur();
    expect(m.dom.doc.activeElement).toBe(m.dom.doc.body);
    const typed = await m.key("s");
    expect(m.dom.doc.activeElement).toBe(m.input);
    expect(typed.defaultPrevented).toBe(false); // 글자는 찾기 칸에 그대로 들어가야 한다
    m.input.blur();
    const composing = await m.key("ArrowDown", { isComposing: true, keyCode: 229 });
    expect(composing.defaultPrevented).toBe(false);
    expect((await m.key("ArrowDown")).defaultPrevented).toBe(true);
    expect(m.dom.doc.activeElement).toBe(m.input);
    m.input.blur();
    await m.key("ArrowDown");
    m.input.blur();
    await m.key("Enter");
    expect((g.location as { hash: string }).hash).toBe("#/workshop/session/mbp/c");
    expect(m.closed()).toBe(1);
  });
});
