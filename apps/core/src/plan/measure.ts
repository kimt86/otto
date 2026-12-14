// 목표 세는 법(U26, docs/decisions.md O-04·O-17): measure_json 모양, source 레지스트리, 규칙 초안, 한 줄 설명.
// - 셀 수 있는 목표: {source, filter?, agg(count·sum), field?, period(층), target, direction?(atLeast 기본 · atMost — 「지출 30만원 이하」)}
// - 셀 수 없는 목표: {source:"check"} — 억지 숫자를 붙이지 않는다(O-04), 완료 체크만.
// source 는 기록에서 센다: 운동 횟수·가계부 지출(합·건수)·가계부 수입(합·건수)·일기 편수·다 읽은 책 권수·영상 글 편수·할 일 완료 수·
// 식사 기록 횟수·여행 횟수(H2-2 더함).
// 초안은 규칙 먼저(draftByRules), 모르면 light 모델(MeasureModel — 구현은 plan/measure-model.ts, modules/plan.ts 가 열쇠 있을 때만 붙임),
// 그래도 모르면 check. 저축·비상금·잔액·투자처럼 가계부 한 줄 합으로 못 세는 돈 목표는 규칙이 바로 check(H2-2 — 지출 합으로 세지 않음).
import { z } from "zod";
import type { DatabaseSync } from "node:sqlite";
import { EXPENSE_CATEGORIES, INCOME_CATEGORIES, koLabelOf, MEAL_SLOTS } from "../records/registry.ts";
import type { RecordStore } from "../records/store.ts";
import { COUNTED_KINDS } from "../records/workout.ts";
import { language, t } from "../i18n.ts";
import { LEVELS, PERIOD_SPAN, type Level, type Period } from "./period.ts";

export type SourceId = "workout" | "expense" | "income" | "diary" | "reading" | "videos" | "todos" | "meal" | "travel" | "body";
export const SOURCE_IDS: SourceId[] = ["workout", "expense", "income", "diary", "reading", "videos", "todos", "meal", "travel", "body"];
/** count 줄 수 · sum 칸 합 · last 기간 끝까지 마지막으로 잰 값(체중 — O-28) */
export type Agg = "count" | "sum" | "last";
export type Direction = "atLeast" | "atMost";

export interface CountMeasure {
  source: SourceId;
  filter?: Record<string, string>;
  agg: Agg;
  /** sum 할 칸(지출은 금액 — 비우면 source 기본) */
  field?: string;
  period: Level;
  target: number;
  /** atLeast(기본) 목표 이상이면 달성 · atMost 목표 이하로 기간을 마치면 달성 */
  direction?: Direction;
}

export interface CheckMeasure {
  source: "check";
}

export type Measure = CountMeasure | CheckMeasure;

export const isCheck = (m: Measure): m is CheckMeasure => m.source === "check";

/** 세는 법을 기록에서 셀 때 쓰는 것들 */
export interface SourceDeps {
  db: DatabaseSync;
  records?: RecordStore | undefined;
  /** 영상 글 편수(U25 VideoBlog.countPosts). 없으면 셀 수 없음(null) */
  countPosts?: ((from: string, to: string) => number) | undefined;
}

export interface SourceDef {
  id: SourceId;
  /** 무엇을 세는지(한 줄 설명 머리) */
  label(m: CountMeasure): string;
  /** 목표 숫자 단위 */
  unit(m: CountMeasure): string;
  aggs: Agg[];
  /** 받는 거르기 칸과 받는 값(빈 배열이면 아무 글) */
  filters: Record<string, string[]>;
  /** sum 에 쓰는 field 값들(비우면 field 를 받지 않음). sumFieldRequired 면 sum 에 field 가 꼭 있어야 함 */
  sumFields: string[];
  sumFieldRequired?: boolean;
  /** 모델에 주는 한 줄 설명(무엇을 세는지·언제 쓰는지) — 규칙을 베끼지 않고 이 레지스트리에서 모델 목록을 만든다 */
  about: string;
  /** 기간 안의 현재 값. 셀 수 없으면(서비스 없음) null */
  count(d: SourceDeps, range: Period, m: CountMeasure): number | null;
}

// 운동 종류 → 보이는 이름(t 는 부를 때 — core 는 모듈을 읽은 뒤 언어를 정한다)
const workoutKindLabel = (kind: string | undefined): string =>
  kind === "run" ? t("coreWork.planDataKindRun") : kind === "weight" ? t("coreWork.planDataKindWeight") : t("coreWork.planDataKindOther");
/** 거르기 글 「(식비)」 — ko 는 붙여, en 은 한 칸 띄워 */
const paren = (v: string): string => t("coreWork.planDataLabelParen", { v });

