import { describe, expect, it, vi } from "vitest";
import { cleanText, LOUD_MIN, LOUD_RATIO, MIN_LOUD_MS, normalize, OMI_GATE, RATE, Segmenter, wav } from "./segmenter.ts";

const T0 = Date.parse("2026-10-19T04:00:00.000Z");
/** ms 길이, 크기 amp 의 소리(사인파) */
const tone = (ms: number, amp: number) => {
  const n = (ms / 1000) * RATE;
  const a = new Int16Array(n);
  for (let i = 0; i < n; i++) a[i] = Math.round(Math.sin(i / 5) * amp * Math.SQRT2);
  return a;
};

describe("말 덩어리 나누기", () => {
  it("조용함 → 말 → 0.9초 넘게 조용하면 확정, 말하는 동안엔 0.6초마다 중간 결과", () => {
    const s = new Segmenter();
    const out = [...s.push(tone(2000, 400), T0), ...s.push(tone(3200, 3000), T0 + 2000), ...s.push(tone(1500, 400), T0 + 5200)];
    const partials = out.filter((c) => !c.final);
    const finals = out.filter((c) => c.final);
    expect(partials.length).toBe(6); // 말 3.2초 + 쉬는 0.9초 동안 0.6초마다
    expect(finals).toHaveLength(1);
    expect(finals[0]!.id).toBe(partials[0]!.id);
    expect(finals[0]!.at).toBe(T0 + 2000);
    // 말 3.2초 + 남겨 둔 조용한 꼬리 0.2초
    expect(finals[0]!.pcm.length / RATE).toBeCloseTo(3.4, 1);
    expect(finals[0]!.loudMs).toBe(3200);
    expect(s.push(tone(10, 400), T0 + 6700)).toEqual([]);
  });

  it("Omi 기준: 조용한 곳(70)의 작은 말(350)을 말로 본다 — 안경 기본 기준은 버린다", () => {
    const feed = (s: Segmenter) => [...s.push(tone(1000, 70), T0), ...s.push(tone(800, 350), T0 + 1000), ...s.push(tone(1500, 70), T0 + 1800)].filter((c) => c.final);
    expect(feed(new Segmenter(OMI_GATE))).toHaveLength(1);
    expect(feed(new Segmenter())).toHaveLength(0);
    expect(new Segmenter(OMI_GATE).push(tone(3000, 70), T0)).toEqual([]);
  });

  it("15초가 넘으면 끊어서 확정하고, 너무 짧은 소리는 버린다", () => {
    const s = new Segmenter();
    const long = s.push(tone(16_000, 3000), T0).filter((c) => c.final);
    expect(long).toHaveLength(1);
    expect(long[0]!.pcm.length / RATE).toBeCloseTo(15, 0);
    const s2 = new Segmenter();
    expect(
      s2
        .push(tone(100, 3000), T0)
        .concat(s2.push(tone(1500, 300), T0 + 200))
        .filter((c) => c.final),
    ).toHaveLength(0);
  });

  it("조각 경계가 0.1초 창과 안 맞아도 이어 붙여 센다. 끊기면 하던 말을 확정", () => {
    const s = new Segmenter();
    const a = tone(1000, 3000);
    for (let i = 0; i < a.length; i += 512) s.push(a.subarray(i, i + 512), T0 + (i / RATE) * 1000);
    const c = s.flush();
    expect(c?.final).toBe(true);
    expect(c!.pcm.length / RATE).toBeCloseTo(1, 1);
  });

  it("받아쓰기 다듬기: 지어낸 끝인사·빈 말은 버리고, 같은 말 반복은 한 번만", () => {
    expect(cleanText("  안녕하세요.  ")).toBe("안녕하세요.");
    // 긴 구절이 그대로 되풀이되면 한 번만(짧은 말이 두 번은 그대로 둔다)
    expect(cleanText("2015년도 지속 가능성과 SDG 개발 이후에 많은 걸음 속에서 2015년도 지속 가능성과 SDG 개발 이후에 많은 걸음 속에서")).toBe(
      "2015년도 지속 가능성과 SDG 개발 이후에 많은 걸음 속에서",
    );
    expect(cleanText("He's dead. He's dead. He's dead.")).toBe("He's dead.");
    expect(cleanText("네 네 알겠습니다")).toBe("네 네 알겠습니다");
    expect(cleanText("할 수는 없다. 할 수는 없다.")).toBe("할 수는 없다. 할 수는 없다.");
    expect(cleanText("시청해 주셔서 감사합니다.")).toBe("");
    expect(cleanText("...")).toBe("");
    expect(cleanText("여보세요? 여보세요? 여보세요? 여보세요?")).toBe("여보세요?");
    expect(cleanText("네 네 알겠습니다")).toBe("네 네 알겠습니다");
    // 2026-10-19 실제로 나온 지어낸 말·소리만 낸 것
    expect(cleanText("다음 영상에서 만나요.")).toBe("");
    expect(cleanText("이 시각 세계였습니다.")).toBe("");
    expect(cleanText("흠흠흠")).toBe("");
    expect(cleanText("아흠 아흠")).toBe("");
    expect(cleanText("음...")).toBe("");
    // 혼자 온 "감사합니다": 신뢰도가 낮거나 소리가 짧으면 버리고, 또렷하면 남긴다
    expect(cleanText("감사합니다.", { logprob: -0.53, loudMs: 1500 })).toBe("");
    expect(cleanText("감사합니다.", { logprob: -0.2, loudMs: 400 })).toBe("");
    expect(cleanText("감사합니다.", { logprob: -0.2, loudMs: 1200 })).toBe("감사합니다.");
    expect(cleanText("정확도가 떨어진 것 같은데", { logprob: -1.2 })).toBe("");
    expect(cleanText("음-음.")).toBe("");
    expect(cleanText("흐흠")).toBe("");
    expect(cleanText("ft")).toBe("");
    expect(cleanText("OK 알겠어")).toBe("OK 알겠어");
    expect(cleanText("Yes.")).toBe("Yes.");
    expect(cleanText("Okay, I think the CDC lag is coming from the Oracle log miner.")).toBe("Okay, I think the CDC lag is coming from the Oracle log miner.");
  });

  it("소리 키우기: 가장 큰 소리가 약 23,000 이 되게, 12배까지. 이미 크면 그대로", () => {
    const quiet = new Int16Array([0, 1000, -2000, 500]);
    expect(Math.max(...normalize(quiet).map(Math.abs))).toBe(23000);
    expect(normalize(new Int16Array([10, -10]))[0]).toBe(120); // 12배 제한
    const loud = new Int16Array([30000, -100]);
    expect(normalize(loud)).toBe(loud);
  });

  it("WAV 머리말", () => {
    const w = wav(new Int16Array(16000));
    expect(w.toString("ascii", 0, 4)).toBe("RIFF");
    expect(w.readUInt32LE(24)).toBe(16000);
    expect(w.length).toBe(44 + 32000);
  });
});

