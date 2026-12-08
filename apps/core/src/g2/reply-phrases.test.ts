import { describe, expect, it } from "vitest";
import type { ListenSegment } from "../db/repo.ts";
import { englishQuestion, glassPhrase, looksEnglish, parsePhrases, PHRASES_ASK_MS, phrasesPrompt, ReplyPhraseTeller, type ReplyPhrases } from "./reply-phrases.ts";

const seg = (id: number, text: string, o: Partial<ListenSegment> = {}): ListenSegment => ({ id, conversationId: 1, startAt: "2026-11-17T01:00:00.000Z", endAt: "2026-11-17T01:00:03.000Z", text, speaker: "2", stream: 1, lang: "en", ...o });
const answer = (o: object = {}) =>
  JSON.stringify({
    show: true,
    ko: "납품을 다음 주로 미룰 수 있나요?",
    phrases: [
      { en: "Yes, we can ___ by ___.", ko: "네, ~ 까지 ~ 할 수 있습니다.", example: "Yes, we can deliver by Tuesday." },
      { en: "I'm afraid ___ is difficult because ___.", ko: "죄송하지만 ~ 때문에 ~ 은 어렵습니다.", example: "" },
      { en: "Let me check and get back to you.", ko: "확인하고 알려 드리겠습니다.", example: "" },
    ],
    ...o,
  });

describe("englishQuestion — 영어 물음 규칙", () => {
  it("물음표로 끝나거나 물음 낱말·조동사로 시작하는 영어 문장을 잡는다", () => {
    expect(englishQuestion("Can we move the delivery to next week?", "en")).toBe("Can we move the delivery to next week?");
    expect(englishQuestion("So what do you think about the price", "en")).toBe("So what do you think about the price");
    expect(englishQuestion("We shipped it yesterday. When can you send the invoice?", "en")).toBe("When can you send the invoice?");
    expect(englishQuestion("How long does it take", null)).toBe("How long does it take");
  });
  it("물음이 아닌 말·되묻기·짧은 말·한국어는 뺀다", () => {
    expect(englishQuestion("We will ship it on Friday.", "en")).toBeNull();
    expect(englishQuestion("Really?", "en")).toBeNull();
    expect(englishQuestion("Does that make sense?", "en")).toBeNull();
    expect(englishQuestion("Why not?", "en")).toBeNull();
    expect(englishQuestion("다음 주 회의가 언제였죠?", "ko")).toBeNull();
    expect(englishQuestion("다음 주 회의가 언제였죠?", null)).toBeNull();
    expect(englishQuestion("Can we move the delivery?", "ko")).toBeNull();
    expect(englishQuestion("그거 진짜 괜찮아요?", "en")).toBeNull();
  });
  it("looksEnglish: 글자의 대부분이 로마자여야", () => {
    expect([looksEnglish("What is the price?"), looksEnglish("가격이 what 인가요"), looksEnglish("OK?")]).toEqual([true, false, false]);
  });
});

describe("parsePhrases — 모델 답 읽기", () => {
  it("틀 3개까지, 같은 틀·영어가 아닌 틀은 버린다", () => {
    const out = parsePhrases(`참고: ${answer()}`)!;
    expect(out.ko).toBe("납품을 다음 주로 미룰 수 있나요?");
    expect(out.phrases.map((p) => p.en)).toEqual(["Yes, we can ___ by ___.", "I'm afraid ___ is difficult because ___.", "Let me check and get back to you."]);
    const many = parsePhrases(answer({ phrases: [{ en: "네, 가능합니다", ko: "x" }, { en: "I think ___.", ko: "a" }, { en: "i think ___.", ko: "b" }, { en: "Sure, ___.", ko: "c" }, { en: "No, ___.", ko: "d" }, { en: "Maybe ___ later.", ko: "e" }] }))!;
    expect(many.phrases.map((p) => p.en)).toEqual(["I think ___.", "Sure, ___.", "No, ___."]);
  });
  it("show 가 false 거나 쓸 틀이 없거나 JSON 이 아니면 null", () => {
    expect(parsePhrases(answer({ show: false }))).toBeNull();
    expect(parsePhrases(answer({ phrases: [] }))).toBeNull();
    expect(parsePhrases("모르겠습니다")).toBeNull();
  });
  it("지시문에 물음과 앞 문장이 들어간다", () => {
    const p = phrasesPrompt(["[10:00:00 사람1] We need it by Friday."], "Can you do that?");
    expect(p).toContain("<question>\nCan you do that?\n</question>");
    expect(p).toContain("[10:00:00 사람1] We need it by Friday.");
  });
});