/** 레지스트리. 새 source = 여기 한 줄 + SOURCE_IDS */
export const SOURCES: Record<SourceId, SourceDef> = {
  workout: {
    id: "workout",
    label: (m) => {
      const kind = workoutKindLabel(m.filter?.kind);
      if (m.filter?.minKm) return t("coreWork.planDataLabelWorkoutMinKm", { km: m.filter.minKm, kind });
      if (m.filter?.title) return t("coreWork.planDataLabelWorkoutTitle", { title: m.filter.title });
      if (m.agg === "sum") return m.field === "duration" ? t("coreWork.planDataLabelWorkoutHours", { kind }) : t("coreWork.planDataLabelWorkoutDistance", { kind });
      return t("coreWork.planDataLabelWorkoutCount", { kind });
    },
    unit: (m) => (m.agg !== "sum" ? "번" : m.field === "duration" ? "시간" : "km"), // i18n-ignore — 단위 낱말은 자료 값(비교·rhythm/amount·모델 목록), 보이는 글은 fmtNumber·progressText
    aggs: ["count", "sum"],
    filters: { kind: [...COUNTED_KINDS], minKm: [], title: [] },
    sumFields: ["distance", "duration"],
    sumFieldRequired: true,
    // i18n-ignore — 모델 목록 설명(지시문)
    about: "운동 기록(러닝·웨이트·운동 한 번). count 는 횟수, sum 은 field distance(km)·duration(시간). 거르기 kind run·weight·other, minKm(한 번에 그 거리 이상 뛴 기록만 셈 — 「10km 한 번 끝까지」), title(제목에 그 말이 든 기록만 — 테니스·수영 같은 종목)",
    // 운동 횟수·거리·시간은 러닝·웨이트·운동 한 번(몸 — 체성분 측정은 뺌, workout.weekCount 와 같은 규칙).
    // sum 은 field distance(m → km) · duration(초 → 시간). 종류를 안 주면 센 종류 전체의 합
    count(d, r, m) {
      if (!d.records) return null;
      const kinds = m.filter?.kind ? [m.filter.kind] : COUNTED_KINDS;
      // 한 번에 그 거리 이상(O-28 — 「10km 한 번 끝까지 뛰기」를 러닝 1번으로 세던 일)
      if (m.filter?.minKm) {
        const km = Number(m.filter.minKm);
        if (!(km > 0)) return null;
        const marks = kinds.map(() => "?").join(", ");
        const r0 = d.db.prepare(`SELECT COUNT(*) AS n FROM rec_workout WHERE kind IN (${marks}) AND date BETWEEN ? AND ? AND distance_m >= ?`).get(...kinds, r.start, r.end, km * 1000) as { n: number };
        return r0.n;
      }
      // 종목 이름(O-28 — 테니스는 운동 기록 other 의 제목으로만 남는다)
      if (m.filter?.title && m.agg !== "sum") {
        const marks = kinds.map(() => "?").join(", ");
        const r0 = d.db.prepare(`SELECT COUNT(*) AS n FROM rec_workout WHERE kind IN (${marks}) AND date BETWEEN ? AND ? AND title LIKE ?`).get(...kinds, r.start, r.end, `%${m.filter.title}%`) as { n: number };
        return r0.n;
      }
      if (m.agg === "sum") {
        const col = m.field === "duration" ? "durationS" : "distanceM";
        const raw = kinds.reduce((a, k) => a + d.records!.aggregate("workout", { from: r.start, to: r.end, agg: "sum", field: col, where: { kind: k } }), 0);
        return Math.round((m.field === "duration" ? raw / 3600 : raw / 1000) * 1000) / 1000;
      }
      return kinds.reduce((a, k) => a + d.records!.aggregate("workout", { from: r.start, to: r.end, agg: "count", where: { kind: k } }), 0);
    },
  },
  expense: {
    id: "expense",
    label: (m) => t(m.agg === "sum" ? "coreWork.planDataLabelExpenseSum" : "coreWork.planDataLabelExpenseCount", { filter: m.filter?.category ? paren(m.filter.category) : "" }),
    unit: (m) => (m.agg === "sum" ? "원" : "건"), // i18n-ignore — 단위 낱말은 자료 값
    aggs: ["sum", "count"],
    filters: { category: [], method: [], currency: [] },
    sumFields: ["amount"],
    // i18n-ignore — 모델 목록 설명(지시문)
    about: `가계부 지출(kind=expense) 줄. sum 은 금액 합(원) — 지출 금액 목표는 예산이라 보통 direction atMost. count 는 지출 건수. 거르기 category(${EXPENSE_CATEGORIES.join("·")})`,
    // 가계부에서 kind=expense 줄만(수입·이체는 빼고), 통화는 기본 KRW(통화를 섞어 더하지 않는다 — 월 합계와 같은 규칙)
    count(d, r, m) {
      if (!d.records) return null;
      const where: Record<string, string> = { kind: "expense", currency: m.filter?.currency ?? "KRW" };
      if (m.filter?.category) where.category = m.filter.category;
      if (m.filter?.method) where.method = m.filter.method;
      return d.records.aggregate("ledger", { from: r.start, to: r.end, agg: m.agg === "sum" ? "sum" : "count", ...(m.agg === "sum" ? { field: "amount" } : {}), where });
    },
  },
  income: {
    id: "income",
    label: (m) =>
      t(m.agg === "sum" ? "coreWork.planDataLabelIncomeSum" : "coreWork.planDataLabelIncomeCount", {
        filter: m.filter?.category ? paren(m.filter.category) : m.filter?.except ? t("coreWork.planDataLabelExcept", { v: m.filter.except }) : "",
      }),
    unit: (m) => (m.agg === "sum" ? "원" : "건"), // i18n-ignore — 단위 낱말은 자료 값
    aggs: ["sum", "count"],
    filters: { category: [], method: [], currency: [], except: [] },
    sumFields: ["amount"],
    // i18n-ignore — 모델 목록 설명(지시문)
    about: `가계부 수입(kind=income) 줄. sum 은 금액 합(원) — 벌기·부수입·월급 목표, direction atLeast. 거르기 category(${INCOME_CATEGORIES.join("·")}), except(그 범주를 뺀 수입 — 「월급 밖 수입」은 except 월급)`,
    // 가계부에서 kind=income 줄만(지출·이체는 빼고), 통화 기본 KRW — expense 와 같은 규칙
    count(d, r, m) {
      if (!d.records) return null;
      const where: Record<string, string> = { kind: "income", currency: m.filter?.currency ?? "KRW" };
      if (m.filter?.category) where.category = m.filter.category;
      if (m.filter?.method) where.method = m.filter.method;
      const agg = m.agg === "sum" ? "sum" : "count";
      const q = { from: r.start, to: r.end, agg, ...(agg === "sum" ? { field: "amount" } : {}) } as const;
      const all = d.records.aggregate("ledger", { ...q, where });
      // 「월급 밖 수입」(O-28): 전체에서 그 범주를 뺀다(월급 범주로 세던 일)
      return m.filter?.except ? all - d.records.aggregate("ledger", { ...q, where: { ...where, category: m.filter.except } }) : all;
    },
  },
  body: {
    id: "body",
    label: () => t("coreWork.planDataLabelBody"),
    unit: () => "kg",
    aggs: ["last"],
    filters: {},
    sumFields: [],
    // i18n-ignore — 모델 목록 설명(지시문)
    about: "몸 기록(운동 기록 kind=body)의 체중. agg last — 기간 끝까지 마지막으로 잰 체중, 「84kg 되기」는 direction atMost. 「10kg 빼기」처럼 기준이 필요한 목표는 쓰지 않는다(check)",
    // 기간 끝까지 가장 최근에 잰 체중(기간 안에 잰 게 없으면 그 앞 마지막 값 — 지금 몸무게)
    count(d, r) {
      const row = d.db
        .prepare("SELECT json_extract(metrics_json, '$.weightKg') AS w FROM rec_workout WHERE kind = 'body' AND json_extract(metrics_json, '$.weightKg') IS NOT NULL AND date <= ? ORDER BY date DESC, id DESC LIMIT 1")
        .get(r.end) as { w: number } | undefined;
      return row ? Number(row.w) : null;
    },
  },
  diary: {
    id: "diary",
    label: () => t("coreWork.planDataLabelDiary"),
    unit: () => "편", // i18n-ignore — 단위 낱말은 자료 값
    aggs: ["count"],
    filters: {},
    sumFields: [],
    about: "일기 편수(count)", // i18n-ignore — 모델 목록 설명
    count(d, r) {
      return d.records ? d.records.aggregate("diary", { from: r.start, to: r.end, agg: "count" }) : null;
    },
  },
  reading: {
    id: "reading",
    label: () => t("coreWork.planDataLabelReading"),
    unit: () => "권", // i18n-ignore — 단위 낱말은 자료 값
    aggs: ["count"],
    filters: {},
    sumFields: [],
    about: "완독일이 기간 안인 책 권수(count)", // i18n-ignore — 모델 목록 설명
    // 완독일(finished)이 기간 안인 책. 레지스트리 날짜 칸은 시작일이라 aggregate 대신 완독일로 센다
    count(d, r) {
      const row = d.db.prepare("SELECT COUNT(*) AS n FROM rec_reading WHERE finished >= ? AND finished <= ? AND (status IS NULL OR status = 'done')").get(r.start, r.end) as { n: number };
      return row.n;
    },
  },
  videos: {
    id: "videos",
    label: () => t("coreWork.planDataLabelVideos"),
    unit: () => "편", // i18n-ignore — 단위 낱말은 자료 값
    aggs: ["count"],
    filters: {},
    sumFields: [],
    about: "유튜브 영상을 글로 옮긴 블로그 글 편수(count)", // i18n-ignore — 모델 목록 설명
    count(d, r) {
      return d.countPosts ? d.countPosts(r.start, r.end) : null;
    },
  },
  todos: {
    id: "todos",
    label: (m) => t("coreWork.planDataLabelTodos", { filter: m.filter?.goalId ? t("coreWork.planDataLabelTodosGoal") : m.filter?.projectId ? t("coreWork.planDataLabelTodosProject") : "" }),
    unit: () => "개", // i18n-ignore — 단위 낱말은 자료 값
    aggs: ["count"],
    filters: { goalId: [], projectId: [] },
    sumFields: [],
    about: "끝낸 할 일 개수(count). 거르기는 쓰지 않는다", // i18n-ignore — 모델 목록 설명
    // 끝낸 날(done_at, UTC) → 한국 날짜로 기간 안
    count(d, r, m) {
      const where = ["status = 'done'", "date(done_at, '+9 hours') >= ?", "date(done_at, '+9 hours') <= ?"];
      const args: string[] = [r.start, r.end];
      if (m.filter?.goalId) {
        where.push("goal_id = ?");
        args.push(m.filter.goalId);
      }
      if (m.filter?.projectId) {
        where.push("project_id = ?");
        args.push(m.filter.projectId);
      }
      return (d.db.prepare(`SELECT COUNT(*) AS n FROM todos WHERE ${where.join(" AND ")}`).get(...args) as { n: number }).n;
    },
  },
  meal: {
    id: "meal",
    label: (m) => {
      // 끼니 이름은 records 레지스트리의 한국어 label — en 은 값(breakfast 등)을 그대로 쓴다
      const slot = m.filter?.slot;
      const name = slot ? (language() === "ko" ? (MEAL_SLOTS.find((o) => o.value === slot)?.label ?? slot) : slot) : "";
      return t("coreWork.planDataLabelMeal", { filter: name ? paren(name) : "" });
    },
    unit: () => "번", // i18n-ignore — 단위 낱말은 자료 값
    aggs: ["count"],
    filters: { slot: MEAL_SLOTS.map((o) => o.value) },
    sumFields: [],
    // i18n-ignore — 모델 목록 설명(지시문)
    about: "식사 기록 줄 수(count). 거르기 slot breakfast(아침)·lunch(점심)·dinner(저녁)·snack(간식). 외식·집밥은 가를 칸이 없다",
    // 식사 기록(날짜 칸 date) 줄 수
    count(d, r, m) {
      if (!d.records) return null;
      return d.records.aggregate("meal", { from: r.start, to: r.end, agg: "count", ...(m.filter?.slot ? { where: { slot: m.filter.slot } } : {}) });
    },
  },
  travel: {
    id: "travel",
    label: () => t("coreWork.planDataLabelTravel"),
    unit: () => "번", // i18n-ignore — 단위 낱말은 자료 값
    aggs: ["count"],
    filters: {},
    sumFields: [],
    about: "여행 기록 수(count) — 시작일이 기간 안인 여행", // i18n-ignore — 모델 목록 설명
    // 여행 기록은 시작일(startDate)로 센다 — 기간 경계에 걸친 여행은 시작한 기간에 한 번
    count(d, r) {
      return d.records ? d.records.aggregate("travel", { from: r.start, to: r.end, agg: "count" }) : null;
    },
  },
};

