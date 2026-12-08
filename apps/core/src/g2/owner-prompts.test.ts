// 모델 지시문의 주인 이름·신상(F2-1): 지시문은 owner(cfg.ownerName — OTTO_OWNER_NAME, 기본 「사용자」)와
// profile(cfg.ownerProfile — OTTO_OWNER_PROFILE, 기본 빈 글)을 받는다. 이름을 안 주면 「사용자」로 조사까지 맞고(「사용자가」),
// 신상이 비면 신상 문장이 지시에 없다. 시험 이름·신상은 가짜(「가짜민준」 — 받침 있음, 「가짜하나」 — 받침 없음).
import { describe, expect, it } from "vitest";
import { decisionHead, findDecisions } from "../cc/decisions.ts";
import { loadConfig } from "../config.ts";
import type { ListenSegment } from "../db/repo.ts";
import { summarySystem } from "../talk-insights.ts";
import { answerSystem, gateSystem } from "./hint-command.ts";
import { findSystem } from "./hint-info.ts";
import { keypointPrompt, keypointSource, keypointSystem } from "./hint-keypoint.ts";
import { questionPrompt, questionSource, questionSystem } from "./hint-question.ts";
import { notesSystem } from "./live-notes.ts";
import { recapSystem } from "./recap.ts";
import { phrasesPrompt, phrasesSystem, ReplyPhraseTeller } from "./reply-phrases.ts";
import { curiousSystem } from "./suggestions.ts";

const OWNER = "가짜민준"; // 받침 있음 → 「가짜민준이」
const OWNER2 = "가짜하나"; // 받침 없음 → 「가짜하나가」
const PROFILE = "가짜 신상 문장이다. 시험용이다.";

const seg = (id: number, text: string, o: Partial<ListenSegment> = {}): ListenSegment => ({
  id,
  conversationId: 1,
  startAt: "2026-11-17T01:00:00.000Z",
  endAt: "2026-11-17T01:00:03.000Z",
  text,
  speaker: "1",
  stream: 1,
  lang: "ko",
  ...o,
});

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
    phrasesSystem(),
    phrasesPrompt([], "Can you do it?"),
    questionSystem(),
    questionPrompt([], "그거 언제였죠?", "2026-11-16 (월) 14:00"),
    keypointSystem(),
    keypointPrompt([], seg(1, "금요일까지 보내 주세요")),
    gateSystem(),
    answerSystem(),
    curiousSystem(),
  ];
  it("모든 지시문에 「사용자」가 들어가고 틀린 조사가 없다", () => {
    for (const s of all().slice(0, -1)) {
      expect(s).toContain("사용자");
      noBadJosa(s);
    }
    noBadJosa(curiousSystem());
    expect(findSystem()).toContain("사용자가 누군가와");
    noBadJosa(findSystem());
  });
  it("조사가 붙는 자리는 「사용자가」", () => {
    expect(answerSystem()).toContain("사용자가 안경에 대고");
    expect(keypointPrompt([], seg(1, "금요일까지 보내 주세요"))).toContain("사용자가 맞춰야 할 기한");
    expect(keypointPrompt([], seg(1, "금요일까지 보내 주세요"))).toContain("사용자의 약속");
    expect(phrasesPrompt([], "Can you do it?")).toContain("사용자가 답할 때");
    expect(phrasesPrompt([], "Can you do it?")).toContain("사용자가 채울 자리");
  });
  it("빈 이름·공백 이름도 「사용자」", () => {
    expect(recapSystem("  ")).toBe(recapSystem());
    expect(answerSystem("")).toBe(answerSystem());
  });
});

describe("지시문 — owner 를 바꿔 넣으면 그 이름이 들어간다", () => {
  const cases: [string, (o: string) => string][] = [
    ["summarySystem", (o) => summarySystem(o)],
    ["recapSystem", (o) => recapSystem(o)],
    ["notesSystem", (o) => notesSystem(o)],
    ["phrasesSystem", (o) => phrasesSystem(o)],
    ["phrasesPrompt", (o) => phrasesPrompt([], "Can you do it?", o)],
    ["questionSystem", (o) => questionSystem(o)],
    ["questionPrompt", (o) => questionPrompt([], "그거 언제였죠?", "2026-11-16 (월) 14:00", o)],
    ["keypointSystem", (o) => keypointSystem(o)],
    ["keypointPrompt", (o) => keypointPrompt([], seg(1, "금요일까지 보내 주세요"), o)],
    ["gateSystem", (o) => gateSystem(o)],
    ["answerSystem", (o) => answerSystem(o)],
    ["curiousSystem(+신상)", (o) => curiousSystem(o, PROFILE)],
    ["findSystem(+신상)", (o) => findSystem(o, PROFILE)],
  ];
  for (const [name, f] of cases) {
    it(name, () => {
      const s = f(OWNER);
      expect(s).toContain(OWNER);
      expect(s).not.toContain("사용자");
    });
  }
  it("조사는 이름 끝 받침으로(이/가)", () => {
    expect(answerSystem(OWNER)).toContain(`${OWNER}이 안경에 대고`);
    expect(answerSystem(OWNER2)).toContain(`${OWNER2}가 안경에 대고`);
    expect(keypointPrompt([], seg(1, "금요일까지 보내 주세요"), OWNER2)).toContain(`${OWNER2}가 하기로 정한 것`);
    expect(phrasesPrompt([], "Can you do it?", OWNER)).toContain(`${OWNER}이 답할 때`);
  });
});

