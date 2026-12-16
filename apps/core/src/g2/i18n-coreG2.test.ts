// 듣기 쪽 core 글의 영어판(O-51 ②-2b): ko 는 옮기기 전 글과 바이트까지 같고, en 이면 기기·웹에 나가는 글이 영어.
import { afterEach, describe, expect, it } from "vitest";
import { setLanguage } from "../i18n.ts";
import { wmo } from "./hud.ts";
import { LISTEN_LANGS } from "./languages.ts";
import { notesMarkdown } from "./live-notes.ts";
import { defaultMicName } from "./service.ts";
import { threadTitle } from "./otto-bridge.ts";

afterEach(() => setLanguage("ko"));

const notes = { kind: "meeting" as const, title: "", summary: "", topics: [], decisions: ["A"], todos: [{ who: null, what: "B", due: null }], questions: ["C"] };

describe("coreG2 글 — ko 는 그대로", () => {
  it("옮기기 전 글과 같다", () => {
    expect(wmo(1).text).toBe("대체로 맑음");
    expect(threadTitle()).toBe("음성 대화");
    expect(defaultMicName("external", "ext-abcdef")).toBe("바깥 마이크 abcd");
    expect(LISTEN_LANGS[1]!.name).toBe("영어");
    expect(notesMarkdown(notes)).toBe("# 회의록\n\n## 정한 것\n- A\n\n## 할 일\n- B\n\n## 남은 물음\n- C");
  });
});

describe("coreG2 글 — en", () => {
  it("기기·웹에 나가는 글이 영어", () => {
    setLanguage("en");
    expect(wmo(1).text).toBe("Mostly clear");
    expect(threadTitle()).toBe("Voice chat");
    expect(LISTEN_LANGS[1]!.name).toBe("English");
    expect(JSON.parse(JSON.stringify(LISTEN_LANGS))[0]).toEqual({ code: "ko", name: "Korean" });
    expect(notesMarkdown(notes)).toBe("# Minutes\n\n## Decisions\n- A\n\n## To-dos\n- B\n\n## Open questions\n- C");
  });
});
