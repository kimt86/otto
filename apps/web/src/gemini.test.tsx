import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { GeminiStatus } from "./api.ts";
import { GeminiLine, geminiModel } from "./gemini.tsx";

const NOW = Date.parse("2026-12-15T00:00:00Z");
const S: GeminiStatus = { available: true, fiveHour: { percent: 32, resetsAt: "2026-12-15T03:01:00Z" }, noFiveHour: false, sevenDay: { percent: 41.4, resetsAt: "2026-12-19T22:00:00Z" }, at: "2026-12-14T23:58:00Z", failed: false, refreshing: false };

describe("제미나이 사용량 글", () => {
  it("Claude 사용량과 같은 꼴 · 80% 부터 인주", () => {
    const m = geminiModel(S, NOW)!;
    expect(m).toMatchObject({ value: "5시간 32% · 7일 41%", low: false });
    expect(m.reset).toBe("초기화 12:01 · 일 7:00");
    expect(geminiModel({ ...S, fiveHour: { percent: 0 } }, NOW)!.reset).toBe("초기화 7일 일 7:00");
    const h = renderToStaticMarkup(<GeminiLine m={m} />);
    for (const w of ["제미나이", "5시간 32%", "오후 12:01", "08:58 기준"]) expect(h).toContain(w);
    expect(geminiModel({ ...S, sevenDay: { percent: 85 } }, NOW)!.low).toBe(true);
  });
  it("감춤 · 처음 읽는 중 · 못 읽음(앞 값 그대로) · 주간만 있는 요금제", () => {
    expect(geminiModel(null, NOW)).toBeNull();
    expect(geminiModel({ ...S, available: false }, NOW)).toBeNull();
    expect(geminiModel({ ...S, fiveHour: null, sevenDay: null, at: null, refreshing: true }, NOW)!.value).toBe("읽는 중");
    expect(geminiModel({ ...S, failed: true }, NOW)).toMatchObject({ value: "5시간 32% · 7일 41%", ring: { time: "08:58 기준 · 이번에는 못 읽었어요" } });
    expect(geminiModel({ ...S, fiveHour: null, noFiveHour: true }, NOW)!.value).toBe("7일 41%");
  });
});
