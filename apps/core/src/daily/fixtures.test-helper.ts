// 매일 질문 시험용 가짜 그날 사실(실제 사람·계정 없음)
import type { DayFacts } from "./context.ts";
import { dowOf } from "./context.ts";

export function richFacts(day = "2026-12-17", over: Partial<DayFacts> = {}): DayFacts {
  return {
    day,
    dow: dowOf(day),
    goals: [
      { id: "g1", text: "올해 체중 77kg 되기", short: "체중 77kg 되기", obstacle: { if: "야근하고 늦게 들어온 날이면", then: "씻고 10분 스트레칭만 한다" }, kind: "meal" },
      { id: "g2", text: "올해 월급 밖 수입 12번 만들기", short: "월급 밖 수입 12번 만들기", obstacle: null, kind: "money" },
      { id: "g3", text: "올해 테니스 24번 치기", short: "테니스 24번 치기", obstacle: null, kind: "activity" },
    ],
    calendarToday: [
      { time: "10:00", title: "주간 회의", place: "" },
      { time: "19:00", title: "팀 회식", place: "을지로 고깃집" },
    ],
    calendarTomorrow: [{ time: "18:30", title: "아이 학원 상담", place: "" }],
    workoutsToday: [{ name: "5.2km 러닝", minutes: 31 }],
    workoutsYesterday: [{ name: "테니스", minutes: 60 }],
    weekWorkouts: 3,
    weekWorkoutList: [
      { day: "2026-12-14", name: "테니스" },
      { day: "2026-12-15", name: "5km 러닝" },
      { day: "2026-12-16", name: "테니스" },
    ],
    goalActivity7d: 4,
    lastMonthWorkouts: 8,
    thisMonthWorkouts: 10,
    weightToday: 84.2,
    mealsToday: [
      { slot: "lunch", food: "김치찌개" },
      { slot: "dinner", food: "삼겹살" },
    ],
    spendToday: [{ category: "식비", memo: "회식 2차", amount: 48000 }],
    overUsual: { category: "식비", amount: 48000 },
    incomeToday: [],
    todosDoneToday: ["보고서 초안"],
    oldTodo: { title: "자동차 보험 갱신", days: 5 },
    heard: [],
    ...over,
  };
}
