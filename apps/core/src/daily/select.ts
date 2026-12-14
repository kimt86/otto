// i18n-ignore-file — 매일 질문·일기 초안은 한국어 말 처리(은행 문장·조사·감정 낱말·모델 지시문)다. 영어 질문 은행은 따로 — open-items O-51 ②-2b.
// 매일 질문 고르기(O-29, docs/ref/daily-questions-research.md §3.3 「고르는 법」). 모델 없이 도는 순수 함수.
//  1) trigger 로 거르고, avoid_if·쉬는 기간(cooldown — 같은 꼴 7일 안 되풀이 없음)·「두 번 건너뛴 질문은 30일 쉼」을 뺀다.
//  2) 빈칸을 그날 기록·답으로 채운다(못 채우면 그 질문은 오늘 못 씀). 채운 문장이 답하기 쉬움 검사(rules.checkQuestion)를 못 넘으면 뺀다.
//  3) 자리마다 후보: 아침 = 목표와 잇는 질문 먼저(오늘 걸릴 일 + if-then, 아주 작은 걸음 — P6, Gollwitzer·Parke·Tiny Habits),
//     저녁 첫째 = notice 단계 + 고르기/척도(답하기 쉬움), 둘째 = 최근 3일 덜 쓴 motivate/plan(사흘에 한 번은 목표 연결), 셋째 = 데이터 질문만.
//     하루 같은 범주는 두 번까지.
//  4) 모델은 자리마다 후보 몇 개 가운데 하나를 고르기만 한다(model.ts pick). 모델이 없거나 틀린 id 면 규칙 점수 1등.
import { BANK, EVENING_BASE, EVENING_MAX, MORNING_COUNT, SKIP_REST_DAYS, type BankItem, type Slot, type Trigger } from "./bank.ts";
import { addDays, goalRecordsFor, goalRecordsOf, PEOPLE_RE, won, type DayFacts, type GoalLine } from "./context.ts";
import { checkQuestion, fillTemplate } from "./rules.ts";

/** 지난 질문 한 줄(쉬는 기간·건너뛰기·범주 셈) */
export interface PastAsk {
  day: string;
  slot: Slot;
  qid: string;
  status: "open" | "answered" | "skipped" | "expired";
  kind: "question" | "followup" | "system";
}

/** 오늘 이미 받은 답(아침 → 저녁 잇기 P7) */
export interface TodayAnswers {
  /** M-6 아침 에너지 점수 */
  energy?: number | null;
  /** M-7 「이건 했다」 한 가지 */
  doneOne?: string | null;
  /** 아침에 목표 쪽 작은 걸음을 말했나(M-1·M-4) */
  step?: string | null;
  /** 아침 질문이 기댄 목표 id(저녁이 같은 목표를 잇게) */
  goalId?: string | null;
}

export interface Filled {
  item: BankItem;
  text: string;
  choices: string[];
  source: string | null;
  /** 채운 빈칸(일기 문장 틀·반영 if-then 이 다시 씀) */
  vals: Record<string, string>;
  goalId: string | null;
  /** 규칙 점수(높을수록 먼저) */
  score: number;
  /** 이 질문이 짚는 그날 기록·일정(하루 한 기록·일정에 질문 하나 — Fable 판정 O-29) */
  topics: string[];
}

export interface SelectInput {
  day: string;
  slot: Slot;
  facts: DayFacts;
  history: PastAsk[];
  answers: TodayAnswers;
  /** 오늘 낮은 기분(E-13 지침·답답 등) — avoid_if */
  lowMood?: boolean;
  /** 저녁 질문 수(back-off 가 줄임). 아침은 늘 1 */
  count?: number;
  /** 오늘 이미 고른 질문(아침 것 — 범주 셈) */
  todayQids?: string[];
  /** 「맞아요」 한 알게 된 것의 key(research §6 — 아는 것은 다시 묻지 않고, 아는 것에 맞춰 고른다) */
  known?: string[];
}

const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);

