import { getTextWidth } from "@evenrealities/pretext";
import { describe, expect, it } from "vitest";
import { ICON } from "./icon.ts";
import { replacedNotice, statusLineText, STATUS_GAP, midText, separatorLine, songLabel, SONG_GAP, SONG_MAX_W, withSong, BATT_BAND, CAP_X, captionView, SPEAKER_BAND, speakerBandItems, TOP_BAND, topBandItems, wrapWords, LINE_H, BATT_GAP, BATT_ROOM, batteryOf, BOXES, boxLines, boxWidth, CAPTION_LINES, CAPTION_MS, captionText, dateText, ICON_GAP, isForeign, KoBook, TR_MARK, iconSlot, PAD, RAIN_BAND, rainSoon, rainText, SCREEN_H, SCREEN_W, SITUATION_MS, situationText, topBar, weatherNow, WX_BAND } from "./screen.ts";

// 시험은 TZ=Asia/Seoul 이 아닐 수 있어 폰 시계 날짜는 new Date(y, m, d, h) 로 만든다(로컬 시각)
const at = (m: number, d: number, h: number, min = 0) => new Date(2026, m - 1, d, h, min);
/** 로컬 시각 → ISO(오프셋 붙은 core 모양과 같은 순간) */
const iso = (m: number, d: number, h: number) => at(m, d, h).toISOString();

describe("고정 화면 칸", () => {
  it("칸 5개가 화면 안(배터리 숫자 칸은 위쪽 줄 오른쪽 끝 — 0.3.9), 위쪽 줄 한 줄·가운데 4줄·자막 3줄·틈·상태 줄 1줄(0.5.2), 글 줄은 겹치지 않는다", () => {
    expect(Object.keys(BOXES)).toEqual(["top", "batt", "mid", "caps", "status"]);
    for (const b of Object.values(BOXES)) {
      expect(b.x + b.w).toBeLessThanOrEqual(SCREEN_W);
      expect(b.y + b.h).toBeLessThanOrEqual(SCREEN_H);
    }
    expect(boxLines(BOXES.top)).toBe(1);
    expect(boxLines(BOXES.mid)).toBe(4);
    expect(boxLines(BOXES.caps)).toBe(CAPTION_LINES);
    expect(boxLines(BOXES.status)).toBe(1);
    expect(CAPTION_LINES).toBe(3);
    // 상태 줄 칸은 화면 맨 아래, 자막 칸은 그 위 STATUS_GAP 띄워 — 둘 다 왼쪽 화자 그림 자리(CAP_X)부터 오른쪽 끝까지(0.4.5~)
    expect(BOXES.status.y + BOXES.status.h).toBe(SCREEN_H);
    expect(BOXES.caps.y + BOXES.caps.h + STATUS_GAP).toBe(BOXES.status.y);
    expect(STATUS_GAP).toBeGreaterThanOrEqual(8);
    for (const b of [BOXES.caps, BOXES.status]) {
      expect(b.x).toBe(CAP_X);
      expect(b.x + b.w).toBe(SCREEN_W);
    }
    // 위쪽 줄 → 가운데 → 자막 칸 → 상태 줄 차례로, 칸끼리 겹치지 않는다(0.5.2~ 위쪽 줄과 가운데도)
    expect(BOXES.mid.y).toBeGreaterThanOrEqual(BOXES.top.y + BOXES.top.h);
    expect(BOXES.caps.y).toBeGreaterThanOrEqual(BOXES.mid.y + BOXES.mid.h);
  });
});

describe("위쪽 줄", () => {
  it("요일·날짜·시간: 火 10/27 14:05 — 폰 시계(요일 한자가 앞, 0.3.12)", () => {
    expect(dateText(at(10, 27, 14, 5))).toBe("火 10/27 14:05");
    expect(dateText(at(11, 1, 9, 0))).toBe("日 11/1 09:00");
  });
});

