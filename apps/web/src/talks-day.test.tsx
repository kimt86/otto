// 들은 것 첫 화면·대화 상세 첫 그리기(talks-day.tsx — 서버 렌더, effect 는 안 돈다): 첫 문장·줄(2026-11-12 리디자인 A ③ R11)·편 카드·힌트 「N개 더」.
// 없어야 하는 것(사용자 Q1 「아니」): 할 일·일정·회의록 단추와 줄, 처리 상태 칩, 「치우기」.
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { CardItem, TalkCard, TalkDiary, TalkHint } from "./api.ts";
import { sayText } from "./talk-lines.ts";
import { glassesLine, TalkDayCard, TalkDayDetail, TalkDayView, TalkLineRow } from "./talks-day.tsx";
import { RefBubbles, refTurns } from "./talk-refs.tsx";
import { kindCounts, talkLines, talksSay } from "./talks.ts";

const NOW = Date.parse("2026-10-26T11:30:00.000Z"); // 20:30 KST 월
const html = (el: React.ReactElement) => renderToStaticMarkup(el);
const text = (h: string) => h.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
const noop = () => {};

const item = (key: string, o: Partial<CardItem> = {}): CardItem => ({ key, title: `줄 ${key}`, text: null, due: null, time: null, estimated: false, kindHint: null, refs: [], status: "new", target: null, result: null, message: null, ...o });
const hint = (id: number, scene: TalkHint["scene"], title: string, body: string | null, hm = "10:14"): TalkHint => ({ id, scene, title, body, saidAt: `2026-10-26T${String(Number(hm.slice(0, 2)) - 9).padStart(2, "0")}:${hm.slice(3)}:00.000Z`, shownAt: null });
const diary = (o: Partial<TalkDiary> = {}): TalkDiary => ({ id: "momo:72:talk", text: "주간 회의에서 다음 달 4일 오전에 새 서버 장비가 들어온다고 들었어. 반입 신청서는 28일까지 올려야 해.", status: "none", sentAt: null, message: null, ...o });
const meeting: TalkCard = {
  groupId: 72,
  kind: "meeting",
  title: "주간 회의 — 새 장비 반입",
  startedAt: "2026-10-26T01:00:00.000Z",
  endedAt: "2026-10-26T01:46:00.000Z",
  durationMin: 46,
  summary: "다음 달 4일 오전에 새 서버 장비가 들어온다.",
  record: [
    { label: "주제", value: "새 서버 장비 반입" },
    { label: "상대가 하기로 한 것", value: ["이 선임 — 계정 목록을 금요일까지"] },
  ],
  todos: [item("t1", { title: "랙 두 칸 비우기" })],
  events: [item("e1", { title: "하역 일정 잡기", due: "2026-11-04" })],
  nanalog: [],
  theirs: [{ who: "이 선임", text: "계정 목록", refs: [] }],
  minutesDoc: item("m0", { title: "회의록" }),
  refs: [{ id: 5, at: "2026-10-26T01:07:00.000Z", speaker: "2", text: "다음 달 4일 오전에 들어온대요." }],
  hints: [hint(1, "schedule", "월 10/26 15:00 · 비어 있음", null), hint(2, "curious", "UPS 가 뭐예요?", "UPS? 정전 때 잠깐 전기를 대 주는 장치", "10:27")],
  diary: diary(),
  state: "open",
  dismissedAt: null,
  openUntil: "2026-11-02T01:46:00.000Z",
};

describe("첫 문장(talksSay — 코드가 만든다)", () => {
  it("오늘: 대화 수 + 있는 종류만(그 밖은 말하지 않는다), 조사 이/가", () => {
    expect(sayText(talksSay({ date: "2026-10-26", rel: "오늘", count: 5, kinds: { meeting: 1, call: 2, other: 2 } }))).toBe("오늘 대화 5개를 들었습니다. 회의가 1개, 전화가 2개입니다.");
    expect(sayText(talksSay({ date: "2026-10-26", rel: "오늘", count: 3, kinds: { family: 2, errand: 1 } }))).toBe("오늘 대화 3개를 들었습니다. 바깥 일이 1개, 일상이 2개입니다.");
    expect(sayText(talksSay({ date: "2026-10-26", rel: "오늘", count: 2, kinds: { other: 2 } }))).toBe("오늘 대화 2개를 들었습니다.");
    // 수는 강조 조각
    expect(talksSay({ date: "2026-10-26", rel: "오늘", count: 5, kinds: {} })[1]).toEqual({ text: "5개", tone: "accent" });
  });
  it("0개면 「오늘은 아직 들은 대화가 없습니다.」, 다른 날은 그날 이름으로", () => {
    expect(sayText(talksSay({ date: "2026-10-26", rel: "오늘", count: 0, kinds: {} }))).toBe("오늘은 아직 들은 대화가 없습니다.");
    expect(sayText(talksSay({ date: "2026-10-25", rel: "어제", count: 1, kinds: { work: 1 } }))).toBe("어제 대화 1개를 들었습니다. 업무가 1개입니다.");
    expect(sayText(talksSay({ date: "2026-10-20", rel: null, count: 2, kinds: {} }))).toBe("10월 20일 화요일에 대화 2개를 들었습니다.");
    expect(sayText(talksSay({ date: "2026-10-20", rel: null, count: 0, kinds: {} }))).toBe("10월 20일 화요일에는 들은 대화가 없습니다.");
  });
  it("종류별 수(kindCounts) — 모르는 종류는 그 밖", () => {
    expect(kindCounts([meeting, { ...meeting, kind: "call" }, { ...meeting, kind: "call" }, { kind: "새종류" as TalkCard["kind"] }])).toEqual({ meeting: 1, call: 2, other: 1 });
  });
});

