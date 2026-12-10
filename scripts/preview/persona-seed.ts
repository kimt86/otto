// 계획 인터뷰 페르소나 자료(O-28): 지어낸 30대 후반 직장인(아이 둘, 10kg 빼기·부수입·경제적 자유, 테니스·러닝)의 가짜 기록.
// 평가(scripts/eval-plan-persona.ts)와 미리 보기(scripts/preview/interview-demo.ts)가 같이 쓴다. 실제 사람·계정의 자료가 아니다.
// 날짜는 「오늘」 기준으로 뒤로 센다(언제 돌려도 「지난 4주」가 차 있게).
import type { DatabaseSync } from "node:sqlite";

/** YYYY-MM-DD 에서 n 일 앞(interview-brief.ts 와 같은 셈 — 옛 코드 기준 평가에서도 돌게 따로 둔다) */
function daysBefore(day: string, n: number): string {
  const x = new Date(`${day}T00:00:00Z`);
  x.setUTCDate(x.getUTCDate() - n);
  return x.toISOString().slice(0, 10);
}

export interface PersonaPlan {
  direction: string;
  areas: { name: string; vision: string }[];
}

/** 지난번 계획(지어낸 것) — 「그대로야」를 시험하려고 */
export const PERSONA_PLAN: PersonaPlan = {
  direction: "몸과 가족을 먼저 챙기며 내 시간을 조금씩 늘려 가는 삶",
  areas: [
    { name: "건강", vision: "5년 안에 10kg을 빼고, 주말에 가볍게 10km를 뛰는 몸." },
    { name: "돈", vision: "10년 안에 경제적으로 자유롭고, 회사 말고 다른 수입이 있는 삶." },
    { name: "가족", vision: "아이들과 친구처럼 지내고 집에서 화내지 않는 아빠." },
    { name: "취미·놀이", vision: "" },
  ],
};

export function seedPersonaRecords(db: DatabaseSync, on: string): { workouts: number; ledger: number; calendar: number; todos: number } {
  const at = new Date().toISOString();
  const d = (n: number) => daysBefore(on, n);
  const w = db.prepare("INSERT INTO rec_workout (date, kind, title, distance_m, duration_s, metrics_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)");
  let workouts = 0;
  // 러닝: 지난 석 달 9번(최근 4주 3번), 테니스 6번(최근 4주 2번), 웨이트 1번
  for (const [n, km] of [[3, 5.2], [12, 6.0], [20, 5.0], [33, 8.1], [41, 5.5], [55, 7.0], [62, 5.0], [75, 6.3], [86, 5.1]] as const) {
    w.run(d(n), "run", "", km * 1000, km * 360, "{}", at, at);
    workouts++;
  }
  for (const n of [6, 19, 37, 51, 68, 80]) {
    w.run(d(n), "other", "테니스", null, 5400, "{}", at, at);
    workouts++;
  }
  w.run(d(9), "weight", "헬스장", null, 2700, "{}", at, at);
  workouts++;
  // 몸무게: 석 달 동안 88.4 → 86.9
  for (const [n, kg] of [[85, 88.4], [57, 87.9], [30, 87.6], [5, 86.9]] as const) w.run(d(n), "body", "", null, null, JSON.stringify({ weightKg: kg }), at, at);

  const l = db.prepare("INSERT INTO rec_ledger (date, amount, kind, category, memo, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)");
  const y = Number(on.slice(0, 4));
  const m = Number(on.slice(5, 7));
  const pm = m === 1 ? 12 : m - 1;
  const py = m === 1 ? y - 1 : y;
  const lm = (day: number) => `${py}-${String(pm).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  let ledger = 0;
  const expenses: [number, number, string, string][] = [
    [2, 420000, "식비", "장보기"],
    [5, 186000, "외식", "가족 외식"],
    [9, 1200000, "교육", "아이 학원비"],
    [12, 89000, "외식", "배달"],
    [15, 650000, "주거", "관리비"],
    [18, 239000, "쇼핑", "테니스 라켓"],
    [21, 310000, "식비", "장보기"],
    [24, 72000, "외식", "배달"],
    [27, 55000, "구독", "OTT·음악"],
  ];
  for (const [day, amt, cat, memo] of expenses) {
    l.run(lm(day), amt, "expense", cat, memo, at, at);
    ledger++;
  }
  for (const [n, amt, cat, memo] of [[10, 5200000, "월급", "월급"], [41, 5200000, "월급", "월급"], [25, 120000, "부수입", "블로그 광고"], [58, 85000, "부수입", "중고 판매"]] as const) {
    l.run(d(n), amt, "income", cat, memo, at, at);
    ledger++;
  }

  const c = db.prepare("INSERT INTO rec_calendar (date, start_time, title, created_at, updated_at) VALUES (?, ?, ?, ?, ?)");
  let calendar = 0;
  for (const [n, title] of [[1, "주간 회의"], [2, "고객사 미팅"], [3, "분기 보고 준비"], [6, "팀 회식"], [8, "주간 회의"], [9, "기획 리뷰"], [10, "고객사 미팅"], [13, "주간 회의"]] as const) {
    c.run(d(n), "10:00", title, at, at);
    calendar++;
  }
  for (const [n, title] of [[11, "둘째 생일"], [19, "아이 학예회"], [46, "가족 캠핑"]] as const) {
    c.run(d(n), "14:00", title, at, at);
    calendar++;
  }

  const t = db.prepare("INSERT INTO todos (title, status, done_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?)");
  let todos = 0;
  const iso = (n: number) => `${d(n)}T09:00:00.000Z`;
  for (const [title, n] of [["블로그 글 쓰기", 40], ["보험 정리", 35], ["자동차 검사", 30], ["연말정산 서류", 25], ["창고 정리", 22], ["아이 책 주문", 5], ["회의록 정리", 2]] as const) {
    t.run(title, "open", null, iso(n), iso(n));
    todos++;
  }
  for (const [title, n] of [["분기 보고서", 4], ["치과 예약", 7], ["가족사진 인화", 10]] as const) {
    t.run(title, "done", iso(n - 1), iso(n), iso(n - 1));
    todos++;
  }
  return { workouts, ledger, calendar, todos };
}
