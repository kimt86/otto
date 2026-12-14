// 몸 렌즈의 셈(U38 운동 셈을 D2-4 에서 렌즈 폴더로 옮김 — 화면부는 버리고 셈만. 모모 nanalog lib workout 의 페이스·시간·세트 셈을 OTTO 칸에 맞춰 다시 씀).
// 운동 한 번 = 기록 한 줄(kind: weight·run·body·other). 웨이트는 종목·세트(rec_workout_sets), 러닝은 거리(distanceM, m)·시간(durationS, 초)·페이스.
import type { Row } from "../../model.ts";
import type { WorkoutSetData } from "../../records-api.ts";
import { t } from "../../../i18n.ts";

export type WorkoutKind = "weight" | "run" | "body" | "other";
/** 탭 순서 — 웨이트·러닝·몸·그 밖 */
const kindTab = (id: WorkoutKind, label: "bodyTabWeight" | "bodyTabRun" | "bodyTabBody" | "bodyTabOther", add: "bodyAddWeight" | "bodyAddRun" | "bodyAddBody" | "bodyAddOther") => ({
  id,
  get label() {
    return t(`records.${label}`);
  },
  get add() {
    return t(`records.${add}`);
  },
});
export const KIND_TABS: { id: WorkoutKind; label: string; add: string }[] = [
  kindTab("weight", "bodyTabWeight", "bodyAddWeight"),
  kindTab("run", "bodyTabRun", "bodyAddRun"),
  kindTab("body", "bodyTabBody", "bodyAddBody"),
  kindTab("other", "bodyTabOther", "bodyAddOther"),
];
export const kindTabOf = (s: string | undefined): WorkoutKind => KIND_TABS.find((x) => x.id === s)?.id ?? "weight";

export const str = (r: Row, k: string) => String(r.values[k] ?? "");
export const numOf = (r: Row, k: string): number | null => {
  const v = r.values[k];
  return typeof v === "number" && Number.isFinite(v) ? v : null;
};
/** 줄의 종류(모르는 값은 그 밖) */
export const kindOf = (r: Row): WorkoutKind => {
  const k = str(r, "kind");
  return k === "weight" || k === "run" || k === "body" ? k : "other";
};

/** 최신 먼저 — 날짜, 같으면 나중에 만든 것 */
export function newestFirst(a: Row, b: Row): number {
  const [ad, bd] = [str(a, "date"), str(b, "date")];
  if (ad !== bd) return !ad ? 1 : !bd ? -1 : ad < bd ? 1 : -1;
  return Number(b.id) - Number(a.id);
}
export const ofKind = (rows: Row[], kind: WorkoutKind) => rows.filter((r) => kindOf(r) === kind).sort(newestFirst);

// ── 러닝: 시간·페이스 ──

/** 시간 글 → 초. `1:02:05` · `45:30` · 분만(`45` = 45분) · 비면 [null, null], 못 읽으면 [null, 까닭] (core store.ts parseDuration 과 같은 뜻) */
export function parseDurationText(text: string): [number | null, string | null] {
  const v = text.trim();
  if (!v) return [null, null];
  if (/^\d+(\.\d+)?$/.test(v)) return [Math.round(Number(v) * 60), null];
  const m = /^(?:(\d+):)?(\d{1,2}):(\d{1,2})$/.exec(v);
  if (!m || Number(m[2]) > 59 || Number(m[3]) > 59) return [null, t("records.bodyDurationFormat")];
  return [Number(m[1] ?? 0) * 3600 + Number(m[2]) * 60 + Number(m[3]), null];
}

