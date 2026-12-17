// 기록을 날짜로 보기(O-64)·합친 회의록 시험 — 정적 그림과 순수 셈(웹 시험에는 DOM 이 없다). 자료는 모두 지어낸 것.
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { Entry } from "../lens-types.ts";
import { dayThings } from "../book/book-data.ts";
import { actionCount, isMeetingSpec, MeetingRecord, parseActions, toggleAction } from "../lenses/custom/meeting.tsx";
import { daySituation, isDayExtra, talkHref, type PeriodItem, type PeriodView } from "./period-api.ts";
import { ExtraRow, factLine, PeriodSummary, SituationDay, weekTitle, WeekDays, YearMonths } from "./period-view.tsx";
import { t } from "../../i18n.ts";

const text = (h: string) => h.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
const E = (id: string, time?: string, o: Partial<Entry> = {}): Entry => ({ id, lens: "money", date: "2026-12-08", ...(time ? { time } : {}), title: id, raw: {}, ...o });
const X = (ref: string, time: string | null, o: Partial<PeriodItem> = {}): PeriodItem => ({ date: "2026-12-08", time, source: "heard", app: "heard", kind: "들은 회의", title: ref, detail: null, weight: 7, ref, ...o });
const view = (o: Partial<PeriodView> = {}): PeriodView => ({
  kind: "week",
  key: "2026-12-07",
  start: "2026-12-07",
  end: "2026-12-13",
  prev: "2026-11-30",
  next: "2026-12-14",
  current: false,
  counts: { records: 9, heard: 2, todos: 3, photos: 6, days: 4 },
  items: [],
  days: [],
  summary: { headline: "가짜 바닷가로 떠난 주.", highlights: [{ date: "2026-12-08", text: "가짜 주간 회의", ref: "custom:1:1" }], from: "otto", at: 1 },
  refreshing: false,
  ...o,
});

describe("하루 지면 차례", () => {
  it("방금 넣은 줄이 맨 위, 그다음 이른 시각부터, 시각 없는 줄은 끝, 짝은 붙는다", () => {
    const got = dayThings([E("점심", "12:10", { pairId: "p" }), E("일기"), E("커피", "09:00"), E("밥값", "", { pairId: "p" }), E("방금", "20:00")], [X("talk:3", "10:00"), X("todo:1", "15:00", { source: "todo" })], new Set(["방금"]));
    expect(got.map((d) => (d.kind === "entry" ? d.entry.id : d.item.ref))).toEqual(["방금", "커피", "talk:3", "점심", "밥값", "todo:1", "일기"]);
  });
});