const CountSchema = z
  .object({
    source: z.enum(SOURCE_IDS as [SourceId, ...SourceId[]]),
    filter: z.record(z.string(), z.string().trim().min(1).max(100)).optional(),
    agg: z.enum(["count", "sum", "last"]),
    field: z.string().max(40).optional(),
    period: z.enum(LEVELS as [Level, ...Level[]]),
    target: z.number().positive().max(1e12),
    direction: z.enum(["atLeast", "atMost"]).optional(),
  })
  .strict();
const CheckSchema = z.object({ source: z.literal("check") }).strict();

export class MeasureError extends Error {}

/** 세는 법 검사(레지스트리 agg·거르기 칸까지). 틀리면 MeasureError */
export function checkMeasure(raw: unknown): Measure {
  if (raw && typeof raw === "object" && (raw as { source?: unknown }).source === "check") {
    const r = CheckSchema.safeParse(raw);
    if (!r.success) throw new MeasureError(t("coreWork.planDataErrCheckExtra"));
    return r.data;
  }
  const r = CountSchema.safeParse(raw);
  if (!r.success) {
    const i = r.error.issues[0];
    throw new MeasureError(t("coreWork.planDataErrShape", { path: i?.path.join(".") || "", message: i?.message ?? t("coreWork.planDataErrFormat") }));
  }
  const m = r.data as CountMeasure;
  const def = SOURCES[m.source];
  if (!def.aggs.includes(m.agg)) throw new MeasureError(t("coreWork.planDataErrAgg", { label: def.label(m), agg: m.agg }));
  if (m.field !== undefined && !def.sumFields.includes(m.field)) throw new MeasureError(t("coreWork.planDataErrField", { field: m.field }));
  if (def.sumFieldRequired && m.agg === "sum" && !m.field) throw new MeasureError(t("coreWork.planDataErrFieldNeeded", { label: def.label(m), fields: def.sumFields.join("·") }));
  if (def.sumFieldRequired && m.agg === "count" && m.field) throw new MeasureError(t("coreWork.planDataErrFieldNone", { label: def.label(m) }));
  for (const [k, v] of Object.entries(m.filter ?? {})) {
    const allowed = def.filters[k];
    if (!allowed) throw new MeasureError(t("coreWork.planDataErrFilter", { source: m.source, key: k }));
    if (allowed.length && !allowed.includes(v)) throw new MeasureError(t("coreWork.planDataErrFilterValue", { key: k, values: allowed.join("·") }));
  }
  if (m.filter && !Object.keys(m.filter).length) delete m.filter;
  return m;
}

