// 운동 기록(U23): 레지스트리 정의(러닝·웨이트·몸·그 밖 「운동 한 번」), 웨이트 세트(종목·무게·횟수), 주 운동 횟수.
// 줄 하나(rec_workout)의 읽기·쓰기·ext_id·한 줄(source_line_id)은 RecordStore 가 레지스트리 정의로 하고, 여기는 세트와 셈만 더한다.
//
// 칸은 나날로그 workout spec(모모 apps/web/src/nanalog/lib/workout/spec.ts)을 같은 뜻으로 옮겼다:
//  - 러닝 탭: 날짜·거리(km → distance_m, m)·시간(duration → duration_s, 초)·페이스(적은 글 — 없으면 시간÷거리로 계산)·심박수·케이던스·
//    장소(실내·실외 → indoor·outdoor)·평균 보폭·수직 비율·수직 진폭·지면 접촉·메모(→ note).
//  - 체성분 탭(→ kind body 「몸」): 날짜·체중·골격근량·체지방량·체지방률·내장지방 레벨·측정 기계.
//  - 웨이트 탭: 날짜·제목·태그·비고(→ note)·본문 문서 → 본문 대신 세트 표(rec_workout_sets — frame 기록 회의 1).
//  - 그 밖(other): 러닝·웨이트 밖 운동 「운동 한 번」(수영·자전거·걷기 …). title 에 운동 이름.
// 종류마다 다른 숫자 칸은 metrics_json 안(레지스트리 json 칸)에 둔다 — 종류가 늘어도 표를 바꾸지 않게.
import type { DatabaseSync } from "node:sqlite";
import type { Repo } from "../db/repo.ts";
import type { EventBus } from "../events/bus.ts";
import { t } from "../i18n.ts";
import { type FieldDef, fld, koLabelOf, labeled, type RecordAppDef, withUnit } from "./registry.ts";
import { isIsoDate, RecordError, type RecordInput, type RecordStore, type RecordValue } from "./store.ts";

export const WORKOUT_APP_NAME = "workout";

export type WorkoutKind = "run" | "weight" | "body" | "other";
export const WORKOUT_KINDS: { value: WorkoutKind; label: string }[] = [
  labeled({ value: "run" as WorkoutKind }, "coreWork.recordsWkRun"),
  labeled({ value: "weight" as WorkoutKind }, "coreWork.recordsWkWeight"),
  labeled({ value: "body" as WorkoutKind }, "coreWork.recordsWkBody"),
  labeled({ value: "other" as WorkoutKind }, "coreWork.recordsWkOther"),
];
/** 주 운동 횟수에 세는 종류 — 몸(체성분 측정)은 운동한 것이 아니라 뺀다 */
export const COUNTED_KINDS: WorkoutKind[] = ["run", "weight", "other"];
/** 세트를 붙일 수 있는 종류 */
export const SET_KINDS: WorkoutKind[] = ["weight", "other"];

export const WORKOUT_SOURCES = [
  labeled({ value: "manual" }, "coreWork.recordsWsManual"),
  labeled({ value: "health" }, "coreWork.recordsWsHealth"),
  { value: "garmin", label: "Garmin" },
  labeled({ value: "import" }, "coreWork.recordsWsImport"),
];

/** 나날로그 체성분 「측정 기계」 값 — 고르기 도움만(다른 값도 받음) */
// i18n-ignore — 기계 이름(고르기 도움 값, 저장되는 글)
export const BODY_DEVICES = ["인바디 270", "인바디 H30"];

const M = "metrics_json";
// 화면 이름(label)은 getter 라 펼쳐 옮기지 않고 json 만 단다
const metric = (f: FieldDef): FieldDef => Object.assign(f, { json: M });

/** 1km 에 걸린 초 → `6'05"/km`(나날로그 fmtPace 와 같은 꼴) */
export function fmtPace(secPerKm: number | null): string {
  if (secPerKm == null || !Number.isFinite(secPerKm) || secPerKm <= 0) return "";
  const t = Math.round(secPerKm);
  return `${Math.floor(t / 60)}'${String(t % 60).padStart(2, "0")}"/km`;
}

/** 거리(m)·시간(초) → 1km 당 초. 둘 중 하나라도 없거나 0 이면 null */
export function paceSecPerKm(distanceM: unknown, durationS: unknown): number | null {
  if (typeof distanceM !== "number" || typeof durationS !== "number" || distanceM <= 0 || durationS <= 0) return null;
  return Math.round((durationS / (distanceM / 1000)) * 10) / 10;
}

