// 「오토야」 말 명령 규칙 파서 시험(U29). 오늘 = 2026-12-08(화).
import { describe, expect, it } from "vitest";
import { parseCommand, takeTime } from "./parse.ts";

const TODAY = "2026-12-08";
const p = (t: string) => parseCommand(t, TODAY);

describe("일정 넣기", () => {
  it("「내일 15:00 치과 넣어」 → 내일 15:00 치과", () => {
    expect(p("내일 15:00 치과 넣어")).toEqual({ kind: "calendar_add", title: "치과", date: "2026-12-09", time: "15:00", when: "내일 15:00" });
  });
  it("오후·반·조사·「일정」 군말을 떼고, 오전·오후 없는 1~7시는 오후", () => {
    expect(p("모레 오후 3시 반에 치과 일정 잡아 줘")).toMatchObject({ kind: "calendar_add", title: "치과", date: "2026-12-10", time: "15:30" });
    expect(p("내일 3시 미용실 예약 넣어")).toMatchObject({ kind: "calendar_add", title: "미용실 예약", time: "15:00" });
    expect(p("12월 24일 오전 10시 팀 회의 넣어줘")).toMatchObject({ kind: "calendar_add", title: "팀 회의", date: "2026-12-24", time: "10:00", when: "12월 24일 10:00" });
  });
  it("날짜 없이 시각만이면 오늘, 지난 달·날이면 내년, 요일은 다가오는 그날", () => {
    expect(p("7시 저녁 약속 넣어")).toMatchObject({ kind: "calendar_add", date: TODAY, time: "19:00", when: "오늘 19:00" });
    expect(p("1월 3일 오전 9시 병원 넣어")).toMatchObject({ date: "2027-01-03", time: "09:00" });
    expect(p("금요일 2시 미팅 넣어")).toMatchObject({ date: "2026-12-11", time: "14:00" });
    expect(p("다음 주 월요일 10시 면담 넣어")).toMatchObject({ date: "2026-12-14", time: "10:00", title: "면담" });
  });
  it("시각 없는 「일정」은 종일", () => {
    expect(p("내일 가족 여행 일정 넣어")).toMatchObject({ kind: "calendar_add", title: "가족 여행", time: null, when: "내일" });
  });
});

describe("할 일·기록·프로젝트", () => {
  it("「할 일」 낱말이면 시각이 있어도 할 일", () => {
    expect(p("내일 할 일에 보고서 마무리 넣어")).toEqual({ kind: "todo_add", title: "보고서 마무리", date: "2026-12-09", time: null, when: "내일" });
  });
  it("시각 없는 넣기는 할 일", () => {
    expect(p("내일 장보기 넣어")).toMatchObject({ kind: "todo_add", title: "장보기", date: "2026-12-09" });
    expect(p("우유 사기 추가해")).toMatchObject({ kind: "todo_add", title: "우유 사기", date: null, when: "" });
  });
  it("숫자 꼴 한 줄은 기록(U28)", () => {
    expect(p("점심 김치찌개 12,000원")).toEqual({ kind: "record", text: "점심 김치찌개 12,000원" });
    expect(p("5km 32분 뛰었어")).toEqual({ kind: "record", text: "5km 32분 뛰었어" });
    expect(p("커피 4500원 기록해")).toEqual({ kind: "record", text: "커피 4500원" });
  });
  it("프로젝트 만들기", () => {
    expect(p("이사 준비 프로젝트 만들어")).toEqual({ kind: "project_create", name: "이사 준비" });
  });
});