// ── 한 줄 설명 ─────────────────────────────

// 단위 낱말(자료 값 — SOURCES[].unit) → 숫자 붙인 글의 열쇠. km·kg 은 두 언어 같은 꼴이라 열쇠 없이
const AMOUNT_KEY = {
  // i18n-ignore — 단위 낱말(자료 값)로 열쇠 고르기
  원: "coreWork.planDataAmountWon",
  번: "coreWork.planDataAmountTimes", // i18n-ignore — 단위 낱말
  편: "coreWork.planDataAmountEntries", // i18n-ignore — 단위 낱말
  권: "coreWork.planDataAmountBooks", // i18n-ignore — 단위 낱말
  개: "coreWork.planDataAmountTasks", // i18n-ignore — 단위 낱말
  건: "coreWork.planDataAmountTransactions", // i18n-ignore — 단위 낱말
  시간: "coreWork.planDataAmountHours", // i18n-ignore — 단위 낱말
} as const;

function fmtNumber(n: number, unit: string): string {
  // i18n-ignore — 「만원」 꼴은 한국어 숫자 읽기(ko 만)
  if (language() === "ko" && unit === "원" && n >= 10_000 && n % 10_000 === 0) return t("coreWork.planDataAmountManWon", { count: (n / 10_000).toLocaleString("ko-KR") });
  const key = AMOUNT_KEY[unit as keyof typeof AMOUNT_KEY];
  return key ? t(key, { count: n.toLocaleString("ko-KR") }) : `${n.toLocaleString("ko-KR")}${unit}`;
}

const trunc1 = (n: number) => Math.floor(n * 10 + 1e-9) / 10;