function isFirstWeekdayOfMonth(day: string): boolean {
  const d = Number(day.slice(8, 10));
  const dow = new Date(`${day}T00:00:00Z`).getUTCDay();
  if (dow === 0 || dow === 6) return false;
  for (let i = 1; i < d; i++) {
    const w = new Date(`${day.slice(0, 8)}${String(i).padStart(2, "0")}T00:00:00Z`).getUTCDay();
    if (w !== 0 && w !== 6) return false;
  }
  return true;
}

const isLastDays = (day: string, n: number) => {
  const next = addDays(day, n);
  return next.slice(0, 7) !== day.slice(0, 7);
};

/**
 * 장애물 글이 요일을 말하면 그 요일에만 묻는다(Fable 재판정 — 「주말에 애들 보느라…」를 평일에 묻지 않는다).
 * 주말·토요일·일요일 → 주말만, 평일·출근·퇴근·야근·회사·회의 → 평일만, 「월요일」 같은 요일 이름 → 그 요일만. 말이 없으면 늘.
 */
export function obstacleFits(text: string, dow: number): boolean {
  const days = [...text.matchAll(/([월화수목금토일])요일/g)].map((m) => "일월화수목금토".indexOf(m[1]!));
  if (days.length) return days.includes(dow);
  const weekend = dow === 0 || dow === 6;
  if (/(주말|휴일)/.test(text)) return weekend;
  if (/(평일|출근|퇴근|야근|회사|회의|업무)/.test(text)) return !weekend;
  return true;
}

/** 목표 하나 고르기: 아침이 기댄 목표 → 장애물 있는 목표(장애물 질문) → 날마다 돌림 */
function pickGoal(goals: GoalLine[], day: string, o: { want?: "obstacle" | "activity"; prefer?: string | null | undefined } = {}): GoalLine | null {
  let pool = goals;
  if (o.want === "obstacle") pool = goals.filter((g) => g.obstacle && obstacleFits(g.obstacle.if, new Date(`${day}T00:00:00Z`).getUTCDay()));
  if (o.want === "activity") pool = goals.filter((g) => g.kind === "activity" || g.kind === "meal");
  if (!pool.length) return null;
  const pref = o.prefer ? pool.find((g) => g.id === o.prefer) : undefined;
  if (pref) return pref;
  const n = Math.floor(Date.parse(`${day}T00:00:00Z`) / 86_400_000);
  return pool[n % pool.length]!;
}

/** trigger 판정 */
export function triggerHolds(t: Trigger, f: DayFacts, a: TodayAnswers): boolean {
  const kinds = new Set(f.goals.map((g) => g.kind));
  switch (t) {
    case "always":
      return true;
    case "goal":
      return f.goals.length > 0;
    case "activity_goal":
      return kinds.has("activity") || kinds.has("meal");
    case "meal_goal":
      return kinds.has("meal");
    case "goal_obstacle":
      return f.goals.some((g) => g.obstacle);
    case "has_calendar_today":
      return f.calendarToday.some((e) => e.time);
    case "has_people_today":
      return f.calendarToday.some((e) => PEOPLE_RE.test(e.title));
    case "yesterday_goal_record":
      return goalRecordsOf({ goals: f.goals, incomeToday: [], todosDoneToday: [] }, f.workoutsYesterday).length > 0;
    case "no_goal_activity_7d":
      return f.goals.length > 0 && f.goalActivity7d === 0;
    case "goal_activity_7d":
      return f.goalActivity7d > 0;
    case "mon_tue":
      return f.dow === 1 || f.dow === 2;
    case "first_weekday_of_month":
      return isFirstWeekdayOfMonth(f.day);
    case "morning_energy_answered":
      return a.energy != null && Number.isFinite(a.energy);
    case "morning_done_answered":
      return !!a.doneOne;
    case "has_workout_today":
      return f.workoutsToday.length > 0;
    case "spent_over_usual":
      return !!f.overUsual;
    case "has_calendar_tomorrow":
      return f.calendarTomorrow.some((e) => e.time);
    case "goal_planned_no_record":
      return !!a.step && goalRecordsOf(f, f.workoutsToday).length === 0;
    case "todo_open_3d":
      return !!f.oldTodo;
    case "goal_record_this_week":
      return (kinds.has("activity") || kinds.has("meal")) && f.weekWorkouts > 0;
    case "thu_to_sun":
      return f.dow === 0 || f.dow >= 4;
    case "month_end_change":
      return isLastDays(f.day, 3) && f.lastMonthWorkouts !== f.thisMonthWorkouts;
    case "few_records_today":
      return f.workoutsToday.length + f.mealsToday.length + f.spendToday.length + f.todosDoneToday.length <= 1;
    case "has_meal_today":
      return f.mealsToday.length >= 2;
    case "has_place_today":
      return f.calendarToday.some((e) => e.place);
    case "sunday":
      return f.dow === 0;
    case "no_goal_record_today":
      return goalRecordsOf(f, f.workoutsToday).length === 0;
    case "evening_event":
      return f.calendarToday.some((e) => (e.time ?? "") >= EVENING_EVENT_FROM && !WORKOUT_EVENT_RE.test(e.title));
    case "after_crisis":
      return false; // service 가 위기 다음 날 아침에만 따로 고른다(GENTLE_MORNING)
  }
}