describe("비 소식(7일 안 강수확률 50% 이상 가장 가까운 시간대)", () => {
  const now = at(10, 27, 14, 30); // 화요일
  it("오늘·내일·그 뒤는 요일 날짜, 끝 시각은 그 시각 앞까지(22시 끝 = 21시 칸까지)", () => {
    expect(rainText({ start: iso(10, 27, 16), end: iso(10, 27, 22), max: 70 }, now)).toBe("오늘 16~22시");
    expect(rainText({ start: iso(10, 28, 9), end: iso(10, 28, 12), max: 55 }, now)).toBe("내일 9~12시");
    expect(rainText({ start: iso(11, 1, 16), end: iso(11, 1, 20), max: 90 }, now)).toBe("日 16~20시");
  });
  it("지금 오는 중이면 「지금~」, 자정을 넘으면 끝 요일, 자정 끝은 24시", () => {
    expect(rainText({ start: iso(10, 27, 14), end: iso(10, 27, 18), max: 80 }, now)).toBe("지금~18시");
    expect(rainText({ start: iso(10, 27, 13), end: iso(10, 28, 3), max: 80 }, now)).toBe("지금~내일");
    expect(rainText({ start: iso(11, 1, 16), end: iso(11, 2, 7), max: 98 }, now)).toBe("日 16시부터");
    expect(rainText({ start: iso(10, 27, 20), end: iso(10, 28, 0), max: 60 }, now)).toBe("오늘 20~24시");
  });
  it("없음·지난 비·모양이 이상하면 빈 글", () => {
    expect(rainText(null, now)).toBe("");
    expect(rainText(undefined, now)).toBe("");
    expect(rainText({ start: iso(10, 27, 10), end: iso(10, 27, 14), max: 80 }, now)).toBe("");
    expect(rainText({ start: "x", end: "y", max: 80 }, now)).toBe("");
  });
});

describe("자막 칸(0.2.8 — 0.4.5~ 줄을 직접 나누고 화자는 그림 줄)", () => {
  const w = boxWidth(BOXES.caps);
  const fits = (t: string) => t.split("\n").every((l) => getTextWidth(l) <= w);

  it("확정 + 말하는 중 자막을 이어 붙이고, 화자·연결이 바뀌면 줄바꿈, 언어는 가리지 않는다 — 글엔 기호가 없다", () => {
    const finals = [
      { text: "어디 가요?", speaker: "1", stream: 1 },
      { text: "Where are you going?", speaker: "1", stream: 1 },
      { text: "회사요.", speaker: "2", stream: 1 },
    ];
    const v = captionView(finals, { text: "네 알겠어요", speaker: "2", stream: 1 }, 1000, 1000);
    expect(v.text).toBe("어디 가요? Where are you going?\n회사요. 네 알겠어요");
    expect(v.speakers).toEqual(["speaker-0", "speaker-1"]);
    // 연결이 새로 열리면(stream) 같은 화자 번호라도 줄바꿈(그림은 줄마다)
    const s2 = captionView([{ text: "하나", speaker: "1", stream: 1 }], { text: "둘", speaker: "1", stream: 2 }, 1000, 1000);
    expect([s2.text, s2.speakers]).toEqual(["하나\n둘", ["speaker-0", "speaker-0"]]);
    // 빈 중간 자막은 빼고, 화자 모르는 자막(맥북 받아쓰기)은 그림 없음, 글이 없으면 빈 것
    expect(captionView([{ text: "하나" }], { text: "" }, 1000, 1000)).toEqual({ text: "하나", speakers: [null] });
    expect(captionView([], null, 1000, 1000)).toEqual({ text: "", speakers: [] });
    expect(captionText([{ text: "하나" }], null, 1000, 1000)).toBe("하나");
  });

  it("마지막 자막 뒤 CAPTION_MS(10초)까지만, 자막이 온 적 없으면 빈 글", () => {
    const f = [{ text: "안녕하세요" }];
    expect(CAPTION_MS).toBe(10_000);
    expect(captionText(f, null, 5000, 5000 + CAPTION_MS - 1)).toBe("안녕하세요");
    expect(captionText(f, null, 5000, 5000 + CAPTION_MS)).toBe("");
    expect(captionText(f, null, 0, 100)).toBe("");
  });

  it("넘치면 앞 줄을 버려 마지막 3줄(줄마다 폭 안), 확정 자막은 마지막 6개만", () => {
    const finals = Array.from({ length: 10 }, (_, i) => ({ text: `${i + 1}번째 말은 칸을 채울 만큼 꽤 길게 이어지는 문장입니다`, speaker: String((i % 2) + 1), stream: 1 }));
    const v = captionView(finals, null, 1000, 1000);
    const lines = v.text.split("\n");
    expect(lines.length).toBeLessThanOrEqual(CAPTION_LINES);
    expect(v.speakers.length).toBe(lines.length);
    expect(v.text.endsWith("10번째 말은 칸을 채울 만큼 꽤 길게 이어지는 문장입니다")).toBe(true);
    expect(fits(v.text)).toBe(true);
    // 짧아도 마지막 6개만(1~4번째는 빠진다)
    const short = Array.from({ length: 10 }, (_, i) => ({ text: `말${i + 1}` }));
    expect(captionText(short, null, 1000, 1000)).toBe("말5 말6 말7 말8 말9 말10");
  });

  it("한 사람이 길게 말하면: 그 말이 시작한 줄에만 그림, 시작 줄이 잘려 나가도 맨 위 줄에 그 화자 그림", () => {
    const long = Array.from({ length: 6 }, (_, i) => ({ text: `${i}번째 문장은 줄을 채울 만큼 꽤 길게 이어지는 한 사람의 말입니다`, speaker: "3", stream: 1 }));
    const v = captionView([{ text: "질문이요", speaker: "1", stream: 1 }, ...long], null, 1000, 1000);
    expect(v.text.split("\n")).toHaveLength(3);
    expect(v.speakers).toEqual(["speaker-2", null, null]);
    const both = captionView([{ text: "질문이요", speaker: "1", stream: 1 }, { text: "네 대답할게요", speaker: "3", stream: 1 }], null, 1000, 1000);
    expect(both.speakers).toEqual(["speaker-0", "speaker-2"]);
  });

  it("wrapWords: 띄어쓰기에서 나누고, 한 줄보다 긴 어절은 글자로 자른다(모든 줄이 폭 안)", () => {
    const m = (s: string) => s.length * 10;
    expect(wrapWords("가나 다라 마바사", 50, m)).toEqual(["가나 다라", "마바사"]);
    expect(wrapWords("가나다라마바사아자차", 40, m)).toEqual(["가나다라", "마바사아", "자차"]);
    expect(wrapWords("  ", 40, m)).toEqual([]);
    const real = wrapWords("아주 긴 자막 문장이 여러 줄에 걸쳐서 이어집니다 ".repeat(6), w);
    expect(real.every((l) => getTextWidth(l) <= w)).toBe(true);
  });
});