describe("첫 화면의 줄(대화 하나가 한 줄)", () => {
  const call: TalkCard = { ...meeting, groupId: 80, kind: "call", title: "치과 예약", startedAt: "2026-10-26T03:05:00.000Z", endedAt: "2026-10-26T03:08:00.000Z", durationMin: 3, summary: "금요일 15:00\n가능하다고 함", hints: [] };
  it("talkLines: 새 것부터 — 시각·길이·종류·제목·한 줄 정리·힌트 수·상세 주소", () => {
    expect(talkLines([meeting, call])).toEqual([
      { key: 80, at: "12:05", took: "3분", kind: "call", kindName: "전화", title: "치과 예약", summary: "금요일 15:00 가능하다고 함", hints: 0, href: "#/heard/talks/80" },
      { key: 72, at: "10:00", took: "46분", kind: "meeting", kindName: "회의", title: "주간 회의 — 새 장비 반입", summary: "다음 달 4일 오전에 새 서버 장비가 들어온다.", hints: 2, href: "#/heard/talks/72" },
    ]);
  });
  it("줄: 상세로 가는 링크 하나 — 시각 · 길이 · 종류 딱지 · 제목 — 정리 · 힌트 수", () => {
    const h = html(<TalkLineRow row={talkLines([meeting])[0]!} />);
    expect(h).toMatch(/^<a class="hr tkl" href="#\/heard\/talks\/72"/);
    expect(h).toContain('<span class="tkl__kind k-meeting">회의</span>');
    const t = text(h);
    for (const x of ["10:00", "46분", "회의", "주간 회의 — 새 장비 반입", "— 다음 달 4일 오전에"]) expect(t).toContain(x);
    expect(h).toContain('title="안경에 띄운 힌트 2개"');
    expect(html(<TalkLineRow row={talkLines([{ ...meeting, hints: [] }])[0]!} />)).not.toContain("tkl__hints");
  });
  it("첫 화면 첫 그리기: 안경 상태 한 줄 · 아래 작은 줄 링크(힌트 · 소리·장소 · 목소리 · 기기 · 받아쓴 원문) · 날짜 고르기 — 종류 칩·왼쪽 날짜 목록은 없다", () => {
    const h = html(<TalkDayView date={null} now={NOW} talkKey={0} g2={{ state: "listening", battery: 82, talksToday: 3 }} onError={noop} onOld={noop} />);
    expect(text(h)).toContain("안경 듣는 중, 배터리 82%");
    expect(h).toContain('href="#/heard/device"');
    const foot = h.slice(h.indexOf("tkl-foot"));
    expect([...foot.matchAll(/href="([^"]+)"[^>]*>([^<]+)</g)].map((m) => [m[1], m[2]])).toEqual([
      ["#/heard/hints", "힌트"],
      ["#/heard/sounds", "소리·장소"],
      ["#/heard/voices", "목소리"],
      ["#/heard/device", "기기"],
      ["#/heard/talks/raw", "받아쓴 원문"],
    ]);
    expect(text(h)).toContain("날짜 고르기");
    for (const no of ["tkd-split", "tkd-side", "ui-chip", "들은 것에서 찾기"]) expect(h).not.toContain(no);
  });
  it("안경 상태 한 줄(glassesLine): 가진 값만", () => {
    expect(glassesLine(undefined)).toBe("안경 …");
    expect(glassesLine(null)).toBe("안경 상태 모름");
    expect(glassesLine({ state: "off", battery: null, talksToday: 0 })).toBe("안경 연결 끊김");
    expect(glassesLine({ state: "quiet", battery: 40, talksToday: 0 })).toBe("안경 연결됨, 조용함, 배터리 40%");
  });
});

