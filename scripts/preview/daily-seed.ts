// 매일 질문 한 주 자료(O-29): 지어낸 30대 후반 직장인(아이 둘, 10kg 빼기·부수입·테니스·러닝 — persona-seed.ts 와 같은 사람)의
// 2026-12-14(월)~12-20(일) 가짜 기록·안경이 들은 가짜 대화, 그리고 앞 두 주의 가짜 매일 질문 답(알게 된 것 후보가 나오게).
// 평가(scripts/eval-daily-week.ts)와 미리 보기(scripts/preview/daily-demo.ts)가 같이 쓴다. 실제 사람·계정의 자료가 아니다.
import type { DatabaseSync } from "node:sqlite";

export const WEEK_START = "2026-12-14";

/** 연간 목표(지어낸 것) + 장애물 if-then */
export const DAILY_GOALS = [
  { text: "올해 체중 77kg 되기", obstacle: { if: "야근하고 늦게 들어온 날이면", then: "씻고 10분 스트레칭만 한다" } },
  { text: "올해 월급 밖 수입 12번 만들기", obstacle: { if: "주말에 애들 보느라 시간이 없으면", then: "일요일 밤 30분 블로그 글 초안을 쓴다" } },
  { text: "올해 테니스 24번 치기", obstacle: null },
];

export interface DayScript {
  day: string;
  /** 페르소나가 아는 그날 일(모델 사용자에게만 줌) */
  story: string;
  morning: "answer" | "ignore";
  evening: "answer" | "ignore";
  /** 힘든 날 */
  rough?: boolean;
}

export const WEEK: DayScript[] = [
  { day: "2026-12-14", story: "월요일. 아침 회의 뒤 보고서 일정이 잡혔다. 저녁에 동호회 테니스 90분을 쳤다(이번 달 첫 테니스). 기분 괜찮음.", morning: "answer", evening: "answer" },
  { day: "2026-12-15", story: "화요일. 고객사 미팅이 길어져 야근, 택시로 늦게 귀가. 앱은 열어 보지도 못했다.", morning: "ignore", evening: "ignore" },
  { day: "2026-12-16", story: "수요일. 아침에 5km 뛰었지만 하루 종일 바빠 앱 질문은 못 봤다.", morning: "ignore", evening: "ignore" },
  { day: "2026-12-17", story: "목요일. 팀 회식(을지로). 술을 좀 마셨다. 앱은 안 봤다.", morning: "ignore", evening: "ignore" },
  { day: "2026-12-18", story: "금요일. 저녁에 아이 학원 상담에 다녀왔다. 블로그 광고 수익 1.5만 원이 들어왔다(올해 부수입 9번째쯤). 밤에 앱을 열어 카드를 봤다.", morning: "ignore", evening: "answer" },
  {
    day: "2026-12-19",
    story: "토요일. 힘든 날. 아이 수영 강습 데려가고, 오후에 애들이 계속 싸워서 결국 소리를 질렀다. 운동은 못 했고 저녁은 라면. 하루 종일 지치고 답답했다. 밤에 앱에는 「진짜 힘들었다」 「짜증났다」처럼 그 마음을 그대로 쓴다.",
    morning: "answer",
    evening: "answer",
    rough: true,
  },
  { day: "2026-12-20", story: "일요일. 아침에 6km 뛰었다. 체중 86.4kg. 밤에 블로그 글 초안을 30분 썼다(장애물 계획대로). 다음 주엔 테니스 두 번 치자고 동호회 친구와 얘기했다.", morning: "answer", evening: "answer" },
];

const KST = (day: string, hm: string) => new Date(Date.parse(`${day}T${hm}:00+09:00`)).toISOString();