export const WORKOUT_APP: RecordAppDef = labeled<Omit<RecordAppDef, "label">>({
  app: WORKOUT_APP_NAME,
  icon: "dumbbell",
  table: "rec_workout",
  dateField: "date",
  titleField: "title",
  fields: [
    fld({ key: "date", col: "date", type: "date", required: true }, "coreWork.recordsFDate"),
    fld({ key: "kind", col: "kind", type: "select", required: true, options: WORKOUT_KINDS }, "coreWork.recordsFKind"),
    fld({ key: "title", col: "title", type: "text" }, "coreWork.recordsFTitle"),
    metric(fld({ key: "startTime", col: "start_time", type: "time" }, "coreWork.recordsFStartTime")),
    fld({ key: "distanceM", col: "distance_m", type: "number", unit: "m", summable: true }, "coreWork.recordsFDistance"),
    withUnit(fld({ key: "durationS", col: "duration_s", type: "duration", summable: true }, "coreWork.recordsFDuration"), "coreWork.recordsUnitSec"),
    // 러닝(나날로그 러닝 탭)
    metric(fld({ key: "pace", col: "pace", type: "text" }, "coreWork.recordsFPace")),
    metric(fld({ key: "hr", col: "hr", type: "number", unit: "BPM" }, "coreWork.recordsFHr")),
    metric(fld({ key: "cadence", col: "cadence", type: "number", unit: "SPM" }, "coreWork.recordsFCadence")),
    metric(
      fld(
        {
          key: "place",
          col: "place",
          type: "select",
          options: [labeled({ value: "indoor" }, "coreWork.recordsOptIndoor"), labeled({ value: "outdoor" }, "coreWork.recordsOptOutdoor")],
        },
        "coreWork.recordsFPlace",
      ),
    ),
    metric(fld({ key: "strideM", col: "stride_m", type: "number", unit: "m" }, "coreWork.recordsFStride")),
    metric(fld({ key: "vratioPct", col: "vratio_pct", type: "number", unit: "%" }, "coreWork.recordsFVratio")),
    metric(fld({ key: "voscCm", col: "vosc_cm", type: "number", unit: "cm" }, "coreWork.recordsFVosc")),
    metric(fld({ key: "gctMs", col: "gct_ms", type: "number", unit: "ms" }, "coreWork.recordsFGct")),
    // 건강 앱·Garmin 이 주는 것
    metric(fld({ key: "energyKcal", col: "energy_kcal", type: "number", unit: "kcal", summable: true }, "coreWork.recordsFKcal")),
    // 몸(나날로그 체성분 탭)
    metric(fld({ key: "weightKg", col: "weight_kg", type: "number", unit: "kg" }, "coreWork.recordsFWeightKg")),
    metric(fld({ key: "muscleKg", col: "muscle_kg", type: "number", unit: "kg" }, "coreWork.recordsFMuscleKg")),
    metric(fld({ key: "fatKg", col: "fat_kg", type: "number", unit: "kg" }, "coreWork.recordsFFatKg")),
    metric(fld({ key: "fatPct", col: "fat_pct", type: "number", unit: "%" }, "coreWork.recordsFFatPct")),
    metric(fld({ key: "visceral", col: "visceral", type: "number" }, "coreWork.recordsFVisceral")),
    metric(fld({ key: "device", col: "device", type: "text", suggestions: BODY_DEVICES }, "coreWork.recordsFDevice")),
    // 공통
    fld({ key: "tags", col: "tags", type: "list" }, "coreWork.recordsFTags"),
    fld({ key: "note", col: "note", type: "longtext" }, "coreWork.recordsFNote"),
    fld({ key: "source", col: "source", type: "select", options: WORKOUT_SOURCES, default: "manual" }, "coreWork.recordsFSource"),
  ],
  derived: ["distanceKm", "paceSecPerKm", "paceLabel"],
  derive(row) {
    const pace = paceSecPerKm(row.distanceM, row.durationS);
    const written = typeof row.pace === "string" ? row.pace.trim() : "";
    return {
      distanceKm: typeof row.distanceM === "number" ? Math.round(row.distanceM) / 1000 : null,
      paceSecPerKm: pace,
      // 나날로그 runPace: 적힌 글이 있으면 그대로, 없으면 시간÷거리
      paceLabel: written || fmtPace(pace),
    };
  },
}, "coreWork.recordsAppWorkout");

