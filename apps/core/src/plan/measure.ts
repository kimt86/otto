// 목표 세는 법(U26, docs/decisions.md O-04·O-17): measure_json 모양, source 레지스트리, 규칙 초안, 한 줄 설명.
// - 셀 수 있는 목표: {source, filter?, agg(count·sum), field?, period(층), target, direction?(atLeast 기본 · atMost — 「지출 30만원 이하」)}
// - 셀 수 없는 목표: {source:"check"} — 억지 숫자를 붙이지 않는다(O-04), 완료 체크만.
// source 는 기록에서 센다: 운동 횟수·가계부 지출(합·건수)·일기 편수·다 읽은 책 권수·영상 글 편수·할 일 완료 수.
// 초안은 규칙 먼저(draftByRules), 모르면 light 모델(MeasureModel — 인터페이스만, 이번에는 붙이지 않음), 그래도 모르면 check.
import { z } from "zod";
import type { DatabaseSync } from "node:sqlite";
import { EXPENSE_CATEGORIES } from "../records/registry.ts";
import type { RecordStore } from "../records/store.ts";
import { COUNTED_KINDS } from "../records/workout.ts";
import { LEVELS, PERIOD_SPAN, type Level, type Period } from "./period.ts";

export type SourceId = "workout" | "expense" | "diary" | "reading" | "videos" | "todos";
export const SOURCE_IDS: SourceId[] = ["workout", "expense", "diary", "reading", "videos", "todos"];
export type Agg = "count" | "sum";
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
  /** 기간 안의 현재 값. 셀 수 없으면(서비스 없음) null */
  count(d: SourceDeps, range: Period, m: CountMeasure): number | null;
}

const WORKOUT_KIND_LABEL: Record<string, string> = { run: "러닝", weight: "웨이트", other: "운동" };

