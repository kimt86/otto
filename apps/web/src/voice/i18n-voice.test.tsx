// 말로 조작·받아쓰기·폰 마이크 영어판(O-51 ②-2b): 한국어는 옮기기 전 글 그대로(바이트 같음), en 이면 영어.
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { setLanguage } from "@otto/shared/i18n";
import en from "@otto/shared/i18n/en/all-web";
import { addBundle } from "../i18n.ts";
import { busyTitle, micErrorText, replacedText } from "../phone-mic.ts";
import { isDanger, runIntent, type VoiceEnv } from "./act.ts";
import { slipLine, VoiceSlipView } from "./voice-slip.tsx";
import type { VoiceState } from "./voice-mode.ts";

beforeAll(() => addBundle("en", en));
afterEach(() => setLanguage("ko"));

const env = (over: Partial<VoiceEnv> = {}): VoiceEnv =>
  ({
    targets: () => [{ label: "기록" }, { label: "기록장" }],
    click: () => {},
    go: () => {},
    back: () => false,
    scroll: () => true,
    stop: () => {},
    number: () => {},
    bring: () => false,
    numbered: () => null,
    clickNumbered: () => {},
    hasNumbers: () => false,
    clearNumbers: () => {},
    interpret: async () => null,
    pending: () => null,
    setPending: () => {},
    typeText: () => "line",
    sendTyped: () => null,
    clearTyped: () => null,
    handoff: () => {},
    here: () => "#/today",
    ...over,
  }) as VoiceEnv;

const state = { phase: "on", live: "", recent: [] } as unknown as VoiceState;

describe("한국어는 지금 글 그대로", () => {
  it("한 일 글(조사 포함)", () => {
    expect(runIntent({ kind: "click", name: "메일", say: "메일" }, env())).toBe("「메일」을 못 찾았어요");
    expect(runIntent({ kind: "click", name: "기록", say: "기록" }, env({ targets: () => [{ label: "기록 하나", href: "a" }, { label: "기록 둘", href: "b" }] }))).toBe("「기록」이 2개예요 — 번호를 말해 주세요");
    expect(runIntent({ kind: "go", to: { tab: "today" }, label: "오늘" } as never, env())).toBe("오늘로 감");
    expect(runIntent({ kind: "go", to: { tab: "plan" }, label: "계획" } as never, env())).toBe("계획으로 감");
    expect(runIntent({ kind: "scroll", how: "down", small: true }, env())).toBe("조금 아래로 내림");
    expect(runIntent({ kind: "type", text: "우유", session: false }, env())).toBe("OTTO 줄에 씀 — 「보내」 하면 보내요");
    expect(runIntent({ kind: "back" }, env())).toBe("더 뒤로 갈 곳이 없어요");
  });
  it("쪽지·폰 마이크 글", () => {
    expect(slipLine(state).text).toBe("말해 보세요");
    expect(renderToStaticMarkup(<VoiceSlipView state={state} onStop={() => {}} />)).toContain('aria-label="말로 조작 끄기" title="끄기"');
    expect(busyTitle({ kind: "glasses", deviceId: "g", since: "" })).toBe("G2 안경이 이미 듣는 중입니다");
    expect(replacedText("phone")).toBe("다른 곳의 폰 마이크(으)로 넘어가 폰 마이크를 멈췄습니다.");
    expect(micErrorText({ name: "NotFoundError" })).toBe("쓸 수 있는 마이크를 찾지 못했습니다.");
  });
});

describe("주인 언어가 en 이면 영어", () => {
  it("한 일 글·쪽지·폰 마이크", () => {
    setLanguage("en");
    expect(runIntent({ kind: "click", name: "메일", say: "Mail" }, env())).toBe("Couldn't find “Mail”");
    expect(runIntent({ kind: "go", to: { tab: "plan" }, label: "Plan" } as never, env())).toBe("Went to Plan");
    expect(runIntent({ kind: "scroll", how: "down", small: true }, env())).toBe("Scrolled down a little");
    expect(slipLine(state).text).toBe("Say something");
    expect(busyTitle({ kind: "external", deviceId: "x", since: "" })).toBe("Another tool is already listening");
    expect(micErrorText({ name: "NotAllowedError" })).toContain("Microphone access");
  });
  it("영어 화면의 위험 단추도 묻는다", () => {
    expect(isDanger("Sign out")).toBe(true);
    expect(isDanger("Reset plan")).toBe(true);
    expect(isDanger("Records")).toBe(false);
    expect(isDanger("Today")).toBe(false);
  });
});
