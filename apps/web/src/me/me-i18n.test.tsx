// 「나와 OTTO」 영어판(O-51 ②-2b): 한국어 글은 옮기기 전과 바이트 같고, 주인 언어가 en 이면 영어.
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { setLanguage } from "@otto/shared/i18n";
import en from "@otto/shared/i18n/en/all-web";
import { addBundle, t } from "../i18n.ts";
import { accountUsageLine } from "../accounts.ts";
import { dayLabel, kindWord } from "../inbox-model.ts";
import { ME_GROUPS, pairValue, THEME_WORD } from "./me-model.ts";
import { meLead } from "./me.tsx";

beforeAll(() => addBundle("en", en));
afterEach(() => setLanguage("ko"));

const at = "2026-12-14T03:00:00.000Z";
const now = Date.parse("2026-12-14T12:00:00");

describe("한국어는 바이트 같음", () => {
  it("묶음·리듬·사용량·알림함·Google 글", () => {
    expect(ME_GROUPS.map((g) => g.label)).toEqual(["OTTO 가 아는 나", "리듬", "연결", "모양", "에이전트·계정", "계정·사용량", "고급"]);
    expect(pairValue("07:30", "09:00")).toBe("평일 07:30 · 주말 09:00");
    expect(THEME_WORD.time).toBe("시간 따라");
    expect(accountUsageLine({ fiveHour: { percent: 1 }, sevenDay: { percent: 47 }, credits: null, at }, Date.parse(at) + 50 * 60_000)).toBe("5시간 1%, 7일 47%, 50분 전");
    expect(kindWord({ kind: "midweek", tag: null, url: null, title: "" }).word).toBe("점검");
    expect(dayLabel("2026-12-09", now)).toBe("12월 9일 (수)");
    expect(meLead({ google: { word: "", tone: "ink" }, memory: null, rhythm: { settings: { weekday: { briefing: "07:30", wrap: "21:30" } } } as never, newBuild: false })).toBe(
      "아직 기억하는 것이 없어요. 이야기할수록 하나씩 적어 둘게요. 아침 07:30에 하루를 열고, 밤 21:30에 닫아요.",
    );
    expect(t("me.clientSay")).toBe("Google Cloud 콘솔의 OAuth 클라이언트(웹 애플리케이션) 값을 넣어 주세요. 맥북 키체인에만 저장돼요.");
  });
});

describe("주인 언어가 en 이면 영어", () => {
  it("같은 표·함수가 영어", () => {
    setLanguage("en");
    expect(ME_GROUPS.map((g) => g.label)).toEqual(["What OTTO knows", "Rhythm", "Connections", "Appearance", "Agents & accounts", "Accounts & usage", "Advanced"]);
    expect(pairValue("07:30", "09:00")).toBe("Weekdays 07:30 · Weekends 09:00");
    expect(accountUsageLine({ fiveHour: { percent: 1 }, sevenDay: { percent: 47 }, credits: null, at }, Date.parse(at) + 50 * 60_000)).toBe("5h 1%, 7d 47%, 50m ago");
    expect(kindWord({ kind: "midweek", tag: null, url: null, title: "" }).word).toBe("Check-in");
    expect(dayLabel("2026-12-09", now)).toBe("Wed, Dec 9");
    expect(t("me.clientSay")).toContain("stored only in this server's secret store");
    expect(t("me.clientSay")).not.toMatch(/Mac|Keychain/);
  });
});