const EVENING_EVENT_FROM = "17:00";
const WORKOUT_EVENT_RE = /(테니스|운동|러닝|달리기|헬스|요가|수영|필라테스|동호회|PT|클라이밍|축구|농구|배드민턴|골프)/;
const SLOT_KO: Record<string, string> = { breakfast: "아침", lunch: "점심", dinner: "저녁", snack: "간식" };
const timeKo = (t: string | null) => {
  if (!t) return "";
  const h = Number(t.slice(0, 2));
  const m = t.slice(3, 5);
  return `${h < 12 ? "오전" : h === 12 ? "낮" : "오후"} ${h % 12 === 0 ? 12 : h % 12}시${m !== "00" ? ` ${Number(m)}분` : ""}`;
};

/** 빈칸 값 — 그날 기록·답에서만. 못 채우는 빈칸은 비워 둔다(그러면 질문이 「빈칸이 남음」으로 빠진다) */
export function fillValues(item: BankItem, f: DayFacts, a: TodayAnswers): { vals: Record<string, string>; goalId: string | null } {
  const vals: Record<string, string> = {};
  const needs = new Set([...`${item.text} ${item.diary ?? ""} ${item.source ?? ""}`.matchAll(/\{([a-zA-Z0-9]+)\}/g)].map((m) => m[1]!));
  let goal: GoalLine | null = null;
  if (needs.has("obstacleIf") || needs.has("obstacleThen")) goal = pickGoal(f.goals, f.day, { want: "obstacle", prefer: a.goalId });
  else if (needs.has("activity") && !needs.has("goal")) goal = pickGoal(f.goals, f.day, { want: "activity", prefer: a.goalId });
  else if (needs.has("goal")) goal = pickGoal(f.goals, f.day, { prefer: a.goalId });
  if (goal) {
    vals.goal = goal.short;
    if (goal.obstacle) {
      vals.obstacleIf = goal.obstacle.if.replace(/[.\s]+$/, "");
      vals.obstacleThen = goal.obstacle.then.replace(/[.\s]+$/, "");
    }
  }
  if (f.goals.some((g) => g.kind === "activity" || g.kind === "meal")) vals.activity = "운동";
  // M-1 은 저녁 일정(17시 뒤)만 — 운동을 하는 때와 겹치는 일정. 운동 일정 자체(「테니스 동호회」)는 뺀다(평가·Fable 판정)
  const timed = f.calendarToday.filter((e) => e.time && !WORKOUT_EVENT_RE.test(e.title));
  const ev = timed.find((e) => (e.time ?? "") >= EVENING_EVENT_FROM) ?? timed[0];
  if (ev) {
    vals.event = ev.title.slice(0, 18);
    vals.eventTime = timeKo(ev.time);
  }
  const ppl = f.calendarToday.find((e) => PEOPLE_RE.test(e.title));
  if (ppl) vals.people = ppl.title.slice(0, 18);
  const place = f.calendarToday.find((e) => e.place);
  if (place) vals.place = place.place.slice(0, 18);
  const tev = f.calendarTomorrow.find((e) => e.time);
  if (tev) {
    vals.tEvent = tev.title.slice(0, 18);
    vals.tEventTime = timeKo(tev.time);
  }
  const yrec = goalRecordsOf({ goals: f.goals, incomeToday: [], todosDoneToday: [] }, f.workoutsYesterday);
  if (yrec.length) vals.yesterdayRecord = yrec.slice(0, 2).join("·");
  if (a.energy != null) vals.m6 = String(a.energy);
  if (a.doneOne) vals.m7 = a.doneOne.length > 20 ? `${a.doneOne.slice(0, 19)}…` : a.doneOne;
  if (f.workoutsToday.length) vals.workout = f.workoutsToday[0]!.name;
  if (f.overUsual) {
    vals.spendCat = f.overUsual.category;
    vals.spendAmount = won(f.overUsual.amount);
  }
  if (f.oldTodo) {
    vals.todo = f.oldTodo.title;
    vals.todoDays = String(f.oldTodo.days);
  }
  if (f.weekWorkouts > 0) {
    vals.weekRecord = "운동";
    vals.weekCount = String(f.weekWorkouts);
  }
  vals.lastMonthCount = String(f.lastMonthWorkouts);
  vals.thisMonthCount = String(f.thisMonthWorkouts);
  if (f.mealsToday.length) vals.meals = f.mealsToday.slice(0, 3).map((m) => `${SLOT_KO[m.slot] ?? ""} ${m.food}`.trim().slice(0, 14)).join("·");
  return { vals, goalId: goal?.id ?? null };
}