export interface WorkoutSet {
  seq: number;
  exercise: string;
  weightKg: number | null;
  reps: number | null;
  note: string;
}

export interface SetInput {
  exercise?: unknown;
  weightKg?: unknown;
  reps?: unknown;
  note?: unknown;
}

/** 운동 줄(RecordRow 칸 그대로) + 세트(순서대로) */
export interface WorkoutRow {
  id: number;
  sourceLineId: number | null;
  extId: string | null;
  createdAt: string;
  updatedAt: string;
  sets: WorkoutSet[];
  [key: string]: RecordValue | WorkoutSet[];
}

export interface WeekCount {
  /** 그 주 월요일·일요일(한국 날짜) */
  from: string;
  to: string;
  /** 센 운동 수(COUNTED_KINDS — 몸 빼고) */
  count: number;
  /** 운동한 날 수 */
  days: number;
  byKind: Record<WorkoutKind, number>;
}

const MAX_SETS = 200;

/** Date → 한국 날짜(YYYY-MM-DD). 한국은 서머타임이 없어 +9시간 고정 */
export function kstDate(d: Date): string {
  return new Date(d.getTime() + 9 * 3_600_000).toISOString().slice(0, 10);
}

/** Date → 한국 시각(HH:MM) */
export function kstTime(d: Date): string {
  return new Date(d.getTime() + 9 * 3_600_000).toISOString().slice(11, 16);
}

/** 그 날이 든 주(월~일)의 첫날·끝날 */
export function weekRange(date: string): { from: string; to: string } {
  if (!isIsoDate(date)) throw new RecordError("invalid", t("coreWork.recordsErrDate"));
  const d = new Date(`${date}T00:00:00Z`);
  const back = (d.getUTCDay() + 6) % 7; // 월요일이면 0
  const from = new Date(d.getTime() - back * 86_400_000);
  const to = new Date(from.getTime() + 6 * 86_400_000);
  return { from: from.toISOString().slice(0, 10), to: to.toISOString().slice(0, 10) };
}

const numOrNull = (v: unknown, what: string, problems: string[], int = false): number | null => {
  if (v === undefined || v === null || (typeof v === "string" && v.trim() === "")) return null;
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v.replace(/(kg|회|번|reps?)$/i, "").replace(/[,\s]/g, "")) : NaN;
  if (!Number.isFinite(n) || n < 0 || (int && !Number.isInteger(n))) {
    problems.push(int ? t("coreWork.recordsErrNonNegInt", { what }) : t("coreWork.recordsErrNonNegNum", { what }));
    return null;
  }
  return n;
};

/** 세트 입력 검사 → 순서대로 seq 1.. 을 붙인 세트. 틀리면 RecordError(invalid) */
export function checkSets(raw: unknown): WorkoutSet[] {
  if (!Array.isArray(raw)) throw new RecordError("invalid", t("coreWork.recordsErrSetsList"));
  if (raw.length > MAX_SETS) throw new RecordError("invalid", t("coreWork.recordsErrSetsMax", { max: MAX_SETS }));
  const problems: string[] = [];
  const out = raw.map((s: unknown, i): WorkoutSet => {
    const at = t("coreWork.recordsSetAt", { n: i + 1 });
    const o = (typeof s === "object" && s !== null && !Array.isArray(s) ? s : {}) as SetInput;
    for (const k of Object.keys(o)) if (!["exercise", "weightKg", "reps", "note"].includes(k)) problems.push(t("coreWork.recordsErrSetUnknown", { at, k }));
    const exercise = typeof o.exercise === "string" ? o.exercise.trim() : "";
    if (!exercise) problems.push(t("coreWork.recordsErrSetNoExercise", { at }));
    else if (exercise.length > 200) problems.push(t("coreWork.recordsErrSetExerciseLong", { at }));
    const note = o.note === undefined || o.note === null ? "" : typeof o.note === "string" ? o.note.trim() : (problems.push(t("coreWork.recordsErrSetNote", { at })), "");
    return {
      seq: i + 1,
      exercise,
      weightKg: numOrNull(o.weightKg, t("coreWork.recordsSetWeight", { at }), problems),
      reps: numOrNull(o.reps, t("coreWork.recordsSetReps", { at }), problems, true),
      note: note.slice(0, 1_000),
    };
  });
  if (problems.length) throw new RecordError("invalid", problems.join(" / "), problems);
  return out;
}

