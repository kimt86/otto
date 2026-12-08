import { describe, expect, it } from "vitest";
import { dayLabel, findWhen, topicMark, pluginShows, scheduleLine, SCHEDULE_SCENE, versionAtLeast, type WhenHit } from "./schedule.ts";

/** 2026-10-24(토) KST 시각 */
const at = (d: string, h = 11, m = 0) => Date.parse(`${d}T${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:00+09:00`);
const SAT = at("2026-10-24");
const ok = (text: string, said = SAT) => {
  const w = findWhen(text, said);
  if (!w?.ok) throw new Error(`${text} → ${JSON.stringify(w)}`);
  return { date: w.date, time: w.time, part: w.part };
};
const skip = (text: string, said = SAT) => {
  const w = findWhen(text, said);
  return w && !w.ok ? w.reason : w ? "ok" : null;
};

describe("일정 확인 — 날짜·시각 풀이(말한 때 기준, 한국 시각)", () => {
  it("지시문 예 4개", () => {
    expect(ok("월요일 3시에 보자")).toEqual({ date: "2026-10-26", time: "15:00", part: null });
    expect(ok("다음 주 목요일에 시간 돼?")).toEqual({ date: "2026-10-29", time: null, part: null });
    expect(ok("11월 6일에 보자", at("2026-11-01"))).toEqual({ date: "2026-11-06", time: null, part: null });
    expect(ok("내일 오후에 갈게")).toEqual({ date: "2026-10-25", time: null, part: "오후" });
  });

  it("실제 말투(K-메모 §4.5)", () => {
    // #87 「월요일 몇 시?」 — 시각은 묻는 중이라 그날 요약
    expect(ok("월요일 몇 시?")).toEqual({ date: "2026-10-26", time: null, part: null });
    // #85 「내일 내 차를 맡기고」
    expect(ok("내일 내 차를 맡기고", at("2026-10-23", 9))).toEqual({ date: "2026-10-24", time: null, part: null });
    expect(ok("내일 내 차를 맡기고 3시쯤 찾으러 갈게")).toEqual({ date: "2026-10-25", time: "15:00", part: null });
    // #87 「11월 6일 금요일」 — 요일이 맞는 날짜. 10-23(금)에 말하면 14일 뒤(11-04 부터 60일 안이라 띄운다)
    expect(ok("11월 6일 금요일", at("2026-10-23"))).toEqual({ date: "2026-11-06", time: null, part: null });
    expect(ok("11월 6일 금요일", at("2026-11-02"))).toEqual({ date: "2026-11-06", time: null, part: null });
    // 요일이 날짜와 안 맞으면 애매
    expect(skip("11월 6일 목요일", at("2026-11-02"))).toBe("vague");
  });

  it("시각: 오전/오후가 없으면 1~6시 오후·9~12시 그대로·7·8시 모름, 반·분·때·고유어 숫자", () => {
    expect(ok("내일 10시").time).toBe("10:00");
    expect(ok("내일 12시").time).toBe("12:00");
    expect(ok("내일 7시").time).toBeNull();
    expect(ok("내일 저녁 7시").time).toBe("19:00");
    expect(ok("내일 오전 7시 반").time).toBe("07:30");
    expect(ok("내일 세 시 반에 만나").time).toBe("15:30");
    expect(ok("10월 30일 오후 2시 40분").time).toBe("14:40");
    expect(ok("모레 14:00 어때").time).toBe("14:00");
    expect(ok("내일 한 시간만 하자").time).toBeNull(); // 「한 시간」은 시각이 아님
    expect(ok("내일 아침에").part).toBe("아침");
  });

  it("오늘은 시각·때가 있어야 하고 지난 시각은 안 띄운다", () => {
    expect(ok("오늘 저녁 7시에 봐")).toEqual({ date: "2026-10-24", time: "19:00", part: null });
    expect(skip("오늘 날씨 좋다")).toBe("vague");
    expect(skip("오늘 아침에 먹은 거")).toBe("past");
    expect(skip("오늘 9시 회의")).toBe("past"); // 11시에 말함
  });

  it("지난 날짜는 안 띄운다", () => {
    expect(skip("어제 갔어")).toBe("past");
    expect(skip("지난주 목요일에")).toBe("past");
    expect(skip("이번 주 목요일에")).toBe("past"); // 토요일에 말함
    expect(skip("10월 20일에 왔어")).toBe("past");
    expect(skip("월요일에 병원 갔었어")).toBe("past");
    // 정한 앞일을 지난 말투로 전하면 다가오는 날
    expect(ok("월요일에 보기로 했어").date).toBe("2026-10-26");
  });

  it("애매한 말은 안 띄운다", () => {
    expect(findWhen("언제 한번 보자", SAT)).toBeNull();
    expect(findWhen("다음 주에 보자", SAT)).toBeNull();
    expect(findWhen("나중에 3시쯤", SAT)).toBeNull();
    expect(skip("토요일에 보자")).toBe("vague"); // 오늘이 토요일
    expect(skip("다음 월요일에")).toBe("vague"); // 오는 월요일? 다음 주 월요일?
    expect(skip("매주 월요일 회의")).toBe("vague");
    expect(skip("월요일마다 가")).toBe("vague");
    expect(skip("오늘이나 내일")).toBe("vague"); // 날짜가 둘(「오늘 말고 내일」은 내일 — 아래)
    expect(findWhen("3일에 한 번", SAT)).toBeNull();
    expect(findWhen("오늘날 사람들은", SAT)).toBeNull();
  });

  it("날짜 말이 여럿: 「A 말고/아니고/안 돼, B」는 B, 남은 날이 둘이면 애매(측정 Q S1 틀림 7개)", () => {
    expect(ok("내일은 안 돼, 모레 3시는?")).toEqual({ date: "2026-10-26", time: "15:00", part: null });
    expect(ok("월요일 말고 화요일 3시")).toEqual({ date: "2026-10-27", time: "15:00", part: null });
    expect(ok("내일 아니고 모레")).toEqual({ date: "2026-10-26", time: null, part: null });
    expect(ok("오늘 말고 내일 보자").date).toBe("2026-10-25");
    expect(ok("11월 1일 말고 10월 28일").date).toBe("2026-10-28");
    expect(ok("모레 3시 말고 내일")).toEqual({ date: "2026-10-25", time: null, part: null }); // 지운 날의 시각은 안 붙임
    expect(skip("수요일이나 목요일")).toBe("vague");
    expect(skip("다음 주 수요일 아니면 목요일")).toBe("vague");
    expect(skip("토요일 일요일 다 돼")).toBe("vague");
    expect(skip("내일은 안 돼")).toBe("vague"); // 지우고 남은 날이 없음
    expect(skip("그 다음 주 화요일")).toBe("vague");
  });

  it("시각은 그 날짜 말에 붙은 것만(떨어진 앞 시각은 안 붙임)", () => {
    expect(ok("6시에 퇴근하고 내일 보자.")).toEqual({ date: "2026-10-25", time: null, part: null });
    expect(ok("3시 반에 내일 회의").time).toBe("15:30");
    expect(ok("수요일 5시에 회의 있고 레슨도 있어.").time).toBe("17:00");
    expect(ok("저녁에 밥 먹고 내일 보자").part).toBeNull();
  });

  it("시각을 고르는 말(「3시 아니면 4시」, 「2시나 3시」)은 시각 없이 그날 요약, 「2시에서 4시 사이」는 앞 시각", () => {
    expect(ok("내일 3시 아니면 4시")).toEqual({ date: "2026-10-25", time: null, part: null });
    expect(ok("목요일 2시나 3시")).toEqual({ date: "2026-10-29", time: null, part: null });
    expect(ok("내일 3시 또는 4시에")).toEqual({ date: "2026-10-25", time: null, part: null });
    expect(ok("내일 2시에서 4시 사이").time).toBe("14:00");
  });

  it("시각을 바로잡으면(「아니/아니고/말고」) 뒤 시각 — 날짜 바로잡기와 같은 원칙", () => {
    expect(ok("내일 아침… 9시… 아니 10시")).toEqual({ date: "2026-10-25", time: "10:00", part: null });
    expect(ok("내일 3시 말고 4시").time).toBe("16:00"); // 날짜를 지운 게 아니다
    expect(ok("모레 3시 아니고 5시").time).toBe("17:00");
    expect(ok("내일 3시 말고 모레")).toEqual({ date: "2026-10-26", time: null, part: null }); // 날짜를 바로잡으면 지운 날의 시각은 안 붙임
  });

  it("지난 날 말(어저께·그제·엊그저께)과 넓은 때(「11월 중」)도 알아본다 — 운영 자막에서 틀렸던 말", () => {
    expect(skip("어저께는… 할머니 내일")).toBe("vague"); // 말줄임은 문장을 끊지 않는다 — 날이 둘
    expect(skip("어저께는 할머니 내일")).toBe("vague");
    expect(skip("어저께 갔어")).toBe("past");
    expect(skip("그제 갔어")).toBe("past");
    expect(skip("엊그저께 왔어")).toBe("past");
    expect(ok("그제서야 내일 알았어").date).toBe("2026-10-25"); // 「그제서야」는 날이 아님
    expect(skip("11월 중에 한 번, 일요일에")).toBe("vague");
    expect(skip("11월쯤 일요일에")).toBe("vague");
    expect(ok("11월 6일에 보자").date).toBe("2026-11-06"); // 날이 있으면 넓은 때가 아님
  });

  it("60일(SCHEDULE_DAYS) 밖은 안 띄운다(11-04 7일 → 60일 — 「11월 14일 결혼식」처럼 먼 날도)", () => {
    expect(ok("11월 6일에 보자").date).toBe("2026-11-06");
    expect(ok("다다음 주 화요일").date).toBe("2026-11-03");
    expect(ok("다음 주 일요일").date).toBe("2026-11-01");
    expect(ok("12월 20일에 보자").date).toBe("2026-12-20"); // 56일 뒤
    expect(skip("12월 30일에 보자")).toBe("far"); // 66일 뒤
  });

  it("문장이 여럿이면 띄울 만한 문장을, 자리(at)와 함께", () => {
    const t = "어제 갔었어. 그럼 모레 2시는?";
    const w = findWhen(t, SAT)!;
    expect(w).toMatchObject({ ok: true, date: "2026-10-26", time: "14:00" });
    expect(t.slice(w.at)).toMatch(/^그럼 모레/);
  });
});

