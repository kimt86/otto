// 주인 시간대(O-51 ②-2a): 서울 고정(+9시간)을 걷어 낸 곳들 — 서울이면 옛 값·옛 글 그대로, 뉴욕이면 그곳 날짜·시각.
import { afterEach, describe, expect, it } from "vitest";
import { setOwnerTimeZone } from "@otto/shared/tz";
import { limitResetAt } from "../agent/ask.ts";
import { parseKst } from "../agent/listen-tools.ts";
import { kstDay as previewDay } from "../agent/preview-answers.ts";
import { pickRain, weatherUrl } from "../g2/hud.ts";
import { cutoffDay } from "../g2/retention.ts";
import { kstDate as suggestDay } from "../g2/suggestions.ts";
import { TOOLS } from "../mcp/server.ts";
import { isQuiet, quietEnd } from "../notify/policy.ts";
import { kstDay as consolidateDay } from "../otto/consolidate.ts";
import { recordCalItems } from "../records/calendar-items.ts";

afterEach(() => void setOwnerTimeZone(null));

const quiet = { quiet: { from: "22:00", to: "07:00" } };
const KST = 9 * 3600_000;

describe("서울(기본) — 옛 +9시간 셈과 같은 값", () => {
  it("알림 조용 시간", () => {
    const at = Date.parse("2026-12-14T13:30:00Z"); // 서울 22:30
    expect(isQuiet(at, quiet)).toBe(true);
    expect(quietEnd(at, quiet)).toBe(Date.parse("2026-12-15T07:00:00+09:00"));
    expect(isQuiet(Date.parse("2026-12-14T03:00:00Z"), quiet)).toBe(false); // 서울 12:00
  });

  it("하루 경계·날짜 글", () => {
    for (const ms of [Date.parse("2026-12-14T14:59:59Z"), Date.parse("2026-12-14T15:00:00Z")]) {
      const old = new Date(ms + KST).toISOString().slice(0, 10);
      expect([previewDay(ms), suggestDay(ms), consolidateDay(new Date(ms).toISOString())]).toEqual([old, old, old]);
      expect(previewDay(ms, 1)).toBe(new Date(ms + KST + 86_400_000).toISOString().slice(0, 10));
      expect(cutoffDay(ms, 7)).toBe(new Date(ms - 7 * 86_400_000 + KST).toISOString().slice(0, 10));
    }
    expect(parseKst("2026-12-14 09:30")).toBe(Date.parse("2026-12-14T09:30:00+09:00"));
  });

  it("Claude 한도 초기화 시각(오늘 그 시각, 지났으면 내일)", () => {
    const now = Date.parse("2026-12-14T10:00:00+09:00");
    expect(limitResetAt("resets 6:30pm", now)).toBe(Date.parse("2026-12-14T18:30:00+09:00"));
    expect(limitResetAt("resets 9am", now)).toBe(Date.parse("2026-12-15T09:00:00+09:00"));
  });

  it("비 소식·날씨 주소·기록 일정은 +09:00 그대로", () => {
    const now = Date.parse("2026-12-14T08:30:00+09:00");
    const r = pickRain({ hourly: { time: ["2026-12-14T09:00", "2026-12-14T10:00", "2026-12-14T11:00"], precipitation_probability: [60, 70, 10] } }, now);
    expect(r).toEqual({ start: "2026-12-14T09:00:00+09:00", end: "2026-12-14T11:00:00+09:00", max: 70 });
    expect(weatherUrl(37.5, 127)).toContain("timezone=Asia%2FSeoul");
    const [it1] = recordCalItems([{ id: 1, title: "점심", date: "2026-12-14", startTime: "12:00", endTime: "13:00" } as never], "2026-12-14");
    expect(it1).toMatchObject({ start: { dateTime: "2026-12-14T12:00:00+09:00" }, end: { dateTime: "2026-12-14T13:00:00+09:00" } });
  });

  it("MCP 도구 설명은 옛 글 그대로(Korean dates)", () => {
    const t = JSON.parse(JSON.stringify(TOOLS)) as { name: string; description: string; inputSchema: { properties: Record<string, { description?: string }> } }[];
    const c = t.find((x) => x.name === "conversations_list")!;
    expect(c.description).toContain("Dates are Korean dates (Asia/Seoul).");
    expect(c.inputSchema.properties.from!.description).toBe("First day, YYYY-MM-DD (Korean date). Default: today.");
  });
});

describe("America/New_York — 그곳 날짜·시각(서머타임 포함)", () => {
  it("알림 조용 시간은 뉴욕 벽시계로", () => {
    setOwnerTimeZone("America/New_York");
    const at = Date.parse("2026-12-15T03:30:00Z"); // 뉴욕 12/14 22:30 · 서울 12:30
    expect(isQuiet(at, quiet)).toBe(true);
    expect(quietEnd(at, quiet)).toBe(Date.parse("2026-12-15T07:00:00-05:00"));
    expect(isQuiet(Date.parse("2026-12-14T17:00:00Z"), quiet)).toBe(false); // 뉴욕 12:00
  });

  it("하루 경계·날짜 글", () => {
    setOwnerTimeZone("America/New_York");
    const ms = Date.parse("2026-12-15T03:30:00Z"); // 뉴욕 12/14 22:30
    expect([previewDay(ms), suggestDay(ms), consolidateDay(new Date(ms).toISOString())]).toEqual(["2026-12-14", "2026-12-14", "2026-12-14"]);
    expect(previewDay(ms, 1)).toBe("2026-12-15");
    expect(parseKst("2026-07-01 09:30")).toBe(Date.parse("2026-07-01T09:30:00-04:00"));
  });

  it("Claude 한도 초기화 시각", () => {
    setOwnerTimeZone("America/New_York");
    const now = Date.parse("2026-12-14T10:00:00-05:00");
    expect(limitResetAt("resets 6:30pm", now)).toBe(Date.parse("2026-12-14T18:30:00-05:00"));
    expect(limitResetAt("resets 9am", now)).toBe(Date.parse("2026-12-15T09:00:00-05:00"));
  });

  it("비 소식·날씨 주소·기록 일정은 뉴욕 오프셋", () => {
    setOwnerTimeZone("America/New_York");
    const now = Date.parse("2026-07-01T08:30:00-04:00");
    const r = pickRain({ hourly: { time: ["2026-07-01T09:00", "2026-07-01T10:00"], precipitation_probability: [80, 55] } }, now);
    expect(r).toEqual({ start: "2026-07-01T09:00:00-04:00", end: "2026-07-01T11:00:00-04:00", max: 80 });
    expect(weatherUrl(40.7, -74)).toContain("timezone=America%2FNew_York");
    const [it1] = recordCalItems([{ id: 1, title: "점심", date: "2026-12-14", startTime: "12:00", endTime: "13:00" } as never], "2026-12-14");
    expect(it1).toMatchObject({ start: { dateTime: "2026-12-14T12:00:00-05:00" }, end: { dateTime: "2026-12-14T13:00:00-05:00" } });
  });

  it("MCP 도구 설명은 그 시간대 이름", () => {
    setOwnerTimeZone("America/New_York");
    const t = JSON.parse(JSON.stringify(TOOLS)) as { name: string; description: string }[];
    expect(t.find((x) => x.name === "conversations_list")!.description).toContain("Dates are local dates in America/New_York.");
  });
});
