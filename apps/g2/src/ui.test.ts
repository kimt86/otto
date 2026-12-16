// 폰 화면 글 만들기(0.3.0, research/2026-10-28-g2-앱-다시/계획.md P2·P3) — DOM 없이 순수 함수만.
import { setOwnerTimeZone } from "@otto/shared/tz";
import { afterEach, describe, expect, it } from "vitest";
import { parseSettings } from "./link.ts";
import { agendaHtml, agendaRows, applyPatch, langPatch, langsHtml, capsHtml, noticeHtml, oldCoreText, patchOf, sheetHtml, speakerColor, statusHtml } from "./ui.ts";

const NOW = Date.parse("2026-10-28T14:30:00+09:00");
const kst = (d: string, hm: string) => `${d}T${hm}:00+09:00`;

describe("자막", () => {
  it("화자마다 「화자 N」·색, 같은 화자 잇단 말은 한 덩어리, 말하는 중 글은 흐리게", () => {
    const html = capsHtml(
      [
        { id: 1, at: kst("2026-10-28", "14:00"), text: "안녕하세요", final: true, speaker: "1", stream: 1 },
        { id: 2, at: kst("2026-10-28", "14:00"), text: "오늘 회의는", final: true, speaker: "1", stream: 1 },
        { id: 3, at: kst("2026-10-28", "14:01"), text: "네 좋아요", final: true, speaker: "2", stream: 1 },
      ],
      { id: 4, at: kst("2026-10-28", "14:01"), text: "그럼 시작", final: false, speaker: "2", stream: 1 },
    );
    expect(html.match(/class="utt"/g)).toHaveLength(2);
    expect(html).toContain("화자 1");
    expect(html).toContain("화자 2");
    expect(html).toContain(`--c:${speakerColor("1")}`);
    expect(html).toContain(`--c:${speakerColor("2")}`);
    expect(speakerColor("1")).not.toBe(speakerColor("2"));
    expect(html).toContain("안녕하세요 오늘 회의는");
    expect(html).toContain(`<span class="live">그럼 시작</span>`);
    expect(html).toContain("<time>14:00</time>");
  });

  it("번역(ko)이 붙은 말은 덩어리 원문 아래에 번역을 작게(말하는 중 번역은 흐리게), 없으면 번역 줄이 없다(0.3.6)", () => {
    const html = capsHtml(
      [
        { id: 1, at: kst("2026-10-28", "14:00"), text: "Where is the station?", final: true, speaker: "1", stream: 1, ko: "역이 어디예요?" },
        { id: 2, at: kst("2026-10-28", "14:00"), text: "Is it far?", final: true, speaker: "1", stream: 1, ko: "멀어요?" },
        { id: 3, at: kst("2026-10-28", "14:01"), text: "저기 오른쪽이에요", final: true, speaker: "2", stream: 1 },
      ],
      { id: 4, at: kst("2026-10-28", "14:01"), text: "Thank", final: false, speaker: "1", stream: 1, ko: "고마<b>" },
    );
    expect(html).toContain(`<p class="utt__text">Where is the station? Is it far?</p><p class="utt__ko">역이 어디예요? 멀어요?</p>`);
    expect(html.match(/utt__ko/g)).toHaveLength(2);
    expect(html).toContain(`<p class="utt__ko"><span class="live">고마&lt;b&gt;</span></p>`);
    expect(html).toContain(`<p class="utt__text">저기 오른쪽이에요</p></div>`);
    expect(capsHtml([{ id: 1, at: "", text: "hello", final: true }], null)).not.toContain("utt__ko");
  });

  it("빈 자막이면 안내 글, 글은 이스케이프", () => {
    expect(capsHtml([], null)).toContain("말하면 여기에");
    expect(capsHtml([{ id: 1, at: "", text: "<b>x</b>", final: true }], null)).toContain("&lt;b&gt;x&lt;/b&gt;");
  });
});

