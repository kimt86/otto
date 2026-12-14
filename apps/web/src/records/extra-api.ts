// 보관함·사진·직접 만드는 앱의 데이터 층(U39) — records-api.ts 와 같은 규칙(core API 만, 구글·나날로그 lib 없음)으로 따로 둔 파일(다른 화면 단위와 덜 겹치려고).
//   /api/vault        GET 목록 · POST /:id/reveal(값 읽기 — 부를 때마다 감사 vault.read) · POST · PATCH /:id · DELETE /:id
//   /api/photos       GET ?recordKind&recordId · POST multipart · PATCH /:id(캡션·붙이기·떼기) · DELETE /:id · GET /:id/file(사진 바이트)
//   /api/custom-apps  GET /:id · POST · PATCH /:id{name?,spec?} · POST /:id/archive · DELETE /:id · rows GET·POST·PATCH·DELETE
// 보관함은 열쇠가 없으면 모든 경로가 503 {error:"vault_unavailable", reason, message} — call() 은 503 을 「서버에 안 닿음」으로 뭉개므로 여기서 따로 읽는다.
import { AuthError, call } from "../api.ts";
import { t } from "../i18n.ts";
import type { CustomAppInfo } from "./records-api.ts";

const enc = encodeURIComponent;

// ── 비밀 보관함 ─────────────────────────────

export type VaultKind = "password" | "pin" | "card" | "bank" | "key" | "note" | "other";
type KindKey = "records.secretKindPassword" | "records.secretKindCard" | "records.secretKindBank" | "records.secretKindKey" | "records.secretKindNote" | "records.secretKindOther";
const kind = (value: VaultKind, key: KindKey) => ({
  value,
  get label() {
    return t(key);
  },
});
export const VAULT_KINDS: { value: VaultKind; label: string }[] = [
  kind("password", "records.secretKindPassword"),
  { value: "pin", label: "PIN" },
  kind("card", "records.secretKindCard"),
  kind("bank", "records.secretKindBank"),
  kind("key", "records.secretKindKey"),
  kind("note", "records.secretKindNote"),
  kind("other", "records.secretKindOther"),
];

/** 목록 한 줄(값 없음) */
export interface VaultMeta {
  id: number;
  title: string;
  kind: VaultKind;
  tags: string[];
  date: string | null;
  updatedAt: string;
}
/** 값 읽기 결과 */
export interface VaultSecretItem extends VaultMeta {
  value: string;
  account: string;
  note: string;
}
export interface VaultInputBody {
  title?: string;
  kind?: VaultKind;
  tags?: string[];
  date?: string | null;
  value?: string;
  account?: string;
  note?: string;
}

export type VaultReason = "no_key" | "bad_key" | "wrong_key" | "key_error" | "decrypt_failed";
/** 열쇠가 없거나 틀려 보관함을 못 쓴다(503) — 화면이 한 곳에서 안내 글을 띄운다 */
export class VaultUnavailableError extends Error {
  readonly reason: VaultReason | "unknown";
  constructor(reason: VaultReason | "unknown", message: string) {
    super(message);
    this.reason = reason;
  }
}

async function vaultCall<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, { ...init, redirect: "manual", headers: { "content-type": "application/json", ...init?.headers } });
  if (res.type === "opaqueredirect" || res.status === 401) throw new AuthError(t("records.apiLogin"));
  const body = (await res.json().catch(() => null)) as { error?: string; reason?: VaultReason; message?: string } | null;
  if (res.status === 503 && body?.error === "vault_unavailable") throw new VaultUnavailableError(body.reason ?? "unknown", body.message ?? t("records.apiVaultUnavailable"));
  if (!res.ok) throw new Error(body?.message ? `${body.message} (${res.status})` : t("records.apiVaultFailed", { status: res.status }));
  return body as T;
}

export const vaultApi = {
  list: () => vaultCall<{ items: VaultMeta[] }>("/api/vault"),
  /** 값 읽기 — 읽을 때마다 감사 로그가 남는다. 사용자가 「보기」를 누를 때만 부른다 */
  reveal: (id: number) => vaultCall<{ item: VaultSecretItem }>(`/api/vault/${id}/reveal`, { method: "POST" }),
  create: (b: VaultInputBody) => vaultCall<{ item: VaultMeta }>("/api/vault", { method: "POST", body: JSON.stringify(b) }),
  patch: (id: number, b: VaultInputBody) => vaultCall<{ item: VaultMeta }>(`/api/vault/${id}`, { method: "PATCH", body: JSON.stringify(b) }),
  remove: (id: number) => vaultCall<{ ok: true }>(`/api/vault/${id}`, { method: "DELETE" }),
};
export type VaultApi = typeof vaultApi;