describe("구간 조각", () => {
  it("주 표제·사실 한 줄", () => {
    expect(weekTitle("2026-12-07", "2026-12-13")).toBe("12월 7일 – 13일");
    expect(weekTitle("2026-11-30", "2026-12-06")).toBe("11월 30일 – 12월 6일");
    expect(factLine(view().counts, t)).toBe("기록 9 · 대화 2 · 끝낸 일 3 · 사진 6장");
  });
  it("요약: OTTO 가 쓴 것은 인주 점 리드 + 큰 일 줄(여백 날짜), 규칙 목록은 점 없이, 쓰는 중이면 생각 중", () => {
    const o = renderToStaticMarkup(<PeriodSummary view={view()} onPickDay={() => {}} onRefresh={() => {}} busy={false} />);
    expect(o).toContain("d-lead");
    expect(text(o)).toContain("큰 일 가짜 바닷가로 떠난 주.");
    expect(text(o)).toContain("8 화 가짜 주간 회의");
    expect(text(o)).toContain("다시 정리");
    const r = renderToStaticMarkup(<PeriodSummary view={view({ summary: { headline: "4일 동안 기록 9줄.", highlights: [], from: "rule", at: 1 } })} onPickDay={() => {}} onRefresh={() => {}} busy={false} />);
    expect(r).not.toContain("d-lead");
    expect(r).toContain('data-from="rule"');
    const w = renderToStaticMarkup(<PeriodSummary view={view({ refreshing: true })} onPickDay={() => {}} onRefresh={() => {}} busy={false} />);
    expect(text(w)).toContain("OTTO 가 큰 일을 고르고 있어요.");
  });
  it("주의 날 줄: 이레 모두, 빈 날은 조용히, 앞날은 누르지 않음 · 해의 달 줄: 열두 달", () => {
    const h = renderToStaticMarkup(<WeekDays start="2026-12-07" days={[{ date: "2026-12-08", count: 4, top: ["가짜 회의", "가짜 일기"] }]} today="2026-12-09" onPickDay={() => {}} />);
    expect(h.match(/period-day__line/g)).toHaveLength(7);
    expect(text(h)).toContain("8 화 가짜 회의 · 가짜 일기 4");
    expect(text(h)).toContain("7 월 적은 것 없음");
    expect(h.match(/disabled=""/g)).toHaveLength(4);
    const y = renderToStaticMarkup(<YearMonths year="2026" days={[{ date: "2026-03", count: 12, top: ["가짜 여행"] }]} today="2026-12-09" onPickMonth={() => {}} />);
    expect(y.match(/period-day__line/g)).toHaveLength(12);
    expect(text(y)).toContain("가짜 여행 12");
  });
  it("들은 대화 줄은 그 대화 지면으로, 끝낸 할 일은 눌리지 않는 줄", () => {
    expect(talkHref("talk:41")).toBe("#/heard/talks/41");
    expect(talkHref("todo:1")).toBeNull();
    const h = renderToStaticMarkup(<ExtraRow item={X("talk:41", "10:00", { title: "가짜 기획 회의", detail: "40분" })} index={0} />);
    expect(h).toContain('href="#/heard/talks/41"');
    expect(text(h)).toContain("10:00 들은 회의 가짜 기획 회의 40분");
    expect(renderToStaticMarkup(<ExtraRow item={X("todo:1", "15:00", { source: "todo", kind: "끝낸 할 일" })} index={1} />)).not.toContain("href");
  });
  it("하루 흐름(O-66): 그날 지면 items 의 source situation 하나 — 눈썹 · 머리 문장 · 시간 순 줄(앞 「- 」는 뗌) · 밤 정리 설명. 장부 줄(isDayExtra)에는 안 섞임", () => {
    const sit = X("situation:2026-12-08", null, { source: "situation", app: "situation", kind: "하루 흐름", title: "가짜 바닷가에서 보낸 하루.", detail: "- 10:00~12:00 가짜 해변 · 산책\n- 13:00 가짜 식당 · 점심", weight: 2 });
    const v = view({ kind: "day", key: "2026-12-08", start: "2026-12-08", end: "2026-12-08", items: [X("talk:3", "10:00"), sit], summary: null });
    expect(daySituation(v, "2026-12-08")).toBe(sit);
    expect(daySituation(v, "2026-12-09")).toBeNull();
    expect(daySituation(view(), "2026-12-08")).toBeNull();
    expect(isDayExtra(sit)).toBe(false);
    const h = renderToStaticMarkup(<SituationDay item={sit} />);
    expect(h).toContain('data-part="situation-day"');
    expect(h.match(/period-sit__line"/g)).toHaveLength(2);
    expect(text(h)).toBe("하루 흐름 가짜 바닷가에서 보낸 하루. 10:00~12:00 가짜 해변 · 산책 13:00 가짜 식당 · 점심 안경이 2분마다 적은 「지금 상황」을 밤 12시에 정리했어요.");
  });
});

describe("합친 회의록(O-64 — DB v46)", () => {
  const ACT = "- [ ] 가짜 자료 보내기 (담당 가, 마감 2030-01-08)\n- [x] 가짜 표 고치기\n메모 한 줄";
  it("액션 아이템 글 읽기·끝남 바꾸기·셈", () => {
    expect(parseActions(ACT)).toEqual([
      { done: false, text: "가짜 자료 보내기", sub: "담당 가, 마감 2030-01-08" },
      { done: true, text: "가짜 표 고치기", sub: "" },
      { done: null, text: "메모 한 줄", sub: "" },
    ]);
    expect(toggleAction(ACT, 0)).toBe("- [x] 가짜 자료 보내기 (담당 가, 마감 2030-01-08)\n- [x] 가짜 표 고치기\n메모 한 줄");
    expect(toggleAction(ACT, 1)).toBe("- [ ] 가짜 자료 보내기 (담당 가, 마감 2030-01-08)\n- [ ] 가짜 표 고치기\n메모 한 줄");
    expect(actionCount(ACT)).toEqual({ open: 1, done: 1 });
  });
  it("회의록 한 장: 짧은 칸 caption · 글 칸 · 액션 아이템 할 일 줄 · 전문은 접어 둠", () => {
    const spec = {
      format: 1,
      date: "date",
      meeting: true,
      record: { title: "{title}" },
      cols: [
        { key: "date", header: "날짜", kind: "date" as const },
        { key: "title", header: "제목", kind: "text" as const },
        { key: "attendees", header: "참석자", kind: "list" as const },
        { key: "decision", header: "결정사항", kind: "longtext" as const },
        { key: "minutes", header: "회의 전문", kind: "doc" as const },
        { key: "actions", header: "액션 아이템", kind: "longtext" as const },
      ],
    };
    expect(isMeetingSpec(spec)).toBe(true);
    expect(isMeetingSpec({ ...spec, meeting: undefined })).toBe(false);
    const row = { id: 1, appId: 3, date: "2030-01-04", data: { date: "2030-01-04", title: "가짜 주간 회의", attendees: ["가", "나"], decision: "가짜 결정", minutes: "가짜 전문", actions: ACT }, sourceLineId: null, extId: null, createdAt: "t", updatedAt: "t" };
    const h = renderToStaticMarkup(<MeetingRecord appId={3} spec={spec} row={row} onDone={() => {}} form={() => null} />);
    const tx = text(h);
    expect(tx).toContain("참석자 가, 나");
    expect(tx).toContain("결정사항 가짜 결정");
    expect(tx).toContain("액션 아이템 가짜 자료 보내기 담당 가, 마감 2030-01-08");
    expect(h.match(/role="checkbox"/g)).toHaveLength(2);
    expect(h).toContain('aria-checked="true"');
    expect(tx).toContain("전문 펼치기");
    expect(tx).not.toContain("가짜 전문");
    expect(tx).not.toContain("가짜 주간 회의");
  });
});
