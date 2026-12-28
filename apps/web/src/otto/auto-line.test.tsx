// OTTO 화면 「자동화」(O-118): 때의 글, 접힌 줄의 셈, 펼친 판.
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { AutoRoutine, Automations } from "../api.ts";
import { parentHash, parseHash, TALK_HASH } from "../nav.ts";
import { hereOf } from "../shell/contents-column.tsx";
import { AutoPanel, autoSummary, whenText } from "./auto-line.tsx";

const r = (p: Partial<AutoRoutine>): AutoRoutine => ({ id: "a", name: "아침 날씨", ask: "날씨를 한 줄로", when: { kind: "time", times: ["08:00"] }, on: true, nextAt: "2027-01-08T23:00:00.000Z", last: null, waiting: false, ...p });
const data = (routines: AutoRoutine[]): Automations => ({
  settings: { room: "모임방", coach: "", on: { meetup: true, cancel: false, coach: false }, mode: { meetup: "ask", cancel: "ask" } },
  trialEnds: null, calendarOk: true, coach: [], rooms: [], routines,
  meetups: [{ stage: "asking", step: "post", over: false } as Automations["meetups"][number]],
});

describe("자동화 줄", () => {
  it("때를 읽는 글로", () => {
    expect(whenText({ kind: "time", times: ["08:00"] })).toBe("매일 08:00");
    expect(whenText({ kind: "time", times: ["08:00", "20:00"], days: [3, 1] })).toBe("매주 월 · 수 08:00 · 20:00");
    expect(whenText({ kind: "time", times: ["09:00"], monthday: 1 })).toBe("매달 1일 09:00");
    expect(whenText({ kind: "every", minutes: 120, from: "09:00", to: "18:00" })).toBe("09:00–18:00 2시간마다");
    expect(whenText({ kind: "notice", app: "카카오톡", from: "독서 모임", words: ["장소"] })).toBe("알림이 오면 · 카카오톡 · 독서 모임 · “장소”");
  });
  it("켜진 것만 세고, 실패와 기다리는 카드를 확인으로, 가장 이른 것을 다음으로", () => {
    const s = autoSummary(data([r({}), r({ id: "b", name: "먼저", nextAt: "2027-01-08T01:00:00.000Z", last: { at: "2027-01-07T01:00:00.000Z", ok: false, text: "401" } }), r({ id: "c", on: false, nextAt: null, last: { at: "2027-01-07T01:00:00.000Z", ok: false, text: "x" } })]));
    expect(s).toMatchObject({ count: 3, check: 2, next: { name: "먼저" } });
  });
  it("판에는 말로 등록한 것과 방을 고른 테니스 자동화가 보인다", () => {
    const h = renderToStaticMarkup(<AutoPanel data={data([r({ on: false, nextAt: null })])} now={Date.parse("2027-01-08T00:00:00Z")} />);
    expect(h).toContain("아침 날씨");
    expect(h).toContain("꺼짐");
    expect(h).toContain('href="#/errands/auto/meetup"');
    expect(h).not.toContain('href="#/errands/auto/coach"');
  });
  it("자세히 화면은 OTTO 에 속하고 뒤로도 OTTO 다", () => {
    const { route } = parseHash("#/errands/auto/coach");
    expect(parentHash(route)).toBe(TALK_HASH);
    expect(hereOf(route)).toBe("talk");
  });
});