describe("오늘·내일 일정", () => {
  const items = [
    { start: "2026-10-28", end: "2026-10-29", title: "창립기념일", allDay: true },
    { start: kst("2026-10-28", "09:00"), end: kst("2026-10-28", "10:00"), title: "아침 회의", allDay: false },
    { start: kst("2026-10-28", "14:00"), end: kst("2026-10-28", "15:00"), title: "디자인 리뷰", allDay: false },
    { start: kst("2026-10-28", "16:00"), end: kst("2026-10-28", "17:00"), title: "1:1", allDay: false },
    { start: kst("2026-10-28", "18:00"), end: kst("2026-10-28", "19:00"), title: "저녁", allDay: false },
    { start: kst("2026-10-29", "10:00"), end: kst("2026-10-29", "11:00"), title: "내일 회의", allDay: false },
  ];

  it("진행 중 = 지금, 다음 = 가장 이른 시작 전 시간 일정, 끝난 것은 끝남", () => {
    const st = Object.fromEntries(agendaRows(items, NOW).map((r) => [r.title, `${r.day}/${r.state}`]));
    expect(st).toEqual({
      창립기념일: "today/now",
      "아침 회의": "today/ended",
      "디자인 리뷰": "today/now",
      "1:1": "today/next",
      저녁: "today/later",
      "내일 회의": "tomorrow/later",
    });
    const html = agendaHtml(items, NOW);
    expect(html).toContain("지금 · 15:00까지");
    expect(html).toContain("다음 · 1시간 30분 뒤");
    expect(html.indexOf("오늘")).toBeLessThan(html.indexOf("내일"));
    expect(html).toContain("14:00–15:00");
    expect(html).toContain("종일");
  });

  it("어제 시작해 진행 중인 일정은 오늘 칸, 모레는 빼고, 비면 「없어요」, 옛 core(null)면 칸 없음", () => {
    const rows = agendaRows(
      [
        { start: kst("2026-10-27", "23:00"), end: kst("2026-10-28", "15:00"), title: "밤샘", allDay: false },
        { start: kst("2026-10-30", "10:00"), end: null, title: "모레", allDay: false },
      ],
      NOW,
    );
    expect(rows.map((r) => `${r.day}/${r.state}`)).toEqual(["today/now", "other/later"]);
    expect(agendaHtml([{ start: kst("2026-10-30", "10:00"), end: null, title: "모레", allDay: false }], NOW)).toContain("오늘·내일 일정이 없어요");
    expect(agendaHtml([], NOW)).toContain("오늘·내일 일정이 없어요");
    expect(agendaHtml(null, NOW)).toBe("");
  });
});

describe("설정 시트", () => {
  const S = { screenSec: 10, screenAlways: false };

  it("화면 칸을 core 값으로 그린다(목록에 없는 값도 고를 수 있게), 힌트 칸은 없다(2026-12-17)", () => {
    const html = sheetHtml({ ...S, screenSec: 7 }, true);
    for (const k of ["screenSec", "screenAlways"]) expect(html).toContain(`data-set="${k}"`);
    for (const k of ["glasses", "intervalMin", "showSec"]) expect(html).not.toContain(`data-set="${k}"`);
    expect(html).toContain(`<option value="7" selected>7초</option>`);
    expect(html).not.toMatch(/data-set="screenAlways" id="set-screenAlways" checked/);
    expect(html).not.toContain("disabled");
  });

  it("옛 core(설정 안 옴)면 안내 글, 끊겨 있으면 고르기를 막는다", () => {
    expect(sheetHtml(null, true)).toContain(oldCoreText());
    expect(sheetHtml(null, true)).not.toContain("data-set");
    expect(sheetHtml(null, false)).toContain("연결되면");
    expect(sheetHtml(S, false)).toContain("disabled");
  });

  it("바꾼 칸만 settings.set 모양으로, 범위 밖은 버린다", () => {
    expect(patchOf("screenSec", 20)).toEqual({ screenSec: 20 });
    expect(patchOf("screenSec", 2)).toBeNull();
    expect(patchOf("screenSec", 61)).toBeNull();
    expect(patchOf("screenAlways", true)).toEqual({ screenAlways: true });
    expect(patchOf("screenSec", Number.NaN)).toBeNull();
    expect(patchOf("glasses", false)).toBeNull();
    expect(patchOf("other", 1)).toBeNull();
    expect(applyPatch(S, { screenSec: 15 })).toEqual({ ...S, screenSec: 15 });
  });
});

describe("위 한 줄", () => {
  const base = { link: { kind: "ready" as const }, micOn: true, micFails: 0, rttMs: 80, audioAgeMs: 100, device: { glasses: "connected", battery: 72, wearing: true } };
  it("연결 점·글라스 배터리·착용, 마이크 단추·스위치는 없다", () => {
    const html = statusHtml(base);
    expect(html).toContain("conn--ok");
    expect(html).toContain("듣는 중");
    expect(html).toContain("글라스 72%");
    expect(html).toContain("착용");
    expect(html).not.toMatch(/<button|<input/);
  });
  it("착용 false 는 모를 수 있어 안 쓰고, 글라스 끊김·OTTO 끊김은 빨강", () => {
    expect(statusHtml({ ...base, device: { glasses: "connected", battery: 72, wearing: false } })).not.toContain("착용");
    expect(statusHtml({ ...base, device: { glasses: "disconnected" } })).toContain("글라스 끊김");
    expect(statusHtml({ ...base, link: { kind: "down", reason: "x" } as never })).toContain("conn--bad");
  });
});

