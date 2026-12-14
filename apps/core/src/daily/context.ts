// i18n-ignore-file — 매일 질문·일기 초안은 한국어 말 처리(은행 문장·조사·감정 낱말·모델 지시문)다. 영어 질문 은행은 따로 — open-items O-51 ②-2b.
// 매일 질문의 그날 사실(O-29): 기록(운동·몸·식사·달력·가계부·할 일)·올해 목표·안경이 들은 대화를 읽기만 한다.
// - 질문 빈칸 채우기(select.ts)와 일기 초안 재료(diary.ts)가 같이 쓴다. 숫자·이름은 여기서 읽은 값만 쓴다(지어내지 않음).
// - 데이터로 짚는 질문은 출처를 밝힌다(조사 2 §3, 플레이북 C16 EPE). 일기·들은 대화 내용은 질문 빈칸에 넣지 않는다(먼저 묻기 규칙 — 일기 초안만 예외, O-29).
// - 값싸게: SQL 몇 번. 표가 없거나 모양이 다르면 그 갈래만 비운다.
import type { DatabaseSync } from "node:sqlite";
import { localDay, zonedMs } from "@otto/shared/tz";

export interface CalLine {
  time: string | null;
  title: string;
  place: string;
}

export interface GoalLine {
  id: string;
  text: string;
  /** 질문에 넣을 짧은 이름(「올해 」 뗀 것, 28자 안) */
  short: string;
  obstacle: { if: string; then: string } | null;
  /** 어떤 기록으로 「목표 쪽 진전」을 보나 */
  kind: "activity" | "meal" | "money" | "other";
}

export interface WorkLine {
  /** 「5.2km 러닝」「테니스」 */
  name: string;
  minutes: number | null;
}

export interface HeardTalk {
  /** 첫 대화 번호(묶음 id) */
  id: number;
  at: string;
  /** AI 가 쓴 대화 요약(listen_talk_summaries) — 없으면 null */
  summary: string | null;
  /** 인용 후보 문장(빈칸·길이 거른 것) */
  lines: { id: number; text: string; speaker: string | null }[];
}

export interface DayFacts {
  day: string;
  /** 0 일요일 ~ 6 토요일 */
  dow: number;
  goals: GoalLine[];
  calendarToday: CalLine[];
  calendarTomorrow: CalLine[];
  workoutsToday: WorkLine[];
  workoutsYesterday: WorkLine[];
  /** 이번 주(월~오늘) 운동 횟수 */
  weekWorkouts: number;
  /** 이번 주(월~오늘) 운동 — 날짜·이름(E-29 보기 「화 테니스」) */
  weekWorkoutList: { day: string; name: string }[];
  /** 지난 7일(오늘 포함) 목표 쪽 기록 수 */
  goalActivity7d: number;
  lastMonthWorkouts: number;
  thisMonthWorkouts: number;
  weightToday: number | null;
  mealsToday: { slot: string; food: string }[];
  spendToday: { category: string; memo: string; amount: number }[];
  /** 그날 한 범주 지출이 지난 30일 하루 평균의 2배 넘고 2만 원 이상 */
  overUsual: { category: string; amount: number } | null;
  incomeToday: { memo: string; amount: number; salary: boolean }[];
  todosDoneToday: string[];
  /** 3일 넘게 열린 할 일(가장 오래된 것) */
  oldTodo: { title: string; days: number } | null;
  heard: HeardTalk[];
}

const SALARY_RE = /(월급|급여|상여|보너스|연봉)/;
const ACTIVITY_RE = /(운동|러닝|달리|뛰|테니스|헬스|웨이트|걷|수영|자전거|요가|체중|kg|살|몸무게|스트레칭)/;
const MEAL_RE = /(체중|kg|살|몸무게|식단|야식|먹|다이어트)/;
const MONEY_RE = /(수입|부수입|블로그|중고|저축|적금|투자|지출|돈|원\b|만\s*원)/;
/** 사람을 만나는 일정(관계 질문 M-8·E-18) */
export const PEOPLE_RE = /(미팅|약속|만남|모임|회식|점심|저녁\s*약속|생일|면담|상담|친구|가족|부모|엄마|아빠|아이|애들|동호회|레슨|원온원|1:1|모임)/;

