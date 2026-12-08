import { describe, expect, it } from "vitest";
import { Captions, finalWithFallback, type Caption } from "./captions.ts";
import { RATE } from "./segmenter.ts";

const T0 = Date.parse("2026-10-19T04:00:00.000Z");
const tone = (ms: number, amp: number) => {
  const n = (ms / 1000) * RATE;
  const a = new Int16Array(n);
  for (let i = 0; i < n; i++) a[i] = Math.round(Math.sin(i / 5) * amp * Math.SQRT2);
  return a;
};
const tick = () => new Promise((r) => setTimeout(r, 5));

describe("실시간 자막", () => {
  it("말하는 동안 중간 자막, 멈추면 확정. 확정은 빠짐없이, 같은 말의 늦은 중간 자막은 버린다", async () => {
    const got: Caption[] = [];
    let n = 0;
    // 받아쓰기는 늦게 끝난다(중간 자막이 확정보다 늦게 끝나는 경우를 만든다)
    const prompts: (string | undefined)[] = [];
    const hear = async (pcm: Int16Array, _lang?: string) => {
      n++;
      await new Promise((r) => setTimeout(r, 20));
      return { text: `말 ${(pcm.length / RATE).toFixed(1)}초`, logprob: -0.2 };
    };
    const c = new Captions(
      {
        partial: hear,
        final: async (pcm, prompt) => {
          prompts.push(prompt);
          return hear(pcm);
        },
      },
      (_d, cap) => got.push(cap),
    );
    c.push("d1", tone(1000, 300), T0);
    c.push("d1", tone(3200, 3000), T0 + 1000);
    c.push("d1", tone(1500, 300), T0 + 4200);
    for (let i = 0; i < 40 && !got.some((g) => g.final); i++) await new Promise((r) => setTimeout(r, 10));
    await new Promise((r) => setTimeout(r, 60));
    const finals = got.filter((g) => g.final);
    expect(finals).toHaveLength(1);
    expect(finals[0]).toMatchObject({ id: 1, text: "말 3.4초", at: new Date(T0 + 1000).toISOString() });
    expect(prompts).toEqual([undefined]); // 첫 문장은 문맥 없음
    expect(typeof finals[0]!.lagMs).toBe("number");
    // 확정 뒤에 같은 번호의 중간 자막이 오면 안 된다
    const lastFinalIdx = got.findIndex((g) => g.final);
    expect(got.slice(lastFinalIdx + 1).filter((g) => g.id === 1)).toHaveLength(0);
    expect(n).toBeLessThanOrEqual(7);
  });

  it("받아쓰기가 지어낸 말(끝인사)이면 확정 자막은 빈 글자로", async () => {
    const got: Caption[] = [];
    const say = async () => ({ text: "시청해 주셔서 감사합니다." });
    const c = new Captions({ partial: say, final: say }, (_d, cap) => got.push(cap));
    c.push("d1", tone(1000, 3000), T0);
    c.flush("d1");
    for (let i = 0; i < 20 && !got.length; i++) await tick();
    expect(got).toMatchObject([{ id: 1, at: new Date(T0).toISOString(), text: "", final: true }]);
  });
});

describe("확정 자막 언어", () => {
  it("한국어·영어는 정확한 엔진 그대로, 다른 언어로 알아채면 한국어 빠른 엔진 결과로", async () => {
    const fast = async () => ({ text: "빠른 엔진 한국어" });
    const pick = (language: string) => finalWithFallback(async () => ({ text: `정확: ${language}`, language }), fast)(new Int16Array(10));
    expect((await pick("korean")).text).toBe("정확: korean");
    expect((await pick("english")).text).toBe("정확: english");
    expect((await pick("japanese")).text).toBe("빠른 엔진 한국어");
  });
});

describe("중간 자막 언어 따라가기", () => {
  it("처음엔 한국어 엔진, 중간 결과가 영어면 그 말은 영어 엔진으로, 앞 문장이 영어면 다음 말도 영어 엔진부터", async () => {
    const calls: string[] = [];
    const c = new Captions(
      {
        partial: async (_p, lang) => (calls.push(lang), { text: lang === "en" ? "Can we push the release" : "Can we push" }),
        final: async () => ({ text: "Can we push the release to next Tuesday?", language: "english" }),
      },
      () => {},
    );
    c.push("d1", tone(500, 300), T0);
    c.push("d1", tone(2500, 3000), T0 + 500);
    c.push("d1", tone(1500, 300), T0 + 3000);
    await new Promise((r) => setTimeout(r, 50));
    expect(calls[0]).toBe("ko");
    expect(calls.slice(1).every((l) => l === "en")).toBe(true);
    calls.length = 0;
    c.push("d1", tone(1500, 3000), T0 + 4500);
    await new Promise((r) => setTimeout(r, 50));
    expect(calls[0]).toBe("en"); // 앞 확정 문장이 영어
  });
});