describe("화자 그림 칸(0.4.5 — 11-05 사용자 「직접 10개 정도 그려서」)", () => {
  it("자막 칸 왼쪽, 글 줄과 같은 높이로 3줄 — 그림은 줄 가운데, SDK 그림 칸 크기 안", () => {
    expect(SPEAKER_BAND.y).toBe(BOXES.caps.y + PAD);
    expect(SPEAKER_BAND.h).toBe(CAPTION_LINES * LINE_H);
    expect(SPEAKER_BAND.x + SPEAKER_BAND.w).toBeLessThanOrEqual(BOXES.caps.x + PAD - 4);
    expect(SPEAKER_BAND.w).toBeGreaterThanOrEqual(20);
    expect(SPEAKER_BAND.h).toBeLessThanOrEqual(144);
    expect(speakerBandItems(["speaker-0", null, "speaker-4"])).toEqual([
      { kind: "speaker-0", x: 0, y: 1 },
      { kind: "speaker-4", x: 0, y: 2 * LINE_H + 1 },
    ]);
    expect(speakerBandItems([null, null])).toEqual([]);
  });
});

describe("자막 칸 번역(0.3.6 — 외국어 말은 그 자리에 「» 번역」)", () => {
  it("ko 가 붙은 말은 원문 대신 「» 번역」, 같은 자리·같은 화자 줄바꿈, ko 없는 말은 원문", () => {
    expect(TR_MARK).toBe("» ");
    expect(getTextWidth("» ")).toBe(17);
    const finals = [
      { text: "어디 가요?", speaker: "1", stream: 1 },
      { text: "Where is the station?", speaker: "2", stream: 1, ko: "역이 어디예요?" },
      { text: "저기 오른쪽이에요", speaker: "1", stream: 1 },
    ];
    expect(captionText(finals, null, 1000, 1000)).toBe("어디 가요?\n» 역이 어디예요?\n저기 오른쪽이에요");
    // 번역이 오기 전(ko 없음)은 원문 그대로
    expect(captionText([{ text: "Thank you", speaker: "2", stream: 1 }], null, 1000, 1000)).toBe("Thank you");
    // 말하는 중 자막도 번역이 붙으면 바뀐다
    expect(captionText([], { text: "Where is", ko: "어디", speaker: "2", stream: 1 }, 1000, 1000)).toBe("» 어디");
  });

  it("같은 줄 바로 앞도 번역이면 머리표는 한 번만, 한국어가 끼거나 줄이 바뀌면 다시", () => {
    const f = [
      { text: "Hello.", speaker: "1", stream: 1, ko: "안녕하세요." },
      { text: "How are you?", speaker: "1", stream: 1, ko: "잘 지내요?" },
      { text: "네 잘 지내요", speaker: "1", stream: 1 },
      { text: "Great.", speaker: "1", stream: 1, ko: "좋네요." },
      { text: "Me too.", speaker: "2", stream: 1, ko: "저도요." },
    ];
    expect(captionText(f, null, 1000, 1000)).toBe("» 안녕하세요. 잘 지내요? 네 잘 지내요 » 좋네요.\n» 저도요.");
  });

  it("넘치면 앞을 잘라도 마지막 번역이 보인다(3줄 안)", () => {
    const w = boxWidth(BOXES.caps);
    const finals = Array.from({ length: 8 }, (_, i) => ({ text: `Sentence number ${i} is long enough to fill the line`, speaker: String(i % 2), stream: 1, ko: `${i}번째 문장은 줄을 채울 만큼 꽤 길게 이어집니다` }));
    const t = captionText(finals, null, 1000, 1000);
    expect(t.endsWith("» 7번째 문장은 줄을 채울 만큼 꽤 길게 이어집니다")).toBe(true);
    expect(t).not.toContain("Sentence");
    expect(t.split("\n").length).toBeLessThanOrEqual(3);
    expect(t.split("\n").every((l) => getTextWidth(l) <= w)).toBe(true);
  });

  it("isForeign: lang 이 있으면 ko 아닌 것, 없으면 한글이 글자의 30% 아래(글자 3개 이상)", () => {
    expect(isForeign({ text: "Okay", lang: "en" })).toBe(true);
    expect(isForeign({ text: "Okay sounds good", lang: "ko" })).toBe(false);
    expect(isForeign({ text: "Where is" })).toBe(true);
    expect(isForeign({ text: "MCP 가 뭔데" })).toBe(false);
    expect(isForeign({ text: "ok" })).toBe(false);
    expect(isForeign({ text: "こんにちは", lang: "ja" })).toBe(true);
  });

  it("KoBook: 외국어 말에만 붙이고, 단계는 거꾸로 가지 않으며, 확정 뒤 늦은 말하는 중 번역은 버린다", () => {
    const k = new KoBook();
    const en = { id: 1, text: "Where is the station?", lang: "en" };
    const ko = { id: 2, text: "역이 어디예요", lang: "ko" };
    expect(k.attach(en)).toBe(en); // 번역 전엔 같은 객체 그대로
    expect(k.put({ id: 1, ko: "역이", stage: "partial" })).toBe(true);
    expect(k.attach(en).ko).toBe("역이");
    expect(k.put({ id: 1, ko: "역이 어디예요?", stage: "quick" }, true)).toBe(true);
    expect(k.put({ id: 1, ko: "역", stage: "partial" }, true)).toBe(false);
    expect(k.put({ id: 1, ko: "역은 어디인가요?", stage: "polished" }, true)).toBe(true);
    expect(k.put({ id: 1, ko: "역이 어디예요?", stage: "quick" }, true)).toBe(false);
    expect(k.attach(en).ko).toBe("역은 어디인가요?");
    // 한국어 말은 번역이 와도 붙이지 않는다
    expect(k.put({ id: 2, ko: "Where is the station", stage: "quick" }, true)).toBe(true);
    expect(k.attach(ko)).toBe(ko);
    // 빈 번역·모르는 단계는 버린다
    expect(k.put({ id: 3, ko: "  ", stage: "quick" })).toBe(false);
    expect(k.put({ id: 3, ko: "x", stage: "final" as never })).toBe(false);
    // 확정된 말에 처음 온 번역이 말하는 중 것이면 버린다
    expect(k.put({ id: 4, ko: "늦음", stage: "partial" }, true)).toBe(false);
  });

  it("KoBook: 자막보다 먼저 온 번역도 붙고, 다듬은 문단은 옛 번역을 이어 받으며, 오래된 것부터 지운다", () => {
    const k = new KoBook(3);
    k.put({ id: 1, ko: "하나", stage: "polished" });
    k.put({ id: 2, ko: "둘", stage: "quick" });
    k.revise([1, 2], 10);
    expect(k.get(10)).toBe("하나 둘");
    // 문단 번역이 다듬은 것으로 다시 오면 바뀐다(이어 받은 단계는 낮은 쪽 quick)
    expect(k.put({ id: 10, ko: "하나와 둘", stage: "polished" })).toBe(true);
    k.revise([1, 2], 10);
    expect(k.get(10)).toBe("하나와 둘");
    k.put({ id: 11, ko: "넷", stage: "quick" });
    expect(k.get(1)).toBeUndefined();
    expect(k.get(11)).toBe("넷");
  });
});