describe("폰 마이크로 듣기(0.5.1)", () => {
  const S = { screenSec: 10, screenAlways: false };
  it("설정 시트에 스위치 — 기본 꺼짐, 켜져 있으면 체크, core 와 끊겨도·옛 core 여도 바꿀 수 있다", () => {
    expect(sheetHtml(S, true)).toMatch(/data-mic id="set-mic">/);
    expect(sheetHtml(S, true, true)).toMatch(/data-mic id="set-mic" checked>/);
    for (const html of [sheetHtml(null, true), sheetHtml(null, false), sheetHtml(S, false)]) {
      expect(html).toContain("폰 마이크로 듣기");
      expect(html).not.toMatch(/data-mic[^>]*disabled/);
    }
  });
  it("폰 마이크면 위 한 줄에 늘 「폰 마이크」, 소리 없음도 폰으로", () => {
    const base = { link: { kind: "ready" as const }, micOn: true, micFails: 0, rttMs: 80, audioAgeMs: 100, device: { glasses: "connected", battery: 72, wearing: true } };
    expect(statusHtml(base)).not.toContain("폰 마이크");
    expect(statusHtml({ ...base, micSource: "glasses" })).not.toContain("폰 마이크");
    expect(statusHtml({ ...base, micSource: "phone" })).toContain("폰 마이크");
    expect(statusHtml({ ...base, micSource: "phone", audioAgeMs: 9000 })).toContain("폰 소리 없음");
    expect(statusHtml({ ...base, audioAgeMs: 9000 })).toContain("글라스 소리 없음");
  });
});

describe("들릴 수 있는 언어(0.5.0)", () => {
  const s = {
    screenSec: 10,
    screenAlways: false,
    langs: ["ko", "en"],
    langOptions: [
      { code: "ko", name: "한국어" },
      { code: "en", name: "영어" },
      { code: "ja", name: "일본어" },
    ],
  };
  it("켜고 끄기: 후보 차례로, 마지막 하나는 못 끔, 모르는 코드는 null", () => {
    expect(langPatch(s, "ja", true)).toEqual({ langs: ["ko", "en", "ja"] });
    expect(langPatch(s, "ko", false)).toEqual({ langs: ["en"] });
    expect(langPatch({ ...s, langs: ["ko"] }, "ko", false)).toBeNull();
    expect(langPatch(s, "xx", true)).toBeNull();
    expect(applyPatch(s, { langs: ["ja"] }).langs).toEqual(["ja"]);
    expect(applyPatch(s, { screenSec: 5 }).langs).toEqual(["ko", "en"]);
  });
  it("칩: 고른 것만 체크, 옛 core(후보 없음)면 칸 없음, 끊기면 못 누름", () => {
    const h = langsHtml(s, false);
    expect(h).toContain("들릴 수 있는 언어");
    expect(h).toContain('data-lang="ko" checked');
    expect(h).toContain('data-lang="ja"><span>일본어');
    expect(langsHtml({ ...s, langOptions: undefined } as never, false)).toBe("");
    expect(langsHtml(s, true)).toContain("disabled");
  });
});

describe("다른 기기로 넘어감(12-07)", () => {
  it("폰 화면 위 안내 — 다시 열면 안경으로 가져온다", () => {
    expect(noticeHtml({ link: { kind: "replaced", by: "phone" }, update: null })).toContain("폰 마이크로 넘어가 안경 마이크를 껐어요. OTTO 앱을 다시 열면 안경으로 가져와요.");
    expect(noticeHtml({ link: { kind: "replaced", by: null }, update: null })).toContain("다른 기기로 넘어가");
  });
});

describe("주인 시간대(O-51 ②-2a)", () => {
  afterEach(() => void setOwnerTimeZone(null));
  const ny = [
    { start: "2026-10-28", end: "2026-10-29", title: "종일", allDay: true },
    { start: "2026-10-28T22:30:00-04:00", end: "2026-10-28T23:30:00-04:00", title: "늦은 통화", allDay: false },
  ];
  // 2026-10-28 22:00 뉴욕 = 10-29 11:00 서울
  const at = Date.parse("2026-10-28T22:00:00-04:00");
  it("서울(기본): 뉴욕 밤 일정은 서울 날짜로 「오늘」, 시각은 서울 시각", () => {
    const rows = agendaRows(ny, at);
    expect(rows.map((r) => `${r.title}:${r.day}`)).toEqual(["종일:other", "늦은 통화:today"]);
    expect(agendaHtml(ny, at)).toContain("11:30–12:30");
  });
  it("뉴욕: 그곳 날짜·시각으로 고른다", () => {
    setOwnerTimeZone("America/New_York");
    const rows = agendaRows(ny, at);
    expect(rows.map((r) => `${r.title}:${r.day}/${r.state}`)).toEqual(["종일:today/now", "늦은 통화:today/next"]);
    expect(agendaHtml(ny, at)).toContain("22:30–23:30");
  });
  it("settings 메시지의 timeZone 은 맞는 이름만 받는다", () => {
    const base = { screenSec: 10, screenAlways: false };
    expect(parseSettings({ ...base, timeZone: "America/New_York" })?.timeZone).toBe("America/New_York");
    expect(parseSettings({ ...base, timeZone: "Mars/Base" })?.timeZone).toBeUndefined();
    expect(parseSettings(base)?.timeZone).toBeUndefined();
  });
});
