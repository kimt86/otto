// 들은 대화 카드 계산(talks.ts — 1단계 계약·시안 L): 모양 계산 · 상태 바뀜(고르기·보낸 뒤·실패) · 옛 core 404 가림.
import { describe, expect, it } from "vitest";
import type { CardItem, TalkCard } from "./api.ts";
import {
  byDay,
  byKind,
  cardCounts,
  cardWhen,
  dayHead,
  dayShort,
  doneMeta,
  doneToday,
  durationText,
  editOf,
  footState,
  formOf,
  formReady,
  initialPicks,
  isLink,
  itemMeta,
  kindChips,
  kindOf,
  mergePicks,
  picked,
  refOf,
  replaceCard,
  sendLabel,
  sentText,
  sentToast,
  TalkApiGate,
  togglePick,
  cardSpan,
  dayGate,
  dayKindChips,
  dayRel,
  dayTitle,
  hintTime,
  homeTalkWhen,
  isDay,
  kindDots,
  kindSummary,
  patchDays,
  pickDay,
  sceneOf,
} from "./talks.ts";

const NOW = Date.parse("2026-10-24T05:30:00.000Z"); // 14:30 KST 토요일

const item = (key: string, o: Partial<CardItem> = {}): CardItem => ({
  key,
  title: `줄 ${key}`,
  text: null,
  due: null,
  time: null,
  estimated: false,
  kindHint: null,
  refs: [],
  status: "new",
  target: null,
  result: null,
  message: null,
  ...o,
});
const card = (o: Partial<TalkCard> = {}): TalkCard => ({
  groupId: 41,
  kind: "errand",
  title: "정비소 — 배터리 점검",
  startedAt: "2026-10-24T01:12:00.000Z", // 10:12 KST
  endedAt: "2026-10-24T01:41:00.000Z",
  durationMin: 29,
  summary: "배터리 점검",
  record: [],
  todos: [item("t0")],
  events: [item("e0", { due: "2027-01-24", estimated: true })],
  nanalog: [item("n0", { text: "점검비 33,000원", kindHint: "가계부" }), item("n1", { kindHint: "메모" })],
  theirs: [],
  minutesDoc: null,
  refs: [{ id: 7, at: "2026-10-24T01:24:00.000Z", speaker: "2", text: "견적 미리 받아 보시고요." }],
  state: "open",
  dismissedAt: null,
  openUntil: "2026-10-31T01:41:00.000Z",
  ...o,
});

