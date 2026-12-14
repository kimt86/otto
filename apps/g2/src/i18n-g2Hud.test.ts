// 안경 앱 영어판(O-51 ②-2b): 한국어 글은 옮기기 전과 바이트 같고, 영어는 글라스 칸 폭(pretext)을 넘지 않는다.
import { getTextWidth } from "@evenrealities/pretext";
import en from "@otto/shared/i18n/en/g2Hud";
import ko from "@otto/shared/i18n/ko/g2Hud";
import { afterEach, describe, expect, it } from "vitest";
import { hintContent, hintTopic, type Hint } from "./hint.ts";
import { connText } from "./hud.ts";
import { parseSettings } from "./link.ts";
import { BOXES, boxWidth, dateText, rainText, replacedNotice } from "./screen.ts";
import { setLanguage } from "./i18n.ts";
import { statusHtml } from "./ui.ts";
import { versionNote } from "./version-line.ts";

afterEach(() => void setLanguage("ko"));

const hint = (o: Partial<Hint>): Hint => ({ id: 1, scene: "commitment", kind: "task", title: "보고서 보내기", due: "2026-10-22", time: null, ...o }) as Hint;
const local = (m: number, d: number, h: number) => new Date(2026, m - 1, d, h, 0, 0);

describe("한국어 글은 그대로(바이트 같음)", () => {
  it("글라스·폰 화면 몇 줄", () => {
    expect(hintTopic(hint({ scene: "curious" }))).toBe("궁금증 답");
    expect(hintContent(hint({}))).toBe("보고서 보내기 · 목 10/22까지");
    expect(replacedNotice("phone")).toBe("폰 마이크로 넘어갔어요\nOTTO 앱을 다시 열면 가져와요");
    expect(connText({ link: "ready", micOn: true, rttMs: 900, pongAgeMs: 0, bufferedMs: 0, audioAgeMs: 0, newer: true })).toBe("◐ 느림 새 버전");
    expect(rainText({ start: local(10, 28, 9).toISOString(), end: local(10, 28, 12).toISOString(), max: 55 }, local(10, 27, 12))).toBe("내일 9~12시");
    expect(dateText(local(10, 27, 14))).toBe("火 10/27 14:00");
    expect(versionNote({ build: { version: "0.4.1", sha: "abc" }, src: "cache", notes: ["remote err"] }, "abc")).toBe("서버 확인 못 함 — 저장한 판 · 설치 0.4.1");
  });
});

describe("영어", () => {
  it("주인 언어가 en 이면 영어로", () => {
    setLanguage("en");
    expect(hintTopic(hint({ scene: "curious" }))).toBe("Answer");
    expect(hintContent(hint({}))).toBe("보고서 보내기 · by Thu 10/22");
    expect(replacedNotice("phone")).toBe("Moved to phone mic\nReopen OTTO to take it back");
    expect(rainText({ start: local(10, 28, 9).toISOString(), end: local(10, 28, 12).toISOString(), max: 55 }, local(10, 27, 12))).toBe("Tmrw 9–12h");
    expect(dateText(local(10, 27, 14))).toBe("Tue 10/27 14:00");
    expect(statusHtml({ link: { kind: "ready" } as never, micOn: true, micFails: 0, device: { glasses: "connected", battery: 80 }, rttMs: 10, audioAgeMs: 0, micSource: "glasses" })).toContain("Glasses 80%");
  });

  it("settings 메시지의 language 를 읽는다(모르는 값은 버림)", () => {
    const base = { screenSec: 5, screenAlways: false, hints: { glasses: true, intervalMin: 3, showSec: 10 } };
    expect(parseSettings({ ...base, language: "en" })?.language).toBe("en");
    expect(parseSettings({ ...base, language: "fr" })?.language).toBeUndefined();
    expect(parseSettings(base)?.language).toBeUndefined();
  });

  it("글라스 칸 글: 영어 줄마다 가운데 칸 폭 안, 짧은 토막(연결·비·힌트 머리)은 한국어보다 24px 넘게 길지 않다", () => {
    const glass = ["today", "tomorrow", "topicCurious", "topicSchedule", "topicEvent", "topicTask", "topicHint", "dueBy", "connPair", "connConnecting", "connDown", "connNoReply", "connSlow", "connNoAudio", "connNewer", "rainNowUntilHour", "rainNowUntilDay", "rainSpan", "rainFrom"] as const;
    const blocks = ["replacedGlass", "bootMid", "pairGlass", "connected", "micFailedGlass"] as const;
    const w = (s: string) => getTextWidth(s);
    for (const k of glass) expect(w(en[k]), k).toBeLessThanOrEqual(w(ko[k]) + 24);
    for (const k of [...glass, ...blocks]) for (const line of en[k].split("\n")) expect(w(line), k).toBeLessThanOrEqual(boxWidth(BOXES.mid));
    setLanguage("en");
    for (const by of ["phone", "external", "glasses", null] as const) for (const line of replacedNotice(by).split("\n")) expect(w(line)).toBeLessThanOrEqual(boxWidth(BOXES.mid));
  });
});