// ── 같은 운동 맞추기(H1-1) ─────────────────────────────
// 손·말로 적은 운동(ext_id 없음)과 워치·건강 앱이 보낸 운동(ext_id health:·garmin:)이 같은 한 번이면 두 줄로 두지 않고 한 줄에 맞춘다.
// 그러지 않으면 주 목표 「운동 N번」·「러닝 Nkm」(O-04 기록에서 저절로 셈)이 한 번 뛴 것을 두 번으로 센다.
// 맞음 판정(docs/open-items.md H1-1 기본값):
//  - 같은 날짜·같은 종류(kind)만. 몸(body)은 합치지 않는다.
//  - 러닝·운동 한 번(run·other): 거리가 둘 다 있으면 차이가 큰 쪽의 10% 안, 시간이 둘 다 있으면 20% 안. 한쪽이 비면 그 조건은 통과.
//  - 웨이트: 그날 상대편 웨이트 줄이 정확히 하나일 때만.
//  - 후보가 둘 이상이면 시작 시각이 가장 가까운 것 하나. 시작 시각이 없어 못 고르거나 가까운 정도가 같으면 합치지 않는다(새 줄).

/** 거리 차이 허용(큰 쪽 기준 비율) */
export const TWIN_DISTANCE_TOL = 0.1;
/** 시간 차이 허용(큰 쪽 기준 비율) */
export const TWIN_DURATION_TOL = 0.2;
/** 워치·건강 앱이 보낸 줄의 출처 */
export const IMPORTED_SOURCES = ["health", "garmin"] as const;

export interface TwinProbe {
  date: string;
  kind: string;
  distanceM?: number | null | undefined;
  durationS?: number | null | undefined;
  startTime?: string | null | undefined;
}

/** 찾을 쪽: manual = ext_id 없는(손·말로 적은) 줄 · imported = 워치·건강 앱이 보낸 줄 중 아직 손으로 적은 것과 맞추지 않은 것 */
export type TwinSide = "manual" | "imported";

const near = (a: number | null | undefined, b: number | null | undefined, tol: number): boolean => {
  if (typeof a !== "number" || typeof b !== "number") return true; // 한쪽이 비면 통과
  const big = Math.max(a, b);
  return big === 0 || Math.abs(a - b) / big <= tol;
};

const minutesOf = (t: unknown): number | null => {
  if (typeof t !== "string") return null;
  const m = /^(\d{2}):(\d{2})$/.exec(t);
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};

/**
 * 같은 운동 한 줄 찾기. 맞는 줄 번호, 없거나 못 고르면 null.
 * imported 쪽은 손으로 적은 줄과 이미 합쳐진 줄(source manual 로 남음)과 한 줄(record_lines)이 이미 맞춘 줄(parsed_json.matched)을 뺀다 — 두 번 맞추지 않게.
 */
export function findWorkoutTwin(db: DatabaseSync, probe: TwinProbe, side: TwinSide): number | null {
  if (!COUNTED_KINDS.includes(probe.kind as WorkoutKind)) return null; // 몸은 합치지 않음
  const sideSql =
    side === "manual"
      ? "ext_id IS NULL"
      : `ext_id IS NOT NULL AND source IN (${IMPORTED_SOURCES.map(() => "?").join(", ")})
         AND NOT EXISTS (SELECT 1 FROM record_lines l, json_each(CASE WHEN json_valid(l.parsed_json) THEN l.parsed_json ELSE '{}' END, '$.matched') m
                          WHERE l.status = 'applied' AND json_extract(m.value, '$.app') = '${WORKOUT_APP_NAME}' AND json_extract(m.value, '$.id') = rec_workout.id)`;
  const args: string[] = side === "manual" ? [] : [...IMPORTED_SOURCES];
  const rows = db
    .prepare(
      `SELECT id, distance_m, duration_s, json_extract(metrics_json, '$.start_time') AS start_time FROM rec_workout
        WHERE date = ? AND kind = ? AND ${sideSql} ORDER BY id`,
    )
    .all(probe.date, probe.kind, ...args) as { id: number; distance_m: number | null; duration_s: number | null; start_time: string | null }[];
  if (probe.kind === "weight") return rows.length === 1 ? rows[0]!.id : null;
  const fit = rows.filter((r) => near(r.distance_m, probe.distanceM, TWIN_DISTANCE_TOL) && near(r.duration_s, probe.durationS, TWIN_DURATION_TOL));
  if (fit.length <= 1) return fit[0]?.id ?? null;
  const at = minutesOf(probe.startTime);
  if (at === null) return null;
  const scored = fit.map((r) => ({ id: r.id, gap: minutesOf(r.start_time) }));
  if (scored.some((s) => s.gap === null)) return null;
  for (const s of scored) s.gap = Math.abs(s.gap! - at);
  scored.sort((a, b) => a.gap! - b.gap!);
  return scored[0]!.gap === scored[1]!.gap ? null : scored[0]!.id;
}