// ── 사진 ─────────────────────────────

export interface PhotoInfo {
  id: number;
  path: string;
  ext: string;
  mime: string;
  bytes: number;
  takenAt: string | null;
  width: number | null;
  height: number | null;
  caption: string;
  recordKind: string | null;
  recordId: number | null;
  createdAt: string;
}
export interface PhotoPatch {
  caption?: string;
  /** null 이면 떼기 */
  recordKind?: string | null;
  recordId?: number | null;
}

async function postPhoto(file: File): Promise<{ photo: PhotoInfo; created: boolean }> {
  const fd = new FormData();
  fd.set("file", file);
  const res = await fetch("/api/photos", { method: "POST", redirect: "manual", body: fd });
  if (res.type === "opaqueredirect" || res.status === 401) throw new AuthError(t("records.apiLogin"));
  const body = (await res.json().catch(() => null)) as { photo?: PhotoInfo; message?: string } | null;
  if (!res.ok || !body?.photo) throw new Error(body?.message ? `${body.message} (${res.status})` : t("records.apiPhotoFailed", { status: res.status }));
  return { photo: body.photo, created: res.status === 201 };
}

export const photosApi = {
  list: (q: { recordKind?: string; recordId?: number; limit?: number } = {}) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries(q)) if (v !== undefined) p.set(k, String(v));
    return call<{ photos: PhotoInfo[] }>(`/api/photos${p.size ? `?${p}` : ""}`);
  },
  upload: postPhoto,
  patch: (id: number, b: PhotoPatch) => call<{ photo: PhotoInfo }>(`/api/photos/${id}`, { method: "PATCH", body: JSON.stringify(b) }),
  remove: (id: number) => call<{ ok: true }>(`/api/photos/${id}`, { method: "DELETE" }),
};
export type PhotosApi = typeof photosApi;
export const photoFileUrl = (id: number) => `/api/photos/${id}/file`;

// ── 직접 만드는 앱 ─────────────────────────────

export type CustomKind = "date" | "time" | "text" | "longtext" | "number" | "duration" | "select" | "list" | "rating" | "check" | "url" | "doc";
export interface CustomColDef {
  key: string;
  header: string;
  kind: CustomKind;
  options?: string[];
  unit?: string;
  max?: number;
  required?: boolean;
  hidden?: boolean;
}
export interface CustomSpecInfo {
  format: number;
  cols: CustomColDef[];
  date?: string;
  record?: { title: string; sub?: string };
  [extra: string]: unknown;
}
export interface CustomAppFull extends Omit<CustomAppInfo, "spec"> {
  spec: CustomSpecInfo;
}
export type CustomData = Record<string, string | number | boolean | string[]>;
export interface CustomRowData {
  id: number;
  appId: number;
  date: string | null;
  data: CustomData;
  createdAt: string;
  updatedAt: string;
}

export const customApi = {
  get: (id: number) => call<{ app: CustomAppFull }>(`/api/custom-apps/${id}`),
  create: (name: string, spec: CustomSpecInfo) => call<{ app: CustomAppFull }>("/api/custom-apps", { method: "POST", body: JSON.stringify({ name, spec }) }),
  update: (id: number, b: { name?: string; spec?: CustomSpecInfo }) => call<{ app: CustomAppFull }>(`/api/custom-apps/${id}`, { method: "PATCH", body: JSON.stringify(b) }),
  archive: (id: number) => call<{ app: CustomAppFull }>(`/api/custom-apps/${id}/archive`, { method: "POST" }),
  remove: (id: number) => call<{ ok: true }>(`/api/custom-apps/${id}`, { method: "DELETE" }),
  rows: (id: number) => call<{ rows: CustomRowData[] }>(`/api/custom-apps/${id}/rows?limit=500`),
  addRow: (id: number, data: CustomData) => call<{ row: CustomRowData }>(`/api/custom-apps/${id}/rows`, { method: "POST", body: JSON.stringify({ data }) }),
  /** 바뀐 칸만 보낸다 */
  patchRow: (id: number, rowId: number | string, data: Record<string, unknown>) => call<{ row: CustomRowData }>(`/api/custom-apps/${id}/rows/${enc(String(rowId))}`, { method: "PATCH", body: JSON.stringify({ data }) }),
  removeRow: (id: number, rowId: number | string) => call<{ ok: true }>(`/api/custom-apps/${id}/rows/${enc(String(rowId))}`, { method: "DELETE" }),
};
export type CustomApi = typeof customApi;
