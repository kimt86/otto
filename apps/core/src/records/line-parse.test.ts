// 한 줄 규칙 파서 시험(U28). 모델을 부르지 않는 순수 함수. 시험 자료는 가짜.
import { describe, expect, it } from "vitest";
import { parseLineByRules, shiftDate } from "./line-parse.ts";

const T = "2026-12-08";
const items = (t: string) => parseLineByRules(t, T)?.items ?? null;

describe("parseLineByRules", () => {
  it("'점심 김치찌개 12,000원' → 가계부 지출 12000 식비 + 식사 점심 김치찌개", () => {
    expect(items("점심 김치찌개 12,000원")).toEqual([
      { app: "ledger", fields: { date: T, kind: "expense", amount: 12000, category: "식비", memo: "김치찌개" } },
      { app: "meal", fields: { date: T, slot: "lunch", food: "김치찌개" } },
    ]);
  });

  it("'5km 32분 뛰었어' → 러닝 5000m 1920초 한 줄", () => {
    expect(items("5km 32분 뛰었어")).toEqual([{ app: "workout", fields: { date: T, kind: "run", distanceM: 5000, durationS: 1920 } }]);
  });

  it("'스쿼트 60kg 5회 3세트' → 웨이트 세트 3개", () => {
    const r = items("스쿼트 60kg 5회 3세트")!;
    expect(r).toHaveLength(1);
    expect(r[0]!.fields).toEqual({ date: T, kind: "weight", title: "스쿼트" });
    expect(r[0]!.sets).toEqual([1, 2, 3].map(() => ({ exercise: "스쿼트", weightKg: 60, reps: 5 })));
  });

  it("여러 종목·x 꼴·무게 없는 맨몸", () => {
    const r = items("벤치 프레스 40kg x 8 x 2, 푸시업 20회 2세트")!;
    expect(r[0]!.fields.title).toBe("벤치 프레스·푸시업");
    expect(r[0]!.sets).toEqual([
      { exercise: "벤치 프레스", weightKg: 40, reps: 8 },
      { exercise: "벤치 프레스", weightKg: 40, reps: 8 },
      { exercise: "푸시업", weightKg: null, reps: 20 },
      { exercise: "푸시업", weightKg: null, reps: 20 },
    ]);
  });

  it("'커피 4,500원' → 가계부 한 줄(식사 없음)", () => {
    expect(items("커피 4,500원")).toEqual([{ app: "ledger", fields: { date: T, kind: "expense", amount: 4500, category: "식비", memo: "커피" } }]);
  });

  it("금액 꼴: 만·천·₩, 결제 수단, 수입", () => {
    expect(items("택시 1만2천원 카드로")![0]!.fields).toEqual({ date: T, kind: "expense", amount: 12000, category: "교통", method: "신용카드", memo: "택시" });
    expect(items("영화 8천원")![0]!.fields).toMatchObject({ amount: 8000, category: "문화·여가" });
    expect(items("₩3,000 우산")![0]!.fields).toMatchObject({ amount: 3000, memo: "우산" });
    expect(items("월급 300만원 들어왔어")![0]!.fields).toMatchObject({ kind: "income", amount: 3_000_000, category: "월급" });
    // 범주 낱말이 없으면 범주를 비워 둔다(사용자가 고침)
    expect(items("선물 3만원")![0]!.fields).toEqual({ date: T, kind: "expense", amount: 30000, memo: "선물" });
  });

  it("날짜 말: 어제·그제", () => {
    expect(items("어제 저녁 삼겹살 먹었어")).toEqual([{ app: "meal", fields: { date: "2026-12-07", slot: "dinner", food: "삼겹살" } }]);
    expect(items("그제 5km 뛰었어")![0]!.fields.date).toBe("2026-12-06");
  });

  it("끼니 낱말이 있어도 메뉴·금액이 없으면 식사를 만들지 않는다", () => {
    expect(items("저녁에 3km 20분 달렸어")).toEqual([{ app: "workout", fields: { date: T, kind: "run", distanceM: 3000, durationS: 1200 } }]);
  });

  it("끼니 낱말이 때를 말하면(때 조사·먹기 아닌 동사·시각) 식사가 아니다 → null(모델로)", () => {
    expect(parseLineByRules("아침 7시에 일어났어", T)).toBeNull();
    expect(parseLineByRules("점심에 친구 만났어", T)).toBeNull();
    // 메뉴만 있는 끼니는 그대로 식사
    expect(items("점심 김치찌개")).toEqual([{ app: "meal", fields: { date: T, slot: "lunch", food: "김치찌개" } }]);
    expect(items("저녁 짜장면")).toEqual([{ app: "meal", fields: { date: T, slot: "dinner", food: "짜장면" } }]);
  });

  it("초만 있는 시간", () => {
    expect(items("100m 달리기 15초")).toEqual([{ app: "workout", fields: { date: T, kind: "run", distanceM: 100, durationS: 15 } }]);
  });

  it("그 밖 운동·시간 꼴·몸무게", () => {
    expect(items("요가 1시간")).toEqual([{ app: "workout", fields: { date: T, kind: "other", title: "요가", durationS: 3600 } }]);
    expect(items("10km 55:30 러닝")![0]!.fields).toMatchObject({ distanceM: 10000, durationS: 3330 });
    expect(items("몸무게 72.5kg 체지방률 18%")).toEqual([{ app: "workout", fields: { date: T, kind: "body", weightKg: 72.5, fatPct: 18 } }]);
  });

  it("규칙이 못 읽는 줄은 null(모델로)", () => {
    expect(parseLineByRules("오늘 회의가 길어서 피곤했다", T)).toBeNull();
    expect(parseLineByRules("회의 3번 했어", T)).toBeNull();
  });

  it("넣는 곳 말(H4-2): 일기·메모는 본문 한 줄, 다른 앱 규칙에 넣지 않는다", () => {
    expect(items("일기에 오늘 산책했다고 적어")).toEqual([{ app: "diary", fields: { date: T, bodyMd: "산책했다" } }]);
    expect(items("오늘 일기에 산책했다고 적어줘")).toEqual([{ app: "diary", fields: { date: T, bodyMd: "산책했다" } }]);
    expect(items("일기장에 어제 5km 뛰었다고 기록해 줘")).toEqual([{ app: "diary", fields: { date: "2026-12-07", bodyMd: "5km 뛰었다" } }]);
    expect(items("일기: 비가 와서 집에 있었음")).toEqual([{ app: "diary", fields: { date: T, bodyMd: "비가 와서 집에 있었음" } }]);
    expect(items("메모에 와이파이 비번 바꾸기")).toEqual([{ app: "memo", fields: { bodyMd: "와이파이 비번 바꾸기" } }]);
    expect(items("메모 : 「가짜 회의는 3시」")).toEqual([{ app: "memo", fields: { bodyMd: "가짜 회의는 3시" } }]);
    // 묻는 말·빈 본문은 null
    expect(parseLineByRules("오늘 일기에 뭐 썼어?", T)).toBeNull();
    expect(parseLineByRules("메모에 적어줘", T)).toBeNull();
  });

  it("넣는 곳 말(H4-2): 다른 앱은 규칙 결과 중 그 앱만, 못 읽으면 null", () => {
    expect(items("가계부에 커피 4500원")).toEqual([{ app: "ledger", fields: { date: T, kind: "expense", amount: 4500, category: "식비", memo: "커피" } }]);
    expect(items("가계부에 점심 김치찌개 12,000원")!.map((i) => i.app)).toEqual(["ledger"]);
    expect(items("식사 기록에 점심 김치찌개 12,000원")).toEqual([{ app: "meal", fields: { date: T, slot: "lunch", food: "김치찌개" } }]);
    expect(items("운동 기록에 5km 뛰었어")).toEqual([{ app: "workout", fields: { date: T, kind: "run", distanceM: 5000 } }]);
    expect(parseLineByRules("가계부에 산책했어", T)).toBeNull();
    expect(parseLineByRules("독서 기록에 가짜 책 다 읽었어", T)).toBeNull();
  });

  it("이체(H4-2): 저축 쪽 옮김·카드값은 transfer, 사람에게 보낸 이체는 지출", () => {
    expect(items("적금 50만원 이체")).toEqual([{ app: "ledger", fields: { date: T, kind: "transfer", amount: 500_000, category: "적금", method: "은행 통장" } }]);
    expect(items("카드값 80만원 냈어")).toEqual([{ app: "ledger", fields: { date: T, kind: "transfer", amount: 800_000, category: "신용카드", method: "은행 통장" } }]);
    expect(items("비상금 통장에서 적금으로 20만원 옮김")![0]!.fields).toMatchObject({ kind: "transfer", category: "적금", method: "비상금 통장" });
    expect(items("생활비 통장으로 30만원 옮김")![0]!.fields).toMatchObject({ kind: "transfer", category: "생활비 통장" });
    expect(items("카드 대금 120만원 빠져나감")![0]!.fields).toMatchObject({ kind: "transfer", category: "신용카드" });
    expect(items("엄마한테 10만원 이체")).toEqual([{ app: "ledger", fields: { date: T, kind: "expense", amount: 100_000, memo: "엄마한테 이체" } }]);
    expect(items("엄마 통장으로 10만원 이체")![0]!.fields).toMatchObject({ kind: "expense" });
    expect(items("적금 이자 2만원 들어왔어")![0]!.fields).toMatchObject({ kind: "income", category: "기타 수입" });
  });

  it("「목표」 문장은 규칙이 읽지 않는다(H4-2)", () => {
    expect(parseLineByRules("이번 달 목표 러닝 60km", T)).toBeNull();
    expect(parseLineByRules("이번 주 목표 지출 20만원", T)).toBeNull();
  });

  it("shiftDate", () => {
    expect(shiftDate("2026-01-01", -1)).toBe("2025-12-31");
  });
});