describe("대화 상세(편 카드)", () => {
  const h = html(<TalkDayCard card={meeting} />);
  const t = text(h);
  it("머리: 종류·시각·길이·제목·요약·힌트 수, 상황 한 줄(scene)은 있을 때만", () => {
    expect(t).toContain("회의");
    expect(t).toContain("10:00–10:46, 46분");
    expect(t).toContain("주간 회의 — 새 장비 반입");
    expect(h).toContain('aria-label="안경 힌트 2개"');
    expect(text(html(<TalkDayCard card={{ ...meeting, scene: "역삼동 카페, 음악 나오는 곳" }} />))).toContain("역삼동 카페, 음악 나오는 곳");
    expect(h).not.toContain("tk__scene");
    // 그 자리에서 펴고 접는 단추는 없다(줄을 누르면 상세 — 2026-11-12)
    expect(h).not.toContain("aria-expanded");
  });
  it("나날로그 표시 없음(보냄·실패여도 — 10-28 보내기 길 없앰)", () => {
    expect(text(html(<TalkDayCard card={{ ...meeting, diary: diary({ status: "sent" }) }} />))).not.toContain("나날로그");
    expect(text(html(<TalkDayCard card={{ ...meeting, diary: diary({ status: "failed" }) }} />))).not.toContain("못 보냄");
  });
  it("요약·기록 칸(글만)·안경 힌트(장면·띄운 글)·근거 문장 — 나날로그 기록 글·보내기는 없다(10-28)", () => {
    expect(h).toContain("<dt>상대가 하기로 한 것</dt>");
    expect(t).toContain("안경에 띄운 힌트 2개, 띄운 시각 순");
    expect(t).toContain("일정 확인");
    expect(t).toContain("월 10/26 15:00 · 비어 있음");
    expect(t).toContain("궁금증");
    expect(t).toContain("「UPS 가 뭐예요?」");
    expect(t).toContain("UPS? 정전 때 잠깐 전기를 대 주는 장치");
    expect(t).toContain("근거 문장 1개");
    for (const no of ["나날로그 기록 글", "나날로그로 보내기", "고치기", "inbox"]) expect(t).not.toContain(no);
  });
  it("할 일·일정·회의록 단추와 줄, 처리 상태, 치우기는 없다(사용자 Q1)", () => {
    for (const no of ["할 일에 넣기", "캘린더에 넣기", "회의록 저장", "치우기", "정리할 것", "정리함", "랙 두 칸 비우기", "하역 일정 잡기"]) expect(t).not.toContain(no);
    expect(h).not.toContain('role="checkbox"');
  });
  it("힌트가 많으면 처음 3개 + 「N개 더」", () => {
    const many = Array.from({ length: 13 }, (_, i) => hint(10 + i, "commitment", `약속 ${i}`, "2026-11-01 20:00"));
    const s = text(html(<TalkDayCard card={{ ...meeting, hints: many }} />));
    expect(s).toContain("안경에 띄운 힌트 13개");
    expect(s).toContain("약속 2");
    expect(s).not.toContain("약속 3 ");
    expect(s).toContain("10개 더");
    // 4개는 다 보인다(「1개 더」를 만들지 않음)
    const four = text(html(<TalkDayCard card={{ ...meeting, hints: many.slice(0, 4) }} />));
    expect(four).toContain("약속 3");
    expect(four).not.toContain("개 더");
  });
  it("상세 화면: 위 막대에 ‹ 뒤로·날짜, 아래 그날 모두 보기", () => {
    const d = html(<TalkDayDetail card={meeting} onBack={noop} />);
    expect(d).toContain('aria-label="뒤로"');
    expect(text(d)).toContain("들은 대화 10/26(월)");
    expect(text(d)).toContain("10월 26일 월요일 대화 모두 보기");
    expect(d).toContain('href="#/heard/talks/day/2026-10-26"');
  });
});

// ── 12-04 리디자인 3단위 ─────────────────────────
describe("근거 문장: 말한 사람마다 얼굴 한 번 + 말풍선(chat-parts 부품)", () => {
  const ref = (id: number, speaker: string | null, text: string) => ({ id, at: `2026-10-26T01:0${id}:00.000Z`, speaker, text });
  it("이어서 같은 사람이 한 말은 한 차례(얼굴 한 번), 화자를 모르면 빈 동그라미", () => {
    const refs = [ref(1, "1", "가"), ref(2, "1", "나"), ref(3, "2", "다"), ref(4, null, "라")];
    expect(refTurns(refs).map((t) => t.map((r) => r.id))).toEqual([[1, 2], [3], [4]]);
    const h = html(<RefBubbles refs={refs} />);
    expect(h.match(/class="ccs-reply tk-ref"/g)).toHaveLength(3);
    expect(h.match(/class="glv-who glv-who--\d"/g)).toHaveLength(2);
    expect(h.match(/glv-who--none/g)).toHaveLength(1);
    expect(h.match(/class="ccs-bubble tk-why__q"/g)).toHaveLength(4);
    expect(text(h)).toContain("가 10:01");
  });
  it("대화 상세의 근거 문장도 같은 부품을 쓴다(화면 파일에 말풍선 마크업 없음)", () => {
    const h = html(<TalkDayCard card={meeting} />);
    expect(h).toMatch(/<details class="tk-why">.*class="ccs-reply tk-ref".*class="ccs-bubble tk-why__q"/s);
  });
});