/** 진척 글 숫자 한쪽 — 단위에 맞는 꼴(km·시간은 소수 한 자리 아래로 버림 — 달성 전에 달성처럼 안 보이게, 원은 천 단위 쉼표) */
function fmtProgressNum(n: number, unit: string): string {
  if (unit === "kg") return (Math.round(n * 10) / 10).toLocaleString("ko-KR", { maximumFractionDigits: 1 });
  // i18n-ignore — 단위 낱말(자료 값) 비교
  if (unit === "km" || unit === "시간") return trunc1(n).toLocaleString("ko-KR", { minimumFractionDigits: 0, maximumFractionDigits: 1 });
  return n.toLocaleString("ko-KR");
}

/** 진척 글: 「3/4」(횟수) · 「12,000/300,000원」 · 「12.4/50km」 · 「1.5/4시간」. 센 값이 없으면 「?/목표」 */
export function progressText(m: CountMeasure, current: number | null): string {
  const unit = SOURCES[m.source].unit(m);
  // i18n-ignore — 단위 낱말(자료 값) 비교. 원·시간은 보이는 글로 바꾼다
  const suffix = unit === "원" ? t("coreWork.planDataSuffixWon") : unit === "시간" ? t("coreWork.planDataSuffixHours") : unit === "km" || unit === "kg" ? unit : "";
  return `${current === null ? "?" : fmtProgressNum(current, unit)}/${fmtProgressNum(m.target, unit)}${suffix}`;
}

/** 「운동 기록 횟수, 월~일, 4번이면 달성」 */
export function explain(m: Measure): string {
  if (isCheck(m)) return t("coreWork.planDataExplainCheck");
  const def = SOURCES[m.source];
  const amount = fmtNumber(m.target, def.unit(m));
  return t(m.direction === "atMost" ? "coreWork.planDataExplainAtMost" : "coreWork.planDataExplainAtLeast", { label: def.label(m), span: PERIOD_SPAN[m.period], amount });
}

// ── 규칙 초안 ─────────────────────────────

export interface Draft {
  measure: Measure;
  explain: string;
  /** rule 규칙 · model light 모델 · none 아무도 몰라 check */
  by: "rule" | "model" | "none";
  /** 문장에서 읽은 층(이번 주·이번 달·올해). 못 읽었으면 null */
  level: Level | null;
}

/** light 모델 세는 법 초안(구현 plan/measure-model.ts sdkMeasureModel). 모르면 null. 답은 draftMeasure 가 checkMeasure 로 다시 본다 */
export interface MeasureModel {
  readonly name: string;
  draft(text: string, level: Level): Promise<CountMeasure | CheckMeasure | null>;
}

/** 문장에서 층 읽기 */
export function levelFromText(text: string): Level | null {
  if (/이번\s*주|매주|주간|한\s*주|일주일|주\s*\d|주에\s/.test(text)) return "week";
  if (/이번\s*달|이달|매달|매월|한\s*달|월간|달에\s|월\s*\d/.test(text)) return "month";
  if (/올해|금년|연간|일\s*년|한\s*해|1년|년에\s|해에\s/.test(text)) return "year";
  return null;
}

// i18n-ignore — 한국어 수사 읽기
const NATIVE: Record<string, number> = { 한: 1, 두: 2, 세: 3, 네: 4, 다섯: 5, 여섯: 6, 일곱: 7, 여덟: 8, 아홉: 9, 열: 10 };
const COUNTER = "번|회|권|편|개|건|차례"; // i18n-ignore — 한국어 세는 말

/**
 * 돈(원) 숫자: 「30만원」·「300,000원」·「5천 원」.
 * loose 면 「원」 없는 「30만」·「5천」도(H2-2 고침 — 지출·수입 낱말로 source 가 이미 정해진 뒤에만 쓴다.
 * 「1만보」·「3만 번」처럼 뒤에 횟수·걸음 말이 오면 돈이 아니다)
 */
function moneyOf(text: string, loose = false): number | null {
  const m = /(\d+(?:[.,]\d+)*)\s*(만|천)?\s*원/.exec(text) ?? (loose ? /(?<![\d.,])(\d+(?:[.,]\d+)*)\s*(만|천)(?!\s*(?:\d|보|걸음|번|회|권|편|개|건|명|km|킬로))/.exec(text) : null);
  if (!m) return null;
  const n = Number(m[1]!.replace(/,/g, ""));
  if (!Number.isFinite(n)) return null;
  // i18n-ignore — 한국어 숫자 읽기
  return Math.round(n * (m[2] === "만" ? 10_000 : m[2] === "천" ? 1_000 : 1));
}

/** 횟수 숫자: 「4번」·「네 번」·「12권」. 기간 숫자(1년·2주)는 뺀다 */
function countOf(text: string): number | null {
  const withUnit = new RegExp(`(\\d+)\\s*(?:${COUNTER})`).exec(text);
  if (withUnit) return Number(withUnit[1]);
  const native = new RegExp(`(${Object.keys(NATIVE).join("|")})\\s*(?:${COUNTER})`).exec(text);
  if (native) return NATIVE[native[1]!]!;
  const bare = /(?<![\d.])(\d+)(?!\s*(?:년|주|달|개월|월|시|분|km|킬로|원|만|천|%|\d))/.exec(text);
  return bare ? Number(bare[1]) : null;
}

/** 거리(km) 숫자: 「50km」·「5킬로」·「10.5 km」 */
function distanceOf(text: string): number | null {
  const m = /(\d+(?:\.\d+)?)\s*(?:km|㎞|킬로미터|킬로|키로)/i.exec(text);
  return m ? Number(m[1]) : null;
}

