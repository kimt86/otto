// 파일 탭 API(decisions O-24, 명세 docs/ref/teo-files-tab.md 7절) — 주소와 부르기. 모양은 @otto/shared/files.
// 공통 call() 은 400·409 를 한 오류로 접어 버려서(코드·sha256 이 사라짐) 파일 탭은 제 부르기(FilesError: 상태·코드·본문)를 쓴다.
import type { FileEntry, FilesList } from "@otto/shared/files";
import { AuthError } from "../api.ts";
import { t } from "../i18n.ts";

const enc = encodeURIComponent;
export const filesBase = (host: string, sessionId: string) => `/api/cc/sessions/${enc(host)}/${enc(sessionId)}/files`;
const encPath = (p: string) => p.split("/").map(enc).join("/");

/** 원본 바이트(20MB) — download 면 attachment. 그림·PDF·내려받기·뷰어가 쓴다 */
export const filesRawUrl = (host: string, sessionId: string, path: string, download = false) =>
  `${filesBase(host, sessionId)}/raw?path=${enc(path)}${download ? "&download=1" : ""}`;
/** 바로 보기(스크립트 없음, Range) — SVG <img>·소리·영상 */
export const filesViewUrl = (host: string, sessionId: string, path: string) => `${filesBase(host, sessionId)}/view/${encPath(path)}`;
/** 열쇠 보기 주소(base 는 view-token 응답의 machine 리스너 절대 주소 'https://otto-api…/v/<열쇠>/') */
export const keyViewUrl = (keyBase: string, path: string, edit = false) => `${keyBase}${encPath(path)}${edit ? "?otto-edit=1" : ""}`;

export type FileRead = { path: string; text: string; size: number; mtime: string; truncated: boolean };
export type FindResult = { root: string; matches: FileEntry[]; truncated: boolean; partial?: true };
export type ViewToken = { token: string; base: string; expiresAt: string };
export type EditPiece = { i: number; start: number; end: number; text: string };
export type EditMap = { path: string; sha256: string; size: number; pieces: EditPiece[] };
export type EditOne = { i: number; old: string; text: string };
export type EditSaved = { ok: true; sha256: string; size: number; before: number } | { unchanged: true };
export type Resolved = { input: string; path: string };

/** 파일 탭 API 오류: status·code(error 칸)·본문 */
export class FilesError extends Error {
  readonly status: number;
  readonly code: string;
  readonly body: Record<string, unknown>;
  constructor(status: number, body: Record<string, unknown>) {
    super(typeof body.message === "string" ? body.message : t("session.filesApiRequestFailed", { status }));
    this.status = status;
    this.code = typeof body.code === "string" ? body.code : typeof body.error === "string" ? body.error : "";
    this.body = body;
  }
}

async function fcall<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, { ...init, redirect: "manual", headers: { "content-type": "application/json", ...init?.headers } });
  if (res.type === "opaqueredirect" || res.status === 401) throw new AuthError(t("session.filesApiSignIn"));
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    let body: Record<string, unknown> = {};
    try {
      const j = JSON.parse(text) as unknown;
      if (j && typeof j === "object") body = j as Record<string, unknown>;
    } catch {
      body = { message: [502, 503, 504, 530].includes(res.status) ? t("session.filesApiUnreachable", { status: res.status }) : t("session.filesApiRequestFailed", { status: res.status }) };
    }
    throw new FilesError(res.status, body);
  }
  return (await res.json()) as T;
}

export const filesApi = {
  list: (host: string, sessionId: string, dir: string, fresh = false) => fcall<FilesList>(`${filesBase(host, sessionId)}?dir=${enc(dir)}${fresh ? "&fresh=1" : ""}`),
  find: (host: string, sessionId: string, q: string) => fcall<FindResult>(`${filesBase(host, sessionId)}/find?q=${enc(q)}`),
  file: (host: string, sessionId: string, path: string) => fcall<FileRead>(`${filesBase(host, sessionId)}/file?path=${enc(path)}`),
  viewToken: (host: string, sessionId: string) => fcall<ViewToken>(`${filesBase(host, sessionId)}/view-token`, { method: "POST", body: "{}" }),
  editMap: (host: string, sessionId: string, path: string) => fcall<EditMap>(`${filesBase(host, sessionId)}/edit-map?path=${enc(path)}`),
  edit: (host: string, sessionId: string, path: string, baseSha256: string, edits: EditOne[]) =>
    fcall<EditSaved>(`${filesBase(host, sessionId)}/edit`, { method: "POST", body: JSON.stringify({ path, baseSha256, edits }) }),
  resolve: (host: string, sessionId: string, paths: string[]) =>
    fcall<{ files: Resolved[] }>(`${filesBase(host, sessionId)}/resolve`, { method: "POST", body: JSON.stringify({ paths }) }),
};

/** 원본 바이트 전체(뷰어 — 20MB 까지). 413 등은 FilesError */
export async function fetchRaw(host: string, sessionId: string, path: string): Promise<ArrayBuffer> {
  const res = await fetch(filesRawUrl(host, sessionId, path), { redirect: "manual" });
  if (res.type === "opaqueredirect" || res.status === 401) throw new AuthError(t("session.filesApiSignIn"));
  if (!res.ok) throw new FilesError(res.status, (await res.json().catch(() => ({}))) as Record<string, unknown>);
  return res.arrayBuffer();
}

// ── 보기 열쇠: 세션마다 하나를 그 세션의 모든 미리보기가 같이 쓴다. 404 면 한 번만 새로 받는다(명세 5.2) ──
const tokens = new Map<string, Promise<ViewToken>>();
export function viewTokenFor(host: string, sessionId: string, fresh = false): Promise<ViewToken> {
  const k = `${host}/${sessionId}`;
  const hit = tokens.get(k);
  if (hit && !fresh) return hit;
  const p = filesApi.viewToken(host, sessionId);
  tokens.set(k, p);
  p.catch(() => tokens.delete(k));
  return p;
}

/** 칸을 열기 전에 열리는지 먼저 본다(Range: bytes=0-0). 칸은 다른 출처라 응답을 못 읽기 때문 */
export async function precheckKeyView(url: string): Promise<{ ok: true } | { ok: false; status: number; message: string }> {
  try {
    const res = await fetch(url, { headers: { range: "bytes=0-0" }, redirect: "manual", cache: "no-store" });
    if (res.type === "opaqueredirect") return { ok: false, status: 401, message: t("session.filesApiSignIn") };
    if (res.ok) return { ok: true };
    const text = await res.text().catch(() => "");
    return { ok: false, status: res.status, message: text.slice(0, 200) || t("session.filesApiCantOpen", { status: res.status }) };
  } catch (e) {
    return { ok: false, status: 0, message: e instanceof Error ? e.message : String(e) };
  }
}
