import { describe, expect, it } from "vitest";
import { byTime, calEvents, dropped, upcomingEvents, type CalItem } from "./calendar-pick.ts";
import { pickNextEvent } from "./g2/hud.ts";

// 시간(한국): 날짜 오프셋 0 = 2026-10-19(월)
const kst = (h: number, m = 0, day = 0) => `2026-10-${19 + day}T${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:00+09:00`;
const ms = (h: number, m = 0, day = 0) => Date.parse(kst(h, m, day));
const ev = (summary: string, s: string, e: string, more: Partial<CalItem> = {}): CalItem => ({ summary, start: { dateTime: s }, end: { dateTime: e }, ...more });
const allDay = (summary: string, d: string, end?: string): CalItem => ({ summary, start: { date: d }, ...(end ? { end: { date: end } } : {}) });
const me = (responseStatus: string) => ({ attendees: [{ self: true, responseStatus }, { responseStatus: "accepted" }] });
const titles = (items: CalItem[], now: number) => upcomingEvents(items, now).map((x) => x.title);

describe("일정 고르기 공통 규칙", () => {
  it("취소·내가 거절한 일정은 빼고, 남이 거절한 것·응답 안 한 것은 둔다", () => {
    expect(dropped({ status: "cancelled" })).toBe(true);
    expect(dropped(me("declined"))).toBe(true);
    expect(dropped(me("needsAction"))).toBe(false);
    expect(dropped({ attendees: [{ self: true, responseStatus: "accepted" }, { responseStatus: "declined" }] })).toBe(false);
    expect(dropped({})).toBe(false);
  });

  it("차례: 진행 중 짧은 일정 → 오늘 곧 시작 → 진행 중 근무 → 오늘 종일 → 내일 시간 → 내일 종일 → 그 뒤 날", () => {
    const items = [
      allDay("모레 종일", "2026-10-21"),
      ev("모레 회의", kst(9, 0, 2), kst(10, 0, 2)),
      allDay("내일 종일", "2026-10-20"),
      ev("내일 회의", kst(9, 0, 1), kst(10, 0, 1)),
      allDay("오늘 종일", "2026-10-19"),
      ev("근무", kst(9), kst(18)),
      ev("저녁", kst(19), kst(20)),
      ev("회의", kst(13, 10), kst(14)),
      ev("통화", kst(12, 50), kst(13, 20)),
      ev("끝난 것", kst(11), kst(12)),
    ];
    expect(titles(items, ms(13))).toEqual(["통화", "회의", "저녁", "근무", "오늘 종일", "내일 회의", "내일 종일", "모레 회의", "모레 종일"]);
    const x = upcomingEvents(items, ms(13));
    expect(x.find((e) => e.title === "근무")).toMatchObject({ now: true, rank: 3, end: kst(18) });
    expect(x.find((e) => e.title === "오늘 종일")).toMatchObject({ now: true, allDay: true, end: null, rank: 4 });
    expect(x.find((e) => e.title === "회의")).toMatchObject({ now: false, rank: 2 });
  });

  it("끝난 것은 끝 시각으로(시간 일정), 끝 날짜로(종일 — 어제부터 이어지는 것은 오늘 것)", () => {
    const items = [ev("짧은 회의", kst(13), kst(13, 30)), allDay("어제", "2026-10-18"), allDay("출장", "2026-10-18", "2026-10-21")];
    expect(titles(items, ms(13, 29))).toEqual(["짧은 회의", "출장"]);
    expect(titles(items, ms(13, 30))).toEqual(["출장"]);
    expect(calEvents(items, ms(13, 30)).filter((x) => x.ended).sort(byTime).map((x) => x.title)).toEqual(["어제", "짧은 회의"]);
  });

  it("시작이 같으면 받은 차례와 상관없이 늘 같은 차례(끝 → 제목 → id)", () => {
    const a = ev("나 회의", kst(15), kst(16), { id: "b" });
    const b = ev("가 회의", kst(15), kst(16), { id: "a" });
    const c = ev("가 회의", kst(15), kst(16), { id: "0" });
    const short = ev("하 짧은 것", kst(15), kst(15, 30), { id: "z" });
    const want = ["하 짧은 것", "가 회의", "가 회의", "나 회의"];
    expect(titles([a, b, c, short], ms(14))).toEqual(want);
    expect(titles([short, c, b, a], ms(14))).toEqual(want);
    expect(upcomingEvents([a, b, c, short], ms(14)).map((x) => x.item.id)).toEqual(["z", "0", "a", "b"]);
    expect(upcomingEvents([b, c], ms(14)).map((x) => x.item.id)).toEqual(upcomingEvents([c, b], ms(14)).map((x) => x.item.id));
  });

  it("안경 상태 줄(pickNextEvent, #37)과 같은 것을 맨 앞에 둔다", () => {
    const work = ev("근무", kst(9), kst(18));
    const cases: [CalItem[], number][] = [
      [[work, ev("회의", kst(13, 10), kst(14))], ms(13)],
      [[work, ev("회의", kst(13, 10), kst(14))], ms(13, 20)],
      [[work, ev("아침 회의", kst(9, 0, 1), kst(10, 0, 1))], ms(17)],
      [[work, ev("아침 회의", kst(9, 0, 1), kst(10, 0, 1))], ms(18)],
      [[allDay("오늘 행사", "2026-10-19", "2026-10-20"), allDay("생일", "2026-10-20")], ms(22)],
      [[allDay("생일", "2026-10-20"), ev("회의", kst(9, 0, 1), kst(10, 0, 1))], ms(22)],
      [[...Array.from({ length: 10 }, (_, i) => allDay(`종일 ${i}`, "2026-10-19")), ev("회의", kst(14), kst(15))], ms(13)],
      [[ev("나", kst(15), kst(16), { id: "b" }), ev("가", kst(15), kst(16), { id: "a" }), ev("하", kst(15), kst(15, 30))], ms(14)],
      [[ev("거절", kst(14, 30), kst(15), me("declined")), ev("취소", kst(14, 10), kst(15), { status: "cancelled" }), ev("회의", kst(15), kst(16))], ms(14)],
      [[ev("짧은 회의", kst(13), kst(13, 30)), ev("다음 회의", kst(15), kst(16))], ms(13, 30)],
      [[ev("끝남", kst(13), kst(13, 30))], ms(14)],
    ];
    for (const [items, now] of cases) {
      const hud = pickNextEvent(items, now);
      const first = upcomingEvents(items, now)[0];
      expect(first ? { start: first.start, allDay: first.allDay } : null).toEqual(hud ? { start: hud.start, allDay: hud.allDay } : null);
      if (hud) expect(hud.title.startsWith(first!.title)).toBe(true);
    }
  });
});