/** 시간(시간 단위) 숫자: 「4시간」·「90분」·「1시간 30분」 */
function hoursOf(text: string): number | null {
  const h = /(\d+(?:\.\d+)?)\s*시간/.exec(text);
  const mi = /(\d+)\s*분/.exec(text);
  if (!h && !mi) return null;
  return Math.round(((h ? Number(h[1]) : 0) + (mi ? Number(mi[1]) / 60 : 0)) * 100) / 100;
}

/**
 * 거리·시간 숫자가 기간 합이 아니라 한 번 분량·페이스인 문장인가.
 * 한 번 분량 말: 씩·매일·날마다·하루·마다·「N일」(「주 5일」). 페이스: 이내·안에 + 거리와 시간이 함께
 */
function perSessionOrPace(text: string): boolean {
  if (/씩|매일|날마다|하루|마다|\d+\s*일(?!\s*(?:~|부터|까지))/.test(text)) return true;
  return /이내|안에/.test(text) && distanceOf(text) !== null && hoursOf(text) !== null;
}

const HAS_COUNTER = new RegExp(`(?:\\d+|${Object.keys(NATIVE).join("|")})\\s*(?:${COUNTER})`);

const DAYS_OF_LEVEL: Record<Level, number> = { week: 7, month: 30, year: 365 };
const WORKOUT_WORDS = /운동|헬스|러닝|달리기|달리|뛰기|조깅|웨이트|근력|수영|요가|필라테스|등산|자전거|홈트|테니스|배드민턴|탁구|골프|클라이밍|축구|농구|풋살/;
/** 운동 기록 제목으로 세는 종목 */
const SPORT_TITLE = /테니스|배드민턴|탁구|골프|클라이밍|수영|요가|필라테스|등산|자전거|축구|농구|풋살/;

/**
 * 저축·잔액 꼴 돈 목표(H2-2): 가계부 한 줄 합(지출·수입)으로 셀 수 없다 — 지출 합으로 세면 「많이 쓰면 달성」이 된다.
 * 저축·적금·비상금·잔액·예금·저금·투자·자산·목돈·종잣돈·빚·대출·갚기는 그 자체로, 모으·모아·모이 꼴은 돈 말(금액·돈)과 함께일 때만
 * (「책 모으기」는 아니다).
 */
const SAVING_WORDS = /저축|적금|비상금|잔액|잔고|예금|저금|투자|자산|목돈|종잣돈|빚|대출|갚/;
const GATHER_WORDS = /모으|모아|모이|모을|모음|쌓/;
export function savingLike(text: string): boolean {
  return SAVING_WORDS.test(text) || (GATHER_WORDS.test(text) && (moneyOf(text) !== null || /돈/.test(text)));
}

/**
 * 버는 꼴 동사(H2-2): 벌기·벌고·벌어·벌자·벌이·「번 돈」.
 * 「번 돈」은 앞이 숫자·수사·「이」가 아닐 때만(「내가 번 돈」) — 「운동 3번 돈 아끼기」·「이번 돈 관리」는 횟수·「이번」이다
 */
const EARN_WORDS = /벌기|벌고|벌어|벌자|벌이|(?<!(?:\d|이|한|두|세|네|몇|열|섯|곱|덟|홉)\s*)번\s*돈/;
/** 수입 말(H2-2): 버는 꼴 동사 + 부수입·월급·급여·매출·수익·부업 — 가계부 kind=income 합으로 센다 */
const INCOME_WORDS = /수입|월급|급여|매출|수익|부업|용돈\s*받/;
/** 지출 낱말이 분명한 말 — 수입 말과 함께 있으면(버는 동사가 없을 때) 지출로 본다(「수입보다 지출 적게」) */
const SPEND_WORDS = /지출|소비/;

/** 지출 합 목표를 「이상」으로 읽을 말(H2-2) — 없으면 지출 합은 예산(atMost)이 기본. 「최소화」는 줄이는 말이다 */
const AT_LEAST_WORDS = /이상|넘게|넘기기|넘도록|채우|최소(?!\s*화)|적어도|넘겨/;
const AT_MOST_WORDS = /이하|아래|안\s*넘|넘지|미만|이내|까지만|줄이|최소\s*화/;
/** 지출을 줄이는 동사 — 「식비 30만원 이상 아끼기」는 아낀 양이라 지출 합으로 셀 수 없다(check) */
const CUT_WORDS = /아끼|아껴|절약|줄이|줄여|최소\s*화/;

/**
 * 규칙이 바로 check 로 정하는 돈 목표(모델에도 넘기지 않음): 저축 꼴(savingLike), 그리고 지출을 줄이는 동사 + 「이상」 꼴
 * (「식비 30만원 이상 아끼기」 — 아낀 양은 가계부 지출 합이 아니다. 지출 합 atLeast 로 세면 「많이 쓰면 달성」).
 */
export function moneyCheckLike(text: string): boolean {
  if (savingLike(text)) return true;
  return sourceOf(text)?.source === "expense" && CUT_WORDS.test(text) && AT_LEAST_WORDS.test(text);
}

/** 체중 말(O-28) */
const BODY_WORDS = /체중|몸무게/;
/** 기준이 있어야 셀 수 있는 몸 목표(「10kg 빼기」 — 언제부터 몇 kg 인지 모른다) → check */
export function bodyDeltaLike(text: string): boolean {
  return /\d\s*(?:kg|킬로)/i.test(text) && /빼|감량|줄이|줄여|덜어/.test(text) && !/(?:되기|까지|만들기|도달)/.test(text);
}
/** 「월급 밖 수입」·부수입·부업(O-28) — 월급 범주를 뺀 수입 */
// 블로그·광고·중고 판매 수입도 월급 밖이다 — 「블로그 광고 수입 12번」이 월급까지 세어 월급만으로 달성되던 일(O-28 평가)
const SIDE_INCOME_WORDS = /월급\s*(?:밖|말고|외|빼고|이외)|부수입|부업|사이드|월급\s*아닌|블로그|광고|중고|판매|프리랜스|외주|강의료|원고료/;