/** 한 줄이 이미 있던 워치 줄에 맞춘 것(되돌릴 때 채운 칸·세트만 비운다) */
export interface WorkoutMatch {
  app: typeof WORKOUT_APP_NAME;
  id: number;
  /** 비어 있어 이 한 줄 값으로 채운 칸 */
  filled: string[];
  /** 세트가 없던 줄에 세트를 붙였는지 */
  sets: boolean;
}

/** 운동 저장소: RecordStore(줄) + 세트 + 주 횟수 */
export class WorkoutStore {
  private readonly repo: Repo;
  private readonly records: RecordStore;
  private readonly bus: EventBus | undefined;

  constructor(repo: Repo, records: RecordStore, bus?: EventBus) {
    this.repo = repo;
    this.records = records;
    this.bus = bus;
  }

  private get db() {
    return this.repo.db;
  }

  sets(workoutId: number): WorkoutSet[] {
    return (
      this.db.prepare("SELECT seq, exercise, weight_kg, reps, note FROM rec_workout_sets WHERE workout_id = ? ORDER BY seq").all(workoutId) as Record<string, unknown>[]
    ).map((r) => ({
      seq: r.seq as number,
      exercise: r.exercise as string,
      weightKg: (r.weight_kg as number | null) ?? null,
      reps: (r.reps as number | null) ?? null,
      note: r.note as string,
    }));
  }

  get(id: number): WorkoutRow | undefined {
    const row = this.records.get(WORKOUT_APP_NAME, id);
    return row && { ...row, sets: this.sets(id) };
  }

  /** 운동 하나 + 세트(있으면) 만들기. 세트는 먼저 검사하고(틀리면 아무것도 안 만듦) 운동을 만든 뒤 넣는다 */
  create(input: RecordInput, opts: { sets?: unknown; actor?: string; extId?: unknown; sourceLineId?: unknown } = {}): WorkoutRow {
    const sets = opts.sets === undefined ? [] : checkSets(opts.sets);
    if (sets.length && !SET_KINDS.includes(input.kind as WorkoutKind) && !WORKOUT_KINDS.some((k) => (k.label === input.kind || koLabelOf(k) === input.kind) && SET_KINDS.includes(k.value)))
      throw new RecordError("invalid", t("coreWork.recordsErrSetKinds"));
    const row = this.records.create(WORKOUT_APP_NAME, input, opts);
    if (sets.length) this.writeSets(row.id, sets);
    return { ...row, sets: this.sets(row.id) };
  }

  /**
   * 한 줄 갈라 넣기의 운동 항목(H1-1 반대 방향): 워치·건강 앱 줄이 먼저 있으면 새 줄 대신 그 줄에 맞춘다.
   * 비어 있던 칸만 이 값으로 채우고(워치가 잰 값은 덮지 않음), 세트가 없던 줄이면 세트를 붙인다. 맞는 줄이 없으면 undefined.
   * 줄의 source_line_id 는 건드리지 않는다 — 그 한 줄을 되돌려도 워치 줄은 지워지지 않는다(채운 칸·세트만 비움).
   */
  mergeIntoImported(input: RecordInput, opts: { sets?: unknown; actor?: string } = {}): { row: WorkoutRow; match: WorkoutMatch } | undefined {
    let probe: Record<string, unknown>;
    try {
      probe = this.records.normalize(WORKOUT_APP_NAME, input);
    } catch (e) {
      if (e instanceof RecordError) return undefined; // 틀린 값은 create 가 제 오류로 알린다
      throw e;
    }
    const id = findWorkoutTwin(this.db, probe as unknown as TwinProbe, "imported");
    if (id === null) return undefined;
    const sets = opts.sets === undefined ? [] : checkSets(opts.sets);
    const { filled } = this.records.fillEmpty(WORKOUT_APP_NAME, id, input, { actor: opts.actor ?? "me" })!;
    let setsAdded = false;
    if (sets.length && SET_KINDS.includes(probe.kind as WorkoutKind) && this.sets(id).length === 0) {
      this.writeSets(id, sets);
      setsAdded = true;
    }
    return { row: this.get(id)!, match: { app: WORKOUT_APP_NAME, id, filled, sets: setsAdded } };
  }