describe("위쪽 줄 날씨(0.3.12 — 시간 뒤 아이콘, 「최저/지금/최고°C」, 미세먼지 무시)", () => {
  const weather = { temp: 18.4, icon: "sun", lo: 12, hi: 21 };
  const HANJA = /[晴曇霧雨雪雷]/;
  it("비가 와도·미세먼지가 와도 지금 날씨 아이콘 + 「12/18/21°C」(사용자 10-30 「13/19/20°C」)", () => {
    const rain = { start: iso(10, 28, 16), end: iso(10, 28, 22), max: 70 };
    expect(weatherNow({ rain, weather })).toEqual({ icon: "sun", text: "12/18/21°C" });
    const old = { rain: null, weather, dust: { grade: "verybad", kind: "pm10" } } as Parameters<typeof weatherNow>[0];
    expect(weatherNow(old)).toEqual({ icon: "sun", text: "12/18/21°C" });
    expect(weatherNow({ rain, weather: { ...weather, icon: "rain" } })).toEqual({ icon: "rain", text: "12/18/21°C" });
    expect(weatherNow({ weather: { ...weather, temp: -2, icon: "snow", lo: -5, hi: 1 } })).toEqual({ icon: "snow", text: "-5/-2/1°C" });
    expect(weatherNow({ weather: { temp: 5, icon: "?" } })).toEqual({ icon: "cloud", text: "5°C" });
    expect(weatherNow({ weather: { temp: Number.NaN, icon: "sun", lo: 1, hi: 9 } })).toEqual({ icon: null, text: "1/9°C" });
    expect(weatherNow(null)).toEqual({ icon: null, text: "" });
    expect(weatherNow({ rain })).toEqual({ icon: null, text: "" });
  });
  it("core 날씨 그림 8가지 → 아이콘(이슬비도 비), 글에 한자 없음", () => {
    const map: Record<string, string> = { sun: "sun", partly: "partly", cloud: "cloud", fog: "fog", drizzle: "rain", rain: "rain", snow: "snow", storm: "storm" };
    for (const [k, v] of Object.entries(map)) {
      const c = weatherNow({ weather: { ...weather, icon: k } });
      expect(c.icon).toBe(v);
      expect(c.text).not.toMatch(HANJA);
    }
  });
});

