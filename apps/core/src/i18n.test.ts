// core 영어판(O-51 ②-2a): 주인 설정의 언어가 core 글(API 오류·두뇌 설명)과 답 언어 지시를 바꾸고, ko 는 지금 글 그대로.
import { afterEach, describe, expect, it } from "vitest";
import { loadConfig } from "./config.ts";
import { language, setLanguage, t, withAnswerLanguage } from "./i18n.ts";
import { cleanOwnerPatch, OwnerSettings } from "./owner/settings.ts";
import { passwordProblem } from "./auth/builtin.ts";

afterEach(() => setLanguage("ko"));

const kv = () => {
  const m = new Map<string, string>();
  return { getKv: (k: string) => m.get(k), setKv: (k: string, v: string): void => void m.set(k, v) };
};

describe("주인 언어 → core 글", () => {
  it("기본(설정 없음)은 ko — 운영 글이 그대로", () => {
    const cfg = loadConfig({});
    new OwnerSettings(kv(), cfg, {}).apply();
    expect(language()).toBe("ko");
    expect(() => cleanOwnerPatch({ language: "fr" })).toThrow("언어는 ko 또는 en 이에요");
    expect(passwordProblem("짧음")).toBe("비밀번호는 10자 이상이어야 해요");
    expect(t("coreApi.brainRoleChat")).toBe("비서 대화(도구 씀)");
  });
  it("주인 설정에서 en 을 고르면 바로 영어(다시 켜지 않아도)", () => {
    const cfg = loadConfig({});
    const o = new OwnerSettings(kv(), cfg, {});
    o.update({ language: "en" });
    expect(cfg.language).toBe("en");
    expect(language()).toBe("en");
    expect(() => cleanOwnerPatch({ language: "fr" })).toThrow("The language must be ko or en");
    expect(passwordProblem("short")).toBe("The password needs at least 10 characters");
    o.update({ language: "ko" });
    expect(language()).toBe("ko");
  });
  it("두뇌 걸음 맨 아래 설명은 개발자 글이 아니다", () => {
    expect(t("coreApi.brainNoteModels")).not.toMatch(/OTTO_MODEL|claude-sdk/);
    setLanguage("en");
    expect(t("coreApi.brainNoteModels")).toMatch(/^With Claude, OTTO picks/);
  });
  it("지시문: ko 는 같은 글, en 은 영어로 답하라는 단락이 붙는다", () => {
    const sys = "너는 OTTO 다.";
    expect(withAnswerLanguage(sys)).toBe(sys);
    setLanguage("en");
    expect(withAnswerLanguage(sys)).toMatch(/^너는 OTTO 다\.\n\nLanguage: the owner reads English/);
  });
});