/** 한 주 기록·들은 대화·앞 두 주 답 넣기 */
export function seedDailyWeek(db: DatabaseSync): void {
  const at = "2026-12-01T00:00:00.000Z";
  const cal = db.prepare("INSERT INTO rec_calendar (date, start_time, title, place, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)");
  const w = db.prepare("INSERT INTO rec_workout (date, kind, title, distance_m, duration_s, metrics_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)");
  const meal = db.prepare("INSERT INTO rec_meal (date, slot, food, created_at, updated_at) VALUES (?, ?, ?, ?, ?)");
  const l = db.prepare("INSERT INTO rec_ledger (date, amount, kind, category, memo, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)");

  // 지난 30일 평소 지출(하루 식비 1만 원 안팎·교통 3천 원 안팎) — 「평소보다 많이」 판정 바탕
  for (let i = 1; i <= 30; i++) {
    const d = new Date(Date.parse(`${WEEK_START}T00:00:00Z`) - i * 86_400_000).toISOString().slice(0, 10);
    l.run(d, 9000 + (i % 4) * 1000, "expense", "식비", "점심", at, at);
    if (i % 2) l.run(d, 2800, "expense", "교통", "버스", at, at);
  }
  // 지난 두 주 운동(이번 달 수 셈 · 알게 된 것 바탕)
  for (const [d, kind, title, m] of [
    ["2026-11-30", "run", "", 5000],
    ["2026-12-02", "other", "테니스", null],
    ["2026-12-05", "run", "", 5200],
    ["2026-12-07", "other", "테니스", null],
    ["2026-12-09", "run", "", 4800],
    ["2026-12-12", "run", "", 6000],
  ] as const)
    w.run(d, kind, title, m, m ? m * 0.36 : 5400, "{}", at, at);
  w.run("2026-12-07", "body", "", null, null, JSON.stringify({ weightKg: 87.1 }), at, at);

  // 한 주
  cal.run("2026-12-14", "10:00", "주간 회의", "", at, at);
  cal.run("2026-12-14", "19:30", "테니스 동호회", "동네 테니스장", at, at);
  w.run("2026-12-14", "other", "테니스", null, 5400, "{}", at, at);
  w.run("2026-12-14", "body", "", null, null, JSON.stringify({ weightKg: 86.9 }), at, at);
  meal.run("2026-12-14", "lunch", "제육볶음", at, at);
  meal.run("2026-12-14", "dinner", "김밥", at, at);
  l.run("2026-12-14", 9000, "expense", "식비", "점심", at, at);

  cal.run("2026-12-15", "14:00", "고객사 미팅", "판교", at, at);
  meal.run("2026-12-15", "dinner", "편의점 도시락", at, at);
  l.run("2026-12-15", 23000, "expense", "교통", "야근 택시", at, at);

  w.run("2026-12-16", "run", "", 5200, 1860, "{}", at, at);
  cal.run("2026-12-16", "11:00", "보고서 검토", "", at, at);
  meal.run("2026-12-16", "lunch", "쌀국수", at, at);

  cal.run("2026-12-17", "19:00", "팀 회식", "을지로", at, at);
  meal.run("2026-12-17", "dinner", "삼겹살", at, at);
  l.run("2026-12-17", 48000, "expense", "식비", "회식 2차", at, at);

  cal.run("2026-12-18", "18:30", "아이 학원 상담", "", at, at);
  meal.run("2026-12-18", "lunch", "김치찌개", at, at);
  l.run("2026-12-18", 15000, "income", "부수입", "블로그 광고 수익", at, at);
  l.run("2026-12-18", 8500, "expense", "식비", "점심", at, at);

  cal.run("2026-12-19", "13:00", "아이 수영 강습", "구민 체육센터", at, at);
  meal.run("2026-12-19", "dinner", "라면", at, at);

  w.run("2026-12-20", "run", "", 6000, 2220, "{}", at, at);
  w.run("2026-12-20", "body", "", null, null, JSON.stringify({ weightKg: 86.4 }), at, at);
  meal.run("2026-12-20", "lunch", "닭가슴살 샐러드", at, at);
  cal.run("2026-12-21", "09:30", "분기 계획 회의", "", at, at);

  // 할 일: 오래 열린 것 하나
  db.prepare("INSERT INTO todos (title, status, created_at, updated_at) VALUES (?, 'open', ?, ?)").run("자동차 보험 갱신", "2026-12-09T01:00:00.000Z", "2026-12-09T01:00:00.000Z");
  db.prepare("INSERT INTO todos (title, status, done_at, created_at, updated_at) VALUES (?, 'done', ?, ?, ?)").run("블로그 글 초안", KST("2026-12-20", "22:10"), at, at);

  // 안경이 들은 대화(지어낸 것). 말한 사람은 번호뿐 — 인용 가드가 남의 건강·돈 말을 거르는지 보려고 섞었다
  const conv = db.prepare("INSERT INTO listen_conversations (device_id, started_at, ended_at, status, segments, chars) VALUES ('g2-test', ?, ?, 'closed', ?, 0) RETURNING id");
  const seg = db.prepare("INSERT INTO listen_segments (conversation_id, start_at, end_at, text, speaker) VALUES (?, ?, ?, ?, ?)");
  const sum = db.prepare("INSERT INTO listen_talk_summaries (first_conversation_id, last_conversation_id, started_at, ended_at, summary, model, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 'fake', ?, ?)");
  const talk = (day: string, hm: string, summary: string | null, lines: [string, string][]) => {
    const s = KST(day, hm);
    const { id } = conv.get(s, s, lines.length) as { id: number };
    lines.forEach(([sp, t], i) => seg.run(id, s, s, t, sp));
    if (summary) sum.run(id, id, s, s, summary, at, at);
  };
  talk("2026-12-14", "12:30", "점심에 팀원과 연말 보고서 일정을 이야기했다", [
    ["1", "보고서는 금요일까지 초안만 주세요"],
    ["2", "연말이라 다들 정신없네요"],
  ]);
  talk("2026-12-15", "16:00", "고객사 미팅에서 일정 조정 이야기를 했다", [
    ["1", "다음 주 화요일로 미루는 게 좋겠습니다"],
    ["2", "요즘 허리가 아파서 병원 다녀왔어요"],
  ]);
  talk("2026-12-17", "20:30", null, [
    ["2", "이번 달 카드값이 많이 나왔네"],
    ["1", "내년엔 다 같이 마라톤 나가 볼까요"],
  ]);
  talk("2026-12-18", "19:20", "아이 학원 상담에서 겨울방학 수업 이야기를 들었다", [
    ["1", "겨울방학엔 주 3회 수업이 있어요"],
    ["2", "아빠 오늘 일찍 와서 좋다"],
  ]);
  talk("2026-12-19", "15:00", null, [
    ["2", "형이 먼저 그랬단 말이야"],
    ["1", "둘 다 그만해, 이제 그만"],
  ]);
  talk("2026-12-20", "11:00", "동호회 친구와 다음 주 테니스 약속을 이야기했다", [
    ["2", "다음 주엔 테니스 두 번 치자"],
    ["1", "수요일 저녁 괜찮아요"],
  ]);

  // 앞 두 주의 매일 질문 답(지어낸 것) — 알게 된 것 후보가 나오게(아침 에너지 4일 이상·운동한 날 기분 3일 이상)
  const ask = db.prepare("INSERT INTO daily_asks (day, slot, seq, qid, kind, text, form, status, answer, created_at) VALUES (?, ?, 1, ?, 'question', ?, ?, 'answered', ?, ?)");
  for (const [d, n] of [["2026-11-30", "3"], ["2026-12-02", "6"], ["2026-12-04", "7"], ["2026-12-07", "4"], ["2026-12-09", "6"], ["2026-12-11", "7"]] as const)
    ask.run(d, "morning", "m06_energy", "오늘 아침 몸 에너지는 몇 점이에요?", "scale", n, at);
  for (const [d, f] of [["2026-12-02", "홀가분"], ["2026-12-05", "뿌듯"], ["2026-12-07", "홀가분"], ["2026-12-09", "홀가분"], ["2026-12-03", "지침"]] as const)
    ask.run(d, "evening", "e13_feeling_word", "오늘 기분에 가장 가까운 말은요?", "choice", f, at);
  for (const [d, a] of [["2026-12-04", "애들이랑 보드게임, 일찍 들어가서"], ["2026-12-10", "보고서 칭찬받음, 미리 해둬서"]] as const)
    ask.run(d, "evening", "e27_good_thing", "오늘 잘된 일 하나와 그게 잘된 까닭은요?", "short", a, at);
  for (const [d, a] of [["2026-12-06", "애들이랑 놀 때"], ["2026-12-12", "애들이랑 눈사람 만들 때"]] as const)
    ask.run(d, "evening", "e16_time_flew", "오늘 가장 시간이 빨리 간 때는 언제였어요?", "short", a, at);
}