function sourceOf(text: string): { source: SourceId; filter?: Record<string, string> } | null {
  if (BODY_WORDS.test(text) || (/\d\s*(?:kg|킬로그램)/i.test(text) && /되기|까지|만들기|도달/.test(text) && !WORKOUT_WORDS.test(text))) return { source: "body" };
  if (/영상\s*글|영상글|영상\s*요약/.test(text)) return { source: "videos" };
  if (/일기/.test(text)) return { source: "diary" };
  if (/독서|책|완독/.test(text)) return { source: "reading" };
  // 「N편」+글·영상·블로그 낱말은 영상 글 편수(frame 「유튜브 → 글」, O-04). 일기·책이 먼저 이긴다
  // i18n-ignore — 한국어 말 읽기
  if (/글|영상|블로그/.test(text) && new RegExp(`(?:\\d+|${Object.keys(NATIVE).join("|")})\\s*편`).test(text)) return { source: "videos" };
  // 수입(H2-2): 벌기·부수입·월급 — 지출보다 먼저(「부수입 50만원 벌기」가 지출 합이 되지 않게). 저축 꼴은 draftByRules 가 먼저 거른다.
  // 다만 버는 동사 없이 수입 말과 「지출·소비」가 함께면 지출(「수입보다 지출 적게 지출 100만원 이하」)
  if (EARN_WORDS.test(text) || (INCOME_WORDS.test(text) && !SPEND_WORDS.test(text))) {
    if (SIDE_INCOME_WORDS.test(text)) return { source: "income", filter: { except: "월급" } }; // i18n-ignore — 저장되는 범주 값
    const category = INCOME_CATEGORIES.find((c) => text.includes(c));
    return { source: "income", ...(category ? { filter: { category } } : {}) };
  }
  // 지출은 금액·「원」·지출 낱말이 있을 때만(「쓰기」는 돈 쓰기가 아니다 — 글 쓰기·일기 쓰기).
  // 범주 낱말(건강·생활·교통…)만으로는 지출이 아니다 — 「건강을 위해 운동 4번」은 운동. 범주는 지출로 정해진 뒤 filter 로만,
  // 다만 「교통비」처럼 「범주+비」 꼴은 지출 낱말로 본다
  // i18n-ignore — 한국어 말 읽기
  if (/지출|소비|쓰는\s*돈|용돈|생활비|식비|아끼|절약|돈/.test(text) || moneyOf(text) !== null || EXPENSE_CATEGORIES.some((c) => text.includes(`${c}비`))) {
    const category = EXPENSE_CATEGORIES.find((c) => text.includes(c));
    return { source: "expense", ...(category ? { filter: { category } } : {}) };
  }
  if (/할\s*일/.test(text)) return { source: "todos" };
  // 운동은 여행·식사보다 먼저(H2-2 고침) — 「식사 후 운동 4번」·「여행 가서 러닝 3번」은 운동 횟수다
  if (WORKOUT_WORDS.test(text)) {
    if (/러닝|달리기|달리|뛰기|조깅/.test(text)) return { source: "workout", filter: { kind: "run" } };
    if (/웨이트|근력/.test(text)) return { source: "workout", filter: { kind: "weight" } };
    const sport = SPORT_TITLE.exec(text);
    if (sport && !/운동\s*(?:\d|[한두세네]|하기|가기)/.test(text)) return { source: "workout", filter: { title: sport[0] } };
    return { source: "workout" };
  }
  // 여행·식사 기록(H2-2). 「외식」은 식사 기록에 가를 칸이 없어 규칙이 읽지 않는다(모델 → check)
  if (/여행/.test(text)) return { source: "travel" };
  if (/식사|끼니/.test(text)) {
    // i18n-ignore — 한국어 목표 글 가르기: 끼니 이름은 언어와 상관없이 한국어(koLabelOf)로 맞춘다
    const slot = MEAL_SLOTS.find((o) => {
      const ko = koLabelOf(o) ?? o.label;
      return text.includes(`${ko} 식사`) || text.includes(`${ko}식사`) || text.includes(`${ko} 먹`) || text.includes(`${ko}밥`); // i18n-ignore
    });
    return { source: "meal", ...(slot ? { filter: { slot: slot.value } } : {}) };
  }
  return null;
}

/**
 * 규칙 초안. 기록 source 와 목표 숫자를 둘 다 읽으면 세는 법, 아니면 null(모델에 넘김).
 * levelHint 는 화면에서 고른 층 — 문장에 층 말이 있으면 그것이 앞선다.
 */
