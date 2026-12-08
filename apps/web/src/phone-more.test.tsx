// 폰 「더보기」 시트의 구독 사용량 칸(phone-more.tsx)
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { MoreUsage } from "./phone-more.tsx";
import type { RingModel } from "./usage.ts";

describe("더보기 시트 — 구독 사용량", () => {
  const m: RingModel = {
    percent: 71,
    stage: "warn",
    title: "사용량 5시간 46% · 7일 71%",
    windows: [
      { label: "5시간", text: "46%", stage: "ok", percent: 46, resetAt: "오늘 오후 4:20", short: "16:20" },
      { label: "7일", text: "71%", stage: "warn", percent: 71, resetAt: null, short: null },
    ],
    time: "14:05 기준",
  };
  it("칸마다 이름 · 퍼센트 · 초기화 시각(모르면 그 말), 누르면 작업실 › 사용량", () => {
    const html = renderToStaticMarkup(<MoreUsage m={m} onGo={() => {}} />);
    expect(html).toContain('href="#/workshop/usage"');
    expect(html).toContain("5시간");
    expect(html).toContain("46%");
    expect(html).toContain("오늘 오후 4:20 초기화");
    expect(html).toContain("pmore__row--warn");
    expect(html).toContain("초기화 시각 모름");
    expect(html).toContain("14:05 기준");
  });
});