describe("비 소식(0.3.3~ — 오늘·내일 비·눈만, rainText 그대로)", () => {
  const now = at(10, 27, 14, 0);
  it("오늘·내일: rainText 그대로(시작 시각이 맨 앞), 눈도 같다", () => {
    expect(rainSoon({ rain: { start: iso(10, 27, 16), end: iso(10, 27, 22), max: 70 } }, now)).toBe("오늘 16~22시");
    expect(rainSoon({ rain: { start: iso(10, 28, 16), end: iso(10, 28, 22), max: 70 } }, now)).toBe("내일 16~22시");
    expect(rainSoon({ rain: { start: iso(10, 28, 16), end: iso(10, 29, 3), max: 70 } }, now)).toBe("내일 16시부터");
    expect(rainSoon({ rain: { start: iso(10, 27, 12), end: iso(10, 27, 18), max: 80 } }, now)).toBe("지금~18시");
    expect(rainSoon({ rain: { start: iso(10, 28, 6), end: iso(10, 28, 9), max: 60, snow: true } }, now)).toBe("내일 6~9시");
  });
  it("모레·사흘 뒤 비, 지난 비, 없음, 모양이 이상하면 null", () => {
    expect(rainSoon({ rain: { start: iso(10, 29, 9), end: iso(10, 29, 12), max: 60 } }, now)).toBeNull();
    expect(rainSoon({ rain: { start: iso(10, 30, 9), end: iso(10, 30, 12), max: 60 } }, now)).toBeNull();
    expect(rainSoon({ rain: { start: iso(10, 27, 9), end: iso(10, 27, 12), max: 60 } }, now)).toBeNull();
    expect(rainSoon({ rain: null }, now)).toBeNull();
    expect(rainSoon(null, now)).toBeNull();
    expect(rainSoon({ rain: { start: "x", end: "y", max: 60 } }, now)).toBeNull();
  });
});

