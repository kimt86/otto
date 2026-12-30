// 세션 화면 영어판(O-51 ②-2b): 한국어는 옮기기 전 글 그대로(바이트 같음), 주인 언어가 en 이면 영어.
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { setLanguage } from "@otto/shared/i18n";
import en from "@otto/shared/i18n/en/all-web";
import { addBundle } from "../i18n.ts";
import { shortAgo } from "./cc-home-model.ts";
import { STATE_WORD } from "./session-header.tsx";
import { askQuestions } from "./ask-sheet.tsx";

beforeAll(() => addBundle("en", en));
afterEach(() => setLanguage("ko"));

const now = Date.parse("2026-12-14T12:00:00Z");

describe("한국어는 지금 글 그대로", () => {
  it("상태 낱말·짧은 시간·보기 낱말", () => {
    expect(STATE_WORD.needs_attention).toBe("승인 기다림");
    expect(shortAgo("2026-12-14T09:00:00Z", now)).toBe("3시간");
    expect(askQuestions([{ text: "할까?", rec: null, yesNo: true } as never])[0]!.options.map((o) => o.label)).toEqual(["하자", "하지 말자", "나중에", "삭제"]);
  });
});

describe("주인 언어가 en 이면 영어", () => {
  it("같은 표·함수가 영어로", () => {
    setLanguage("en");
    expect(STATE_WORD.needs_attention).toBe("Awaiting approval");
    expect(shortAgo("2026-12-14T09:00:00Z", now)).toBe("3h");
    expect(askQuestions([{ text: "Do it?", rec: null, yesNo: true } as never])[0]!.options.map((o) => o.label)).toEqual(["Yes, do it", "No, don't", "Later", "Delete"]);
  });
});