export const addDays = (day: string, n: number): string => {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
export const dowOf = (day: string): number => new Date(`${day}T00:00:00Z`).getUTCDay();
export const kstDayOf = (ms: number): string => localDay(ms);
/** 한국 날짜 하루의 [시작, 끝) ISO */
export const dayRange = (day: string): [string, string] => [new Date(zonedMs(day)).toISOString(), new Date(zonedMs(addDays(day, 1))).toISOString()];
/** 이번 주 월요일 */
export const mondayOf = (day: string): string => addDays(day, -((dowOf(day) + 6) % 7));

type Row = Record<string, unknown>;
const tableExists = (db: DatabaseSync, name: string): boolean => !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(name);
const all = (db: DatabaseSync, sql: string, ...p: (string | number)[]): Row[] => db.prepare(sql).all(...p) as Row[];
const one = (db: DatabaseSync, sql: string, ...p: (string | number)[]): Row | undefined => db.prepare(sql).get(...p) as Row | undefined;
const num = (v: unknown): number => (typeof v === "number" ? v : Number(v ?? 0) || 0);
const str = (v: unknown): string => (typeof v === "string" ? v : v == null ? "" : String(v));

export function goalKind(text: string): GoalLine["kind"] {
  if (MONEY_RE.test(text) && !/(체중|kg)/.test(text)) return "money";
  if (ACTIVITY_RE.test(text)) return MEAL_RE.test(text) && /(체중|kg|살|몸무게|다이어트)/.test(text) ? "meal" : "activity";
  if (MEAL_RE.test(text)) return "meal";
  return "other";
}

export function shortGoal(text: string): string {
  const t = text
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^(올해|20\d\d년?)\s*/, "");
  return t.length > 28 ? `${t.slice(0, 27)}…` : t;
}

/** 운동 한 줄 이름: run 은 「5.2km 러닝」, other 는 제목(테니스), weight 는 제목 또는 웨이트 */
export function workName(kind: string, title: string, distanceM: number | null): string {
  if (kind === "run") return distanceM ? `${(Math.round(distanceM / 100) / 10).toFixed(1)}km 러닝` : "러닝";
  if (kind === "weight") return title.trim() ? title.trim().slice(0, 12) : "웨이트";
  return title.trim() ? title.trim().slice(0, 12) : "운동";
}

function calendar(db: DatabaseSync, day: string): CalLine[] {
  if (!tableExists(db, "rec_calendar")) return [];
  return all(db, "SELECT start_time, title, place FROM rec_calendar WHERE date = ? OR (end_date IS NOT NULL AND date <= ? AND end_date >= ?) ORDER BY start_time IS NULL, start_time", day, day, day).map((r) => ({
    time: r.start_time ? str(r.start_time).slice(0, 5) : null,
    title: str(r.title).trim(),
    place: str(r.place).trim(),
  }));
}

function workouts(db: DatabaseSync, day: string): WorkLine[] {
  if (!tableExists(db, "rec_workout")) return [];
  return all(db, "SELECT kind, title, distance_m, duration_s FROM rec_workout WHERE date = ? AND kind != 'body' ORDER BY id", day).map((r) => ({
    name: workName(str(r.kind), str(r.title), r.distance_m == null ? null : num(r.distance_m)),
    minutes: r.duration_s == null ? null : Math.round(num(r.duration_s) / 60),
  }));
}

function heard(db: DatabaseSync, day: string): HeardTalk[] {
  if (!tableExists(db, "listen_conversations") || !tableExists(db, "listen_segments")) return [];
  const [from, to] = dayRange(day);
  const convs = all(db, "SELECT id, started_at FROM listen_conversations WHERE started_at >= ? AND started_at < ? AND COALESCE(decision, '') != 'discard' ORDER BY started_at", from, to);
  const sums = tableExists(db, "listen_talk_summaries") ? all(db, "SELECT first_conversation_id, last_conversation_id, summary FROM listen_talk_summaries WHERE started_at >= ? AND started_at < ?", from, to) : [];
  const out: HeardTalk[] = [];
  const used = new Set<number>();
  // 요약 묶음(첫~끝 대화) 하나 = 대화 하나. 요약이 없는 대화는 그대로 하나씩
  for (const s of sums) {
    const a = num(s.first_conversation_id);
    const b = num(s.last_conversation_id);
    const ids = convs.map((c) => num(c.id)).filter((id) => id >= a && id <= b);
    if (!ids.length) continue;
    ids.forEach((id) => used.add(id));
    out.push(talk(db, ids, str(convs.find((c) => num(c.id) === ids[0])?.started_at), str(s.summary).trim() || null));
  }
  for (const c of convs) if (!used.has(num(c.id))) out.push(talk(db, [num(c.id)], str(c.started_at), null));
  return out.sort((x, y) => (x.at < y.at ? -1 : 1));
}

function talk(db: DatabaseSync, ids: number[], at: string, summary: string | null): HeardTalk {
  const segs = all(db, `SELECT id, text, speaker FROM listen_segments WHERE conversation_id IN (${ids.map(() => "?").join(",")}) ORDER BY start_at`, ...ids);
  return {
    id: ids[0]!,
    at,
    summary,
    lines: segs
      .map((s) => ({ id: num(s.id), text: str(s.text).replace(/\s+/g, " ").trim(), speaker: s.speaker == null ? null : str(s.speaker) }))
      .filter((s) => s.text.length >= 4),
  };
}