describe("위쪽 줄 전체(0.3.12 — 「金 10/30 15:34  [날씨] 13/19/20°C  [☂] 비 소식」, 오른쪽 배터리는 따로)", () => {
  const W = boxWidth(BOXES.top) - BATT_ROOM;
  const wx = { icon: "partly" as const, text: "12/18/21°C" };
  /** 글 앞에서 n 번째 글자 앞까지의 폭(글 칸 여백 PAD 를 더한 화면 x) */
  const xOf = (t: string, i: number) => PAD + getTextWidth(t.slice(0, i));

  it("요일 날짜 시간이 맨 앞, 시간 뒤 날씨 아이콘(WX_BAND 안), 아이콘 뒤 기온, 기온 뒤 우산 자리 뒤 비 소식 — 서로 안 겹친다", () => {
    const b = topBar("金 10/30 14:05", wx, "내일 16~22시", W);
    expect(b.text.startsWith("金 10/30 14:05 ")).toBe(true);
    expect(b.icon).toBe("partly");
    const ix = WX_BAND.x + b.iconAt!;
    const t = b.text.indexOf("12/18/21°C");
    const r = b.text.indexOf("내일 16~22시");
    // 시간 끝 뒤에 아이콘, 아이콘 끝 뒤 1~11px 에 기온
    expect(ix).toBeGreaterThanOrEqual(xOf(b.text, "金 10/30 14:05".length) + 5);
    expect(xOf(b.text, t) - (ix + ICON)).toBeGreaterThanOrEqual(1);
    expect(xOf(b.text, t) - (ix + ICON)).toBeLessThanOrEqual(ICON_GAP + 6);
    const ux = RAIN_BAND.x + b.rainAt!;
    expect(ux).toBeGreaterThanOrEqual(xOf(b.text, t + wx.text.length) + 5);
    expect(xOf(b.text, r) - (ux + ICON)).toBeGreaterThanOrEqual(1);
    expect(getTextWidth(b.text)).toBeLessThanOrEqual(W);
  });

  it("비 소식이 없으면 우산 없음, 날씨가 없으면 아이콘 없이 날짜만(그때 비 소식은 우산이 칸 앞이라 빠진다 — 날씨 없이 비만 오는 일은 드묾)", () => {
    const a = topBar("金 10/30 14:05", wx, null, W);
    expect(a.rainAt).toBeNull();
    expect(a.text.endsWith("12/18/21°C")).toBe(true);
    expect(topBar("金 10/30 14:05", { icon: null, text: "" }, null, W)).toEqual({ text: "金 10/30 14:05", icon: null, iconAt: null, rainAt: null });
    expect(topBar("金 10/30 14:05", { icon: null, text: "" }, "지금~18시", W)).toEqual({ text: "金 10/30 14:05", icon: null, iconAt: null, rainAt: null });
    // 기온 없이 아이콘만(최저·최고만 있고 지금 기온이 없으면 아이콘도 없다 — weatherNow)
    const noIcon = topBar("金 10/30 14:05", { icon: null, text: "1/9°C" }, null, W);
    expect(noIcon.iconAt).toBeNull();
    expect(noIcon.text.endsWith("1/9°C")).toBe(true);
  });

  it("평소 조합(날짜 4 × 기온 6 × 비 6): 폭 안, 아이콘·우산은 칸 안이고 앞뒤 글과 안 겹친다, 위쪽 줄 끝은 배터리 그림 앞", () => {
    const dates = ["日 1/1 00:00", "金 10/30 14:05", "土 11/11 11:11", "水 12/31 23:59"];
    const temps = ["5°C", "1/9°C", "12/18/21°C", "-5/-2/1°C", "-12/-10/-3°C", "28/33/35°C"];
    const rains = ["오늘 9~12시", "내일 16~22시", "지금~18시", "지금~土", "내일 16시부터", "土 16시부터"];
    let n = 0;
    for (const date of dates)
      for (const text of temps)
        for (const rain of rains) {
          const b = topBar(date, { icon: "sun", text }, rain, W);
          const tag = `${date} ${text} ${rain}`;
          expect(getTextWidth(b.text), tag).toBeLessThanOrEqual(W);
          expect(PAD + getTextWidth(b.text) + 16).toBeLessThanOrEqual(BATT_BAND.x);
          expect(b.iconAt, tag).not.toBeNull();
          expect(b.rainAt, tag).not.toBeNull();
          const ix = WX_BAND.x + b.iconAt!;
          const t = b.text.indexOf(text);
          expect(ix).toBeGreaterThanOrEqual(xOf(b.text, date.length) + 5);
          expect(xOf(b.text, t)).toBeGreaterThan(ix + ICON);
          const ux = RAIN_BAND.x + b.rainAt!;
          const r = b.text.lastIndexOf(rain);
          expect(ux).toBeGreaterThanOrEqual(xOf(b.text, t + text.length) + 5);
          expect(xOf(b.text, r)).toBeGreaterThan(ux + ICON);
          n++;
        }
    expect(n).toBe(144);
  });

  it("시계 분이 바뀌어 날짜 글 폭이 달라져도 아이콘·우산 자리는 그대로(그림을 다시 안 보낸다)", () => {
    const icons = new Set<number | null>();
    const rains = new Set<number | null>();
    for (let m = 0; m < 60; m++) {
      const b = topBar(`金 10/30 1${m % 10}:${String(m).padStart(2, "0")}`, wx, "내일 16~22시", W);
      icons.add(b.iconAt);
      rains.add(b.rainAt);
    }
    expect(icons.size).toBe(1);
    expect(rains.size).toBe(1);
  });

  it("넘치면 비 소식 → 날씨 차례로 뺀다", () => {
    const narrow = getTextWidth(topBar("金 10/30 14:05", wx, null, W).text);
    const a = topBar("金 10/30 14:05", wx, "내일 16~22시", narrow + 10);
    expect(a.rainAt).toBeNull();
    expect(a.text.endsWith("12/18/21°C")).toBe(true);
    const b = topBar("金 10/30 14:05", wx, "내일 16~22시", narrow - 10);
    expect(b.text).toBe("金 10/30 14:05");
    expect([b.iconAt, b.rainAt]).toEqual([null, null]);
  });

  it("그림 칸(날씨·우산 한 칸 TOP_BAND — 0.4.5~, 배터리)은 위쪽 줄 한 줄 안, 서로 안 겹치고, SDK 그림 칸 크기(폭 20~288·높이 20~144)", () => {
    expect(TOP_BAND.x).toBe(WX_BAND.x);
    expect(TOP_BAND.x + TOP_BAND.w).toBe(RAIN_BAND.x + RAIN_BAND.w);
    for (const b of [TOP_BAND, WX_BAND, RAIN_BAND, BATT_BAND]) {
      expect(b.y).toBeGreaterThanOrEqual(0);
      expect(b.y + b.h).toBeLessThanOrEqual(BOXES.top.h);
      expect(b.x + b.w).toBeLessThanOrEqual(SCREEN_W);
      expect(b.w).toBeGreaterThanOrEqual(20);
      expect(b.w).toBeLessThanOrEqual(288);
      expect(b.h).toBeGreaterThanOrEqual(20);
    }
    expect(WX_BAND.x + WX_BAND.w).toBeLessThanOrEqual(RAIN_BAND.x);
    expect(RAIN_BAND.x + RAIN_BAND.w).toBeLessThanOrEqual(BATT_BAND.x);
    expect(getTextWidth(iconSlot())).toBeGreaterThanOrEqual(ICON + ICON_GAP);
  });

  it("topBandItems: 날씨·우산을 TOP_BAND 안 자리로(0.4.4 까지 따로 칸이던 자리 그대로)", () => {
    const b = topBar("金 10/30 14:05", wx, "내일 16~22시", W);
    expect(topBandItems(b)).toEqual([
      { kind: b.icon, x: WX_BAND.x - TOP_BAND.x + b.iconAt! },
      { kind: "umbrella", x: RAIN_BAND.x - TOP_BAND.x + b.rainAt! },
    ]);
    for (const it of topBandItems(b)) expect(it.x + ICON).toBeLessThanOrEqual(TOP_BAND.w);
    expect(topBandItems(null)).toEqual([]);
    expect(topBandItems({ ...b, icon: null, iconAt: null, rainAt: null })).toEqual([]);
  });
});

