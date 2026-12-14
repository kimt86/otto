// 안경 쪽 core 글의 영어판(O-51 ②-2b): ko 는 옮기기 전 글과 바이트까지 같고, en 이면 안경·웹에 나가는 글이 영어.
import { afterEach, describe, expect, it } from "vitest";
import { setLanguage } from "../i18n.ts";
import { deadlineLine } from "./deadline.ts";
import { infoTitle } from "./hint-info.ts";
import { wmo } from "./hud.ts";
import { LISTEN_LANGS } from "./languages.ts";
import { leaveLine } from "./leave.ts";
import { notesMarkdown } from "./live-notes.ts";
import { dayLabel, scheduleLine } from "./schedule.ts";
import { defaultMicName } from "./service.ts";
import { sceneHead } from "./suggestions.ts";
import { threadTitle } from "./otto-bridge.ts";

afterEach(() => setLanguage("ko"));

const notes = { kind: "meeting" as const, title: "", summary: "", topics: [], decisions: ["A"], todos: [{ who: null, what: "B", due: null }], questions: ["C"] };

describe("coreG2 글 — ko 는 그대로", () => {
  it("옮기기 전 글과 같다", () => {
    expect(wmo(1).text).toBe("대체로 맑음");
    expect(deadlineLine({ time: "18:00", what: "보고서" })).toBe("18:00 마감 · 보고서");
    expect(leaveLine("영수증  챙기기")).toBe("떠나기 전: 영수증 챙기기");
    expect(infoTitle({ text: "한 줄", src: "web" })).toBe("한 줄 (웹)");
    expect(dayLabel("2026-11-06")).toBe("금 11/6");
    expect(sceneHead("curious")).toBe("궁금증 답");
    expect(sceneHead("nope")).toBeUndefined();
    expect(threadTitle()).toBe("안경 대화");
    expect(defaultMicName("external", "ext-abcdef")).toBe("바깥 마이크 abcd");
    expect(LISTEN_LANGS[1]!.name).toBe("영어");
    expect(notesMarkdown(notes)).toBe("# 회의록\n\n## 정한 것\n- A\n\n## 할 일\n- B\n\n## 남은 물음\n- C");
    const free = scheduleLine({ ok: true, date: "2026-11-06", time: "15:00", part: null, at: 0, rule: "" }, [], Date.parse("2026-11-05T00:00:00Z"));
    expect(free.title).toBe("금 11/6 15:00은 비어 있습니다.");
  });
});

describe("coreG2 글 — en", () => {
  it("안경·웹에 나가는 글이 영어", () => {
    setLanguage("en");
    expect(wmo(1).text).toBe("Mostly clear");
    expect(deadlineLine({ time: "18:00", what: "report" })).toBe("Due 18:00 · report");
    expect(leaveLine("get the receipt")).toBe("Before you go: get the receipt");
    expect(infoTitle({ text: "one line", src: "web" })).toBe("one line (Web)");
    expect(dayLabel("2026-11-06")).toBe("Fri 11/6");
    expect(sceneHead("curious")).toBe("Quick answer");
    expect(threadTitle()).toBe("Glasses chat");
    expect(LISTEN_LANGS[1]!.name).toBe("English");
    expect(JSON.parse(JSON.stringify(LISTEN_LANGS))[0]).toEqual({ code: "ko", name: "Korean" });
    expect(notesMarkdown(notes)).toBe("# Meeting notes\n\n## Decisions\n- A\n\n## To-dos\n- B\n\n## Open questions\n- C");
    const free = scheduleLine({ ok: true, date: "2026-11-06", time: "15:00", part: null, at: 0, rule: "" }, [], Date.parse("2026-11-05T00:00:00Z"));
    expect(free.title).toBe("Fri 11/6 15:00 is free.");
    const pm = scheduleLine({ ok: true, date: "2026-11-06", time: null, part: "오후", at: 0, rule: "" }, [], Date.parse("2026-11-05T00:00:00Z"));
    expect(pm.title).toBe("Fri 11/6 PM is free.");
  });
});
