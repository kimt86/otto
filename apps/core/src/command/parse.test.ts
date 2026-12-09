// 「오토야」 말 명령 규칙 파서 시험(U29). 오늘 = 2026-12-08(화).
import { describe, expect, it } from "vitest";
import { isQuestion, parseCommand, takeTime } from "./parse.ts";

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

describe("반복 말 (H3-1)", () => {
  // 오늘 = 2026-12-08(화)
  it("매일·평일마다·매주 월요일·월수금·주말마다·매달 25일 → repeat 와 반복 말이 빠진 제목", () => {
    expect(p("매일 영양제 먹기 할 일 추가")).toEqual({ kind: "todo_add", title: "영양제 먹기", date: TODAY, time: null, when: "", repeat: "FREQ=DAILY" });
    expect(p("평일마다 스트레칭 할 일 추가")).toEqual({ kind: "todo_add", title: "스트레칭", date: TODAY, time: null, when: "", repeat: "FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR" });
    expect(p("매주 월요일 분리수거 할 일 추가")).toEqual({ kind: "todo_add", title: "분리수거", date: "2026-12-14", time: null, when: "", repeat: "FREQ=WEEKLY;BYDAY=MO" });
    expect(p("매주 월수금 운동 할 일 추가")).toMatchObject({ title: "운동", date: "2026-12-09", repeat: "FREQ=WEEKLY;BYDAY=MO,WE,FR" });
    expect(p("매주 월요일 수요일 청소 할 일 추가")).toMatchObject({ title: "청소", repeat: "FREQ=WEEKLY;BYDAY=MO,WE" });
    expect(p("금요일마다 쓰레기 버리기 할 일 추가")).toMatchObject({ title: "쓰레기 버리기", date: "2026-12-11", repeat: "FREQ=WEEKLY;BYDAY=FR" });
    expect(p("주말마다 대청소 할 일 추가")).toMatchObject({ title: "대청소", date: "2026-12-12", repeat: "FREQ=WEEKLY;BYDAY=SA,SU" });
    expect(p("매달 25일 월세 보내기 할 일 추가")).toMatchObject({ title: "월세 보내기", date: "2026-12-25", repeat: "FREQ=MONTHLY;BYMONTHDAY=25" });
    expect(p("매달 5일 관리비 추가해")).toMatchObject({ title: "관리비", date: "2027-01-05", repeat: "FREQ=MONTHLY;BYMONTHDAY=5" });
  });
  it("시각 말은 dueTime", () => {
    expect(p("매일 아침 9시 영양제 먹기 할 일 추가")).toMatchObject({ title: "영양제 먹기", time: "09:00", date: TODAY, repeat: "FREQ=DAILY" });
  });
  it("격주·매년·3일마다 같은 못 담는 반복은 null(에이전트로)", () => {
    expect(p("격주 금요일 청소 할 일 추가")).toBeNull();
    expect(p("매년 보험료 납부 할 일 추가")).toBeNull();
    expect(p("3일마다 화분 물주기 할 일 추가")).toBeNull();
    expect(p("2주마다 병원 할 일 추가")).toBeNull();
    expect(p("분기마다 정산 할 일 추가")).toBeNull();
  });
  it("날짜 없는 매달·매월 말일·매달 N일까지·일주일마다·하루에 한 번은 null(고침 1)", () => {
    expect(p("매달 월세 보내기 할 일 추가")).toBeNull();
    expect(p("매월 말일 정산 할 일 추가")).toBeNull();
    expect(p("매월말 정산 할 일 추가")).toBeNull();
    expect(p("매달 25일까지 카드값 내기 할 일 추가")).toBeNull();
    expect(p("달마다 정산 할 일 추가")).toBeNull();
    expect(p("일주일마다 청소 할 일 추가")).toBeNull();
    expect(p("일주일에 한 번 청소 할 일 추가")).toBeNull();
    expect(p("하루에 한 번 약 먹기 할 일 추가")).toBeNull();
    expect(p("하루 두 번 약 먹기 할 일 추가")).toBeNull();
    expect(p("매주 한 번 청소 할 일 추가")).toBeNull();
    expect(p("매일 두 번 산책 할 일 추가")).toBeNull();
    // 「매 월요일」은 매주 월요일
    expect(p("매 월요일 분리수거 할 일 추가")).toMatchObject({ title: "분리수거", repeat: "FREQ=WEEKLY;BYDAY=MO" });
  });
  it("매달 날짜가 여럿이면 null(고침 2)", () => {
    expect(p("매달 1일, 15일 정산 할 일 추가")).toBeNull();
    expect(p("매달 1일 15일 정산 할 일 추가")).toBeNull();
    expect(p("매달 1일과 15일 정산 할 일 추가")).toBeNull();
    expect(p("매달 1일하고 15일 정산 할 일 추가")).toBeNull();
    expect(p("매월 1, 15일 정산 할 일 추가")).toBeNull();
  });
  it("「~부터」는 시작 날짜 — 첫날은 그날 이후 규칙에 맞는 날, 제목에서 뗀다(고침 3)", () => {
    expect(p("내일부터 매일 영양제 먹기 할 일 추가")).toEqual({ kind: "todo_add", title: "영양제 먹기", date: "2026-12-09", time: null, when: "내일부터", repeat: "FREQ=DAILY" });
    expect(p("매일 영양제 먹기 내일부터 할 일 추가")).toMatchObject({ title: "영양제 먹기", date: "2026-12-09", repeat: "FREQ=DAILY" });
    expect(p("매주 월요일 분리수거 내일부터 할 일 추가")).toMatchObject({ title: "분리수거", date: "2026-12-14", repeat: "FREQ=WEEKLY;BYDAY=MO" });
    expect(p("12월 20일부터 매주 월요일 분리수거 할 일 추가")).toMatchObject({ title: "분리수거", date: "2026-12-21", when: "12월 20일부터" });
    expect(p("다음 주 월요일부터 평일마다 스트레칭 할 일 추가")).toMatchObject({ title: "스트레칭", date: "2026-12-14" });
    expect(p("매일 아침 9시부터 영양제 먹기 할 일 추가")).toMatchObject({ title: "영양제 먹기", time: "09:00", date: TODAY });
    // 못 읽는 시작(「다음 달부터」)·시작과 다른 날짜가 함께 → null
    expect(p("다음 달부터 매일 영양제 먹기 할 일 추가")).toBeNull();
    expect(p("내일부터 매일 영양제 먹기 12월 20일까지 할 일 추가")).toBeNull();
  });
  it("둘째 날짜 뒤에 조사가 붙어도 null, 「N일치·N일분」 분량 말은 제목에 남는다(2차 고침 1)", () => {
    expect(p("매달 1일, 15일에 정산 할 일 추가")).toBeNull();
    expect(p("매월 10일, 25일은 급여 확인 할 일 추가")).toBeNull();
    expect(p("매달 1일 및 15일에 정산 할 일 추가")).toBeNull();
    expect(p("매달 1일 15일에 정산 할 일 추가")).toBeNull();
    expect(p("매달 1일과 15일마다 정산 할 일 추가")).toBeNull();
    expect(p("매달 1일이랑 15일날 정산 할 일 추가")).toBeNull();
    expect(p("매달 5일 10일치 식단 짜기 할 일 추가")).toMatchObject({ title: "10일치 식단 짜기", repeat: "FREQ=MONTHLY;BYMONTHDAY=5" });
    expect(p("매달 1일 15일분 정산 할 일 추가")).toMatchObject({ title: "15일분 정산", repeat: "FREQ=MONTHLY;BYMONTHDAY=1" });
  });
  it("반복 + 「<날짜>까지·안에·전에」는 끝 날짜라 null(2차 고침 2)", () => {
    expect(p("12월 20일까지 매일 운동 할 일 추가")).toBeNull();
    expect(p("매일 운동 금요일까지 할 일 추가")).toBeNull();
    expect(p("내일까지 매일 운동 할 일 추가")).toBeNull();
    expect(p("매주 월요일 분리수거 12월 20일 전에 할 일 추가")).toBeNull();
    // 반복 없는 「~까지」는 그대로 마감(H2-1)
    expect(p("금요일까지 보고서 내기 할 일 추가")).toMatchObject({ kind: "todo_add", title: "보고서 내기", date: "2026-12-11" });
    expect(p("금요일까지 보고서 내기 할 일 추가")).not.toHaveProperty("repeat");
    // 반복 + 마감 조사 없는 날짜는 예전대로 그 날짜
    expect(p("12월 20일 매일 운동 할 일 추가")).toMatchObject({ date: "2026-12-20", repeat: "FREQ=DAILY" });
  });
  it("「분기」는 매 분기·분기마다·분기별만 반복(고침 4)", () => {
    expect(p("3분기 실적 정리 할 일 추가")).toEqual({ kind: "todo_add", title: "3분기 실적 정리", date: null, time: null, when: "" });
    expect(p("분기 보고서 작성 할 일 추가")).toEqual({ kind: "todo_add", title: "분기 보고서 작성", date: null, time: null, when: "" });
    expect(p("매 분기 정산 할 일 추가")).toBeNull();
    expect(p("분기별 정산 할 일 추가")).toBeNull();
  });
  it("「매일유업」처럼 낱말 일부이면 반복이 아니다", () => {
    expect(p("매일유업 주문 할 일 추가")).toEqual({ kind: "todo_add", title: "매일유업 주문", date: null, time: null, when: "" });
  });
  it("일정 길·기록 길은 그대로", () => {
    expect(p("매주 월요일 10시 회의 일정 넣어")).toMatchObject({ kind: "calendar_add" });
    expect(p("매일 일기 쓴 거 기록해")).toMatchObject({ kind: "record" });
  });
});