const short = (t: string, n = 14) => (t.length > n ? t.slice(0, n).trim() : t);
const uniq = (l: string[]) => [...new Set(l.map((x) => x.trim()).filter(Boolean))];
const DOW_KO = ["일", "월", "화", "수", "목", "금", "토"];

/** 오늘 장면 이름(달력 일정·운동·끝낸 할 일) — 글 질문 보기의 앞쪽 */
export function dayScenes(f: DayFacts, n = 3): string[] {
  return uniq([...f.workoutsToday.map((w) => w.name), ...f.calendarToday.map((e) => e.title), ...f.todosDoneToday]).map((x) => short(x)).slice(0, n);
}

/** 목표 종류별 아주 작은 걸음 예(Tiny Habits — 2분 안에 끝나는 크기) */
const TINY: Record<GoalLine["kind"], string[]> = {
  activity: ["10분 걷기", "스쿼트 20개", "운동복 챙겨 두기"],
  meal: ["저녁 밥 반 공기", "야식 안 먹기", "물 한 병 더"],
  money: ["팔 물건 사진 찍기", "블로그 글감 한 줄", "가계부 한 번 보기"],
  other: ["10분만 해 보기", "필요한 것 하나 찾아보기", "일정 하나 잡기"],
};

/**
 * 글 질문의 보기를 그날 기록·답에 맞춘다(조사 2 §4 — 보기 둘 이상이면 답하기 쉽다; 플레이북 C17 — 일반 예시보다 그 사람 것).
 * 보기는 고르기 쉬우라고 둘 뿐, 화면은 늘 직접 쓰기를 같이 둔다(「다른 것 — 직접 쓰기」). 맞출 것이 없으면 은행의 기본 보기.
 */
