// J1-2 다듬기: 옆 판 「터미널」 빈 상태와 「정보」 세션 이름 줄의 마크업
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { TerminalTab } from "./terminal-tab.tsx";
import { infoName } from "./side-panel.tsx";
import { ses } from "./test-fixtures.ts";

describe("터미널 렌즈 빈 상태", () => {
  const draw = (blocked: string | null) =>
    renderToStaticMarkup(<TerminalTab host="h" sessionId={`s-${blocked ?? "open"}`} blocked={blocked} onBackToChat={() => {}} onPopOut={() => {}} onError={() => {}} />);
  it("작은 장(Chapter) 하나 — 아이콘 없이 해요체 글 + 낱말만 든 「터미널 열기」", () => {
    const h = draw(null);
    expect(h).toContain("ccs-term ccs-term--empty");
    expect(h).toContain("d-chapter d-chapter--small");
    expect(h).toContain("새 셸을 열어요");
    expect(h).not.toContain("엽니다");
    expect(h).not.toContain("<svg");
    expect(h).toMatch(/class="d-button"[^>]*><span>터미널 열기<\/span>/);
  });
  it("열 수 없으면 까닭 한 줄(해요체), 단추 없음", () => {
    const h = draw("세션이 끝났어요.");
    expect(h).toContain("터미널을 열 수 없어요. 세션이 끝났어요.");
    expect(h).not.toContain("d-button");
    expect(h).not.toContain("<svg");
  });
});

describe("정보 렌즈 세션 이름 줄", () => {
  it("워크스페이스와 세션 이름 사이 빗금은 하나", () => {
    const s = ses("x", "working", { cwd: "/Users/demo/Projects/otto-ui", title: "기록 화면 시안" });
    const name = infoName(s);
    expect((name.match(/\//g) ?? []).length).toBeLessThanOrEqual(1);
    expect(name).not.toContain("/ /");
  });
});
