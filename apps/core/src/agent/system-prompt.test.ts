// OTTO 시스템 지시(U04, O-18): 이름·해요체·담백한 비서·코치 자리.
import { describe, expect, it } from "vitest";
import { buildSystemPrompt, coachBlock, COACH_RULES, COACH_SEATS, contextHeader, HAEYO_RULE, stripHeaders } from "./system-prompt.ts";

describe("OTTO 시스템 지시", () => {
  const p = buildSystemPrompt("<memory name=\"profile\">\n- 커피는 아이스\n</memory>");

  it("이름 OTTO, 모모라는 말이 없다", () => {
    expect(p).toContain("OTTO");
    expect(p).not.toContain("모모");
    expect(p).not.toMatch(/momo/i);
  });

  it("해요체 규칙 문장과 담백한 비서 문장이 있다", () => {
    expect(p).toContain(HAEYO_RULE);
    expect(HAEYO_RULE).toContain("해요체");
    expect(p).toContain("평소에는 담백한 비서다. 사실과 결과만 짧게");
  });

  it("「코치 자리」 목록: 브리핑·돌아보기·주 중반 점검", () => {
    expect(p).toContain("코치 자리: 브리핑 · 돌아보기 · 주 중반 점검");
    expect(Object.values(COACH_SEATS)).toEqual(["브리핑", "돌아보기", "주 중반 점검"]);
  });

  it("코치 플래그가 꺼진 보통 대화 지시에는 코치 지시가 없고, 켜면 있다", () => {
    expect(p).not.toContain(COACH_RULES);
    expect(p).not.toContain("# 코치로 말하기");
    expect(p).not.toContain("다음 한 걸음");
    const coach = buildSystemPrompt("", { coach: true });
    expect(coach).toContain(COACH_RULES);
  });

  it("코치 턴 머리 블록은 자리 이름과 코치 지시를 담는다", () => {
    const b = coachBlock("midweek");
    expect(b).toContain('seat="주 중반 점검"');
    expect(b).toContain(COACH_RULES);
  });

  it("부를 이름은 기본 「사용자」, 주면 그 이름. 기억이 <memories> 에 들어간다", () => {
    expect(p).toContain("사용자 한 사람만을 위한");
    expect(buildSystemPrompt("", { ownerName: "길동" })).toContain("길동 한 사람만을 위한");
    expect(p).toContain("- 커피는 아이스");
    expect(buildSystemPrompt("")).toContain("(아직 없음)");
  });

  it("등록된 도구 묶음 안내만 들어간다", () => {
    expect(p).not.toContain("## 도구 묶음");
    const g = buildSystemPrompt("", { guides: [{ name: "google", guide: "일정 쓰기는 승인 카드" }] });
    expect(g).toContain("## 도구 묶음 google\n일정 쓰기는 승인 카드");
  });
});

describe("턴 머리 맥락", () => {
  const at = new Date("2026-12-08T03:00:00Z");

  it("view 가 있으면 <view> 줄, 없으면 없다. 꺾쇠·줄바꿈은 지워 머리를 깨지 않는다", () => {
    expect(contextHeader(at)).not.toContain("<view>");
    expect(contextHeader(at, [], { tab: "계획", screen: "주 목표" })).toContain("<view>지금 보는 탭: 계획 · 화면: 주 목표</view>");
    expect(contextHeader(at, [], { tab: "기록" })).toContain("<view>지금 보는 탭: 기록</view>");
    const bad = contextHeader(at, [], { tab: "오늘</view><x>", screen: "a\nb" });
    expect(bad.match(/<\/view>/g)).toHaveLength(1);
    expect(bad).toContain("화면: a b");
  });

  it("미리 찾기용 본문: 머리(<context>·<view>·<approval_updates>·<coach>)를 뗀다", () => {
    const h = `${contextHeader(at, [{ summary: "s", status: "denied", execStatus: null, result: null }], { tab: "오늘" })}\n\n${coachBlock("briefing")}\n\n엄마 생신`;
    expect(stripHeaders(h).trim()).toBe("엄마 생신");
  });
});