describe("모양 계산", () => {
  it("날짜·길이·카드 머리 시각(오늘·어제·그 앞)", () => {
    expect(dayShort("2026-10-28")).toBe("10/28(수)");
    expect(dayShort("2027-01-24")).toBe("1/24(일)");
    expect(durationText(29)).toBe("29분");
    expect(durationText(60)).toBe("1시간");
    expect(durationText(65)).toBe("1시간 5분");
    expect(durationText(0)).toBe("1분");
    expect(cardWhen(card(), NOW)).toBe("10:12–10:41, 29분");
    expect(cardWhen(card({ startedAt: "2026-10-23T01:00:00.000Z", endedAt: "2026-10-23T01:48:00.000Z", durationMin: 48 }), NOW)).toBe("어제 10:00–10:48, 48분");
    expect(cardWhen(card({ startedAt: "2026-10-22T00:00:00.000Z", endedAt: "2026-10-22T00:30:00.000Z", durationMin: 30 }), NOW)).toBe("10/22(목) 09:00–09:30, 30분");
    expect(dayHead("2026-10-24", NOW)).toBe("오늘, 10/24(토)");
    expect(dayHead("2026-10-23", NOW)).toBe("어제, 10/23(금)");
    expect(dayHead("2026-10-20", NOW)).toBe("10/20(화)");
  });

  it("줄 아래 글: 할 일은 기한, 일정은 날짜·시각", () => {
    expect(itemMeta({ due: null, time: null }, "todos")).toBe("기한 없음");
    expect(itemMeta({ due: "2026-10-28", time: null }, "todos")).toBe("10/28(수)까지");
    expect(itemMeta({ due: "2026-10-29", time: "14:00" }, "events")).toBe("10/29(목) 14:00");
    expect(itemMeta({ due: "2027-01-24", time: null }, "events")).toBe("1/24(일), 시각 없음");
    expect(itemMeta({ due: null, time: null }, "events")).toBe("날짜 없음");
  });

  it("보내기 단추 글·보낸 글·토스트", () => {
    expect(sendLabel("tasks", 2)).toBe("할 일에 넣기 2개");
    expect(sendLabel("calendar", 0)).toBe("캘린더에 넣기");
    expect(sendLabel("nanalog", 1)).toBe("나날로그로 보내기 1개");
    expect(sentText(item("a", { status: "sent", target: "calendar" }), "todos")).toBe("캘린더에 넣음 ✓");
    expect(sentText(item("a", { status: "sent" }), "todos")).toBe("할 일에 넣음 ✓");
    expect(sentText(item("a", { status: "sent" }), "nanalog")).toBe("나날로그에 보냄 ✓");
    expect(sentToast(["tasks", "tasks"])).toBe("할 일에 2개 넣었습니다");
    expect(sentToast(["minutes"])).toBe("회의록을 저장했습니다");
    expect(sentToast(["tasks", "calendar", "nanalog"])).toBe("3개 보냈습니다");
    expect(isLink("https://docs.google.com/document/d/x/edit")).toBe(true);
    expect(isLink("Google 할 일")).toBe(false);
    expect(isLink("javascript:alert(1)")).toBe(false);
  });

  it("종류: 모르는 키는 그 밖, 칩은 전체 + 다섯 종류(그 밖은 있을 때만, 이름은 계획 U-D2)", () => {
    expect(kindOf("noise")).toBe("other");
    const cs = [card({ groupId: 1, kind: "meeting" }), card({ groupId: 2, kind: "meeting" }), card({ groupId: 3, kind: "call" })];
    expect(kindChips(cs).map((c) => `${c.label}${c.n}`)).toEqual(["전체3", "회의2", "업무0", "전화1", "바깥 일0", "일상0"]);
    expect(kindChips([...cs, card({ groupId: 4, kind: "other" })]).at(-1)).toEqual({ kind: "other", label: "그 밖", n: 1 });
    expect(byKind(cs, "meeting").map((c) => c.groupId)).toEqual([1, 2]);
    expect(byKind(cs, "all")).toHaveLength(3);
  });

  it("날짜별 묶기(한국 날짜, 순서 그대로)", () => {
    const g = byDay([card({ groupId: 1 }), card({ groupId: 2, startedAt: "2026-10-23T23:00:00.000Z" }), card({ groupId: 3, startedAt: "2026-10-23T01:00:00.000Z" })]);
    expect(g.map((x) => [x.day, x.cards.map((c) => c.groupId)])).toEqual([
      ["2026-10-24", [1, 2]],
      ["2026-10-23", [3]],
    ]);
  });

  it("근거 문장 찾기", () => {
    expect(refOf(card(), [99, 7])?.text).toBe("견적 미리 받아 보시고요.");
    expect(refOf(card(), [99])).toBeNull();
  });
});