describe("지금 상황 한 줄(0.3.7)", () => {
  const T = 1_000_000;
  it("위쪽 줄이 켜졌을 때 한 줄(0.4.8~ 자막과 상관없이), 오래되면(20분) 빈 글", () => {
    expect(situationText("집 · 저녁", T, T, true)).toBe("집 · 저녁");
    expect(situationText("집 · 저녁", T, T, false)).toBe("");
    expect(situationText("", T, T, true)).toBe("");
    expect(situationText("집 · 저녁", T, T + SITUATION_MS, true)).toBe("");
  });

  it("statusLineText: 상태 줄 칸 한 줄(0.5.2~ 따로 칸) — 지금 상황, 오른쪽에 곡", () => {
    expect(statusLineText("집 · 저녁", "")).toBe("집 · 저녁");
    expect(statusLineText("", "")).toBe("");
    const l = songLabel("아이유 - 밤편지");
    const line = statusLineText("집", l);
    expect(line.split("\n")).toHaveLength(1);
    expect(line.startsWith("집 ")).toBe(true);
    expect(line.endsWith(l)).toBe(true);
    expect(getTextWidth(line)).toBeLessThanOrEqual(boxWidth(BOXES.status));
    expect(statusLineText("", l).trim()).toBe(l);
  });

  it("넘치면 뒤를 「…」로 잘라 한 줄 폭 안에", () => {
    const long = "역삼동 스타벅스 역삼점 근처 · 동료 두 명과 다음 주 출시 일정 이야기 중";
    const t = situationText(long, T, T, true);
    expect(t.endsWith("…")).toBe(true);
    expect(getTextWidth(t)).toBeLessThanOrEqual(boxWidth(BOXES.caps));
    expect(long.startsWith(t.slice(0, -1).trimEnd())).toBe(true);
  });
});