export function dayChoices(item: BankItem, f: DayFacts, vals: Record<string, string>, goal: GoalLine | null): string[] {
  const base = item.choices ?? [];
  const weekend = f.dow === 0 || f.dow === 6;
  // 그날 운동 장면이 보기 앞에 있으면 기본 보기의 「운동·운동했다」는 뺀다(「5.2km 러닝」과 「운동」이 겹친다 — Fable 재판정)
  const lead = (l: string[], max = 4) => uniq([...l, ...base.filter((b) => !(f.workoutsToday.length && l.length && /^운동/.test(b)))]).slice(0, max);
  switch (item.id) {
    case "m01_cal_shift":
      // 저녁 일정이라 그 뒤는 없다 — 그 앞이나 다른 날
      return weekend ? ["오전", "오후", "내일 아침", "오늘은 쉰다"] : ["출근 전", "점심때", "내일 아침", "오늘은 쉰다"];
    case "m09_yesterday_progress":
      return weekend ? ["오전", "오후", "저녁", "오늘은 쉰다"] : base;
    case "e36_meal":
      // 식사 질문 보기는 그날 먹은 것에서(일반 예시 금지)
      return f.mealsToday.slice(0, 4).map((m) => short(m.food));
    case "m03_hard_moment": {
      const cal = f.calendarToday.filter((e) => e.time).slice(0, 2).map((e) => short(`${timeKo(e.time)} ${e.title}`, 16));
      return uniq([...cal, ...(weekend ? ["오전", "오후", "저녁"] : base)]).slice(0, 4);
    }
    case "m04_tiny_step":
    case "e25_tomorrow_step":
      return goal ? TINY[goal.kind] : base;
    case "m07_done_one":
      return lead([...f.calendarToday.map((e) => e.title), ...(f.oldTodo ? [f.oldTodo.title] : [])].map((x) => short(x)).slice(0, 2));
    case "m11_looking_forward": {
      const out: string[] = [];
      for (let d = f.dow + 1; d <= 7 && out.length < 4; d++) out.push(d === 5 ? "금요일 저녁" : `${DOW_KO[d % 7]}요일`);
      return out;
    }
    case "e17_drained":
      return uniq([...dayScenes(f, 2), ...(weekend ? ["집안일", "장보기", "이동", "아이 돌보기"] : base)]).slice(0, 4);
    case "e16_time_flew":
    case "e41_energy_up":
    case "e43_more_time":
    case "e19_like_me":
    case "e27_good_thing":
    case "e33_well_done":
      return lead(dayScenes(f, 2));
    case "e29_best_one_week":
      return f.weekWorkoutList.slice(-4).map((w) => short(`${DOW_KO[dowOfDay(w.day)]} ${w.name}`));
    case "e30_closer": {
      const rec = (goal ? goalRecordsFor(goal, f, f.workoutsToday) : []).slice(0, 3).map((x) => short(x));
      return rec.length ? [...rec, "없음"] : base;
    }
    case "e38_note_tomorrow": {
      const t = f.calendarTomorrow.find((e) => e.title);
      return lead(t ? [`「${short(t.title, 10)}」 챙기기`] : []);
    }
    default:
      return base;
  }
}
const dowOfDay = (day: string) => new Date(`${day}T00:00:00Z`).getUTCDay();

/** 질문이 짚는 그날 기록·일정: 운동(운동 기록·운동 일정·이번 주 운동), 일정 이름, 지출, 식사, 할 일 */
export function topicsOf(item: BankItem, f: DayFacts, vals: Record<string, string>, choices: string[] = []): string[] {
  const uses = new Set([...`${item.text}`.matchAll(/\{([a-zA-Z0-9]+)\}/g)].map((m) => m[1]!));
  const out = new Set<string>();
  const cal = (title: string) => out.add(WORKOUT_EVENT_RE.test(title) ? "workout" : `cal:${title}`);
  if (uses.has("workout") || uses.has("weekRecord") || uses.has("yesterdayRecord") || uses.has("lastMonthCount")) out.add("workout");
  if (uses.has("event") && vals.event) cal(vals.event);
  if (uses.has("people") && vals.people) cal(vals.people);
  if (uses.has("place") && vals.place) {
    const e = f.calendarToday.find((x) => x.place.startsWith(vals.place!));
    out.add(`place:${vals.place}`);
    if (e) cal(e.title);
  }
  if (uses.has("tEvent") && vals.tEvent) out.add(`tomorrow:${vals.tEvent}`);
  if (uses.has("spendCat")) out.add("spend");
  if (uses.has("meals")) out.add("meal");
  if (uses.has("todo")) out.add("todo");
  // 보기로 그날 장면(운동·일정·끝낸 할 일)을 내미는 질문도 그 장면을 짚는다 — 아침 「이건 했다」 보기와 저녁 「잘된 일」 보기가
  // 같은 「아이 수영 강습」을 내밀면 고른 답 하나에 이어 물음이 겹친다(평가 7회째 하루 판정)
  const same = (c: string, name: string) => c === name || (c.endsWith("…") && name.startsWith(c.slice(0, -1)));
  for (const c of choices) {
    if (f.workoutsToday.some((w) => same(c, short(w.name)))) out.add("workout");
    // 「오후 6시 30분 아이 학원」처럼 시각을 붙여 줄인 보기도 그 일정이다
    const ev = f.calendarToday.find((e) => same(c, short(e.title)) || (e.title.length >= 4 && c.includes(e.title.slice(0, 4))));
    if (ev) cal(ev.title);
    if (f.todosDoneToday.some((t) => same(c, short(t)))) out.add(`done:${c}`);
    if (f.oldTodo && same(c, short(f.oldTodo.title))) out.add("todo");
  }
  return [...out];
}