describe("상태 바뀜", () => {
  it("처음엔 아직 안 보낸 줄을 모두 고름 → 빼고 넣기 → 무리 단추가 고른 것만", () => {
    const c = card({ todos: [item("t0"), item("t1", { status: "sent" })] });
    let p = initialPicks(c);
    expect([...p].sort()).toEqual(["e0", "n0", "n1", "t0"]);
    p = togglePick(p, "n1");
    expect(picked(c.nanalog, p).map((x) => x.key)).toEqual(["n0"]);
    p = togglePick(p, "n1");
    expect(picked(c.nanalog, p).map((x) => x.key)).toEqual(["n0", "n1"]);
    expect(picked(c.todos, p).map((x) => x.key)).toEqual(["t0"]); // 보낸 줄은 단추에 안 셈
  });

  it("보낸 뒤 새 카드: 보낸 줄은 빠지고, 사용자가 뺀 줄은 뺀 채, 새로 생긴 줄은 고름", () => {
    const before = card();
    const p = togglePick(initialPicks(before), "n1"); // n1 뺌
    const after = card({ todos: [item("t0", { status: "sent", target: "tasks" })], nanalog: [...before.nanalog, item("n2")] });
    expect([...mergePicks(p, before, after)].sort()).toEqual(["e0", "n0", "n2"]);
  });

  it("수 알약: 남은 것 → 다 보냄 ✓ → 실패는 빨강", () => {
    expect(cardCounts(card())).toEqual([
      { key: "todos", text: "할 일 1", tone: "plain" },
      { key: "events", text: "일정 1", tone: "plain" },
      { key: "nanalog", text: "나날로그 2", tone: "plain" },
    ]);
    const sent = card({ todos: [item("t0", { status: "sent" })], nanalog: [item("n0", { status: "failed", message: "나날로그 설정에서 inbox 시트를 만들어 주세요" }), item("n1", { status: "sent" })] });
    expect(cardCounts(sent)).toEqual([
      { key: "todos", text: "할 일 ✓", tone: "done" },
      { key: "events", text: "일정 1", tone: "plain" },
      { key: "nanalog-bad", text: "나날로그 못 보냄 1", tone: "bad" },
    ]);
    expect(cardCounts(card({ todos: [], events: [], nanalog: [], minutesDoc: item("m0") }))).toEqual([{ key: "minutes", text: "회의록 1", tone: "plain" }]);
  });

  it("고치기 시트: 바뀐 칸만 edit, 빈 날짜는 null, 하나도 안 바뀌면 없음, 빈 제목은 못 보냄", () => {
    const x = item("t0", { title: "배터리 견적", due: "2026-10-31" });
    const f = formOf(x, "todos");
    expect(f).toMatchObject({ title: "배터리 견적", due: "2026-10-31", time: "", target: "tasks" });
    expect(editOf(x, "todos", f)).toBeUndefined();
    expect(editOf(x, "todos", { ...f, title: " 배터리 교체 견적 ", due: "", time: "09:30" })).toEqual({ title: "배터리 교체 견적", due: null, time: "09:30" });
    expect(formReady("todos", { ...f, title: "  " })).toBe(false);
    const n = item("n0", { text: "점검비 33,000원", kindHint: "가계부" });
    const nf = formOf(n, "nanalog");
    expect(nf).toMatchObject({ text: "점검비 33,000원", kindHint: "가계부" });
    expect(editOf(n, "nanalog", { ...nf, kindHint: "메모" })).toEqual({ kindHint: "메모" });
    expect(formOf(item("e0"), "events").target).toBe("calendar");
  });

  it("발 상태·목록 바꾸기·오늘 정리한 대화", () => {
    expect(footState(card())).toBe("open");
    expect(footState(card({ state: "done" }))).toBe("done");
    expect(footState(card({ state: "done", dismissedAt: "2026-10-24T02:00:00.000Z" }))).toBe("dismissed");
    const list = [card({ groupId: 1 }), card({ groupId: 2 })];
    expect(replaceCard(list, card({ groupId: 2, title: "새" })).map((c) => c.title)).toEqual(["정비소 — 배터리 점검", "새"]);
    expect(doneToday([card({ groupId: 1 }), card({ groupId: 2, endedAt: "2026-10-23T01:00:00.000Z" })], NOW).map((c) => c.groupId)).toEqual([1]);
    const d = card({ kind: "call", todos: [], events: [item("e0", { status: "sent", target: "calendar" })], nanalog: [] });
    expect(doneMeta(d)).toBe("전화, 10:12, 캘린더에 1개 넣음");
    expect(doneMeta(card({ todos: [], events: [], nanalog: [], dismissedAt: "x" }))).toBe("바깥 일, 10:12, 치움");
  });
});