describe("batteryOf — 위쪽 줄 오른쪽 글라스 배터리 숫자 + 그림(0.3.8~)", () => {
  it("「86%」 + 10% 마다 한 칸 그림, 붙어 있지 않거나 0 이하·모름이면 null. 「%」는 안경 글꼴에 있다", () => {
    expect(batteryOf(86, true)).toEqual({ text: "86%", icon: "battery-9" });
    expect(batteryOf(84.6, true)).toEqual({ text: "85%", icon: "battery-9" });
    expect(batteryOf(120, true)).toEqual({ text: "100%", icon: "battery-10" });
    expect(batteryOf(3, true)).toEqual({ text: "3%", icon: "battery-0" });
    expect(batteryOf(0, true)).toBeNull();
    expect(batteryOf(undefined, true)).toBeNull();
    expect(batteryOf(50, false)).toBeNull();
    expect(getTextWidth("%")).toBeGreaterThan(4);
  });

  it("「[그림] 45%」: 그림은 숫자 칸 글 시작 바로 앞 BATT_GAP(띄어쓰기 한 칸 5px), 숫자 칸은 화면 오른쪽 끝, 위쪽 줄 글은 그림 앞에서 끝나고 비 소식 자리도 남는다", () => {
    expect(BATT_GAP).toBe(getTextWidth(" "));
    expect(BATT_BAND.x + BATT_BAND.w + BATT_GAP).toBe(BOXES.batt.x + PAD);
    expect(BOXES.batt.x + BOXES.batt.w).toBe(SCREEN_W);
    expect(getTextWidth("100%")).toBeLessThanOrEqual(boxWidth(BOXES.batt));
    expect(BATT_BAND.y + BATT_BAND.h).toBeLessThanOrEqual(BOXES.top.h);
    const width = boxWidth(BOXES.top) - BATT_ROOM;
    const bar = topBar("木 10/30 17:05", { icon: "sun", text: "12/18/21°C" }, "내일 16~22시", width);
    expect(bar.rainAt).not.toBeNull();
    // 글 끝(글 칸 여백 PAD + 글 폭) + 글라스가 계산보다 넓게 그릴 여유(16px)도 그림 앞
    expect(PAD + getTextWidth(bar.text) + 16).toBeLessThanOrEqual(BATT_BAND.x);
  });
});

describe("지금 나오는 곡(0.4.6 — 11-05 사용자 「노래 인식되면 하단 우측에」)", () => {
  const w = boxWidth(BOXES.caps);
  it("songLabel: 「♪ 가수 - 제목」, 길면 끝을 「…」로 SONG_MAX_W 안, 빈 곡은 빈 글 — ♪ 는 안경 글꼴 글자", () => {
    expect(getTextWidth("♪")).toBe(20);
    expect(songLabel("아이유 - 밤편지")).toBe("♪ 아이유 - 밤편지");
    const long = songLabel("Very Long Artist Name Featuring Someone - An Extremely Long Song Title (Remastered 2026)");
    expect(long.endsWith("…")).toBe(true);
    expect(getTextWidth(long)).toBeLessThanOrEqual(SONG_MAX_W);
    expect(songLabel("  ")).toBe("");
  });

  it("withSong: 맨 아래 줄 오른쪽에 붙이고(칸 폭 안), 글이 짧으면 빈 줄을 채워 맨 아래로, 곡이 없으면 그대로", () => {
    const l = songLabel("아이유 - 밤편지");
    const only = withSong("", l, 4, w).split("\n");
    expect(only).toHaveLength(4);
    expect(only.slice(0, 3)).toEqual(["", "", ""]);
    expect(only[3]!.trim()).toBe(l);
    expect(getTextWidth(only[3]!)).toBeLessThanOrEqual(w);
    expect(getTextWidth(only[3]!)).toBeGreaterThan(w - 10);
    const two = withSong("첫 줄\n둘째 줄", l, 3).split("\n");
    expect(two.slice(0, 2)).toEqual(["첫 줄", "둘째 줄"]);
    expect(two[2]!.trim()).toBe(l);
    const sit = withSong("\n\n\n역삼동 카페", l, 4, w).split("\n")[3]!;
    expect(sit.startsWith("역삼동 카페 ")).toBe(true);
    expect(sit.endsWith(l)).toBe(true);
    expect(getTextWidth(sit)).toBeLessThanOrEqual(w);
    expect(withSong("그대로", "")).toBe("그대로");
  });
});

describe("다른 기기로 넘어감 안내(12-07)", () => {
  it("가운데 칸 두 줄 — 칸 폭 안, 칸 줄 수 안", () => {
    for (const by of ["phone", "external", "glasses", null] as const) {
      const t = replacedNotice(by);
      expect(t.split("\n")).toHaveLength(2);
      expect(t.split("\n").length).toBeLessThanOrEqual(boxLines(BOXES.mid));
      expect(t.split("\n").every((l) => getTextWidth(l) <= boxWidth(BOXES.mid))).toBe(true);
    }
    expect(replacedNotice("external")).toBe("다른 도구로 넘어갔어요\nOTTO 앱을 다시 열면 가져와요");
  });
});