export function draftByRules(text: string, levelHint?: Level): { measure: CountMeasure; level: Level | null } | null {
  const t = text.trim();
  // 저축·잔액 꼴·「N원 이상 아끼기」 꼴 돈 목표는 기록 셈이 아니다(draftMeasure 가 규칙 check 로)
  if (moneyCheckLike(t) || bodyDeltaLike(t)) return null;
  const src = sourceOf(t);
  if (!src) return null;
  // 「석 달마다·분기마다·3개월에」 N(O-28): 한 해 몫으로(×4) — 해 목표 칸에 분기 몫이 그대로 들어가던 일
  const quarter = /(?:석\s*달|3\s*개월|세\s*달|분기)\s*(?:마다|에|씩|당)/.test(t);
  const level = quarter ? "year" : levelFromText(t);
  const period = level ?? levelHint ?? "week";
  // 체중(O-28): 마지막 잰 값이 목표 이하(늘리기면 이상)
  if (src.source === "body") {
    const kg = /(\d+(?:\.\d+)?)\s*(?:kg|킬로)/i.exec(t);
    if (!kg) return null;
    const up = /늘리|늘려|찌우|이상/.test(t);
    return { measure: { source: "body", agg: "last", period, target: Number(kg[1]), ...(up ? {} : { direction: "atMost" as const }) }, level };
  }
  let agg: Agg = "count";
  let field: string | undefined;
  let target: number | null;
  if (src.source === "expense" || src.source === "income") {
    const money = moneyOf(t, true);
    if (money !== null) {
      agg = "sum";
      target = money;
    } else target = countOf(t);
  } else if (src.source === "workout" && distanceOf(t) !== null && /끝까지|완주|쉬지\s*않고|한\s*번에|논스톱/.test(t)) {
    // 「10km 한 번 끝까지 뛰기」(O-28): 한 번에 그 거리 이상 뛴 기록 횟수(러닝 아무거나 1번이 아니다)
    src.filter = { ...(src.filter ?? {}), minKm: String(distanceOf(t)) };
    target = countOf(t.replace(/\d+(?:\.\d+)?\s*(?:km|㎞|킬로미터|킬로|키로)/gi, "")) ?? 1;
  } else if (src.source === "workout" && !HAS_COUNTER.test(t) && !perSessionOrPace(t)) {
    // 「러닝 50km」·「운동 4시간」: 횟수 말이 없고 거리·시간이 있으면 합. 거리가 시간보다 앞선다.
    // 한 번 분량(「매일 30분」·「30분씩 주 5일」)·페이스(「10km 1시간 이내」)는 기간 합이 아니다 — 예전 길(countOf → check)
    const km = distanceOf(t);
    const hours = km === null ? hoursOf(t) : null;
    if (km !== null) {
      agg = "sum";
      field = "distance";
      target = km;
    } else if (hours !== null) {
      agg = "sum";
      field = "duration";
      target = hours;
    } else target = countOf(t);
  } else target = countOf(t);
  // 「일기 매일 쓰기」: 숫자가 없으면 층의 날수(주 7·달 30·해 365 — 달·해는 근사 기본값)
  if (target === null && src.source === "diary" && /매일|하루도|날마다/.test(t)) target = DAYS_OF_LEVEL[period];
  if (target === null || target <= 0) return null;
  if (quarter) target *= 4;
  // 방향: 「이하·넘지·줄이·않기」면 atMost(예전 규칙 그대로 먼저), 「이상·넘게·채우」면 atLeast.
  // 둘 다 없으면 지출 합은 예산이라 atMost(H2-2 — 「이번 주 지출 20만원」), 나머지는 atLeast
  const atMost = AT_MOST_WORDS.test(t) || (src.source === "expense" && /않|말기|말자/.test(t)) ? true : AT_LEAST_WORDS.test(t) ? false : src.source === "expense" && agg === "sum";
  const measure: CountMeasure = { source: src.source, ...(src.filter ? { filter: src.filter } : {}), agg, ...(field ? { field } : {}), period, target, ...(atMost ? { direction: "atMost" as const } : {}) };
  return { measure, level };
}

/** 모델 기다리는 기본 상한(ms) — 넘으면 check */
export const MODEL_TIMEOUT_MS = 20_000;

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new MeasureError(t("coreWork.planDataErrModelTimeout"))), ms);
  });
  return Promise.race([p, late]).finally(() => clearTimeout(timer));
}

/**
 * 초안: 규칙 → 모델 → check. 모델이 틀린 모양·없는 source 를 주거나 시간을 넘기면 check.
 * 저축·잔액 꼴·「N원 이상 아끼기」 꼴 돈 목표는 규칙이 check 로 정한다(모델에 넘기지 않음 — 지출·수입 합으로 세면 방향이 틀린다).
 * 모델 답이 지출 합인데 direction 이 없으면 atMost(예산)를 넣는다.
 */
export async function draftMeasure(text: string, o: { level?: Level; model?: MeasureModel | null; timeoutMs?: number } = {}): Promise<Draft> {
  const r = draftByRules(text, o.level);
  if (r) return { measure: r.measure, explain: explain(r.measure), by: "rule", level: r.level };
  const level = levelFromText(text);
  if (moneyCheckLike(text.trim()) || bodyDeltaLike(text.trim())) {
    const check: CheckMeasure = { source: "check" };
    return { measure: check, explain: explain(check), by: "rule", level };
  }
  if (o.model) {
    try {
      const raw = await withTimeout(o.model.draft(text, level ?? o.level ?? "week"), o.timeoutMs ?? MODEL_TIMEOUT_MS);
      if (raw) {
        const m = checkMeasure(raw);
        // 지출 합은 방향이 없으면 예산(atMost) — 규칙과 같은 기본(모델이 direction 을 빠뜨려도 「많이 쓰면 달성」이 되지 않게)
        if (!isCheck(m) && m.source === "expense" && m.agg === "sum" && !m.direction) m.direction = "atMost";
        return { measure: m, explain: explain(m), by: "model", level };
      }
    } catch {
      // 모델 실패·틀린 모양·시간 초과는 check 로
    }
  }
  const check: CheckMeasure = { source: "check" };
  return { measure: check, explain: explain(check), by: "none", level };
}
