import { describe, expect, it } from "vitest";
import { calendarEventsUntil, HUD_MAX_EVENTS, hudEventsUntil, hudKey, HudService, parseWeather, pickNextEvent, pickRain, weatherUrl, wmo } from "./hud.ts";

const NOW = Date.parse("2026-10-19T05:30:00.000Z"); // 14:30 KST

describe("HUD", () => {
  it("WMO 날씨 코드 → 한국어·그림", () => {
    expect(wmo(0)).toEqual({ text: "맑음", icon: "sun" });
    expect(wmo(2).icon).toBe("partly");
    expect(wmo(63)).toEqual({ text: "비", icon: "rain" });
    expect(wmo(82).text).toBe("세찬 소나기");
    expect(wmo(75).icon).toBe("snow");
    expect(wmo(95).icon).toBe("storm");
  });

  it("Open-Meteo 응답 → 날씨(반올림, 없는 칸은 뺌)", () => {
    const j = {
      current: { temperature_2m: 18.4, apparent_temperature: 16.6, weather_code: 1 },
      daily: { temperature_2m_max: [21.2], temperature_2m_min: [13.5], precipitation_probability_max: [null] },
    };
    expect(parseWeather(j, "부산", "x")).toEqual({ temp: 18, feels: 17, hi: 21, lo: 14, text: "대체로 맑음", icon: "sun", place: "부산", at: "x" });
    expect(parseWeather({}, "부산", "x")).toBeNull();
    expect(weatherUrl(35.18, 129.08)).toContain("current=temperature_2m%2Capparent_temperature%2Cweather_code");
  });

  // 비 소식(0.2.0~): Open-Meteo 시간별 강수확률(Asia/Seoul 벽시계)에서 7일 안 50% 이상 첫 연속 시간대
  const hourly = (from: string, probs: (number | null)[]) => {
    const t0 = Date.parse(`${from}:00+09:00`);
    const time = probs.map((_, i) => new Date(t0 + i * 3600_000 + 9 * 3600_000).toISOString().slice(0, 16));
    return { hourly: { time, precipitation_probability: probs } };
  };
  it("비 소식: 50% 이상 첫 연속 시간대(49%는 아님), 그 안 최고 확률", () => {
    // NOW = 10-19 14:30 KST. 15시 49% · 16~18시 50·80·60% · 19시 10% · 21시 90%
    const j = hourly("2026-10-19T14:00", [0, 49, 50, 80, 60, 10, 0, 90]);
    expect(pickRain(j, NOW)).toEqual({ start: "2026-10-19T16:00:00+09:00", end: "2026-10-19T19:00:00+09:00", max: 80 });
  });
  it("비 소식: 지금 비 시간대 안이면 그 시간대(시작이 지금보다 앞), 막 끝난 시간은 아님", () => {
    // 13시(지난 시간)는 빼고 지금 시간(14시)부터 — 확률도 지금부터의 최고
    expect(pickRain(hourly("2026-10-19T13:00", [70, 60, 20]), NOW)).toEqual({ start: "2026-10-19T14:00:00+09:00", end: "2026-10-19T15:00:00+09:00", max: 60 });
    // 13시만 비(14시 앞에 끝남) → 14:30 엔 지난 비
    expect(pickRain(hourly("2026-10-19T13:00", [70, 20, 20]), NOW)).toBeNull();
  });
  it("비 소식: 자정을 넘는 시간대는 한 덩어리, null 은 비 아님", () => {
    const j = hourly("2026-10-19T22:00", [null, 55, 98, 97, 30]);
    expect(pickRain(j, NOW)).toEqual({ start: "2026-10-19T23:00:00+09:00", end: "2026-10-20T02:00:00+09:00", max: 98 });
  });
  it("비 소식: 7일 뒤 시작은 안 봄, 없거나 모양이 이상하면 null", () => {
    const probs = Array.from({ length: 8 * 24 }, (_, i) => (i === 7 * 24 + 15 ? 90 : 0)); // 10-26 15시(7일 + 30분 뒤)
    expect(pickRain(hourly("2026-10-19T00:00", probs), NOW)).toBeNull();
    probs[7 * 24 + 14] = 90; // 10-26 14시 — 7일 안(14:30 앞에 시작)
    expect(pickRain(hourly("2026-10-19T00:00", probs), NOW)).toMatchObject({ start: "2026-10-26T14:00:00+09:00", end: "2026-10-26T16:00:00+09:00" });
    expect(pickRain(hourly("2026-10-19T14:00", [0, 10, 20]), NOW)).toBeNull();
    expect(pickRain({}, NOW)).toBeNull();
    expect(pickRain(null, NOW)).toBeNull();
    expect(pickRain({ hourly: { time: ["x"], precipitation_probability: [90] } }, NOW)).toBeNull();
    expect(pickRain({ hourly: { time: ["2026-10-19T15:00"], precipitation_probability: [90, 80] } }, NOW)).toBeNull();
  });
  it("비 소식: 날씨와 같은 요청(hourly·8일), 받은 뒤 부를 때마다 지금 시각으로 다시 고르고 바뀌면 hudKey 도 바뀐다", async () => {
    const url = weatherUrl(35.18, 129.08);
    expect(url).toContain("hourly=precipitation_probability");
    expect(url).toContain("forecast_days=8");
    const hud = new HudService({
      place: { lat: 35.18, lon: 129.08, name: "부산" },
      approvals: () => 0,
      fetch: (async () => new Response(JSON.stringify({ current: { temperature_2m: 18, weather_code: 61 }, ...hourly("2026-10-19T14:00", [0, 70, 0]) }))) as typeof fetch,
    });
    const a = await hud.refresh(NOW);
    expect(a.rain).toEqual({ start: "2026-10-19T15:00:00+09:00", end: "2026-10-19T16:00:00+09:00", max: 70 });
    const b = await hud.refresh(NOW + 2 * 3600_000); // 16:30 — 비 시간대가 지남(다시 받지 않아도 빠진다)
    expect(b.rain).toBeNull();
    expect(hudKey(a)).not.toBe(hudKey(b));
  });

  it("다음 일정: 하는 중인 짧은 일정, 없으면 곧 시작할 것, 취소된 건 빼고, 없으면 하루 종일 일정", () => {
    const at = (h: number) => new Date(NOW + h * 3600_000).toISOString();
    const items = [
      { summary: "종일 행사", start: { date: "2026-10-19" } },
      { summary: "끝난 회의", start: { dateTime: at(-2) }, end: { dateTime: at(-1) } },
      { summary: "취소됨", status: "cancelled", start: { dateTime: at(0.2) }, end: { dateTime: at(1) } },
      { summary: "디자인 회의", start: { dateTime: at(0.5) }, end: { dateTime: at(1.5) } },
      { summary: "하는 중", start: { dateTime: at(-0.3) }, end: { dateTime: at(0.2) } },
    ];
    expect(pickNextEvent(items, NOW)).toEqual({ title: "하는 중 외 1건", start: at(-0.3), allDay: false, more: "외 1건" });
    expect(pickNextEvent(items.slice(0, 2), NOW)).toEqual({ title: "종일 행사", start: "2026-10-19", allDay: true });
    expect(pickNextEvent([], NOW)).toBeNull();
  });

  it("HUD 응답이 시각(날씨 받은 시각)·다음 일정·승인 대기 수를 담는다(세션 요약은 안경 서비스 U14b 가 얹는다)", async () => {
    const hud = new HudService({
      place: { lat: 37.5, lon: 127.0, name: "서울" },
      approvals: () => 3,
      events: async () => [{ id: "e1", summary: "치과", start: { dateTime: "2026-10-19T16:00:00+09:00" }, end: { dateTime: "2026-10-19T17:00:00+09:00" } }] as never,
      fetch: (async () => new Response(JSON.stringify({ current: { temperature_2m: 12, weather_code: 3 } }))) as unknown as typeof fetch,
    });
    const h = await hud.refresh(NOW);
    expect(h.weather?.at).toBe(new Date(NOW).toISOString());
    expect(h.next?.title).toBe("치과");
    expect(h.approvals).toBe(3);
  });
  it("날씨는 15분마다만 가져오고, 받은 시각만 바뀐 건 '바뀜'으로 안 친다", async () => {
    let calls = 0;
    const hud = new HudService({
      place: { lat: 35.18, lon: 129.08, name: "부산" },
      approvals: () => 0,
      fetch: (async () => {
        calls++;
        return new Response(JSON.stringify({ current: { temperature_2m: 18, weather_code: 0 } }));
      }) as unknown as typeof fetch,
    });
    const a = await hud.refresh(NOW);
    const b = await hud.refresh(NOW + 60_000);
    expect(calls).toBe(1);
    expect(a).toMatchObject({ weather: { temp: 18, text: "맑음" }, next: null });
    expect(a).not.toHaveProperty("cc"); // Claude Code 세션 수는 글라스에 안 보낸다
    expect(hudKey(a)).toBe(hudKey(b));
    await hud.refresh(NOW + 16 * 60_000);
    expect(calls).toBe(2);
  });
  // 시간(한국): 날짜 오프셋 0 = 2026-10-19
  const kst = (h: number, m = 0, day = 0) => `2026-10-${19 + day}T${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:00+09:00`;
  const ms = (h: number, m = 0, day = 0) => Date.parse(kst(h, m, day));
  const ev = (summary: string, s: string, e: string, more: Record<string, unknown> = {}) => ({ summary, start: { dateTime: s }, end: { dateTime: e }, ...more });
  const allDay = (summary: string, d: string, end?: string) => ({ summary, start: { date: d }, ...(end ? { end: { date: end } } : {}) });

  it("13:00 에 9~18시 근무가 진행 중이어도 10분 뒤 회의가 보인다(3시간 넘게 진행 중이라 지우던 것)", () => {
    const work = ev("근무", kst(9), kst(18));
    const meeting = ev("회의", kst(13, 10), kst(14));
    expect(pickNextEvent([work, meeting], ms(13))).toEqual({ title: "회의", start: kst(13, 10), allDay: false });
    // 회의가 시작되면 그 회의(짧은 진행 중이 긴 진행 중보다 먼저)
    expect(pickNextEvent([work, meeting], ms(13, 20))?.title).toBe("회의");
    // 근무만 남으면 근무 — 하나도 안 나오는 경우는 없다(예전엔 12시 넘으면 빈칸)
    expect(pickNextEvent([work, meeting], ms(14, 30))).toEqual({ title: "근무", start: kst(9), allDay: false });
    // 오늘 남은 게 근무뿐이면 내일 일정보다 근무, 근무가 끝나면 내일 일정
    const tomorrow = ev("아침 회의", kst(9, 0, 1), kst(10, 0, 1));
    expect(pickNextEvent([work, tomorrow], ms(17))?.title).toBe("근무");
    expect(pickNextEvent([work, tomorrow], ms(18))).toEqual({ title: "아침 회의", start: kst(9, 0, 1), allDay: false });
    // 근무 중 오늘 나중 일정(19시 저녁)도 근무보다 먼저
    expect(pickNextEvent([work, ev("저녁", kst(19), kst(20))], ms(13))?.title).toBe("저녁");
  });

  it("일정 14개: 첫 것 하나 + 「외 13건」(같은 날 아직 시작 안 한 것만 센다)", () => {
    const items = Array.from({ length: 14 }, (_, i) => ev(`일정 ${i + 1}`, kst(9 + i), kst(9 + i, 30)));
    expect(pickNextEvent(items, ms(8))).toEqual({ title: "일정 1 외 13건", start: kst(9), allDay: false, more: "외 13건" });
    // 내일 일정·진행 중인 근무·오늘 종일은 안 센다, 끝난 것도 안 센다
    const plus = [...items, ev("내일", kst(9, 0, 1), kst(10, 0, 1)), ev("근무", kst(7), kst(18)), allDay("휴가", "2026-10-19")];
    expect(pickNextEvent(plus, ms(8))?.more).toBe("외 13건");
    expect(pickNextEvent(plus, ms(12, 10))).toEqual({ title: "일정 4 외 10건", start: kst(12), allDay: false, more: "외 10건" });
    // 마지막 하나면 「외」 없음
    expect(pickNextEvent(items, ms(22, 10))).toEqual({ title: "일정 14", start: kst(22), allDay: false });
  });

  it("22:00 에 내일 종일 일정: 내일 것으로(start 가 내일 날짜 — 플러그인이 「내일」), 오늘 종일이 끝난 뒤", () => {
    expect(pickNextEvent([allDay("오늘 행사", "2026-10-19", "2026-10-20"), allDay("생일", "2026-10-20")], ms(22))).toEqual({ title: "오늘 행사", start: "2026-10-19", allDay: true });
    // 오늘 종일이 없으면 내일 종일, 내일 시간 일정이 있으면 그게 먼저(내일 종일은 「외」로 센다)
    expect(pickNextEvent([allDay("생일", "2026-10-20")], ms(22))).toEqual({ title: "생일", start: "2026-10-20", allDay: true });
    expect(pickNextEvent([allDay("생일", "2026-10-20"), ev("회의", kst(9, 0, 1), kst(10, 0, 1))], ms(22))).toEqual({
      title: "회의 외 1건",
      start: kst(9, 0, 1),
      allDay: false,
      more: "외 1건",
    });
    // 어제부터 이어지는 종일 일정은 오늘 것
    expect(pickNextEvent([allDay("출장", "2026-10-18", "2026-10-21")], ms(22))).toEqual({ title: "출장", start: "2026-10-18", allDay: true });
    // 종일 일정을 보일 땐 그날 다른 종일 일정도 센다
    expect(pickNextEvent([allDay("가", "2026-10-19"), allDay("나", "2026-10-19")], ms(10))?.title).toBe("가 외 1건");
  });

  it("종일 10개 + 14시 회의: 회의가 보이고, 받을 때 10개로 자르지 않는다", async () => {
    const days = Array.from({ length: 10 }, (_, i) => allDay(`종일 ${i}`, "2026-10-19"));
    const meeting = ev("회의", kst(14), kst(15));
    expect(pickNextEvent([...days, meeting], ms(13))).toEqual({ title: "회의", start: kst(14), allDay: false });
    // 가짜 캘린더: Google 처럼 시작 순(종일이 앞)으로 max 개만 준다
    const calls: { timeMin: string; timeMax: string; max: number }[] = [];
    const hud = new HudService({
      place: { lat: 35.18, lon: 129.08, name: "부산" },
      approvals: () => 0,
      fetch: (async () => new Response("{}")) as typeof fetch,
      events: async (timeMin, timeMax, max) => {
        calls.push({ timeMin, timeMax, max });
        return [...days, meeting].slice(0, max);
      },
    });
    expect((await hud.refresh(ms(13))).next).toEqual({ title: "회의", start: kst(14), allDay: false });
    // 받기는 SCHEDULE_DAYS(60일) 뒤 날 끝까지 — 일정 확인 힌트(schedule.ts)와 함께 쓴다
    expect(calls).toEqual([{ timeMin: new Date(ms(13)).toISOString(), timeMax: new Date(Date.parse("2026-12-19T00:00:00+09:00")).toISOString(), max: HUD_MAX_EVENTS }]);
    expect(HUD_MAX_EVENTS).toBeGreaterThan(10);
    expect(hudEventsUntil(ms(0, 30))).toBe(ms(0, 0, 2)); // 0시 30분에도 내일 끝(모레 0시)까지
    expect(calendarEventsUntil(ms(23, 59))).toBe(Date.parse("2026-12-19T00:00:00+09:00")); // 10-19 + 61일
  });

  it("8일 치를 받아도 상태 줄은 내일 끝까지에서만 고른다, 받아 둔 일정은 calendar() 로 기다림 없이", async () => {
    let fail = false;
    const later = ev("사흘 뒤 회의", kst(10, 0, 3), kst(11, 0, 3));
    const farDay = allDay("나흘 뒤 연차", "2026-10-23");
    const hud = new HudService({
      place: { lat: 35.18, lon: 129.08, name: "부산" },
      approvals: () => 0,
      fetch: (async () => new Response("{}")) as typeof fetch,
      events: async () => {
        if (fail) throw new Error("끊김");
        return [ev("오늘 회의", kst(13), kst(14)), later, farDay];
      },
    });
    expect(hud.calendar(ms(12))).toBeNull(); // 아직 못 받음
    expect((await hud.refresh(ms(15))).next).toBeNull(); // 오늘 회의는 끝, 사흘 뒤 회의·연차는 상태 줄에 안 나온다
    expect(hud.calendar(ms(15))).toEqual({ items: [ev("오늘 회의", kst(13), kst(14)), later, farDay], at: ms(15) });
    expect(hud.calendar(ms(15, 21))).toBeNull(); // 20분 넘게 못 받았으면 안 씀
    fail = true;
    await hud.refresh(ms(15, 6));
    expect(hud.calendar(ms(15, 6))).toBeNull(); // 받기 실패 — 「비어 있음」을 잘못 말하지 않게
    expect(new HudService({ place: { lat: 0, lon: 0, name: "" }, approvals: () => 0 }).calendar(ms(15))).toBeNull(); // 일정 연결 없음
  });

  it("끝난 일정은 끝 시각에 바로 빠진다(일정을 다시 받는 5분을 기다리지 않음)", async () => {
    let fetched = 0;
    const hud = new HudService({
      place: { lat: 35.18, lon: 129.08, name: "부산" },
      approvals: () => 0,
      fetch: (async () => new Response("{}")) as typeof fetch,
      events: async () => {
        fetched++;
        return [ev("짧은 회의", kst(13), kst(13, 30)), ev("다음 회의", kst(15), kst(16))];
      },
    });
    expect((await hud.refresh(ms(13, 29))).next?.title).toBe("짧은 회의 외 1건");
    expect((await hud.refresh(ms(13, 30))).next).toEqual({ title: "다음 회의", start: kst(15), allDay: false });
    expect(fetched).toBe(1);
    expect((await hud.refresh(ms(16))).next).toBeNull();
  });

  it("시작이 같으면 늘 같은 것(끝 → 제목 → id 순), 거절한 일정·취소된 일정은 거른다", () => {
    const a = ev("나 회의", kst(15), kst(16), { id: "b" });
    const b = ev("가 회의", kst(15), kst(16), { id: "a" });
    const c = ev("가 회의", kst(15), kst(16), { id: "0" });
    const short = ev("하 짧은 것", kst(15), kst(15, 30), { id: "z" });
    expect(pickNextEvent([a, b], ms(14))?.title).toBe("가 회의 외 1건");
    expect(pickNextEvent([b, a], ms(14))?.title).toBe("가 회의 외 1건");
    expect(pickNextEvent([a, short, b], ms(14))?.title).toBe("하 짧은 것 외 2건");
    expect(pickNextEvent([b, c], ms(14))).toEqual(pickNextEvent([c, b], ms(14)));
    const declined = ev("거절한 회의", kst(14, 30), kst(15), { attendees: [{ email: "me", self: true, responseStatus: "declined" }, { email: "x", responseStatus: "accepted" }] });
    const othersDeclined = ev("남이 거절", kst(14, 40), kst(15), { attendees: [{ email: "me", self: true, responseStatus: "accepted" }, { email: "x", responseStatus: "declined" }] });
    const cancelled = ev("취소", kst(14, 10), kst(15), { status: "cancelled" });
    expect(pickNextEvent([declined, cancelled, a], ms(14))).toEqual({ title: "나 회의", start: kst(15), allDay: false });
    expect(pickNextEvent([declined, othersDeclined, a], ms(14))?.title).toBe("남이 거절 외 1건");
    expect(pickNextEvent([declined, cancelled], ms(14))).toBeNull();
  });
});

describe("눈(2026-10-28)", () => {
  const T = Date.parse("2026-10-28T10:30:00+09:00");
  const hours = (from: number, n: number) => Array.from({ length: n }, (_, i) => `2026-10-28T${String(from + i).padStart(2, "0")}:00`);
  it("비 시간대 안에 눈(snowfall > 0)이 있으면 snow", () => {
    const j = { hourly: { time: hours(10, 6), precipitation_probability: [10, 60, 70, 60, 10, 0], snowfall: [0, 0, 0.4, 0, 0, 0] } };
    expect(pickRain(j, T)).toMatchObject({ start: "2026-10-28T11:00:00+09:00", end: "2026-10-28T14:00:00+09:00", snow: true });
    expect(pickRain({ hourly: { ...j.hourly, snowfall: [0, 0, 0, 0, 0, 0] } }, T)).not.toHaveProperty("snow");
    expect(pickRain({ hourly: { time: j.hourly.time, precipitation_probability: j.hourly.precipitation_probability } }, T)).not.toHaveProperty("snow");
  });
});