describe("목표 말·날짜 있는 읽기·기간 마감 (H4-1)", () => {
  // 오늘 = 2026-12-08(화). 이번 주 = 12-07(월)~12-13(일)
  it("목표 말 + 층 말 → goal_add(기록·할 일 아님)", () => {
    expect(p("이번 달 목표 러닝 60km 추가해줘")).toEqual({ kind: "goal_add", level: "month", date: TODAY, when: "이번 달", text: "러닝 60km" });
    expect(p("올해 목표로 책 12권 읽기 추가해")).toEqual({ kind: "goal_add", level: "year", date: TODAY, when: "올해", text: "책 12권 읽기" });
    expect(p("이번 주 운동 3번 목표 추가")).toEqual({ kind: "goal_add", level: "week", date: TODAY, when: "이번 주", text: "운동 3번" });
    expect(p("올해 목표는 책 12권 읽기")).toMatchObject({ kind: "goal_add", level: "year", text: "책 12권 읽기" });
    expect(p("다음 달 목표 식비 30만원 이하 추가")).toMatchObject({ kind: "goal_add", level: "month", date: "2027-01-01", when: "다음 달", text: "식비 30만원 이하" });
    expect(p("다음 주 목표로 일기 5번 쓰기 넣어줘")).toMatchObject({ kind: "goal_add", level: "week", date: "2026-12-14" });
    expect(p("내년 목표로 마라톤 완주 정해줘")).toMatchObject({ kind: "goal_add", level: "year", date: "2027-01-01", text: "마라톤 완주" });
  });
  it("층 말이 없거나 끝맺음이 없거나 묻는 말이면 null(에이전트) — 기록·할 일로 새지 않는다", () => {
    for (const t of ["운동 3번 목표 추가", "목표로 책 12권 읽기 추가해", "이번 달 목표 러닝 60km", "올해 목표는 어떻게 돼", "이번 주 목표 달성 기록해", "올해 목표 이번 달 러닝 60km 추가"]) {
      expect(p(t), t).toBeNull();
    }
  });
  it("「할 일」 낱말이 있으면 「목표」가 들어가도 할 일, 날짜·시각이 있으면 예전 길, 기록 앱 넣는 곳이면 기록", () => {
    expect(p("목표 달성 축하 메일 쓰기 할 일 추가")).toEqual({ kind: "todo_add", title: "목표 달성 축하 메일 쓰기", date: null, time: null, when: "" });
    expect(p("내일 3시 목표 점검 회의 넣어")).toMatchObject({ kind: "calendar_add", title: "목표 점검 회의", date: "2026-12-09", time: "15:00" });
    expect(p("일기에 이번 주 목표 이뤘다고 적어줘")).toMatchObject({ kind: "record" });
    expect(p("이번 주 안에 목표 정리 추가")).toMatchObject({ kind: "todo_add", title: "목표 정리", date: "2026-12-13" });
  });
  it("「내일 할 일 뭐야」 → 그 날 할 일 읽기, 「오늘 할 일」은 예전 그대로", () => {
    expect(p("내일 할 일 뭐야")).toEqual({ kind: "todo_read", date: "2026-12-09", when: "내일" });
    expect(p("12월 20일 할 일 알려줘")).toEqual({ kind: "todo_read", date: "2026-12-20", when: "12월 20일" });
    expect(p("금요일 할 일 뭐 있어")).toMatchObject({ kind: "todo_read", date: "2026-12-11" });
    expect(p("오늘 할 일 뭐야")).toEqual({ kind: "todo_read" });
    expect(p("할 일 뭐 있어")).toEqual({ kind: "todo_read" });
  });
  it("기간 말 읽기(이번 주·다음 주·주말·이번 달)는 그 범위 — 오늘로 줄이지 않는다", () => {
    expect(p("이번 주 일정 알려줘")).toEqual({ kind: "calendar_read", date: "2026-12-07", end: "2026-12-13", when: "이번 주" });
    expect(p("다음 주 할 일 뭐 있어")).toEqual({ kind: "todo_read", date: "2026-12-14", end: "2026-12-20", when: "다음 주" });
    expect(p("주말 일정 뭐야")).toEqual({ kind: "calendar_read", date: "2026-12-12", end: "2026-12-13", when: "주말" });
    expect(p("이번 달 일정 보여줘")).toEqual({ kind: "calendar_read", date: "2026-12-01", end: "2026-12-31", when: "이번 달" });
    // 「이번 주 금요일」은 날짜 말
    expect(p("이번 주 금요일 일정 알려줘")).toMatchObject({ kind: "calendar_read", date: "2026-12-11" });
    expect(p("이번 주 금요일 일정 알려줘")).not.toHaveProperty("end");
  });
  it("못 읽는 날짜 말이 있는 읽기는 null", () => {
    for (const t of ["어제 일정 알려줘", "지난주 일정 뭐야", "1월 일정 알려줘", "올해 일정 뭐 있어", "어제 할 일 뭐야"]) expect(p(t), t).toBeNull();
    // 날짜 말 없는 일정 읽기는 예전대로 오늘
    expect(p("일정 알려줘")).toEqual({ kind: "calendar_read", date: TODAY, when: "오늘" });
  });
  it("기간 마감: 이번 주 안에·까지 → 그 주 일요일, 다음 주까지 → 다음 주 일요일, 이번 달 안에·말까지 → 말일(제목에서 뗀다)", () => {
    expect(p("이번 주 안에 보고서 내기 할 일 추가")).toEqual({ kind: "todo_add", title: "보고서 내기", date: "2026-12-13", time: null, when: "이번 주까지" });
    expect(p("이번 주까지 보고서 내기 할 일 추가")).toMatchObject({ title: "보고서 내기", date: "2026-12-13" });
    expect(p("다음 주까지 서류 정리 추가해")).toMatchObject({ kind: "todo_add", title: "서류 정리", date: "2026-12-20" });
    expect(p("이번 달 안에 연말정산 준비 할 일 추가")).toMatchObject({ title: "연말정산 준비", date: "2026-12-31" });
    expect(p("이번 달 말까지 보고서 추가")).toMatchObject({ title: "보고서", date: "2026-12-31", when: "이번 달 말까지" });
    // 반복 말과 함께면 끝 날짜라 null(H3-1 규칙)
    expect(p("이번 달까지 매일 운동 할 일 추가")).toBeNull();
    expect(p("매주 월요일 분리수거 다음 주까지 할 일 추가")).toBeNull();
  });
});

