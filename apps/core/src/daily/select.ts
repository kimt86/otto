// 매일 질문 고르기(O-29, docs/ref/daily-questions-research.md §3.3 「고르는 법」). 모델 없이 도는 순수 함수.
//  1) trigger 로 거르고, avoid_if·쉬는 기간(cooldown — 같은 꼴 7일 안 되풀이 없음)·「두 번 건너뛴 질문은 30일 쉼」을 뺀다.
//  2) 빈칸을 그날 기록·답으로 채운다(못 채우면 그 질문은 오늘 못 씀). 채운 문장이 답하기 쉬움 검사(rules.checkQuestion)를 못 넘으면 뺀다.
//  3) 자리마다 후보: 아침 = 목표와 잇는 질문 먼저(오늘 걸릴 일 + if-then, 아주 작은 걸음 — P6, Gollwitzer·Parke·Tiny Habits),
//     저녁 첫째 = notice 단계 + 고르기/척도(답하기 쉬움), 둘째 = 최근 3일 덜 쓴 motivate/plan(사흘에 한 번은 목표 연결), 셋째 = 데이터 질문만.
//     하루 같은 범주는 두 번까지.
//  4) 모델은 자리마다 후보 몇 개 가운데 하나를 고르기만 한다(model.ts pick). 모델이 없거나 틀린 id 면 규칙 점수 1등.
import { BANK, EVENING_BASE, EVENING_MAX, MORNING_COUNT, SKIP_REST_DAYS, type BankItem, type Slot, type Trigger } from "./bank.ts";
import { addDays, goalRecordsOf, PEOPLE_RE, won, type DayFacts, type GoalLine } from "./context.ts";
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

/** 목표 하나 고르기: 아침이 기댄 목표 → 장애물 있는 목표(장애물 질문) → 날마다 돌림 */
function pickGoal(goals: GoalLine[], day: string, o: { want?: "obstacle" | "activity"; prefer?: string | null | undefined } = {}): GoalLine | null {
  let pool = goals;
  if (o.want === "obstacle") pool = goals.filter((g) => g.obstacle);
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
  }
}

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
  // 운동 일정 자체(「테니스 동호회」)는 「그 일정 때문에 운동이 밀리면」에 맞지 않는다(평가 판정) — 운동이 아닌 일정만
  const timed = f.calendarToday.filter((e) => e.time && !WORKOUT_EVENT_RE.test(e.title));
  const ev = timed.find((e) => (e.time ?? "") >= "12:00") ?? timed[0];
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
/** 일정 이름 → 그 자리 사람 보기(M-8) */
const PEOPLE_CHOICES: [RegExp, string[]][] = [
  [/(아이|애들|학원|상담|학교)/, ["아이", "선생님", "가족", "나 자신"]],
  [/(회식|미팅|원온원|1:1|면담|회의)/, ["팀장", "팀원", "함께 일하는 사람", "없음"]],
  [/(레슨|동호회)/, ["코치", "같이 하는 사람", "없음"]],
  [/(생일)/, ["생일인 사람", "같이 축하하는 사람", "없음"]],
  [/(친구|모임|약속|만남)/, ["오랜만에 보는 사람", "자주 보는 사람", "없음"]],
  [/(가족|부모|엄마|아빠)/, ["부모님", "배우자", "아이", "없음"]],
];

/**
 * 글 질문의 보기를 그날 기록·답에 맞춘다(조사 2 §4 — 보기 둘 이상이면 답하기 쉽다; 플레이북 C17 — 일반 예시보다 그 사람 것).
 * 보기는 고르기 쉬우라고 둘 뿐, 화면은 늘 직접 쓰기를 같이 둔다(「다른 것 — 직접 쓰기」). 맞출 것이 없으면 은행의 기본 보기.
 */
