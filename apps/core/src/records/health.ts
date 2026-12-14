// 운동 자동 가져오기 입구(U23, O-16): Apple 건강 단축어와 Garmin 이 보낸 운동을 POST /ingest/health(machine 리스너)로 받는다.
// 형식은 JSON 한 가지(docs/health-ingest.md). 운동마다 ext_id = "<source>:<보낸 쪽 id>" 로 넣거나 고쳐서 같은 운동을 몇 번 보내도 한 줄.
// 토큰은 Bearer 하나, kv 에는 sha256 해시만(값은 만들 때 한 번만 보여 준다).
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import type { Repo } from "../db/repo.ts";
import { t } from "../i18n.ts";
import { RecordError, type RecordInput, type RecordStore } from "./store.ts";
import { findWorkoutTwin, kstDate, kstTime, WORKOUT_APP_NAME, type TwinProbe, type WorkoutKind } from "./workout.ts";

/** kv 열쇠: 입구 토큰의 sha256(hex) */
export const HEALTH_TOKEN_KV = "health.ingest.token_sha256";
export const HEALTH_SOURCES = ["health", "garmin"] as const;
export type HealthSource = (typeof HEALTH_SOURCES)[number];
/** 한 번에 받는 운동 수 상한 */
export const MAX_WORKOUTS = 500;
/** 몸 크기 상한(바이트) */
export const MAX_BODY_BYTES = 1_000_000;

const sha = (s: string) => createHash("sha256").update(s).digest("hex");

/** 입구 토큰: 만들기(값은 한 번만)·지우기·확인 */
export class HealthToken {
  private readonly repo: Repo;
  constructor(repo: Repo) {
    this.repo = repo;
  }

  configured(): boolean {
    return !!this.repo.getKv(HEALTH_TOKEN_KV);
  }

  /** 새 토큰을 만들어 해시만 kv 에 두고 값을 돌려준다(옛 토큰은 바로 못 씀) */
  issue(actor = "me"): string {
    const token = `otto_h_${randomBytes(32).toString("base64url")}`;
    this.repo.setKv(HEALTH_TOKEN_KV, sha(token));
    this.repo.audit(actor, "health.token.issued", "health.ingest", {});
    return token;
  }

  revoke(actor = "me"): void {
    this.repo.db.prepare("DELETE FROM kv WHERE key = ?").run(HEALTH_TOKEN_KV);
    this.repo.audit(actor, "health.token.revoked", "health.ingest", {});
  }

  /** Authorization 머리 → 맞으면 true. 토큰을 만든 적이 없으면 늘 false */
  check(authorization: string | undefined): boolean {
    const want = this.repo.getKv(HEALTH_TOKEN_KV);
    if (!want || !authorization) return false;
    const m = /^Bearer\s+(\S+)\s*$/i.exec(authorization);
    if (!m) return false;
    const a = Buffer.from(sha(m[1]!), "hex");
    const b = Buffer.from(want, "hex");
    return a.length === b.length && timingSafeEqual(a, b);
  }
}