describe("옛 core(404) 가림 — T9", () => {
  it("404 를 받으면 숨김, 다른 오류는 숨기지 않음", () => {
    const g = new TalkApiGate();
    expect(g.hidden).toBe(false);
    g.ok();
    expect(g.hidden).toBe(false);
    g.notFound();
    expect(g.hidden).toBe(true);
  });
});

describe("하루 단위(2026-10-26 계약)", () => {
  it("날짜 글·오늘/어제·카드 시각(날짜 없이)", () => {
    expect(dayTitle("2026-10-26")).toBe("10월 26일 월요일");
    expect(dayTitle("2026-10-24")).toBe("10월 24일 토요일");
    expect(dayRel("2026-10-24", NOW)).toBe("오늘");
    expect(dayRel("2026-10-23", NOW)).toBe("어제");
    expect(dayRel("2026-10-20", NOW)).toBeNull();
    expect(cardSpan(card({ startedAt: "2026-10-22T00:00:00.000Z", endedAt: "2026-10-22T00:30:00.000Z", durationMin: 30 }))).toBe("09:00–09:30, 30분");
    expect(isDay("2026-10-26")).toBe(true);
    expect(isDay("2026-10")).toBe(false);
  });
  it("종류 요약·점·칩(여섯 종류 모두, 0 포함)", () => {
    expect(kindSummary({ family: 2, meeting: 1, work: 2 })).toEqual(["회의 1", "업무 2", "일상 2"]);
    expect(kindSummary({})).toEqual([]);
    expect(kindDots({ family: 1, meeting: 2, noise: 1 } as Record<string, number>)).toEqual(["meeting", "meeting", "family", "other"]);
    const cs = [card({ groupId: 1, kind: "work" }), card({ groupId: 2, kind: "family" })];
    expect(dayKindChips(cs).map((c) => `${c.label}${c.n}`)).toEqual(["전체2", "회의0", "업무1", "전화0", "바깥 일0", "일상1", "그 밖0"]);
  });
  it("날 고르기·날짜 목록 고치기", () => {
    const cs = [card({ groupId: 1 }), card({ groupId: 2 }), card({ groupId: 3 }), card({ groupId: 4 })];
    expect(pickDay("2026-10-20", [{ date: "2026-10-24" }])).toBe("2026-10-20");
    expect(pickDay(null, [{ date: "2026-10-24" }, { date: "2026-10-23" }])).toBe("2026-10-24");
    expect(pickDay(undefined, [])).toBeNull();
    const days = [
      { date: "2026-10-24", count: 4, kinds: {}, diarySent: 0 },
      { date: "2026-10-23", count: 1, kinds: {}, diarySent: 0 },
    ];
    expect(patchDays(days, "2026-10-24", cs.slice(0, 3)).map((x) => x.count)).toEqual([3, 1]);
  });
  it("힌트 장면·시각, 홈 한 줄", () => {
    expect(sceneOf("schedule").name).toBe("일정 확인");
    expect(sceneOf("curious").name).toBe("궁금증");
    expect(sceneOf("commitment").name).toBe("약속");
    expect(sceneOf("새것").name).toBe("힌트");
    expect(hintTime({ saidAt: "2026-10-24T01:00:00.000Z", shownAt: "2026-10-24T01:01:00.000Z" })).toBe("10:01");
    expect(hintTime({ saidAt: "2026-10-24T01:00:00.000Z", shownAt: null })).toBe("10:00");
    expect(homeTalkWhen({ date: "2026-10-24", count: 5 }, NOW)).toBe("오늘 5개");
    expect(homeTalkWhen({ date: "2026-10-23", count: 3 }, NOW)).toBe("가장 최근 10/23(금) 3개");
  });
  it("days 404 문(옛 core 섞임 U8)", () => {
    expect(dayGate).toBeInstanceOf(TalkApiGate);
  });
});