describe("일정 확인 — 한 줄(가짜 일정)", () => {
  const ev = (summary: string, s: string, e: string, more: Record<string, unknown> = {}) => ({ summary, start: { dateTime: `${s}:00+09:00` }, end: { dateTime: `${e}:00+09:00` }, ...more });
  const allDay = (summary: string, d: string, end?: string) => ({ summary, start: { date: d }, ...(end ? { end: { date: end } } : {}) });
  const when = (text: string) => findWhen(text, SAT) as Extract<WhenHit, { ok: true }>;
  const items = [
    allDay("연차", "2026-10-29"),
    ev("치과", "2026-10-29T14:00", "2026-10-29T15:00"),
    ev("팀 회의", "2026-10-26T14:30", "2026-10-26T15:30"),
    ev("점심 약속", "2026-10-27T12:00", "2026-10-27T13:00"),
    ev("병원", "2026-10-27T15:00", "2026-10-27T16:00"),
    ev("저녁 모임", "2026-10-27T19:00", "2026-10-27T21:00"),
    ev("취소된 것", "2026-10-28T15:00", "2026-10-28T16:00", { status: "cancelled" }),
  ];

  it("비어 있음 / 겹침 / 그날 요약 / 외 N / 일정 없음 — 문장으로(11-03), 은·는은 끝소리로", () => {
    expect([topicMark("오후"), topicMark("16:30"), topicMark("10:00"), topicMark("09:05"), topicMark("저녁")]).toEqual(["는", "은", "은", "는", "은"]);
    expect(scheduleLine(when("다음 주 월요일 4시 반"), items, SAT)).toEqual({ kind: "free", title: "월 10/26 16:30은 비어 있습니다." });
    expect(scheduleLine(when("월요일 3시"), items, SAT)).toEqual({ kind: "busy", title: "월 10/26 15:00에 14:30 팀 회의 일정이 겹칩니다." });
    expect(scheduleLine(when("월요일 2시"), items, SAT)).toEqual({ kind: "busy", title: "월 10/26 14:00에 14:30 팀 회의 일정이 겹칩니다." }); // 1시간 안에 시작
    expect(scheduleLine(when("다음 주 목요일"), items, SAT)).toEqual({ kind: "busy", title: "목 10/29에 연차 · 14:00 치과 일정이 있습니다." });
    expect(scheduleLine(when("화요일에 봐"), items, SAT)).toEqual({ kind: "busy", title: "화 10/27에 12:00 점심 약속 · 15:00 병원 외 1 일정이 있습니다." });
    expect(scheduleLine(when("화요일 오후"), items, SAT)).toEqual({ kind: "busy", title: "화 10/27 오후에 12:00 점심 약속 · 15:00 병원 일정이 있습니다." });
    expect(scheduleLine(when("목요일 10시"), items, SAT)).toEqual({ kind: "free", title: "목 10/29 10:00은 비어 있습니다.(종일 연차)" });
    expect(scheduleLine(when("수요일 3시"), items, SAT)).toEqual({ kind: "free", title: "수 10/28 15:00은 비어 있습니다." }); // 취소된 일정은 뺌
    expect(scheduleLine(when("금요일"), items, SAT)).toEqual({ kind: "free", title: "금 10/30에는 일정이 없습니다." });
  });

  it("긴 제목은 줄이고, 여러 날 종일 일정도 그날에 든다", () => {
    const long = [allDay("가을 워크숍 제주도 2박 3일", "2026-10-28", "2026-10-31")];
    expect(scheduleLine(when("목요일"), long, SAT).title).toBe("목 10/29에 가을 워크숍 제주… 일정이 있습니다.");
    expect(dayLabel("2026-11-06")).toBe("금 11/6");
  });
});

describe("옛 플러그인 보호", () => {
  it("일정 확인은 0.1.25 부터, 다른 장면은 버전과 상관없이", () => {
    expect(versionAtLeast("0.1.25", "0.1.25")).toBe(true);
    expect(versionAtLeast("0.1.30", "0.1.25")).toBe(true);
    expect(versionAtLeast("0.2.0", "0.1.25")).toBe(true);
    expect(versionAtLeast("0.1.24", "0.1.25")).toBe(false);
    expect(versionAtLeast("0.1.9", "0.1.25")).toBe(false);
    expect(versionAtLeast(undefined, "0.1.25")).toBe(false);
    expect(versionAtLeast("dev", "0.1.25")).toBe(false);
    expect(pluginShows(SCHEDULE_SCENE, "0.1.23")).toBe(false);
    expect(pluginShows(SCHEDULE_SCENE, "0.1.25")).toBe(true);
    expect(pluginShows("curious", "0.1.23")).toBe(true);
    expect(pluginShows("commitment", undefined)).toBe(true);
  });
});