/** 질문 하나 채우기(못 채우거나 검사를 못 넘으면 null) */
export function fillItem(item: BankItem, f: DayFacts, a: TodayAnswers): Omit<Filled, "score"> | null {
  const { vals, goalId } = fillValues(item, f, a);
  const text = fillTemplate(item.text, vals);
  if (/\{[a-zA-Z0-9]+\}/.test(text)) return null; // 못 채운 빈칸(요일에 안 맞는 장애물 등)
  const choices = dayChoices(item, f, vals, f.goals.find((g) => g.id === goalId) ?? null);
  if (checkQuestion(text, choices)) return null;
  return { item, text, choices, source: item.source ? fillTemplate(item.source, vals) : null, vals, goalId, topics: topicsOf(item, f, vals, choices) };
}

/** 쉬는 중인가: 같은 꼴(qid)을 cooldown 안에 물었거나, 두 번 건너뛰어 30일 쉬는 중 */
export function resting(item: BankItem, day: string, history: PastAsk[]): boolean {
  // 같은 결 묶음(family): 묶음 안 다른 질문을 7일 안(오늘 포함)에 썼으면 쉰다
  if (item.family) {
    const kin = new Set(BANK.filter((b) => b.family === item.family && b.id !== item.id).map((b) => b.id));
    if (history.some((h) => kin.has(h.qid) && h.kind === "question" && h.day <= day && daysBetween(h.day, day) < 7)) return true;
  }
  const mine = history.filter((h) => h.qid === item.id && h.kind === "question" && h.day < day);
  const last = mine.reduce<string | null>((m, h) => (m === null || h.day > m ? h.day : m), null);
  if (last && daysBetween(last, day) < item.cooldownDays) return true;
  const skips = mine.filter((h) => h.status === "skipped").sort((x, y) => (x.day < y.day ? 1 : -1));
  if (skips.length >= 2 && daysBetween(skips[1]!.day, day) < SKIP_REST_DAYS) {
    // 두 번째 건너뛰기 뒤로 30일(그 뒤에 답한 적이 있으면 풀림)
    const answeredAfter = mine.some((h) => h.status === "answered" && h.day > skips[1]!.day);
    if (!answeredAfter) return true;
  }
  return false;
}

/** 오늘 쓸 수 있는 질문(채운 것) — 점수 매김 전 */
export function eligible(input: SelectInput): Omit<Filled, "score">[] {
  const out: Omit<Filled, "score">[] = [];
  for (const item of BANK) {
    if (item.slot !== input.slot) continue;
    if (!item.trigger.every((t) => triggerHolds(t, input.facts, input.answers))) continue;
    if (input.lowMood && item.avoidIf.includes("low_mood_today")) continue;
    // E-40(목표를 이룬 날 장면)은 힘든 말이 나온 날·주말 저녁엔 묻지 않는다(Fable 재판정 — 상상이 드는 질문이라 지친 저녁에 3점)
    if (item.id === "e40_one_year_scene" && (input.lowMood || input.facts.dow === 0 || input.facts.dow === 6)) continue;
    if (resting(item, input.day, input.history)) continue;
    const f = fillItem(item, input.facts, input.answers);
    if (f) out.push(f);
  }
  return out;
}