describe("신상 문장(OTTO_OWNER_PROFILE)", () => {
  it("비면 지시에 신상 문장이 없다", () => {
    for (const s of [summarySystem(), summarySystem(OWNER, ""), summarySystem(OWNER, "   "), curiousSystem(), curiousSystem(OWNER, ""), findSystem(), findSystem(OWNER, "  ")]) {
      expect(s).not.toContain("에 대해:");
      expect(s).not.toContain(PROFILE);
    }
    // 신상이 아닌 일반 규칙은 남는다
    expect(curiousSystem()).toContain("어른이면 다 아는 일상어");
    expect(curiousSystem()).toContain("어른도 모를 만한 말");
    expect(summarySystem()).toContain("대개 손님 쪽");
    expect(findSystem()).toContain("일상어 뜻풀이, 방금 대화에서 말한 것 되풀이는 띄우지 않는다");
    expect(findSystem()).not.toMatch(/IT|주식/);
  });
  it("있으면 그 글이 주인 이름과 함께 한 줄로 들어간다", () => {
    expect(summarySystem(OWNER, PROFILE)).toContain(`안경 주인(${OWNER})에 대해: ${PROFILE}`);
    expect(curiousSystem(OWNER, PROFILE)).toContain(`안경을 쓴 사람(${OWNER})에 대해: ${PROFILE}`);
    expect(curiousSystem(OWNER, PROFILE).split("\n")).toHaveLength(curiousSystem(OWNER).split("\n").length + 1);
    expect(findSystem(OWNER, PROFILE)).toContain(`안경을 쓴 사람(${OWNER})에 대해: ${PROFILE}`);
    expect(findSystem(OWNER, PROFILE).split("\n")).toHaveLength(findSystem(OWNER).split("\n").length + 1);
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

describe("호출 자리에서 owner 가 지시로 간다", () => {
  it("ReplyPhraseTeller: ownerName 이 system·prompt 로", async () => {
    const asked: { s: string; p: string }[] = [];
    const t = new ReplyPhraseTeller({
      ask: async (s, p) => (asked.push({ s, p }), '{"show":false}'),
      context: () => [],
      mask: (x) => x,
      send: () => {},
      ownerName: OWNER,
    });
    await t.handle("g2", seg(2, "Can we move the delivery to next week?", { lang: "en" }));
    expect(asked).toHaveLength(1);
    expect(asked[0]!.s).toContain(OWNER);
    expect(asked[0]!.p).toContain(`${OWNER}이 답할 때`);
  });

  const ctx = (s: ListenSegment) => ({ deviceId: "g2", recent: () => [s], now: () => Date.parse(s.endAt), log: () => {} });

  it("keypointSource: ownerName 이 system·prompt 로(없으면 「사용자」)", async () => {
    for (const [owner, want] of [[OWNER, OWNER], [undefined, "사용자"]] as const) {
      const asked: { s: string; p: string }[] = [];
      const src = keypointSource({ ask: async (s, p) => (asked.push({ s, p }), '{"kind":"none","point":""}'), ...(owner ? { ownerName: owner } : {}) });
      const s = seg(1, "견적이 120만 원이고 금요일까지 답 달래요.");
      await src.onSegment(ctx(s), s);
      expect(asked).toHaveLength(1);
      expect(asked[0]!.s).toContain(`(${want})`);
      expect(asked[0]!.p).toContain(`(${want})`);
    }
  });

  it("questionSource: ownerName 이 system·prompt 로", async () => {
    const asked: { s: string; p: string }[] = [];
    const src = questionSource({ ask: async (s, p) => (asked.push({ s, p }), '{"how":"none","answer":""}'), ownerName: OWNER2 });
    const s = seg(1, "다음 회의가 언제였죠?");
    await src.onSegment(ctx(s), s);
    expect(asked).toHaveLength(1);
    expect(asked[0]!.s).toContain(`(${OWNER2})`);
    expect(asked[0]!.p).toContain(`${OWNER2} 자신의 일정`);
  });
});
