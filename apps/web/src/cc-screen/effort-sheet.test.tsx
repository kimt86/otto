// 코드 세션 effort 바꾸기(2026-11-12): 머리의 지금 effort 글자 · 시트(그 세션만, 다섯 단계) · 못 바꾸는 까닭
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { EffortSheet } from "./effort-sheet.tsx";
import { SessionHeader } from "./session-header.tsx";
import { ses } from "./test-fixtures.ts";

const head = (s = ses("a1", "waiting_input", { model: "Opus 5.5", effort: "high" })) =>
  renderToStaticMarkup(
    <SessionHeader session={s} now={Date.parse("2026-10-21T02:00:00Z")} layout="wide" back={false} showHost={false} sendable infoOpen={false} onBack={() => {}} onInfo={() => {}} onInterrupt={() => {}} onMore={() => {}} onSettings={() => {}} />,
  );

describe("머리의 지금 effort(2026-11-12 리디자인 A ② — 모델 묶음 안, 12-03 리디자인 8)", () => {
  it("요약에 모델 뒤 「effort high」, 모르면 없음, 끝난 세션도 없음", () => {
    expect(head()).toMatch(/>Opus 5\.5<\/button><button type="button" class="ccs-head__set ccs-head__part ccs-head__part--b"[^>]*>effort high<\/button>/);
    expect(head(ses("a1", "waiting_input"))).not.toContain("ccs-head__part--b");
    expect(head(ses("a1", "ended", { effort: "high" }))).not.toContain("effort high");
  });
});

describe("effort 바꾸기 시트", () => {
  const sheet = (s = ses("a1", "waiting_input", { model: "Fable 5.2", effort: "medium" }), ocOn = false) =>
    renderToStaticMarkup(<EffortSheet open s={s} ocOn={ocOn} onClose={() => {}} onChanged={() => {}} onError={() => {}} />);
  const items = (h: string) => [...h.matchAll(/<button type="button" class="ui-sheet-item"( disabled="")?[^>]*>[\s\S]*?ui-sheet-item__label">([^<]+)</g)].map((m) => [m[2], !!m[1]]);
  it("다섯(low~max), 지금 단계 줄은 「· 지금」으로 막힘, 이 세션만 안내", () => {
    const h = sheet();
    expect(items(h)).toEqual([
      ["low", false],
      ["medium, 지금", true],
      ["high", false],
      ["xhigh", false],
      ["max", false],
    ]);
    expect(h).toContain("지금 medium, Fable 5.2, 이 세션만 바뀝니다");
    expect(h).toContain("다음에 보내는 글부터");
  });
  it("못 바꾸면 까닭 한 줄과 모든 줄 막힘(일하는 중·opencode)", () => {
    const w = sheet(ses("a1", "working", { effort: "high" }));
    expect(w).toContain("일하는 중이라 지금은 바꿀 수 없습니다");
    expect(items(w).every(([, d]) => d)).toBe(true);
    expect(sheet(undefined, true)).toContain("opencode 로 이어 하는 중이라 Claude Code effort 를 바꿀 수 없습니다");
  });
});