export function dayChoices(item: BankItem, f: DayFacts, vals: Record<string, string>, goal: GoalLine | null): string[] {
  const base = item.choices ?? [];
  const lead = (l: string[], max = 4) => uniq([...l, ...base]).slice(0, max);
  switch (item.id) {
    case "m01_cal_shift": {
      // 일정과 겹치는 때는 보기에서 뺀다(점심 일정이면 「점심때」 없음)
      const t = vals.eventTime ?? "";
      return base.filter((c) => !(c === "점심때" && /^(낮|오전 11시|오후 1시)/.test(t)) && !(c === "퇴근 뒤" && /^오후 ([6-9]|1[01])시/.test(t)));
    }
    case "e36_meal":
      // 식사 질문 보기는 그날 먹은 것에서(일반 예시 금지)
      return f.mealsToday.slice(0, 4).map((m) => short(m.food));
    case "m03_hard_moment":
      return lead(f.calendarToday.filter((e) => e.time).slice(0, 2).map((e) => short(`${timeKo(e.time)} ${e.title}`, 16)));
    case "m04_tiny_step":
    case "e25_tomorrow_step":
      return goal ? TINY[goal.kind] : base;
    case "m07_done_one":
      return lead([...f.calendarToday.map((e) => e.title), ...(f.oldTodo ? [f.oldTodo.title] : [])].map((x) => short(x)).slice(0, 2));
    case "m08_people": {
      const hit = PEOPLE_CHOICES.find(([re]) => re.test(vals.people ?? ""));
      return hit ? hit[1] : base;
    }
    case "m11_looking_forward": {
      const out: string[] = [];
      for (let d = f.dow + 1; d <= 7 && out.length < 4; d++) out.push(d === 5 ? "금요일 저녁" : `${DOW_KO[d % 7]}요일`);
      return out;
    }
    case "e16_time_flew":
    case "e17_drained":
    case "e19_like_me":
    case "e27_good_thing":
    case "e33_well_done":
      return lead(dayScenes(f, 2));
    case "e29_best_one_week":
      return f.weekWorkoutList.slice(-4).map((w) => short(`${DOW_KO[dowOfDay(w.day)]} ${w.name}`));
    case "e30_closer": {
      const rec = goalRecordsOf(f, f.workoutsToday).slice(0, 3).map((x) => short(x));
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

/** 질문 하나 채우기(못 채우거나 검사를 못 넘으면 null) */
export function fillItem(item: BankItem, f: DayFacts, a: TodayAnswers): Omit<Filled, "score"> | null {
  const { vals, goalId } = fillValues(item, f, a);
  const text = fillTemplate(item.text, vals);
  const choices = dayChoices(item, f, vals, f.goals.find((g) => g.id === goalId) ?? null);
  if (checkQuestion(text, choices)) return null;
  return { item, text, choices, source: item.source ? fillTemplate(item.source, vals) : null, vals, goalId };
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
  const pool = eligible(input);
  const used = new Set(input.todayQids ?? []);
  const catToday = new Map<string, number>();
  for (const q of used) {
    const c = BANK.find((b) => b.id === q)?.category;
    if (c) catToday.set(c, (catToday.get(c) ?? 0) + 1);
  }
  const base = (x: Omit<Filled, "score">) => Math.min(sinceUsed(x.item.id, input.day, input.history), 30) / 30 + jitter(input.day, x.item.id) * 0.5 + (x.source ? 0.3 : 0);
  const out: Position[] = [];
  const take = (role: string, list: Filled[], fallback = true) => {
    const free = (l: Filled[]) =>
      l
        .filter((x) => !used.has(x.item.id) && (catToday.get(x.item.category) ?? 0) < 2)
        .sort((a, b) => b.score - a.score)
        .slice(0, 5);
    let c = free(list);
    // 자리 조건에 맞는 것이 다 쉬는 중이면 남은 것 중에서(자리 수는 지킨다)
    if (!c.length && fallback) c = free(pool.map((x) => ({ ...x, score: base(x) })));
    if (!c.length) return;
    out.push({ role, candidates: c });
    used.add(c[0]!.item.id);
    catToday.set(c[0]!.item.category, (catToday.get(c[0]!.item.category) ?? 0) + 1);
  };
  if (input.slot === "morning") {
    // 아침: 연간 목표의 아주 작은 걸음 · 오늘 걸릴 일 + if-then 이 먼저(P6). 그 밖(에너지·「이건 했다」·사람)은 뒤
    const score = (x: Omit<Filled, "score">) => base(x) + (x.item.goalLinked ? 3 : 0) + (x.item.subtype === "obstacle" ? 1 : 0);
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