describe("마감 「~까지」·기록 말 줄 (H2-1)", () => {
  it("날짜 말 뒤 「까지」를 마감으로 읽고 제목에 남기지 않는다", () => {
    expect(p("내일까지 세금 신고 할 일 추가")).toEqual({ kind: "todo_add", title: "세금 신고", date: "2026-12-09", time: null, when: "내일" });
    expect(p("금요일까지 보고서 할 일 추가")).toMatchObject({ kind: "todo_add", title: "보고서", date: "2026-12-11" });
    expect(p("12월 20일까지 연말정산 서류 할 일 넣어줘")).toMatchObject({ kind: "todo_add", title: "연말정산 서류", date: "2026-12-20" });
    expect(p("모레 안에 청소 할 일 추가")).toMatchObject({ title: "청소", date: "2026-12-10" });
  });
  it("「내일모레」 같은 다른 낱말은 계속 날짜로 읽지 않는다", () => {
    expect(p("내일모레 장보기 추가")).toMatchObject({ kind: "todo_add", date: null });
  });
  it("기록 앱 말 + 적어·메모해 끝맺음은 할 일이 아니다(기록 길)", () => {
    for (const t of ["일기에 오늘 산책했다고 적어줘", "일기에 오늘 OTTO 검토를 했다고 적어줘", "메모해줘 관리비는 매달 25일", "관리비는 매달 25일이라고 메모해줘"]) {
      expect(p(t)?.kind).not.toBe("todo_add");
    }
    expect(p("일기에 오늘 산책했다고 적어줘")).toEqual({ kind: "record", text: "일기에 오늘 산책했다고" });
  });
  it("기록 말 없는 줄은 예전대로 할 일, 할 일 말이 있으면 기록 말이 있어도 할 일", () => {
    expect(p("우유 사기 추가해줘")).toMatchObject({ kind: "todo_add", title: "우유 사기" });
    expect(p("일기 쓰기 할 일 추가해")).toMatchObject({ kind: "todo_add", title: "일기 쓰기" });
  });
  it("「추가해·넣어」 + 조사 없는 식사·여행·독서 낱말은 예전대로 할 일", () => {
    expect(p("여행 준비 추가해")).toMatchObject({ kind: "todo_add", title: "여행 준비" });
    expect(p("식사 준비 추가해")).toMatchObject({ kind: "todo_add", title: "식사 준비" });
    expect(p("여행 가방 싸기 추가해")).toMatchObject({ kind: "todo_add", title: "여행 가방 싸기" });
    expect(p("오늘 식사 전에 약 먹기 추가해")).toMatchObject({ kind: "todo_add", date: "2026-12-08" });
    expect(p("독서 모임 준비 넣어줘")).toMatchObject({ kind: "todo_add" });
  });
  it("기록 앱 말에 넣는 곳 조사가 붙으면 「추가해」여도 할 일이 아니다", () => {
    for (const t of ["가계부에 커피 추가해", "일기에 산책한 거 넣어줘", "메모에다 관리비 25일 추가해"]) {
      expect(p(t)?.kind).not.toBe("todo_add");
    }
    expect(p("가계부에 커피 추가해")).toEqual({ kind: "record", text: "가계부에 커피" });
  });
});

describe("되돌리기·메일·읽기", () => {
  it("취소·되돌려", () => {
    for (const t of ["취소", "되돌려", "되돌려 줘", "방금 거 취소해", "취소해 줘."]) expect(p(t)).toEqual({ kind: "undo" });
    expect(p("내일 회의 취소 일정 넣어")).not.toEqual({ kind: "undo" });
  });
  it("메일 보내기는 에이전트로(규칙으로 만들 수 없는 쓰기)", () => {
    expect(p("김 대리한테 회의 자료 메일 보내")).toEqual({ kind: "agent", why: "mail" });
  });
  it("읽기", () => {
    expect(p("내일 일정 알려 줘")).toEqual({ kind: "calendar_read", date: "2026-12-09", when: "내일" });
    expect(p("오늘 할 일 뭐야")).toEqual({ kind: "todo_read" });
  });
  it("지우기·바꾸기 끝맺음은 숫자 꼴이 있어도 기록이 아니다(null → 에이전트)", () => {
    for (const t of ["어제 5km 뛴 거 지워", "점심 12,000원 기록 삭제해", "내일 3시 치과 취소해 줘", "내일 15:00 치과 4시로 바꿔", "치과 다음 주로 미뤄 줘", "커피 4500원 빼"]) expect(p(t)).toBeNull();
    // 넣기 끝맺음이면 그대로
    expect(p("내일 회의 취소 일정 넣어")).toMatchObject({ kind: "calendar_add" });
  });
  it("이름 없는 「프로젝트 만들어」는 할 일 「프로젝트」가 아니라 null", () => {
    expect(p("프로젝트 만들어")).toBeNull();
    expect(p("새 프로젝트 하나 만들어 줘")).toBeNull();
  });
  it("못 읽으면 null", () => {
    expect(p("날씨 어때")).toBeNull();
    expect(p("")).toBeNull();
  });
  it("시각 말", () => {
    expect(takeTime({ rest: "오전 12시" })).toBe("00:00");
    expect(takeTime({ rest: "밤 11시" })).toBe("23:00");
    expect(takeTime({ rest: "8시" })).toBe("08:00");
    expect(takeTime({ rest: "25:00" })).toBeNull();
  });
});