/** 레지스트리. 새 source = 여기 한 줄 + SOURCE_IDS */
export const SOURCES: Record<SourceId, SourceDef> = {
  workout: {
    id: "workout",
    label: (m) => {
      const kind = m.filter?.kind ? WORKOUT_KIND_LABEL[m.filter.kind] : "운동";
      return m.agg === "sum" ? `${kind} ${m.field === "duration" ? "시간" : "거리"} 합` : `${kind} 기록 횟수`;
    },
    unit: (m) => (m.agg !== "sum" ? "번" : m.field === "duration" ? "시간" : "km"),
    aggs: ["count", "sum"],
    filters: { kind: [...COUNTED_KINDS] },
    // 운동 횟수·거리·시간은 러닝·웨이트·운동 한 번(몸 — 체성분 측정은 뺌, workout.weekCount 와 같은 규칙).
    // sum 은 field distance(m → km) · duration(초 → 시간). 종류를 안 주면 센 종류 전체의 합
    count(d, r, m) {
      if (!d.records) return null;
      const kinds = m.filter?.kind ? [m.filter.kind] : COUNTED_KINDS;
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
    label: (m) => `가계부 지출 ${m.agg === "sum" ? "합" : "건수"}${m.filter?.category ? `(${m.filter.category})` : ""}`,
    unit: (m) => (m.agg === "sum" ? "원" : "건"),
    aggs: ["sum", "count"],
    filters: { category: [], method: [], currency: [] },
    // 가계부에서 kind=expense 줄만(수입·이체는 빼고), 통화는 기본 KRW(통화를 섞어 더하지 않는다 — 월 합계와 같은 규칙)
    count(d, r, m) {
      if (!d.records) return null;
      const where: Record<string, string> = { kind: "expense", currency: m.filter?.currency ?? "KRW" };
      if (m.filter?.category) where.category = m.filter.category;
      if (m.filter?.method) where.method = m.filter.method;
      return d.records.aggregate("ledger", { from: r.start, to: r.end, agg: m.agg, ...(m.agg === "sum" ? { field: "amount" } : {}), where });
    },
  },
  diary: {
    id: "diary",
    label: () => "일기 편수",
    unit: () => "편",
    aggs: ["count"],
    filters: {},
    count(d, r) {
      return d.records ? d.records.aggregate("diary", { from: r.start, to: r.end, agg: "count" }) : null;
    },
  },
  reading: {
    id: "reading",
    label: () => "다 읽은 책 권수",
    unit: () => "권",
    aggs: ["count"],
    filters: {},
    // 완독일(finished)이 기간 안인 책. 레지스트리 날짜 칸은 시작일이라 aggregate 대신 완독일로 센다
    count(d, r) {
      const row = d.db.prepare("SELECT COUNT(*) AS n FROM rec_reading WHERE finished >= ? AND finished <= ? AND (status IS NULL OR status = 'done')").get(r.start, r.end) as { n: number };
      return row.n;
    },
  },
  videos: {
    id: "videos",
    label: () => "영상 글 편수",
    unit: () => "편",
    aggs: ["count"],
    filters: {},
    count(d, r) {
      return d.countPosts ? d.countPosts(r.start, r.end) : null;
    },
  },
  todos: {
    id: "todos",
    label: (m) => `할 일 완료 수${m.filter?.goalId ? "(이 목표에 묶인 것)" : m.filter?.projectId ? "(프로젝트)" : ""}`,
    unit: () => "개",
    aggs: ["count"],
    filters: { goalId: [], projectId: [] },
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
};

const CountSchema = z
  .object({
    source: z.enum(SOURCE_IDS as [SourceId, ...SourceId[]]),
    filter: z.record(z.string(), z.string().trim().min(1).max(100)).optional(),
    agg: z.enum(["count", "sum"]),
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
    if (!r.success) throw new MeasureError("check 세는 법에는 다른 칸이 없어요");
    return r.data;
  }
  const r = CountSchema.safeParse(raw);
  if (!r.success) {
    const i = r.error.issues[0];
    throw new MeasureError(`세는 법 ${i?.path.join(".") || ""}: ${i?.message ?? "형식이 맞지 않아요"}`);
  }
  const m = r.data as CountMeasure;
  const def = SOURCES[m.source];
  if (!def.aggs.includes(m.agg)) throw new MeasureError(`${def.label(m)}는 ${m.agg} 로 셀 수 없어요`);
  const fieldOk = m.field === undefined || (m.source === "expense" && m.field === "amount") || (m.source === "workout" && (m.field === "distance" || m.field === "duration"));
  if (!fieldOk) throw new MeasureError(`모르는 칸: ${m.field}`);
  if (m.source === "workout" && m.agg === "sum" && !m.field) throw new MeasureError("운동 합은 field(distance·duration)가 필요해요");
  if (m.source === "workout" && m.agg === "count" && m.field) throw new MeasureError("운동 횟수에는 field 가 없어요");
  for (const [k, v] of Object.entries(m.filter ?? {})) {
    const allowed = def.filters[k];
    if (!allowed) throw new MeasureError(`${m.source} 에 없는 거르기 칸: ${k}`);
    if (allowed.length && !allowed.includes(v)) throw new MeasureError(`${k} 는 ${allowed.join("·")} 중 하나`);
  }
  if (m.filter && !Object.keys(m.filter).length) delete m.filter;
  return m;
}

// ── 한 줄 설명 ─────────────────────────────

function fmtNumber(n: number, unit: string): string {
  if (unit === "원" && n >= 10_000 && n % 10_000 === 0) return `${(n / 10_000).toLocaleString("ko-KR")}만원`;
  return `${n.toLocaleString("ko-KR")}${unit}`;
}

const trunc1 = (n: number) => Math.floor(n * 10 + 1e-9) / 10;

/** 진척 글 숫자 한쪽 — 단위에 맞는 꼴(km·시간은 소수 한 자리 아래로 버림 — 달성 전에 달성처럼 안 보이게, 원은 천 단위 쉼표) */
function fmtProgressNum(n: number, unit: string): string {
  if (unit === "km" || unit === "시간") return trunc1(n).toLocaleString("ko-KR", { minimumFractionDigits: 0, maximumFractionDigits: 1 });
  return n.toLocaleString("ko-KR");
}

/** 진척 글: 「3/4」(횟수) · 「12,000/300,000원」 · 「12.4/50km」 · 「1.5/4시간」. 센 값이 없으면 「?/목표」 */
export function progressText(m: CountMeasure, current: number | null): string {
  const unit = SOURCES[m.source].unit(m);
  const suffix = unit === "원" || unit === "km" || unit === "시간" ? unit : "";
  return `${current === null ? "?" : fmtProgressNum(current, unit)}/${fmtProgressNum(m.target, unit)}${suffix}`;
}

/** 「운동 기록 횟수, 월~일, 4번이면 달성」 */
export function explain(m: Measure): string {
  if (isCheck(m)) return "셀 수 있는 기록이 없어 완료 체크로 확인";
  const def = SOURCES[m.source];
  const t = fmtNumber(m.target, def.unit(m));
  return `${def.label(m)}, ${PERIOD_SPAN[m.period]}, ${t}${m.direction === "atMost" ? " 이하면" : "이면"} 달성`;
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

/** light 모델 세는 법 초안(인터페이스만 — 뒤 단위가 붙인다). 모르면 null */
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

const NATIVE: Record<string, number> = { 한: 1, 두: 2, 세: 3, 네: 4, 다섯: 5, 여섯: 6, 일곱: 7, 여덟: 8, 아홉: 9, 열: 10 };
const COUNTER = "번|회|권|편|개|건|차례";

/** 돈(원) 숫자: 「30만원」·「300,000원」·「5천 원」 */
function moneyOf(text: string): number | null {
  const m = /(\d+(?:[.,]\d+)*)\s*(만|천)?\s*원/.exec(text);
  if (!m) return null;
  const n = Number(m[1]!.replace(/,/g, ""));
  if (!Number.isFinite(n)) return null;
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
const WORKOUT_WORDS = /운동|헬스|러닝|달리기|달리|뛰기|조깅|웨이트|근력|수영|요가|필라테스|등산|자전거|홈트/;

function sourceOf(text: string): { source: SourceId; filter?: Record<string, string> } | null {
  if (/영상\s*글|영상글|영상\s*요약/.test(text)) return { source: "videos" };
  if (/일기/.test(text)) return { source: "diary" };
  if (/독서|책|완독/.test(text)) return { source: "reading" };
  // 「N편」+글·영상·블로그 낱말은 영상 글 편수(frame 「유튜브 → 글」, O-04). 일기·책이 먼저 이긴다
  if (/글|영상|블로그/.test(text) && new RegExp(`(?:\\d+|${Object.keys(NATIVE).join("|")})\\s*편`).test(text)) return { source: "videos" };
  // 지출은 금액·「원」·지출 낱말이 있을 때만(「쓰기」는 돈 쓰기가 아니다 — 글 쓰기·일기 쓰기).
  // 범주 낱말(건강·생활·교통…)만으로는 지출이 아니다 — 「건강을 위해 운동 4번」은 운동. 범주는 지출로 정해진 뒤 filter 로만,
  // 다만 「교통비」처럼 「범주+비」 꼴은 지출 낱말로 본다
  if (/지출|소비|쓰는\s*돈|용돈|생활비|식비|아끼|절약|돈/.test(text) || moneyOf(text) !== null || EXPENSE_CATEGORIES.some((c) => text.includes(`${c}비`))) {
    const category = EXPENSE_CATEGORIES.find((c) => text.includes(c));
    return { source: "expense", ...(category ? { filter: { category } } : {}) };
  }
  if (/할\s*일/.test(text)) return { source: "todos" };
  if (WORKOUT_WORDS.test(text)) {
    if (/러닝|달리기|달리|뛰기|조깅/.test(text)) return { source: "workout", filter: { kind: "run" } };
    if (/웨이트|근력/.test(text)) return { source: "workout", filter: { kind: "weight" } };
    return { source: "workout" };
  }
  return null;
}

/**
 * 규칙 초안. 기록 source 와 목표 숫자를 둘 다 읽으면 세는 법, 아니면 null(모델에 넘김).
 * levelHint 는 화면에서 고른 층 — 문장에 층 말이 있으면 그것이 앞선다.
 */
export function draftByRules(text: string, levelHint?: Level): { measure: CountMeasure; level: Level | null } | null {
  const t = text.trim();
  const src = sourceOf(t);
  if (!src) return null;
  const level = levelFromText(t);
  const period = level ?? levelHint ?? "week";
  let agg: Agg = "count";
  let field: string | undefined;
  let target: number | null;
  if (src.source === "expense") {
    const money = moneyOf(t);
    if (money !== null) {
      agg = "sum";
      target = money;
    } else target = countOf(t);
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
  const atMost = /이하|아래|안\s*넘|넘지|미만|이내|까지만|줄이/.test(t);
  const measure: CountMeasure = { source: src.source, ...(src.filter ? { filter: src.filter } : {}), agg, ...(field ? { field } : {}), period, target, ...(atMost ? { direction: "atMost" as const } : {}) };
  return { measure, level };
}

/** 초안: 규칙 → 모델 → check. 모델이 틀린 모양을 주면 check */
export async function draftMeasure(text: string, o: { level?: Level; model?: MeasureModel | null } = {}): Promise<Draft> {
  const r = draftByRules(text, o.level);
  if (r) return { measure: r.measure, explain: explain(r.measure), by: "rule", level: r.level };
  const level = levelFromText(text);
  if (o.model) {
    try {
      const raw = await o.model.draft(text, level ?? o.level ?? "week");
      if (raw) {
        const m = checkMeasure(raw);
        return { measure: m, explain: explain(m), by: "model", level };
      }
    } catch {
      // 모델 실패·틀린 모양은 check 로
    }
  }
  const check: CheckMeasure = { source: "check" };
  return { measure: check, explain: explain(check), by: "none", level };
}
