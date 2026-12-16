// 모델 지시문의 주인 이름·신상(F2-1): 지시문은 owner(cfg.ownerName — OTTO_OWNER_NAME, 기본 「사용자」)와
// profile(cfg.ownerProfile — OTTO_OWNER_PROFILE, 기본 빈 글)을 받는다. 이름을 안 주면 「사용자」로 조사까지 맞고(「사용자가」),
// 신상이 비면 신상 문장이 지시에 없다. 시험 이름·신상은 가짜(「가짜민준」).
import { describe, expect, it } from "vitest";
import { decisionHead, findDecisions } from "../cc/decisions.ts";
import { loadConfig } from "../config.ts";
import { summarySystem } from "../talk-insights.ts";
import { notesSystem } from "./live-notes.ts";
import { recapSystem } from "./recap.ts";

const OWNER = "가짜민준"; // 받침 있음 → 「가짜민준이」
const PROFILE = "가짜 신상 문장이다. 시험용이다.";

/** 기본값에서 틀린 조사(「사용자이 」·「사용자은」·「사용자을」)가 없다 */
const noBadJosa = (s: string) => {
  expect(s).not.toMatch(/사용자이[\s,.(]/);
  expect(s).not.toMatch(/사용자[은을과]/);
};

describe("설정", () => {
  it("OTTO_OWNER_NAME 없으면 「사용자」, OTTO_OWNER_PROFILE 없으면 빈 글 — 앞뒤 공백은 뺀다", () => {
    const d = loadConfig({});
    expect(d.ownerName).toBe("사용자");
    expect(d.ownerProfile).toBe("");
    const c = loadConfig({ OTTO_OWNER_NAME: ` ${OWNER} `, OTTO_OWNER_PROFILE: ` ${PROFILE} ` });
    expect(c.ownerName).toBe(OWNER);
    expect(c.ownerProfile).toBe(PROFILE);
  });
});

describe("지시문 — 이름을 안 주면 「사용자」(조사까지)", () => {
  const all = () => [
    summarySystem(),
    recapSystem(),
    notesSystem(),
  ];
  it("모든 지시문에 「사용자」가 들어가고 틀린 조사가 없다", () => {
    for (const s of all()) {
      expect(s).toContain("사용자");
      noBadJosa(s);
    }
  });
  it("빈 이름·공백 이름도 「사용자」", () => {
    expect(recapSystem("  ")).toBe(recapSystem());
  });
});

describe("지시문 — owner 를 바꿔 넣으면 그 이름이 들어간다", () => {
  const cases: [string, (o: string) => string][] = [
    ["summarySystem", (o) => summarySystem(o)],
    ["recapSystem", (o) => recapSystem(o)],
    ["notesSystem", (o) => notesSystem(o)],
  ];
  for (const [name, f] of cases) {
    it(name, () => {
      const s = f(OWNER);
      expect(s).toContain(OWNER);
      expect(s).not.toContain("사용자");
    });
  }
});

describe("신상 문장(OTTO_OWNER_PROFILE)", () => {
  it("비면 지시에 신상 문장이 없다", () => {
    for (const s of [summarySystem(), summarySystem(OWNER, ""), summarySystem(OWNER, "   ")]) {
      expect(s).not.toContain("에 대해:");
      expect(s).not.toContain(PROFILE);
    }
    // 신상이 아닌 일반 규칙은 남는다
    expect(summarySystem()).toContain("대개 손님 쪽");
  });
  it("있으면 그 글이 주인 이름과 함께 한 줄로 들어간다", () => {
    expect(summarySystem(OWNER, PROFILE)).toContain(`안경 주인(${OWNER})에 대해: ${PROFILE}`);
    expect(summarySystem(OWNER, PROFILE).split("\n")).toHaveLength(summarySystem(OWNER).split("\n").length + 1);
  });
});

describe("cc 결정 칸 머리 — 「사용자」 + 설정 이름", () => {
  const msg = (head: string) => `작업을 마쳤습니다.\n\n## ${head}\n1. 지금 배포할까요? 추천은 지금 배포입니다.\n`;
  it("기본은 「사용자」만", () => {
    expect(decisionHead().test("사용자가 답해야 하는 것")).toBe(true);
    expect(decisionHead().test(`${OWNER} 결정이 필요한 것`)).toBe(false);
    expect(findDecisions(msg("사용자 결정이 필요한 것"))).toHaveLength(1);
    expect(findDecisions(msg(`${OWNER}이 답해야 하는 것`))).toEqual([]);
  });
  it("owner 를 주면 그 이름으로 쓴 칸도 받는다(「사용자」 칸도 그대로)", () => {
    expect(decisionHead(OWNER).test(`${OWNER}이 답해야 하는 것`)).toBe(true);
    expect(decisionHead(OWNER).test(`${OWNER}님이 정할 것`)).toBe(true);
    expect(decisionHead(OWNER).test("사용자 결정이 필요한 것")).toBe(true);
    expect(findDecisions(msg(`${OWNER} 결정이 필요한 것`), OWNER)).toHaveLength(1);
    // 정규식 글자는 가린다
    expect(decisionHead("a.b").test("axb 결정이 필요한 것")).toBe(false);
  });
});