/** 이 날·이 질문의 고정된 섞음 값(같은 점수끼리 날마다 다른 차례 — 반복을 줄인다) */
function jitter(day: string, id: string): number {
  let h = 2166136261;
  for (const c of `${day}:${id}`) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return ((h >>> 0) % 1000) / 1000;
}

/** 마지막으로 쓴 지 며칠(없으면 60) */
function sinceUsed(id: string, day: string, history: PastAsk[]): number {
  const last = history.filter((h) => h.qid === id && h.day < day).reduce<string | null>((m, h) => (m === null || h.day > m ? h.day : m), null);
  return last ? daysBetween(last, day) : 60;
}

/** 최근 n 일(오늘 빼고)에 범주마다 쓴 수 */
function categoryUse(day: string, history: PastAsk[], n: number): Map<string, number> {
  const m = new Map<string, number>();
  for (const h of history) {
    if (h.kind !== "question" || h.day >= day || daysBetween(h.day, day) > n) continue;
    const c = BANK.find((b) => b.id === h.qid)?.category;
    if (c) m.set(c, (m.get(c) ?? 0) + 1);
  }
  return m;
}

/** 목표 연결 질문이 사흘 안에 있었나(research §3.3-5) */
function goalDue(day: string, history: PastAsk[]): boolean {
  return !history.some((h) => h.kind === "question" && h.day < day && daysBetween(h.day, day) <= 2 && BANK.find((b) => b.id === h.qid)?.goalLinked);
}

export interface Position {
  /** 자리 이름(모델에 넘김) */
  role: string;
  candidates: Filled[];
}

/**
 * 자리마다 후보(점수 순, 다섯까지). 저녁 자리 수는 input.count(기본 2, 셋째는 데이터 질문이 있을 때만).
 * 같은 범주는 하루 두 번까지 — 자리마다 앞 자리 1등을 넣었다고 보고 거른다(모델이 다른 것을 고르면 service 가 다시 검사).
 */