describe("말로 보는 기준(1단계 거르기, 2026-10-20 낮춤)", () => {
  /** 낮추기 전 기준 */
  const OLD = { loudRatio: 2.2, loudMin: 900, minLoudMs: 300 };
  const finals = (s: Segmenter, parts: [Int16Array, number][]) => parts.flatMap(([p, at]) => s.push(p, at)).filter((c) => c.final);

  it("조용한 방(소음 ~300)에서 작게 한 말(~700)은 예전엔 버려졌지만 이제 덩어리가 된다", () => {
    const parts: [Int16Array, number][] = [
      [tone(3000, 300), T0],
      [tone(1500, 700), T0 + 3000],
      [tone(1500, 300), T0 + 4500],
    ];
    expect(finals(new Segmenter(OLD), parts)).toHaveLength(0);
    const now = finals(new Segmenter(), parts);
    expect(now).toHaveLength(1);
    expect(now[0]!.at).toBe(T0 + 3000);
    expect(now[0]!.loudMs).toBe(1500);
  });

  it("시끄러운 곳(소음 ~600)에서 소음의 2배가 안 되는 말(~1,100)도 이제 덩어리가 된다", () => {
    const parts: [Int16Array, number][] = [
      [tone(5000, 600), T0],
      [tone(1500, 1100), T0 + 5000],
      [tone(1500, 600), T0 + 6500],
    ];
    expect(finals(new Segmenter(OLD), parts)).toHaveLength(0);
    expect(finals(new Segmenter(), parts)).toHaveLength(1);
  });

  it("짧은 대답(큰 소리 0.2초, \"네\")은 예전엔 버려졌지만 이제 남는다. 0.1초는 여전히 버린다", () => {
    const short: [Int16Array, number][] = [
      [tone(1000, 300), T0],
      [tone(200, 3000), T0 + 1000],
      [tone(1500, 300), T0 + 1200],
    ];
    expect(finals(new Segmenter(OLD), short)).toHaveLength(0);
    const now = finals(new Segmenter(), short);
    expect(now).toHaveLength(1);
    expect(now[0]!.loudMs).toBe(200);
    const blip: [Int16Array, number][] = [
      [tone(1000, 300), T0],
      [tone(100, 3000), T0 + 1000],
      [tone(1500, 300), T0 + 1100],
    ];
    expect(finals(new Segmenter(), blip)).toHaveLength(0);
  });

  it("완전 무음·아주 작은 잡음·일정한 웅웅 소리는 낮춘 기준에서도 말로 보지 않는다", () => {
    for (const amp of [0, 40, 150, 450]) {
      const s = new Segmenter();
      const out = s.push(tone(10_000, amp), T0);
      expect(out, `크기 ${amp}`).toEqual([]);
      expect(s.isSpeaking).toBe(false);
      expect(s.flush()).toBeNull();
    }
  });

  it("기준은 환경변수로 바꾼다(숫자가 아니면 기본값)", async () => {
    const keep = { ...process.env };
    try {
      process.env.OTTO_G2_LOUD_RATIO = "2.2";
      process.env.OTTO_G2_LOUD_MIN = "900";
      process.env.OTTO_G2_MIN_LOUD_MS = "abc";
      vi.resetModules();
      const m = await import("./segmenter.ts");
      expect([m.LOUD_RATIO, m.LOUD_MIN, m.MIN_LOUD_MS]).toEqual([2.2, 900, 200]);
      // 옛 값으로 되돌리면 작은 말은 다시 버려진다
      const s = new m.Segmenter();
      const out = [...s.push(tone(3000, 300), T0), ...s.push(tone(1500, 700), T0 + 3000), ...s.push(tone(1500, 300), T0 + 4500)];
      expect(out.filter((c) => c.final)).toHaveLength(0);
    } finally {
      process.env = keep;
      vi.resetModules();
    }
  });
});

describe("시각 이어짐", () => {
  it("남은 조각과 시각이 안 이어지면(다시 연결) 버리고 새 시각으로. 하던 말은 확정", () => {
    const s = new Segmenter();
    s.push(tone(1050, 3000), T0); // 0.05초가 남는다(창 0.1초)
    const later = T0 + 60_000;
    const out = s.push(tone(1500, 3000), later);
    expect(out.find((c) => c.final)?.at).toBe(T0);
    s.push(tone(1500, 300), later + 1500);
    const next = s.flush() ?? null;
    const all = [...out, ...(next ? [next] : [])];
    // 새 말 덩어리는 새 시각에서 시작
    expect(all.filter((c) => !c.final || c.at !== T0).every((c) => c.at >= later)).toBe(true);
  });
});

describe("소리 거르기 기본값(모모 NOTES 29행)", () => {
  it("기준은 소음의 1.6배·500, 짧은 덩어리는 200ms 다(느슨하게 — 웬만한 소리는 자막으로)", () => {
    expect([LOUD_RATIO, LOUD_MIN, MIN_LOUD_MS]).toEqual([1.6, 500, 200]);
  });
});