/** 초 → 1:02:05 · 45:30 */
export function fmtDur(sec: number | null): string {
  if (sec == null || !Number.isFinite(sec) || sec < 0) return "";
  const s = Math.round(sec);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = String(s % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${r}` : `${m}:${r}`;
}

/** 1km 에 걸린 초 → `6'05"/km`(core fmtPace 와 같은 꼴). 못 셈이면 '' */
export function fmtPace(secPerKm: number | null): string {
  if (secPerKm == null || !Number.isFinite(secPerKm) || secPerKm <= 0) return "";
  const t = Math.round(secPerKm);
  return `${Math.floor(t / 60)}'${String(t % 60).padStart(2, "0")}"/km`;
}

/** 거리(km)·시간(초) → 1km 당 초. 둘 중 하나라도 없거나 0 이면 null */
export function paceOf(km: number | null, sec: number | null): number | null {
  if (km == null || sec == null || km <= 0 || sec <= 0) return null;
  return sec / km;
}

/** 거리 m → km 글(소수 둘까지, 끝 0 뺌) */
export const fmtKm = (m: number | null) => (m == null ? "" : `${Number((m / 1000).toFixed(2))}km`);

/** 러닝 줄의 페이스 글 — 적힌 글이 있으면 그대로, 없으면 서버가 계산한 paceLabel, 그것도 없으면 거리·시간으로 계산 */
export function runPace(r: Row): string {
  const written = str(r, "pace").trim();
  if (written) return written;
  const label = str(r, "paceLabel").trim();
  if (label) return label;
  const m = numOf(r, "distanceM");
  return fmtPace(paceOf(m == null ? null : m / 1000, numOf(r, "durationS")));
}

// ── 웨이트: 종목·세트 ──

/** 화면에서 고치는 세트 한 개(무게·횟수는 아직 안 적었으면 null) */
export interface SetDraft {
  exercise: string;
  weightKg: number | null;
  reps: number | null;
  note: string;
}
export const blankSet = (exercise = ""): SetDraft => ({ exercise, weightKg: null, reps: null, note: "" });

/** 세트 더하기 — 마지막 세트의 종목·무게·횟수를 이어 받는다(같은 종목 세트를 빨리 늘리려고). 비었으면 빈 세트 */
export function addSet(sets: SetDraft[]): SetDraft[] {
  const last = sets.at(-1);
  return [...sets, last ? { ...last, note: "" } : blankSet()];
}
/** 세트 고치기 */
export const patchSet = (sets: SetDraft[], i: number, p: Partial<SetDraft>): SetDraft[] => sets.map((s, j) => (j === i ? { ...s, ...p } : s));
/** 세트 빼기 */
export const dropSet = (sets: SetDraft[], i: number): SetDraft[] => sets.filter((_, j) => j !== i);

/** 서버에 보낼 세트 — 종목이 빈 줄은 뺀다(순서 그대로, seq 는 서버가 붙임) */
export function setsPayload(sets: SetDraft[]): WorkoutSetData[] {
  return sets.filter((s) => s.exercise.trim()).map((s) => ({ exercise: s.exercise.trim(), weightKg: s.weightKg, reps: s.reps, note: s.note.trim() }));
}

/** 서버 세트 → 화면 세트 */
export const draftsOf = (sets: WorkoutSetData[]): SetDraft[] => sets.map((s) => ({ exercise: s.exercise, weightKg: s.weightKg ?? null, reps: s.reps ?? null, note: s.note ?? "" }));

/** 웨이트 입력 검사 */
export function weightErrors(date: string, sets: SetDraft[]): string[] {
  const errs: string[] = [];
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) errs.push(t("records.bodyPickDate"));
  if (setsPayload(sets).length === 0) errs.push(t("records.bodyNeedSet"));
  if (sets.some((s) => !s.exercise.trim() && (s.weightKg != null || s.reps != null))) errs.push(t("records.bodySetNeedsExercise"));
  return errs;
}

/** 종목마다 묶어 한 줄 요약 — 「벤치프레스 3세트 60kg×10」(무게·횟수가 같으면 한 번만, 다르면 앞의 둘 + …) */
export function setsSummary(sets: WorkoutSetData[]): string[] {
  const by = new Map<string, WorkoutSetData[]>();
  for (const s of sets) by.set(s.exercise, [...(by.get(s.exercise) ?? []), s]);
  return [...by].map(([name, ss]) => {
    const cells = ss.map((s) => (s.weightKg != null || s.reps != null ? `${s.weightKg != null ? `${s.weightKg}kg` : ""}${s.reps != null ? `×${s.reps}` : ""}` : "")).filter(Boolean);
    const uniq = [...new Set(cells)];
    const shown = uniq.length > 2 ? `${uniq.slice(0, 2).join(", ")} …` : uniq.join(", ");
    return `${t("records.bodySetsOf", { name, count: ss.length })}${shown ? ` ${shown}` : ""}`;
  });
}

/** 총 볼륨(무게×횟수 합, kg) — 무게·횟수가 둘 다 있는 세트만 */
export const volumeKg = (sets: WorkoutSetData[]) => sets.reduce((a, s) => (s.weightKg != null && s.reps != null ? a + s.weightKg * s.reps : a), 0);

// ── 몸·이번 주 ──

/** 몸 재기 줄 한 줄 요약 — 「체중 71.2kg, 골격근 33kg, 체지방률 18%」 */
export function bodyLine(r: Row): string {
  const bits: [string, string, string][] = [
    [t("records.bodyWeight"), "weightKg", "kg"],
    [t("records.bodyMuscle"), "muscleKg", "kg"],
    [t("records.bodyFatPct"), "fatPct", "%"],
  ];
  return bits.flatMap(([n, k, u]) => (numOf(r, k) != null ? [`${n} ${numOf(r, k)}${u}`] : [])).join(", ");
}
/** 체중 변화 — 바로 앞(더 옛) 재기와의 차이(kg, 소수 첫째). 없으면 null */
export function weightDelta(rowsNewestFirst: Row[], i: number): number | null {
  const now = numOf(rowsNewestFirst[i]!, "weightKg");
  const prev = rowsNewestFirst.slice(i + 1).map((r) => numOf(r, "weightKg")).find((v) => v != null) ?? null;
  return now == null || prev == null ? null : Math.round((now - prev) * 10) / 10;
}

/** 그 날이 든 주(월~일) 첫날·끝날 — core weekRange 와 같다 */
export function weekRange(date: string): { from: string; to: string } {
  const d = new Date(`${date}T00:00:00Z`);
  const back = (d.getUTCDay() + 6) % 7;
  const from = new Date(d.getTime() - back * 86_400_000);
  const to = new Date(from.getTime() + 6 * 86_400_000);
  return { from: from.toISOString().slice(0, 10), to: to.toISOString().slice(0, 10) };
}
/** 이번 주 운동 횟수(몸 빼고 — core COUNTED_KINDS 와 같다) */
export function weekCount(rows: Row[], today: string): number {
  const { from, to } = weekRange(today);
  return rows.filter((r) => kindOf(r) !== "body" && str(r, "date") >= from && str(r, "date") <= to).length;
}

// ── 몸 렌즈(D2-4) ──

/** 가져온 기록(워치·건강 앱) — 줄에 caption 「워치에서」 */
export const fromWatch = (r: Row) => ["health", "garmin", "import"].includes(str(r, "source"));

/** 1km 당 초 → 6′26″/km(줄 조판용 프라임 기호) */
export function primePace(secPerKm: number | null): string {
  if (secPerKm == null || !Number.isFinite(secPerKm) || secPerKm <= 0) return "";
  const t = Math.round(secPerKm);
  return `${Math.floor(t / 60)}′${String(t % 60).padStart(2, "0")}″/km`;
}

/** 거리 m → 5.0(소수 하나, km 없이) */
export const kmOne = (m: number | null) => (m == null ? "" : (m / 1000).toFixed(1));

/** 러닝 줄 글 — 「달리기 5.0km · 32:10 · 6′26″/km」 */
export function runLine(r: Row): string {
  const m = numOf(r, "distanceM");
  const s = numOf(r, "durationS");
  const pace = primePace(paceOf(m == null ? null : m / 1000, s)) || runPace(r).replace(/'/g, "′").replace(/"/g, "″");
  return [`${t("records.bodyRunWord")}${m != null ? ` ${kmOne(m)}km` : ""}`, fmtDur(s), pace].filter(Boolean).join(" · ");
}

/** 몸 렌즈 한 줄의 제목 */
export function bodyTitle(r: Row): string {
  const k = kindOf(r);
  if (k === "run") return runLine(r);
  if (k === "body") return bodyLine(r).replace(/, /g, " · ") || t("records.bodyAddBody");
  const title = str(r, "title").trim();
  if (k === "weight") return title ? `${t("records.bodyTabWeight")} · ${title}` : t("records.bodyTabWeight");
  return title || t("records.bodyWorkout");
}

const dayAfter = (from: string, i: number) => new Date(new Date(`${from}T00:00:00Z`).getTime() + i * 86_400_000).toISOString().slice(0, 10);

/** 목표가 세는 줄인가 — 목표의 filter(예: kind run) 칸이 모두 같으면 */
export const matchesFilter = (filter: Record<string, string> | undefined) => (r: Row) => !filter || Object.entries(filter).every(([k, v]) => str(r, k) === v);

/** 그 주(월~일) 날마다 운동했나(몸 재기 빼고). only 를 주면 그것에 드는 줄만 */
export function weekDots(rows: Row[], today: string, only: (r: Row) => boolean = () => true): boolean[] {
  const { from } = weekRange(today);
  return Array.from({ length: 7 }, (_, i) => dayAfter(from, i)).map((d) => rows.some((r) => kindOf(r) !== "body" && str(r, "date") === d && only(r)));
}

/** 오늘이 그 주 몇째 칸(월 0 … 일 6) */
export const weekIndex = (today: string) => (new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7;

/** 최근 count 번 달린 거리(km, 옛것 → 새것) */
export function runSeries(rows: Row[], count = 12): { date: string; km: number }[] {
  return rows
    .filter((r) => kindOf(r) === "run" && numOf(r, "distanceM") != null && str(r, "date"))
    .sort((a, b) => -newestFirst(a, b))
    .slice(-count)
    .map((r) => ({ date: str(r, "date"), km: numOf(r, "distanceM")! / 1000 }));
}

/** 체중 재기(kg, 옛것 → 새것) */
export function weightSeries(rows: Row[]): { date: string; kg: number }[] {
  return rows
    .filter((r) => numOf(r, "weightKg") != null && str(r, "date"))
    .sort((a, b) => -newestFirst(a, b))
    .map((r) => ({ date: str(r, "date"), kg: numOf(r, "weightKg")! }));
}

export interface LiftTop {
  exercise: string;
  /** 가장 최근 그 종목을 한 날 */
  date: string;
  /** 그날 가장 무거운 세트 */
  weightKg: number | null;
  reps: number | null;
  /** 그 앞 번보다 늘어난 무게(kg, 앞 번이 없으면 null) */
  delta: number | null;
}

/** 웨이트 종목별 최근 무게 — 운동과 그 세트에서. 종목은 최근에 한 순서 */
export function latestLifts(workouts: { date: string; sets: WorkoutSetData[] }[]): LiftTop[] {
  const sorted = [...workouts].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  const seen = new Map<string, LiftTop>();
  const prevOf = new Map<string, number | null>();
  for (const w of sorted) {
    const by = new Map<string, WorkoutSetData[]>();
    for (const s of w.sets) by.set(s.exercise, [...(by.get(s.exercise) ?? []), s]);
    for (const [ex, ss] of by) {
      const top = ss.reduce((m, s) => ((s.weightKg ?? -1) > (m.weightKg ?? -1) ? s : m), ss[0]!);
      if (!seen.has(ex)) seen.set(ex, { exercise: ex, date: w.date, weightKg: top.weightKg ?? null, reps: top.reps ?? null, delta: null });
      else if (!prevOf.has(ex)) prevOf.set(ex, top.weightKg ?? null);
    }
  }
  return [...seen.values()].map((l) => {
    const p = prevOf.get(l.exercise);
    return { ...l, delta: p == null || l.weightKg == null ? null : Math.round((l.weightKg - p) * 10) / 10 };
  });
}