/** 그날 사실 한 벌(읽기만). goals 는 계획 저장소에서 받아 넘긴다 */
export function readDayFacts(db: DatabaseSync, day: string, goals: { id: string; text: string; obstacle: { if: string; then: string } | null }[]): DayFacts {
  const safe = <T>(f: () => T, d: T): T => {
    try {
      return f();
    } catch {
      return d;
    }
  };
  const goalLines: GoalLine[] = goals.map((g) => ({ id: g.id, text: g.text, short: shortGoal(g.text), obstacle: g.obstacle && g.obstacle.if ? g.obstacle : null, kind: goalKind(g.text) }));
  const hasWork = tableExists(db, "rec_workout");
  const hasLedger = tableExists(db, "rec_ledger");
  const ymd = day.slice(0, 7);
  const lastMonthStart = (() => {
    const y = Number(day.slice(0, 4));
    const m = Number(day.slice(5, 7));
    return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`;
  })();
  const spendToday = hasLedger
    ? safe(
        () =>
          all(db, "SELECT category, memo, amount FROM rec_ledger WHERE date = ? AND kind = 'expense' AND currency = 'KRW' ORDER BY amount DESC", day).map((r) => ({
            category: str(r.category) || "기타",
            memo: str(r.memo),
            amount: num(r.amount),
          })),
        [],
      )
    : [];
  const overUsual = (() => {
    if (!hasLedger || !spendToday.length) return null;
    const by = new Map<string, number>();
    for (const s of spendToday) by.set(s.category, (by.get(s.category) ?? 0) + s.amount);
    let best: { category: string; amount: number } | null = null;
    for (const [category, amount] of by) {
      const avg = num(one(db, "SELECT COALESCE(SUM(amount),0) AS s FROM rec_ledger WHERE kind = 'expense' AND currency = 'KRW' AND category = ? AND date BETWEEN ? AND ?", category, addDays(day, -30), addDays(day, -1))?.s) / 30;
      if (amount >= 20_000 && amount > avg * 2 && (!best || amount > best.amount)) best = { category, amount };
    }
    return best;
  })();
  const incomeToday = hasLedger
    ? safe(
        () =>
          all(db, "SELECT category, memo, amount FROM rec_ledger WHERE date = ? AND kind = 'income' AND currency = 'KRW'", day).map((r) => ({
            memo: str(r.memo) || str(r.category),
            amount: num(r.amount),
            salary: SALARY_RE.test(`${str(r.category)} ${str(r.memo)}`),
          })),
        [],
      )
    : [];
  const kinds = new Set(goalLines.map((g) => g.kind));
  const goalActivity7d = safe(() => {
    let n = 0;
    const from = addDays(day, -6);
    if ((kinds.has("activity") || kinds.has("meal")) && hasWork) n += num(one(db, "SELECT COUNT(*) AS n FROM rec_workout WHERE kind != 'body' AND date BETWEEN ? AND ?", from, day)?.n);
    if (kinds.has("money") && hasLedger)
      n += all(db, "SELECT category, memo FROM rec_ledger WHERE kind = 'income' AND date BETWEEN ? AND ?", from, day).filter((r) => !SALARY_RE.test(`${str(r.category)} ${str(r.memo)}`)).length;
    if (tableExists(db, "todos")) n += num(one(db, "SELECT COUNT(*) AS n FROM todos WHERE status = 'done' AND goal_id IS NOT NULL AND substr(done_at,1,10) BETWEEN ? AND ?", from, day)?.n);
    return n;
  }, 0);
  return {
    day,
    dow: dowOf(day),
    goals: goalLines,
    calendarToday: safe(() => calendar(db, day), []),
    calendarTomorrow: safe(() => calendar(db, addDays(day, 1)), []),
    workoutsToday: safe(() => workouts(db, day), []),
    workoutsYesterday: safe(() => workouts(db, addDays(day, -1)), []),
    weekWorkouts: hasWork ? safe(() => num(one(db, "SELECT COUNT(*) AS n FROM rec_workout WHERE kind != 'body' AND date BETWEEN ? AND ?", mondayOf(day), day)?.n), 0) : 0,
    weekWorkoutList: hasWork
      ? safe(
          () =>
            all(db, "SELECT date, kind, title, distance_m FROM rec_workout WHERE kind != 'body' AND date BETWEEN ? AND ? ORDER BY date, id", mondayOf(day), day).map((r) => ({
              day: str(r.date),
              name: workName(str(r.kind), str(r.title), r.distance_m == null ? null : num(r.distance_m)),
            })),
          [],
        )
      : [],
    goalActivity7d,
    lastMonthWorkouts: hasWork ? safe(() => num(one(db, "SELECT COUNT(*) AS n FROM rec_workout WHERE kind != 'body' AND substr(date,1,7) = ?", lastMonthStart)?.n), 0) : 0,
    thisMonthWorkouts: hasWork ? safe(() => num(one(db, "SELECT COUNT(*) AS n FROM rec_workout WHERE kind != 'body' AND substr(date,1,7) = ? AND date <= ?", ymd, day)?.n), 0) : 0,
    weightToday: hasWork
      ? safe(() => {
          const r = one(db, "SELECT json_extract(metrics_json, '$.weightKg') AS w FROM rec_workout WHERE kind = 'body' AND date = ? AND json_extract(metrics_json, '$.weightKg') IS NOT NULL ORDER BY id DESC LIMIT 1", day);
          return r ? num(r.w) : null;
        }, null)
      : null,
    mealsToday: tableExists(db, "rec_meal")
      ? safe(() => all(db, "SELECT slot, food FROM rec_meal WHERE date = ? AND food != '' ORDER BY CASE slot WHEN 'breakfast' THEN 1 WHEN 'lunch' THEN 2 WHEN 'dinner' THEN 3 ELSE 4 END, id", day).map((r) => ({ slot: str(r.slot), food: str(r.food).trim() })), [])
      : [],
    spendToday,
    overUsual,
    incomeToday,
    todosDoneToday: tableExists(db, "todos") ? safe(() => all(db, "SELECT title FROM todos WHERE status = 'done' AND substr(done_at,1,10) = ? ORDER BY done_at", day).map((r) => str(r.title)), []) : [],
    oldTodo: tableExists(db, "todos")
      ? safe(() => {
          const r = one(db, "SELECT title, substr(created_at,1,10) AS d FROM todos WHERE status = 'open' AND substr(created_at,1,10) <= ? ORDER BY created_at LIMIT 1", addDays(day, -3));
          return r ? { title: str(r.title).slice(0, 24), days: Math.round((Date.parse(`${day}T00:00:00Z`) - Date.parse(`${str(r.d)}T00:00:00Z`)) / 86_400_000) } : null;
        }, null)
      : null,
    heard: safe(() => heard(db, day), []),
  };
}

/** 목표 쪽 진전으로 볼 그날 기록 이름들(아침 M-9 「어제 ○○을 했어요」, 저녁 E-23 판정) */
export function goalRecordsOf(f: Pick<DayFacts, "goals" | "incomeToday" | "todosDoneToday">, works: WorkLine[]): string[] {
  const kinds = new Set(f.goals.map((g) => g.kind));
  const out: string[] = [];
  if (kinds.has("activity") || kinds.has("meal")) out.push(...works.map((w) => w.name));
  if (kinds.has("money")) out.push(...f.incomeToday.filter((i) => !i.salary).map((i) => i.memo || "부수입"));
  return out;
}

/** 운동 종목 낱말(목표 글에 종목이 있으면 그 종목 기록만 그 목표 쪽으로 본다) */
const SPORT_RE = /(러닝|달리기|조깅|마라톤|테니스|수영|걷기|걸음|자전거|라이딩|헬스|요가|필라테스|등산|골프|축구|배드민턴|클라이밍)/;
const SPORT_FAMILY: Record<string, RegExp> = { 러닝: /러닝|달리|조깅|km/, 달리기: /러닝|달리|조깅|km/, 조깅: /러닝|달리|조깅/, 마라톤: /러닝|달리|마라톤/, 걷기: /걷|산책|걸음/, 걸음: /걷|산책|걸음/, 자전거: /자전거|라이딩/, 라이딩: /자전거|라이딩/ };
/**
 * 목표 하나 쪽 오늘 기록(보기에 쓴다 — Fable 판정 O-29: 「체중 77kg 되기」「러닝 300km」에 [테니스] 보기를 내지 않는다).
 * 활동 목표: 목표 글에 종목이 있으면 그 종목 기록만, 없으면 운동 기록 모두. 식사·체중 목표: 운동 기록은 보기로 내지 않는다. 돈 목표: 부수입.
 */
export function goalRecordsFor(goal: GoalLine, f: Pick<DayFacts, "incomeToday">, works: WorkLine[]): string[] {
  if (goal.kind === "activity") {
    const sport = SPORT_RE.exec(goal.text)?.[1];
    if (!sport) return works.map((w) => w.name);
    const fam = SPORT_FAMILY[sport] ?? new RegExp(sport);
    return works.filter((w) => fam.test(w.name)).map((w) => w.name);
  }
  if (goal.kind === "money") return f.incomeToday.filter((i) => !i.salary).map((i) => i.memo || "부수입");
  return [];
}

export const won = (n: number): string => (n >= 10_000 ? `${(Math.round(n / 1000) / 10).toLocaleString("ko-KR")}만 원` : `${Math.round(n).toLocaleString("ko-KR")}원`);
