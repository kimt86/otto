// 코드 세션 권한 모드(2026-11-10): 머리의 지금 모드(auto 아니면 노랑 「auto 꺼짐」) · 시트 · 못 바꾸는 까닭
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { modeBlock, ModeChoices, modeChipText } from "./mode-sheet.tsx";
import { SessionHeader } from "./session-header.tsx";
import { choiceLines, ses } from "./test-fixtures.ts";
import type { PermissionMode } from "@otto/shared/cc-mode";

const head = (mode: PermissionMode | null, s = ses("a1", "working")) =>
  renderToStaticMarkup(
    <SessionHeader session={s} now={Date.parse("2026-10-21T02:00:00Z")} layout="wide" back={false} showHost={false} sendable infoOpen={false} onBack={() => {}} onInfo={() => {}} onInterrupt={() => {}} onMore={() => {}} mode={mode} onSettings={() => {}} />,
  );

describe("머리의 권한 모드(2026-11-12 리디자인 A ② — 한 줄 요약 안)", () => {
  it("auto 는 조용히 「auto」, 아니면 노랑 「수동(auto 꺼짐)」, 못 읽었으면 없음, 끝난 세션은 없음", () => {
    expect(head("auto")).toMatch(/class="ccs-head__set ccs-head__part ccs-head__part--b"[^>]*>auto<\/button>/);
    expect(head("default")).toMatch(/class="ccs-head__set ccs-head__part ccs-head__part--b ccs-head__part--warn"[^>]*>수동\(auto 꺼짐\)<\/button>/);
    expect(head(null)).not.toContain("auto");
    expect(head("auto", ses("a1", "ended"))).not.toContain(">auto<");
    expect(modeChipText("acceptEdits")).toBe("편집 자동 허용(auto 꺼짐)");
  });
});

describe("권한 모드 시트", () => {
  it("넷(자동·수동·편집 자동 허용·계획), 지금 모드 줄은 「지금」으로 막힘, 「auto 인데도 묻는 때」 안내", () => {
    const h = renderToStaticMarkup(<ModeChoices s={ses("a1", "working")} mode="default" onPick={() => {}} />);
    expect(choiceLines(h)).toEqual([
      ["자동(auto)", false, ""],
      ["수동", true, "지금"],
      ["편집 자동 허용", false, ""],
      ["계획", false, ""],
    ]);
    expect(h).toContain("연속 3번·한 세션 20번");
    expect(h).toContain("이 세션만 바꿔요");
    expect(h).not.toContain("ui-callout");
    // 지금 모드를 못 읽었으면 그렇다고 한 줄
    expect(renderToStaticMarkup(<ModeChoices s={ses("a1", "working")} mode={null} onPick={() => {}} />)).toContain("화면을 아직 못 읽어 몰라요");
  });
  it("Shift+Tab 으로 못 가는 계획 모드: 까닭과 「다시 열어 계획 모드로」", () => {
    const at = (onReopen?: () => void) => renderToStaticMarkup(<ModeChoices s={ses("a1", "waiting_input")} mode="auto" problem="까닭" onPick={() => {}} onReopen={onReopen} />);
    expect(at()).not.toContain("다시 열어");
    expect(at(() => {})).toMatch(/다시 열어 계획 모드로.*대화는 남습니다.*role="alert"[^>]*>까닭/);
  });
  it("못 바꾸는 까닭: 일하는 중은 된다, 답 기다림·보기 전용·relay 끊김·끝남은 막음", () => {
    expect(modeBlock(ses("a", "working"))).toBeNull();
    expect(modeBlock(ses("a", "waiting_input"))).toBeNull();
    expect(modeBlock(ses("a", "needs_attention"))).toContain("답을 기다리는 중");
    expect(modeBlock(ses("a", "waiting_input", { viaHerdr: false }))).toContain("보기 전용");
    expect(modeBlock(ses("a", "waiting_input", { hostConnected: false }))).toContain("relay");
    expect(modeBlock(ses("a", "ended"))).toContain("끝난");
  });
});
