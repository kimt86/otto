// 기록 공간의 데이터 층(U37a) — 모모 나날로그 공간은 lib(store/table·doc/store·google.ts)로 구글 시트·문서를 바로 불렀다.
// OTTO 는 기록 원본이 OTTO DB 라(O-15) 여기 한 곳에서 core API 만 부른다(구글·나날로그 lib 없음 — no-google.test.ts 가 본다).
//   GET    /api/records/apps                  레지스트리(앱 이름·아이콘·칸 정의 — core records/registry.ts)
//   GET    /api/records/gaps?date=            그날 「기록 빈 곳」(daily 앱 중 기록 없는 것)
//   GET    /api/records/:app?from&to&limit    목록 · GET /api/records/:app/:id
//   POST   /api/records/:app {fields}         만들기 · PATCH /api/records/:app/:id {fields}(바뀐 칸만) · DELETE /api/records/:app/:id
//   POST   /api/records/line {text, via}      한 줄 갈라 넣기(U28) → 201 {line, made, notice, records} / 못 읽으면 422 {error:"unparsed", line, notice}
//   POST   /api/records/line/:id/undo         되돌리기 → {line, deleted, notice}
//   GET    /api/custom-apps                   직접 만드는 앱 목록(U23 — 화면은 U39)
//   POST   /api/photos (multipart file)       본문 사진 올리기(U24) → {photo:{id}, created}
import { AuthError, call } from "../api.ts";
import { t } from "../i18n.ts";

export type FieldType = "text" | "longtext" | "markdown" | "date" | "time" | "number" | "int" | "rating" | "bool" | "select" | "list" | "url" | "ref" | "duration";

export interface FieldOption {
  value: string;
  label: string;
}

/** 레지스트리 칸 정의(core FieldDef 에서 화면이 쓰는 것) */
export interface FieldInfo {
  key: string;
  type: FieldType;
  label: string;
  required?: boolean;
  options?: FieldOption[];
  suggestions?: string[];
  unit?: string;
  ref?: string;
  default?: string | number | boolean;
}

/** 레지스트리 앱 하나(core RecordAppDef — 함수 칸 derive 는 JSON 에 안 온다) */
export interface RecordAppInfo {
  app: string;
  label: string;
  icon: string;
  /** 저장 표. 없으면 레지스트리에만 있는 앱(영상 글처럼 다른 API 를 씀) */
  table?: string;
  fields: FieldInfo[];
  dateField?: string;
  endDateField?: string;
  daily?: boolean;
  titleField?: string;
  derived?: string[];
}

export type RecordValue = string | number | boolean | string[] | null;

/** 기록 한 줄(core RecordRow) — 공통 칸 + 레지스트리 칸(key) */
export interface RecordData {
  id: number;
  sourceLineId: number | null;
  extId: string | null;
  createdAt: string;
  updatedAt: string;
  [key: string]: RecordValue;
}

export type LineStatus = "pending" | "applied" | "undone" | "failed";
export interface LineInfo {
  id: number;
  text: string;
  via: "text" | "voice" | "command";
  receivedAt: string;
  status: LineStatus;
}
export interface MadeRecord {
  app: string;
  id: number;
  /** 사람이 읽는 한 마디(「가계부(지출 12,000원 식비 김치찌개)」) */
  text: string;
}
/** 한 줄 보내기 결과 — ok: 넣음(line.status applied), 아니면 못 알아들음(줄은 failed 로 남음) */
export type LineSendResult = { ok: true; line: LineInfo; made: MadeRecord[]; notice: string } | { ok: false; line: LineInfo | null; notice: string; /** core 가 묻는 말 꼴이라 돌려보냄(422 question) */ question?: boolean };
export interface UndoInfo {
  line: LineInfo;
  deleted: number;
  notice: string;
}

/** 직접 만드는 앱(core CustomApp) — 화면이 쓰는 칸만. spec 의 icon·hue·desc 는 나날로그 정의서 그대로(있으면) */
export interface CustomAppInfo {
  id: number;
  name: string;
  spec: { icon?: unknown; hue?: unknown; desc?: unknown; [k: string]: unknown };
  archivedAt: string | null;
}

export interface ListQuery {
  from?: string;
  to?: string;
  limit?: number;
  offset?: number;
}

const enc = encodeURIComponent;
const q = (o: ListQuery) => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(o)) if (v !== undefined && v !== "") p.set(k, String(v));
  return p.size ? `?${p}` : "";
};

