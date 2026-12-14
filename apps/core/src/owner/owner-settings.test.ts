// 주인 설정(O-51 ②-1): 두뇌로 켜는 기능(Claude 토큰만 보지 않음)과 주인 시간대를 읽는 곳들.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { setOwnerTimeZone } from "@otto/shared/tz";
import { calendarTimeZone, eventTime, formatDateTime, toRfc3339 } from "@otto/connector-google";
import { previewAnswersOn } from "../agent/preview-answers.ts";
import { buildSystemPrompt, contextHeader } from "../agent/system-prompt.ts";
import { brainFor, hasBrain, setBrainRouter } from "../brain/router.ts";
import { kstDate as pickDay } from "../calendar-pick.ts";
import { buildCore, type Core } from "../core.ts";
import { dayRange, kstDayOf } from "../daily/context.ts";
import { openDb } from "../db/db.ts";
import { MODULES } from "../modules/index.ts";
import { atKst, kstDay } from "../notify/policy.ts";
import { kstDate as todoDay } from "../todos/store.ts";
import type { ModelProvider } from "../brain/types.ts";

afterEach(() => {
  setOwnerTimeZone(null);
  setBrainRouter(null);
});

const fakeProvider: ModelProvider = { id: "openai-compatible", label: "가짜", ask: async () => "", askJson: async () => null };

describe("두뇌로 켜는 기능(hasBrain)", () => {
  it("claude-sdk(기본)는 지금처럼 Claude 토큰이 있어야 — 운영(토큰 있음)은 그대로 켬", () => {
    expect(brainFor("light")).toBeNull();
    expect(hasBrain({ claudeOauthToken: undefined }, "light")).toBe(false);
    expect(hasBrain({ claudeOauthToken: "tok" }, "light")).toBe(true);
    expect(hasBrain({ claudeOauthToken: "tok" }, "chat")).toBe(true);
  });
  it("그 역할을 다른 제공자가 맡으면 Claude 토큰 없이도 켬(역할마다)", () => {
    setBrainRouter({ provider: (r) => (r === "light" ? fakeProvider : null) });
    expect(hasBrain({ claudeOauthToken: undefined }, "light")).toBe(true);
    expect(hasBrain({ claudeOauthToken: undefined }, "chat")).toBe(false);
  });
  it("미리 보기 지어낸 답: 대화 두뇌가 있으면 쓰지 않는다", () => {
    const cfg = { testMode: true, dataDir: "/tmp/x", claudeOauthToken: undefined };
    expect(previewAnswersOn(cfg)).toBe(true);
    setBrainRouter({ provider: () => fakeProvider });
    expect(previewAnswersOn(cfg)).toBe(false);
  });

  const built: Core[] = [];
  afterEach(async () => {
    for (const c of built.splice(0)) {
      for (const m of c.modules) await m.close?.();
      c.ctx.repo.db.close();
    }
  });

  async function fullCore(brain: object | null): Promise<Core> {
    const dir = mkdtempSync(path.join(tmpdir(), "otto-brain-gate-"));
    if (brain) {
      const db = openDb(path.join(dir, "otto.db"));
      db.prepare("INSERT INTO kv (key, value) VALUES ('brain.settings', ?)").run(JSON.stringify(brain));
      db.close();
    }
    const core = await buildCore({
      log: () => {},
      modules: MODULES,
      env: { OTTO_DATA_DIR: dir, OTTO_WEB_PORT: "0", OTTO_MACHINE_PORT: "0", OTTO_RELAY_PORT: "0", OTTO_SECRETS: "memory", OTTO_TEST_MODE: "1", OTTO_ACCESS: "off", OTTO_BACKGROUND: "off" },
    });
    built.push(core);
    return core;
  }

  it("실제 모듈 전체: Claude 토큰 없이 Grok 만 고른 설치에서 두뇌가 준비로 보인다", async () => {
    const none = await fullCore(null);
    expect((await (await none.web.request("/api/setup")).json()) as unknown).toMatchObject({ brain: { chat: false, light: false } });
    for (const m of none.modules) await m.close?.();
    none.ctx.repo.db.close();
    built.splice(built.indexOf(none), 1);
    const grok = await fullCore({ roles: { chat: { provider: "openai-compatible", preset: "xai", model: "grok-4" }, light: { provider: "openai-compatible", preset: "xai", model: "grok-4" } } });
    expect((await (await grok.web.request("/api/setup")).json()) as unknown).toMatchObject({ brain: { chat: true, light: true } });
    expect(hasBrain(grok.cfg, "light")).toBe(true);
    expect(previewAnswersOn(grok.cfg)).toBe(false);
  });
});

describe("주인 시간대를 읽는 곳", () => {
  const at = Date.parse("2026-07-01T03:30:00Z"); // 서울 12:30 · 뉴욕 전날 23:30

  it("기본(서울)은 옛 셈·옛 글 그대로", () => {
    expect([kstDay(at), todoDay(at), pickDay(at), kstDayOf(at)]).toEqual(["2026-07-01", "2026-07-01", "2026-07-01", "2026-07-01"]);
    expect(atKst("2026-07-01", "09:00")).toBe(Date.parse("2026-07-01T09:00:00+09:00"));
    expect(dayRange("2026-07-01")).toEqual(["2026-06-30T15:00:00.000Z", "2026-07-01T15:00:00.000Z"]);
    expect(contextHeader(new Date(at))).toContain("<context>현재 시각(KST): ");
    expect(buildSystemPrompt("")).toContain("<context> 는 현재 시각(KST)이다");
    expect(toRfc3339("2026-07-01T09:00")).toBe("2026-07-01T09:00:00+09:00");
    expect(toRfc3339("2026-07-01")).toBe("2026-07-01T00:00:00+09:00");
    expect(eventTime("2026-07-01T09:00")).toEqual({ dateTime: "2026-07-01T09:00:00+09:00", timeZone: "Asia/Seoul" });
  });

  it("America/New_York 로 바꾸면 하루 경계·알림 시각·지시 시각·Google 시각이 따라간다", () => {
    setOwnerTimeZone("America/New_York");
    expect([kstDay(at), todoDay(at), pickDay(at), kstDayOf(at)]).toEqual(["2026-06-30", "2026-06-30", "2026-06-30", "2026-06-30"]);
    expect(atKst("2026-07-01", "09:00")).toBe(Date.parse("2026-07-01T09:00:00-04:00"));
    expect(dayRange("2026-07-01")).toEqual(["2026-07-01T04:00:00.000Z", "2026-07-02T04:00:00.000Z"]);
    expect(contextHeader(new Date(at))).toContain("<context>현재 시각(America/New_York): ");
    expect(buildSystemPrompt("")).toContain("현재 시각(America/New_York)이다");
    expect(calendarTimeZone()).toBe("America/New_York");
    expect(toRfc3339("2026-07-01T09:00")).toBe("2026-07-01T09:00:00-04:00");
    expect(toRfc3339("2026-12-01")).toBe("2026-12-01T00:00:00-05:00");
    expect(eventTime("2026-07-01T09:00")).toEqual({ dateTime: "2026-07-01T09:00:00-04:00", timeZone: "America/New_York" });
    expect(formatDateTime("2026-07-01T03:30:00Z")).toBe("6월 30일 (화) 23:30");
  });
});