describe("glassPhrase — 안경 카드 글", () => {
  const ph = (...en: string[]) => ({ phrases: en.map((e) => ({ en: e, ko: "", example: "" })) });
  it("첫 틀, 자리가 되면(100자 안) 둘째 틀까지", () => {
    expect(glassPhrase(ph("Yes, we can ___ by ___.", "Let me check and get back to you.", "No, ___."))).toBe("Yes, we can ___ by ___. / Let me check and get back to you.");
    expect(glassPhrase(ph("a".repeat(60), "b".repeat(40)))).toBe("a".repeat(60));
    expect(glassPhrase(ph("I think ___."))).toBe("I think ___.");
  });
});

describe("ReplyPhraseTeller", () => {
  const make = (reply: () => string = answer) => {
    const sent: (ReplyPhrases | null)[] = [];
    const asked: string[] = [];
    let now = Date.parse("2026-11-17T01:00:05.000Z");
    const t = new ReplyPhraseTeller({
      ask: async (_s, p) => {
        asked.push(p);
        return reply();
      },
      context: () => [seg(1, "We need the parts by Friday. My number is 010-1234-5678.")],
      mask: (x) => x.replace(/010-\d{4}-\d{4}/g, "[전화]"),
      send: (_d, p) => sent.push(p),
      now: () => now,
    });
    return { t, sent, asked, tick: (ms: number) => (now += ms) };
  };

  it("영어 물음이면 답 틀을 만들어 보내고, 앞 문장은 가려서 보낸다", async () => {
    const { t, sent, asked } = make();
    expect(await t.handle("g2", seg(2, "Can we move the delivery to next week?"))).toBe(true);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ conversationId: 1, segmentId: 2, question: "Can we move the delivery to next week?", questionKo: "납품을 다음 주로 미룰 수 있나요?" });
    expect(sent[0]!.phrases).toHaveLength(3);
    expect(asked[0]).toContain("[전화]");
    expect(asked[0]).not.toContain("010-1234-5678");
    expect(t.current("g2")).toBe(sent[0]);
  });
  it("물음이 아니면 모델을 부르지 않고, 같은 기기 15초 안에는 한 번만 묻는다", async () => {
    const { t, sent, asked, tick } = make();
    expect(await t.handle("g2", seg(2, "We will ship it on Friday."))).toBe(false);
    expect(asked).toHaveLength(0);
    expect(await t.handle("g2", seg(3, "When can you send the invoice?"))).toBe(true);
    tick(PHRASES_ASK_MS - 1);
    expect(await t.handle("g2", seg(4, "What is the unit price?"))).toBe(false);
    tick(1);
    expect(await t.handle("g2", seg(5, "What is the unit price?"))).toBe(true);
    expect(asked).toHaveLength(2);
    expect(sent.map((p) => p?.segmentId)).toEqual([3, 5]);
  });
  it("모델이 show false 면 보내지 않고 지난 것은 남는다. 새 대화의 문장이 오면 지운다", async () => {
    let show = true;
    const { t, sent, tick } = make(() => answer({ show }));
    await t.handle("g2", seg(2, "Can we move the delivery to next week?"));
    show = false;
    tick(PHRASES_ASK_MS);
    expect(await t.handle("g2", seg(3, "What do you mean by that?"))).toBe(false);
    expect(t.current("g2")?.segmentId).toBe(2);
    await t.handle("g2", seg(9, "네 알겠습니다", { conversationId: 2, lang: "ko" }));
    expect(sent.at(-1)).toBeNull();
    expect(t.current("g2")).toBeNull();
  });
});
