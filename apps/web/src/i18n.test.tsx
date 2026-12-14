// 웹 영어판(O-51 ②-2a): 주인 언어가 화면 글을 바꾸고, 한국어는 지금 보이는 글 그대로(바이트 같음).
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { setLanguage } from "@otto/shared/i18n";
import en from "@otto/shared/i18n/en/all-web";
import { addBundle, browserLang } from "./i18n.ts";
import { SETTINGS_GROUPS, TABS, tabLabel } from "./nav.ts";
import { LoginScreen } from "./setup/login.tsx";
import { SETUP_STEPS, waitWord, type AuthState } from "./setup/setup-api.ts";
import { meDotLabel, placeholderOf } from "./shell/desk.tsx";
import { placeAlerts } from "./shell/place-row.tsx";
import { sheetGroups } from "./shell/keys.ts";

beforeAll(() => addBundle("en", en));
afterEach(() => setLanguage("ko"));

const state: AuthState = { mode: "builtin", owner: true, loggedIn: false, setupCodeNeeded: false, timeZone: "Asia/Seoul", language: "ko" };
const text = (html: string) => html.replace(/<!-- -->/g, "").replace(/<[^>]+>/g, "");

describe("한국어는 지금 글 그대로", () => {
  it("로그인 화면 글", () => {
    const html = renderToStaticMarkup(<LoginScreen state={state} onIn={() => {}} />);
    expect(html).toContain('aria-label="OTTO 에 들어가기"');
    expect(text(html)).toContain("들어가려면 비밀번호를 적어 주세요.");
    expect(text(html)).toContain("비밀번호를 잊었으면 OTTO 서버에서 pnpm otto:reset-password 를 실행해요.");
  });
  it("자리 이름·데스크·단축키·자리 알림", () => {
    expect(TABS.map((t) => t.label)).toEqual(["오늘", "계획", "기록", "심부름", "작업실", "들은 것"]);
    expect(SETTINGS_GROUPS.map((g) => g.label)).toEqual(["연결", "계정", "사용량", "기억", "소식", "OTTO", "알림", "앱", "기록"]);
    expect(placeholderOf("records", null)).toBe("한 줄 적기");
    expect(meDotLabel("reconnecting", true)).toBe("나와 OTTO 열기 — 끊김 · 다시 붙는 중, 확인할 것 있음");
    expect(sheetGroups("⌘K")[1]!.rows[3]!.label).toBe("닫기 · 글칸에서 나오기 · 뒤로");
    expect(placeAlerts({ home: null, momo: null, ccWaiting: 2, ccError: false, nanalog: 0 }).workshop).toEqual({ kind: "count", n: 2, label: "승인 기다림 2" });
    expect(waitWord(30_000)).toBe("30초");
    expect(SETUP_STEPS.map((s) => s.word)).toEqual(["주인", "언어·시간대", "두뇌", "Google", "받아쓰기", "작업실"]);
  });
});

describe("주인 언어가 en 이면 영어", () => {
  it("같은 표·함수가 다시 읽으면 영어(다시 읽기 없이)", () => {
    setLanguage("en");
    expect(tabLabel("heard")).toBe("Heard");
    expect(TABS.map((t) => t.label)).toEqual(["Today", "Plan", "Records", "Errands", "Workshop", "Heard"]);
    expect(placeholderOf("records", null)).toBe("Log a line");
    expect(waitWord(1_000)).toBe("1 second");
    expect(waitWord(125_000)).toBe("3 minutes");
    expect(placeAlerts({ home: null, momo: null, ccWaiting: 1, ccError: false, nanalog: 0 }).workshop).toMatchObject({ label: "1 waiting for approval" });
  });
  it("로그인 화면", () => {
    setLanguage("en");
    const html = renderToStaticMarkup(<LoginScreen state={state} onIn={() => {}} />);
    expect(text(html)).toContain("Enter your password to come in.");
    expect(text(html)).toContain("Forgot your password? Run pnpm otto:reset-password on the OTTO server.");
    expect(html).not.toMatch(/[가-힣]/);
  });
});

describe("브라우저 언어(주인 설정을 못 읽을 때)", () => {
  it("ko… 는 ko, 그 밖은 en, 모르면 ko", () => {
    expect(browserLang({ languages: ["ko-KR", "en"] })).toBe("ko");
    expect(browserLang({ languages: ["en-US"] })).toBe("en");
    expect(browserLang({ language: "de" })).toBe("en");
    expect(browserLang({})).toBe("ko");
  });
});