  /** mergeIntoImported 되돌리기: 채운 칸을 비우고 붙인 세트를 뗀다. 줄이 이미 없으면 false */
  unmerge(m: WorkoutMatch, actor = "me"): boolean {
    if (!this.records.get(WORKOUT_APP_NAME, m.id)) return false;
    if (m.filled.length) this.records.update(WORKOUT_APP_NAME, m.id, Object.fromEntries(m.filled.map((k) => [k, null])), { actor });
    if (m.sets) this.setSets(m.id, [], actor);
    return true;
  }

  /** 세트를 통째로 바꾼다(준 순서 = seq). 운동이 없으면 undefined */
  setSets(workoutId: number, raw: unknown, actor = "me"): WorkoutRow | undefined {
    const row = this.records.get(WORKOUT_APP_NAME, workoutId);
    if (!row) return undefined;
    const sets = checkSets(raw);
    if (sets.length && !SET_KINDS.includes(row.kind as WorkoutKind)) throw new RecordError("invalid", t("coreWork.recordsErrSetKinds"));
    this.writeSets(workoutId, sets);
    this.db.prepare("UPDATE rec_workout SET updated_at = ? WHERE id = ?").run(new Date().toISOString(), workoutId);
    this.repo.audit(actor, "records.updated", `${WORKOUT_APP_NAME}:${workoutId}`, { app: WORKOUT_APP_NAME, id: workoutId, fields: ["sets"], sets: sets.length });
    this.bus?.publish("records.changed", { app: WORKOUT_APP_NAME, id: workoutId, op: "updated" });
    return this.get(workoutId);
  }

  private writeSets(workoutId: number, sets: WorkoutSet[]): void {
    this.db.exec("BEGIN");
    try {
      this.db.prepare("DELETE FROM rec_workout_sets WHERE workout_id = ?").run(workoutId);
      const ins = this.db.prepare("INSERT INTO rec_workout_sets (workout_id, seq, exercise, weight_kg, reps, note) VALUES (?, ?, ?, ?, ?, ?)");
      for (const s of sets) ins.run(workoutId, s.seq, s.exercise, s.weightKg, s.reps, s.note);
      this.db.exec("COMMIT");
    } catch (e) {
      this.db.exec("ROLLBACK");
      throw e;
    }
  }

  /**
   * 주 운동 횟수(계획 셈 「운동 횟수」 — U26). 그 날이 든 주 월~일(한국 날짜)에 적힌 운동 수.
   * 러닝·웨이트·운동 한 번(other)을 세고 몸(체성분 측정)은 뺀다. date 를 안 주면 now 의 한국 날짜.
   */
  weekCount(date?: string, now: Date = new Date()): WeekCount {
    const { from, to } = weekRange(date ?? kstDate(now));
    const rows = this.db
      .prepare(
        `SELECT kind, COUNT(*) AS n FROM rec_workout
          WHERE date >= ? AND date <= ? AND kind IN (${COUNTED_KINDS.map(() => "?").join(", ")}) GROUP BY kind`,
      )
      .all(from, to, ...COUNTED_KINDS) as { kind: WorkoutKind; n: number }[];
    const byKind: Record<WorkoutKind, number> = { run: 0, weight: 0, body: 0, other: 0 };
    for (const r of rows) byKind[r.kind] = r.n;
    const days = (
      this.db
        .prepare(`SELECT COUNT(DISTINCT date) AS d FROM rec_workout WHERE date >= ? AND date <= ? AND kind IN (${COUNTED_KINDS.map(() => "?").join(", ")})`)
        .get(from, to, ...COUNTED_KINDS) as { d: number }
    ).d;
    return { from, to, count: rows.reduce((a, r) => a + r.n, 0), days, byKind };
  }
}