describe("묻는 말은 기록·할 일로 읽지 않는다(J5-1)", () => {
  it("「이번 주 러닝 몇 번 했어?」「오늘 몇 km 뛰었지?」 → null(기록 한 줄 아님 — 대화로)", () => {
    expect(p("이번 주 러닝 몇 번 했어?")).toBeNull();
    expect(p("오늘 몇 km 뛰었지?")).toBeNull();
    // 물음표가 없어도 물음 낱말 + 말끝이면 묻는 말
    expect(p("오늘 몇 km 뛰었지")).toBeNull();
    expect(p("이번 달 식비 얼마야")).toBeNull();
    expect(p("점심 12,000원 맞아?")).toBeNull();
  });
  it("묻는 말은 메일·프로젝트·할 일·일정도 만들지 않는다", () => {
    expect(p("엄마한테 메일 보냈어?")).toBeNull();
    expect(p("이사 준비 프로젝트 만들어야 할까?")).toBeNull();
    expect(p("내일 3시 치과 넣어 줄래?")).toBeNull();
  });
  it("읽기는 물음 꼴이어도 그대로", () => {
    expect(p("내일 일정 뭐야?")).toMatchObject({ kind: "calendar_read", date: "2026-12-09" });
    expect(p("오늘 할 일 뭐 있어?")).toEqual({ kind: "todo_read" });
  });
  it("쓰기·기록은 그대로 — 「점심 김치찌개 12,000원」은 기록, 「내일 3시 치과 넣어 줘」는 일정", () => {
    expect(p("점심 김치찌개 12,000원")).toEqual({ kind: "record", text: "점심 김치찌개 12,000원" });
    expect(p("5km 32분 뛰었어")).toEqual({ kind: "record", text: "5km 32분 뛰었어" });
    expect(p("내일 3시 치과 넣어 줘")).toMatchObject({ kind: "calendar_add", title: "치과", time: "15:00" });
    expect(p("우유 사기 추가해")).toMatchObject({ kind: "todo_add", title: "우유 사기" });
  });
  it("isQuestion: 물음표·물음 말끝·물음 낱말 + 말끝", () => {
    for (const q of ["이번 주 러닝 몇 번 했어?", "오늘 몇 km 뛰었지", "오늘 일정 뭐야", "운동 했나", "어디서 뛰었어"]) expect(isQuestion(q), q).toBe(true);
    for (const s of ["점심 김치찌개 12,000원", "5km 32분 뛰었어", "내일 3시 치과 예약 전화하기", "어머니 선물 50,000원", "점심 김치찌개 12,000원이야", ""]) expect(isQuestion(s), s).toBe(false);
  });
});