export function positions(input: SelectInput): Position[] {
  const known = new Set(input.known ?? []);
  // 아는 것은 다시 묻지 않는다: 「운동한 날 기분」을 알면 운동한 날 몸 질문(E-20)을 빼고, 낮은 에너지 요일을 알면 그 요일 아침 에너지(M-6)를 빼고 아주 작은 걸음을 앞에
  const lowDay = [...known].find((k) => k === `energy-low-${"일월화수목금토"[input.facts.dow]}`);
  const pool = eligible(input).filter((x) => !(x.item.id === "e20_workout_body" && [...known].some((k) => k.startsWith("mood-workout"))) && !(lowDay && x.item.id === "m06_energy"));
  const used = new Set(input.todayQids ?? []);
  // 하루 한 기록·일정에 질문 하나: 아침 것이 짚은 것도 센다
  const topicsUsed = new Set<string>();
  for (const q of input.todayQids ?? []) {
    const it = BANK.find((b) => b.id === q);
    const fx = it ? fillItem(it, input.facts, input.answers) : null;
    fx?.topics.forEach((t) => topicsUsed.add(t));
  }
  const catToday = new Map<string, number>();
  for (const q of used) {
    const c = BANK.find((b) => b.id === q)?.category;
    if (c) catToday.set(c, (catToday.get(c) ?? 0) + 1);
  }
  const base = (x: Omit<Filled, "score">) => Math.min(sinceUsed(x.item.id, input.day, input.history), 30) / 30 + jitter(input.day, x.item.id) * 0.5 + (x.source ? 0.3 : 0);
  const out: Position[] = [];
  const take = (role: string, list: Filled[], fallback = true) => {
    const free = (l: Filled[], topicsOk = true) =>
      l
        .filter((x) => !used.has(x.item.id) && (catToday.get(x.item.category) ?? 0) < 2 && (!topicsOk || !x.topics.some((t) => topicsUsed.has(t))))
        .sort((a, b) => b.score - a.score)
        .slice(0, 5);
    let c = free(list);
    // 자리 조건에 맞는 것이 다 쉬는 중이면 남은 것 중에서(자리 수는 지킨다)
    if (!c.length && fallback) c = free(pool.map((x) => ({ ...x, score: base(x) })));
    // 자리가 하나도 없게 되면(아침 보기가 그날 장면을 다 짚은 날) 하루 한 기록 규칙을 이 한 자리만 늦춘다 — 저녁을 비우지 않는다
    if (!c.length && fallback && !out.length) c = free(pool.map((x) => ({ ...x, score: base(x) })), false);
    if (!c.length) return;
    out.push({ role, candidates: c });
    used.add(c[0]!.item.id);
    c[0]!.topics.forEach((t) => topicsUsed.add(t));
    catToday.set(c[0]!.item.category, (catToday.get(c[0]!.item.category) ?? 0) + 1);
  };
  if (input.slot === "morning") {
    // 아침: 연간 목표의 아주 작은 걸음 · 오늘 걸릴 일 + if-then 이 먼저(P6). 그 밖(에너지·「이건 했다」·사람)은 뒤
    const score = (x: Omit<Filled, "score">) => base(x) + (x.item.goalLinked ? 3 : 0) + (x.item.subtype === "obstacle" ? 1 : 0) + (lowDay && x.item.id === "m04_tiny_step" ? 2 : 0);
    for (let i = 0; i < MORNING_COUNT; i++) take("아침 질문(오늘 하루를 연간 목표·오늘 걸릴 일과 잇기)", pool.map((x) => ({ ...x, score: score(x) })));
    return out;
  }
  const n = Math.max(0, Math.min(input.count ?? EVENING_BASE, EVENING_MAX));
  if (n === 0) return [];
  // 첫째: notice + 고르기/척도(답하기 쉬움). 아침 답을 잇는 질문(E-14·E-15)이 먼저(P7)
  const first = pool
    .filter((x) => x.item.startLevel === "notice" && (x.item.answerForm === "choice" || x.item.answerForm === "scale"))
    .map((x) => ({ ...x, score: base(x) + (x.item.trigger.some((t) => t.startsWith("morning_")) ? 2 : 0) + (x.item.goalLinked ? 0.5 : 0) }));
  take("저녁 첫 질문(오늘 알아채기 — 고르기·점수로 쉽게)", first.length ? first : pool.map((x) => ({ ...x, score: base(x) })));
  if (n >= 2) {
    const use = categoryUse(input.day, input.history, 3);
    const due = goalDue(input.day, input.history) && !out.some((p) => p.candidates[0]?.item.goalLinked);
    const second = pool
      .filter((x) => x.item.category === "motivate" || x.item.category === "plan" || (x.item.category === "diary" && x.item.id === "e34_one_line"))
      .filter((x) => !due || x.item.goalLinked)
      .map((x) => ({ ...x, score: base(x) + 1.5 / (1 + (use.get(x.item.category) ?? 0)) + (x.item.trigger.some((t) => t.startsWith("morning_") || t === "goal_planned_no_record") ? 1.5 : 0) }));
    take(due ? "저녁 둘째 질문(연간 목표와 잇기 — 사흘에 한 번)" : "저녁 둘째 질문(잘된 일·진전·내일 준비)", second.length ? second : pool.map((x) => ({ ...x, score: base(x) })));
  }
  if (n >= 3) {
    const third = pool.filter((x) => x.item.dataQuestion).map((x) => ({ ...x, score: base(x) }));
    if (third.length) take("저녁 셋째 질문(오늘 기록으로 짚기 — 데이터가 있는 날만)", third, false);
  }
  return out;
}

/** 저녁 기본 수: 데이터 질문이 하나라도 있으면 3, 아니면 2(research §1.7 해석) */
export function eveningBase(input: Omit<SelectInput, "count">): number {
  return eligible(input).some((x) => x.item.dataQuestion) ? EVENING_MAX : EVENING_BASE;
}