export interface IngestResult {
  source: HealthSource;
  received: number;
  created: number;
  updated: number;
  /** 손·말로 적은 같은 운동 줄에 맞춘 수(새 줄을 만들지 않음 — H1-1) */
  merged: number;
  failed: { id: string; problems: string[] }[];
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** 숫자 또는 숫자 글자("5.02") → 숫자. 없으면 undefined, 못 읽으면 NaN */
const num = (v: unknown): number | undefined => {
  if (v === undefined || v === null || v === "") return undefined;
  if (typeof v === "number") return v;
  if (typeof v === "string") return Number(v.replace(/[,\s]/g, ""));
  return NaN;
};

/**
 * 보낸 쪽 운동 이름 → 종류. Apple 건강(HKWorkoutActivityType 이름·단축어 글 「Running」「Outdoor Run」「Traditional Strength Training」)과
 * Garmin(activityType 「running」「treadmill_running」「strength_training」)을 같이 읽는다. 모르는 것은 other(「운동 한 번」).
 */
export function kindOfType(type: string): WorkoutKind {
  const t = type.toLowerCase();
  if (/run|러닝|달리기/.test(t)) return "run";
  if (/strength|weight|웨이트|근력/.test(t)) return "weight";
  return "other";
}

/** 러닝 장소: 실내(트레드밀·indoor)·실외(outdoor·trail·track). 모르면 비움 */
function placeOfType(type: string): "indoor" | "outdoor" | undefined {
  const t = type.toLowerCase();
  if (/indoor|treadmill|실내/.test(t)) return "indoor";
  if (/outdoor|trail|track|road|실외/.test(t)) return "outdoor";
  return undefined;
}

const KIND_SET = new Set<WorkoutKind>(["run", "weight", "body", "other"]);
const TOP_KEYS = new Set(["source", "workouts"]);
const ITEM_KEYS = new Set([
  "id",
  "type",
  "kind",
  "title",
  "start",
  "end",
  "durationS",
  "distanceM",
  "distanceKm",
  "energyKcal",
  "avgHr",
  "cadence",
  "note",
  "weightKg",
  "fatPct",
  "fatKg",
  "muscleKg",
]);

/** 운동 하나 → 레지스트리 칸. 틀리면 problems 를 채우고 undefined */
export function toWorkoutFields(w: Record<string, unknown>, source: HealthSource, problems: string[]): { extId: string; fields: RecordInput } | undefined {
  const id = typeof w.id === "string" || typeof w.id === "number" ? String(w.id).trim() : "";
  if (!id) problems.push(t("coreWork.recordsHErrIdEmpty"));
  else if (id.length > 200) problems.push(t("coreWork.recordsHErrIdLong"));
  for (const k of Object.keys(w)) if (!ITEM_KEYS.has(k)) problems.push(t("coreWork.recordsErrUnknownField", { k }));
  const start = typeof w.start === "string" ? new Date(w.start) : null;
  if (!start || Number.isNaN(start.getTime())) problems.push(t("coreWork.recordsHErrStart"));
  const end = typeof w.end === "string" ? new Date(w.end) : undefined;
  if (w.end !== undefined && (!end || Number.isNaN(end.getTime()))) problems.push(t("coreWork.recordsHErrEnd"));
  const type = typeof w.type === "string" ? w.type.trim().slice(0, 100) : "";
  let kind: WorkoutKind = kindOfType(type);
  if (w.kind !== undefined) {
    if (typeof w.kind === "string" && KIND_SET.has(w.kind as WorkoutKind)) kind = w.kind as WorkoutKind;
    else problems.push(t("coreWork.recordsHErrKind"));
  }
  const numbers: Record<string, number | undefined> = {};
  for (const k of ["durationS", "distanceM", "distanceKm", "energyKcal", "avgHr", "cadence", "weightKg", "fatPct", "fatKg", "muscleKg"]) {
    const n = num(w[k]);
    if (n !== undefined && (!Number.isFinite(n) || n < 0)) problems.push(t("coreWork.recordsErrNonNegNum", { what: k }));
    else numbers[k] = n;
  }
  if (problems.length || !start) return undefined;

  let durationS = numbers.durationS;
  if (durationS === undefined && end && end.getTime() > start.getTime()) durationS = Math.round((end.getTime() - start.getTime()) / 1000);
  const distanceM = numbers.distanceM ?? (numbers.distanceKm !== undefined ? Math.round(numbers.distanceKm * 1000 * 10) / 10 : undefined);
  const fields: RecordInput = {
    date: kstDate(start),
    kind,
    startTime: kstTime(start),
    source,
    title: typeof w.title === "string" && w.title.trim() ? w.title.trim() : type,
    ...(typeof w.note === "string" ? { note: w.note } : {}),
    ...(durationS !== undefined ? { durationS } : {}),
    ...(distanceM !== undefined ? { distanceM } : {}),
    ...(numbers.energyKcal !== undefined ? { energyKcal: numbers.energyKcal } : {}),
    ...(numbers.avgHr !== undefined ? { hr: numbers.avgHr } : {}),
    ...(numbers.cadence !== undefined ? { cadence: numbers.cadence } : {}),
    ...(numbers.weightKg !== undefined ? { weightKg: numbers.weightKg } : {}),
    ...(numbers.fatPct !== undefined ? { fatPct: numbers.fatPct } : {}),
    ...(numbers.fatKg !== undefined ? { fatKg: numbers.fatKg } : {}),
    ...(numbers.muscleKg !== undefined ? { muscleKg: numbers.muscleKg } : {}),
  };
  const place = kind === "run" ? placeOfType(type) : undefined;
  if (place) fields.place = place;
  return { extId: `${source}:${id}`, fields };
}

/**
 * 받은 몸 하나를 넣는다. 몸 꼴이 틀리면 RecordError(invalid — API 400), 운동 하나하나가 틀리면 failed 에 남기고 나머지는 넣는다.
 * 같은 운동(ext_id)이 이미 있으면 보낸 칸만 고친다(한 줄 그대로).
 * 처음 보는 운동이면 같은 날 손·말로 적은 같은 운동(findWorkoutTwin — 거리 10%·시간 20% 안, 웨이트는 그날 하나, 몸은 안 함)을 먼저 찾아
 * 있으면 새 줄 대신 그 줄에 ext_id 를 붙이고 빈 칸만 채운다(merged). 그렇게 합친 줄(source 가 manual 로 남음)은 다시 받아도 빈 칸만 채운다 —
 * 사용자가 적은 값을 워치 값으로 덮지 않는다(H1-1).
 */
export function ingestHealth(records: RecordStore, repo: Repo, body: unknown): IngestResult {
  if (!isObj(body)) throw new RecordError("invalid", t("coreWork.recordsHErrBodyObj"));
  const unknown = Object.keys(body).filter((k) => !TOP_KEYS.has(k));
  if (unknown.length) throw new RecordError("invalid", t("coreWork.recordsErrUnknownField", { k: unknown.join(", ") }));
  const source = (body.source ?? "health") as HealthSource;
  if (!HEALTH_SOURCES.includes(source)) throw new RecordError("invalid", t("coreWork.recordsHErrSource", { list: HEALTH_SOURCES.join("·") }));
  if (!Array.isArray(body.workouts)) throw new RecordError("invalid", t("coreWork.recordsHErrWorkouts"));
  if (body.workouts.length > MAX_WORKOUTS) throw new RecordError("invalid", t("coreWork.recordsHErrMax", { max: MAX_WORKOUTS }));
  const out: IngestResult = { source, received: body.workouts.length, created: 0, updated: 0, merged: 0, failed: [] };
  for (const [i, w] of body.workouts.entries()) {
    const problems: string[] = [];
    const label = isObj(w) && (typeof w.id === "string" || typeof w.id === "number") ? String(w.id).slice(0, 200) : `#${i + 1}`;
    const got = isObj(w) ? toWorkoutFields(w, source, problems) : (problems.push(t("coreWork.recordsHErrItemObj")), undefined);
    if (!got) {
      out.failed.push({ id: label, problems });
      continue;
    }
    try {
      const had = records.getByExtId(WORKOUT_APP_NAME, got.extId);
      if (had) {
        if (had.source === "manual") records.fillEmpty(WORKOUT_APP_NAME, had.id, got.fields, { actor: source });
        else records.update(WORKOUT_APP_NAME, had.id, got.fields, { actor: source });
        out.updated++;
        continue;
      }
      const twin = findWorkoutTwin(repo.db, got.fields as unknown as TwinProbe, "manual");
      if (twin !== null) {
        records.fillEmpty(WORKOUT_APP_NAME, twin, got.fields, { actor: source, extId: got.extId });
        out.merged++;
      } else {
        records.create(WORKOUT_APP_NAME, got.fields, { actor: source, extId: got.extId });
        out.created++;
      }
    } catch (e) {
      if (!(e instanceof RecordError)) throw e;
      out.failed.push({ id: label, problems: e.problems.length ? e.problems : [e.message] });
    }
  }
  repo.audit(source, "health.ingest", "health.ingest", { received: out.received, created: out.created, updated: out.updated, merged: out.merged, failed: out.failed.length });
  return out;
}