/** 한 줄 보내기 — 422(못 알아들음)는 오류가 아니라 결과라 call 대신 바로 읽는다 */
/** force: 물음 꼴이어도 넣는다(사람이 「적기」를 직접 고름) — 없으면 core 가 물음 꼴을 422 question 으로 돌려보낸다 */
async function sendLine(text: string, via: "text" | "voice" = "text", o?: { force?: boolean }): Promise<LineSendResult> {
  const res = await fetch("/api/records/line", { method: "POST", redirect: "manual", headers: { "content-type": "application/json" }, body: JSON.stringify(o?.force ? { text, via, force: true } : { text, via }) });
  if (res.type === "opaqueredirect" || res.status === 401) throw new AuthError(t("records.apiLogin"));
  const body = (await res.json().catch(() => null)) as { error?: string; line?: LineInfo; made?: MadeRecord[]; notice?: string; message?: string } | null;
  if (res.status === 201 && body?.line) return { ok: true, line: body.line, made: body.made ?? [], notice: body.notice ?? "" };
  if (res.status === 422) return { ok: false, line: body?.line ?? null, notice: body?.notice ?? t("records.apiLineNotUnderstood"), ...(body?.error === "question" ? { question: true } : {}) };
  throw new Error(body?.message ? `${body.message} (${res.status})` : t("records.apiLineFailed", { status: res.status }));
}

/** 사진 올리기(multipart) — call 은 JSON 머리를 붙여서 따로 */
async function uploadPhoto(file: File): Promise<number> {
  const fd = new FormData();
  fd.set("file", file);
  const res = await fetch("/api/photos", { method: "POST", redirect: "manual", body: fd });
  if (res.type === "opaqueredirect" || res.status === 401) throw new AuthError(t("records.apiLogin"));
  const body = (await res.json().catch(() => null)) as { photo?: { id: number }; message?: string } | null;
  if (!res.ok || !body?.photo) throw new Error(body?.message ? `${body.message} (${res.status})` : t("records.apiPhotoFailed", { status: res.status }));
  return body.photo.id;
}

/** 본문 사진 주소(같은 출처 — 사진 API) */
export const photoUrl = (id: number) => `/api/photos/${id}/file`;

/** 웨이트 세트 한 개(core WorkoutSet — seq 는 서버가 순서대로 붙인다) */
export interface WorkoutSetData {
  seq?: number;
  exercise: string;
  weightKg: number | null;
  reps: number | null;
  note: string;
}
/** 운동 + 세트(core WorkoutRow — 칸은 레지스트리 칸 그대로) */
export type WorkoutData = RecordData & { sets: WorkoutSetData[] };

/** 운동 API(U23 — GET/POST /api/workouts…): 줄 목록·고치기·지우기는 /api/records/workout, 세트는 여기 */
export const workoutApi = {
  get: (id: number | string) => call<{ workout: WorkoutData }>(`/api/workouts/${enc(String(id))}`),
  /** 운동 + 세트 만들기 — sets 배열을 그대로 보낸다 */
  create: (fields: Record<string, RecordValue>, sets: WorkoutSetData[]) => call<{ workout: WorkoutData }>("/api/workouts", { method: "POST", body: JSON.stringify({ fields, sets }) }),
  /** 세트 통째로 바꾸기 */
  setSets: (id: number | string, sets: WorkoutSetData[]) => call<{ workout: WorkoutData }>(`/api/workouts/${enc(String(id))}/sets`, { method: "PUT", body: JSON.stringify({ sets }) }),
};
export type WorkoutApi = typeof workoutApi;

export const recordsApi = {
  apps: () => call<{ apps: RecordAppInfo[] }>("/api/records/apps"),
  gaps: (date: string) => call<{ date: string; gaps: { app: string; label: string }[] }>(`/api/records/gaps?date=${enc(date)}`),
  list: (app: string, o: ListQuery = {}) => call<{ records: RecordData[] }>(`/api/records/${enc(app)}${q(o)}`),
  get: (app: string, id: number | string) => call<{ record: RecordData }>(`/api/records/${enc(app)}/${enc(String(id))}`),
  create: (app: string, fields: Record<string, RecordValue>) => call<{ record: RecordData }>(`/api/records/${enc(app)}`, { method: "POST", body: JSON.stringify({ fields }) }),
  /** 바뀐 칸만 보낸다(col-form.tsx saveChanged) */
  patch: (app: string, id: number | string, fields: Record<string, RecordValue>) =>
    call<{ record: RecordData }>(`/api/records/${enc(app)}/${enc(String(id))}`, { method: "PATCH", body: JSON.stringify({ fields }) }),
  remove: (app: string, id: number | string) => call<{ ok: true }>(`/api/records/${enc(app)}/${enc(String(id))}`, { method: "DELETE" }),
  sendLine,
  undoLine: (id: number) => call<UndoInfo>(`/api/records/line/${id}/undo`, { method: "POST" }),
  customApps: () => call<{ apps: CustomAppInfo[] }>("/api/custom-apps"),
  uploadPhoto,
};

export type RecordsApi = typeof recordsApi;
