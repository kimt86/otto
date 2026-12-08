// 운동 화면의 작은 셈(U38 — 모모 nanalog lib workout 의 페이스·시간·세트 셈을 OTTO 칸에 맞춰 다시 씀). 화면에서 떼어 시험한다.
// 운동 한 번 = 기록 한 줄(kind: weight·run·body·other). 웨이트는 종목·세트(rec_workout_sets), 러닝은 거리(distanceM, m)·시간(durationS, 초)·페이스.
import type { Row } from "../model.ts";
import type { WorkoutSetData } from "../records-api.ts";

export type WorkoutKind = "weight" | "run" | "body" | "other";
/** 탭 순서 — 웨이트·러닝·몸·그 밖 */
export const KIND_TABS: { id: WorkoutKind; label: string; add: string }[] = [
  { id: "weight", label: "웨이트", add: "새 웨이트" },
  { id: "run", label: "러닝", add: "새 러닝" },
  { id: "body", label: "몸", add: "몸 재기" },
  { id: "other", label: "그 밖", add: "새 운동" },
];
export const kindTabOf = (s: string | undefined): WorkoutKind => KIND_TABS.find((t) => t.id === s)?.id ?? "weight";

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
  const t = text.trim();
  if (!t) return [null, null];
  if (/^\d+(\.\d+)?$/.test(t)) return [Math.round(Number(t) * 60), null];
  const m = /^(?:(\d+):)?(\d{1,2}):(\d{1,2})$/.exec(t);
  if (!m || Number(m[2]) > 59 || Number(m[3]) > 59) return [null, "시간은 시:분:초 · 분:초 · 분으로 적어 주세요"];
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
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) errs.push("날짜를 골라 주세요");
  if (setsPayload(sets).length === 0) errs.push("세트를 하나 이상 적어 주세요(종목이 있어야 해요)");
  if (sets.some((s) => !s.exercise.trim() && (s.weightKg != null || s.reps != null))) errs.push("무게·횟수만 적은 세트에 종목을 적어 주세요");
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
    return `${name} ${ss.length}세트${shown ? ` ${shown}` : ""}`;
  });
}

/** 총 볼륨(무게×횟수 합, kg) — 무게·횟수가 둘 다 있는 세트만 */
export const volumeKg = (sets: WorkoutSetData[]) => sets.reduce((a, s) => (s.weightKg != null && s.reps != null ? a + s.weightKg * s.reps : a), 0);

// ── 몸·이번 주 ──

/** 몸 재기 줄 한 줄 요약 — 「체중 71.2kg, 골격근 33kg, 체지방률 18%」 */
export function bodyLine(r: Row): string {
  const bits: [string, string, string][] = [["체중", "weightKg", "kg"], ["골격근", "muscleKg", "kg"], ["체지방률", "fatPct", "%"]];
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
