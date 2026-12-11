// 세션 바꾸기(2026-12-10 「다른 프로젝트 세션으로 바로 이동」): 줄 차례 · 찾기 · 머리 이름 단추 · 넓은 화면 팝오버
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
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

  it("최근 순만 — 승인 기다림을 끌어올리지 않는다(O-30), 프로젝트를 가리지 않는다. 점은 사실(승인 기다림·도는 중·쉬는 중)", () => {
    const rows = switchRows(listed, null, pending, now, "", "mbp/work");
    expect(rows.map((r) => r.key)).toEqual(["mbp/work", "mbp/old-run", "mbp/ask", "mbp/card"]);
    expect(rows.map((r) => r.mark)).toEqual(["working", "rest", "ask", "ask"]);
    expect(rows[0]).toMatchObject({ project: "otto", last: "타입 검사 도는 중", when: "1시간", current: true, href: "#/workshop/session/mbp/work" });
  });
  it("/recent 답(오래된·끝난 세션)과 합치고 같은 세션은 App 목록 값으로 한 번", () => {
    const found = [ses("ended-3d", "ended", { updatedAt: at(72) }), ses("work", "waiting_input", { updatedAt: at(30) })];
    const rows = switchRows(listed, found, new Map(), now, "", null);
    expect(rows.map((r) => r.key)).toEqual(["mbp/work", "mbp/old-run", "mbp/ask", "mbp/card", "mbp/ended-3d"]);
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
      ["working", "도는 중"],
    ]);
    expect(html).toContain('<span class="ccs-switch__when">지금</span>');
    expect(html).toContain('<span class="ccs-switch__proj">otto</span> · 아직 대화가 없습니다');
    expect(renderToStaticMarkup(<SessionSwitch open={false} {...props} />)).toBe("");
  });
});
