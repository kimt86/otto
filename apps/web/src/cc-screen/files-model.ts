// 파일 탭(O-24)의 순수 계산과 작은 저장소: 폴더 목록 1분 기억, 트리 줄 펴기, 키보드 이동, 개요 수, 머리 줄 글, 새 창 주소, 오류 → 화면 글.
import { FILES_WEB_DIR_TTL_MS, type FileEntry, type FilesList } from "@otto/shared/files";
import { AuthError } from "../api.ts";
import { FilesError } from "./files-api.ts";
import { t } from "../i18n.ts";

// ── 폴더 목록 기억(화면 1분 — 명세 3.2). 새로 읽기(↻)는 모두 비운다 ──
const dirCache = new Map<string, { at: number; list: FilesList }>();
const key = (host: string, sessionId: string, dir: string) => `${host}/${sessionId}/${dir}`;
export function cachedDir(host: string, sessionId: string, dir: string, now = Date.now()): FilesList | null {
  const hit = dirCache.get(key(host, sessionId, dir));
  return hit && now - hit.at < FILES_WEB_DIR_TTL_MS ? hit.list : null;
}
export function rememberDir(host: string, sessionId: string, list: FilesList, now = Date.now()): void {
  dirCache.set(key(host, sessionId, list.dir), { at: now, list });
  if (dirCache.size > 400) dirCache.delete(dirCache.keys().next().value!);
}
export function forgetDirs(host: string, sessionId: string): void {
  const p = `${host}/${sessionId}/`;
  for (const k of [...dirCache.keys()]) if (k.startsWith(p)) dirCache.delete(k);
}

// ── 트리 ──
export interface TreeRow {
  entry: FileEntry;
  depth: number;
  /** 폴더이고 펼쳐짐 */
  open: boolean;
  /** 폴더를 펼쳤지만 아직 목록이 없음 */
  loading: boolean;
}
/** 펼친 폴더를 따라 보이는 줄들 */
export function treeRows(root: FilesList | null, lists: ReadonlyMap<string, FilesList>, open: ReadonlySet<string>): TreeRow[] {
  const out: TreeRow[] = [];
  const walk = (entries: readonly FileEntry[], depth: number) => {
    for (const e of entries) {
      const isOpen = e.type === "dir" && open.has(e.path);
      const kids = isOpen ? lists.get(e.path) : undefined;
      out.push({ entry: e, depth, open: isOpen, loading: isOpen && !kids && !e.skipped && !e.locked });
      if (kids) walk(kids.entries, depth + 1);
    }
  };
  if (root) walk(root.entries, 0);
  return out;
}
/** 키보드: ↑↓ 줄 이동, → 펼치기(펼쳐졌으면 첫 자식), ← 접기(접혀 있으면 부모) */
export type TreeMove = { focus: string } | { toggle: string; open: boolean } | null;
export function treeKey(rows: readonly TreeRow[], at: string | null, k: string): TreeMove {
  if (!rows.length) return null;
  const i = Math.max(0, rows.findIndex((r) => r.entry.path === at));
  const r = rows[i]!;
  if (k === "ArrowDown") return { focus: rows[Math.min(rows.length - 1, at === null ? 0 : i + 1)]!.entry.path };
  if (k === "ArrowUp") return { focus: rows[Math.max(0, i - 1)]!.entry.path };
  if (k === "Home") return { focus: rows[0]!.entry.path };
  if (k === "End") return { focus: rows[rows.length - 1]!.entry.path };
  if (k === "ArrowRight") {
    if (r.entry.type !== "dir") return null;
    if (!r.open) return { toggle: r.entry.path, open: true };
    const next = rows[i + 1];
    return next && next.depth > r.depth ? { focus: next.entry.path } : null;
  }
  if (k === "ArrowLeft") {
    if (r.entry.type === "dir" && r.open) return { toggle: r.entry.path, open: false };
    const parent = r.entry.path.includes("/") ? r.entry.path.slice(0, r.entry.path.lastIndexOf("/")) : null;
    return parent ? { focus: parent } : null;
  }
  return null;
}
/** 파일 하나를 보이게 하려면 펼쳐야 할 폴더들(뿌리 제외) */
export function ancestorsOf(path: string): string[] {
  const parts = path.split("/");
  return parts.slice(0, -1).map((_, i) => parts.slice(0, i + 1).join("/"));
}
export const parentOf = (path: string) => (path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "");

// ── 홈 폴더(O-97): 주소의 경로가 `~/…/` 로 끝나면 그 폴더, 아니면 그 파일 ──
/** 주소의 홈 경로 → 보이는 폴더와 고른 파일. 파일이면 보던 폴더(last)가 그 위일 때 그대로 둔다 */
export function homeSpot(path: string, last: string | null): { dir: string; file: string | null } {
  if (path === "~" || path.endsWith("/")) return { dir: path.replace(/\/+$/, "") || "~", file: null };
  return { dir: last !== null && path.startsWith(`${last}/`) ? last : parentOf(path), file: path };
}
/** 폴더 경로 → 위치 표시 조각들(`~` 부터) */
export function homeCrumbs(dir: string): { name: string; dir: string }[] {
  const parts = dir.split("/");
  return parts.map((name, i) => ({ name, dir: parts.slice(0, i + 1).join("/") }));
}
/** 적은 경로(`~/…`·절대 경로) → 홈 경로. 경로 꼴이 아니면 null, 홈 밖이면 "outside" */
export function typedHome(text: string, home: string | null): string | "outside" | null {
  const s = text.trim();
  if (!/^[~/]/.test(s)) return null;
  const t = s.replace(/\/+$/, "");
  if (t === "~" || t.startsWith("~/")) return t;
  if (home && t === home) return "~";
  if (home && t.startsWith(`${home}/`)) return `~${t.slice(home.length)}`;
  return "outside";
}

/** 개요: 맨 위 폴더 수·파일 수, README(.md) 경로 */
export function overviewOf(root: FilesList): { name: string; dirs: number; files: number; readme: string | null } {
  const name = root.root.slice(root.root.lastIndexOf("/") + 1) || root.root;
  const dirs = root.entries.filter((e) => e.type === "dir").length;
  const files = root.entries.length - dirs;
  const readme = root.entries.find((e) => e.type === "file" && !e.locked && /^readme\.(md|markdown)$/i.test(e.name))?.path ?? null;
  return { name, dirs, files, readme };
}

/** 줄 수(끝 줄바꿈 뒤 빈 줄은 세지 않는다) */
export function lineCountOf(text: string): number {
  if (!text) return 0;
  const n = text.split("\n").length;
  return text.endsWith("\n") ? n - 1 : n;
}
/** 「수정 N분 전」 */
export function agoText(iso: string | undefined, now: number): string | null {
  if (!iso) return null;
  const at = Date.parse(iso);
  if (!Number.isFinite(at)) return null;
  const m = Math.max(0, Math.floor((now - at) / 60_000));
  if (m < 1) return t("session.filesModelJustNow");
  if (m < 60) return t("session.filesModelMinutesAgo", { count: m });
  const h = Math.floor(m / 60);
  if (h < 24) return t("session.filesModelHoursAgo", { count: h });
  const d = Math.floor(h / 24);
  if (d < 30) return t("session.filesModelDaysAgo", { count: d });
  return t("session.filesModelOnDate", { date: iso.slice(0, 10) });
}

// ── 트리 접기 기억(이 브라우저) ──
const TREE_KEY = "otto.files.treeHidden";
export function loadTreeHidden(): boolean {
  try {
    return typeof localStorage !== "undefined" && localStorage.getItem(TREE_KEY) === "1";
  } catch {
    return false;
  }
}
export function saveTreeHidden(v: boolean): void {
  try {
    if (v) localStorage.setItem(TREE_KEY, "1");
    else localStorage.removeItem(TREE_KEY);
  } catch {
    /* 막힌 브라우저: 이 화면에서만 */
  }
}

// ── 새 창(목록 없이 파일 하나): #/file-window/<호스트>/<세션>/<경로>(?l=줄) ──
const enc = encodeURIComponent;
export const fileWindowHash = (host: string, sessionId: string, path: string, line?: number | null) =>
  `#/file-window/${enc(host)}/${enc(sessionId)}/${path.split("/").map(enc).join("/")}${line && line > 0 ? `?l=${line}` : ""}`;
export function fileWindowOf(hash: string): { host: string; sessionId: string; path: string; line?: number } | null {
  const [p, q = ""] = hash.split("?");
  const m = /^#\/file-window\/([^/]+)\/([^/]+)\/(.+)$/.exec(p!);
  if (!m) return null;
  try {
    const path = m[3]!.split("/").map(decodeURIComponent).join("/");
    const l = Number(new URLSearchParams(q).get("l"));
    return { host: decodeURIComponent(m[1]!), sessionId: decodeURIComponent(m[2]!), path, ...(Number.isInteger(l) && l > 0 ? { line: l } : {}) };
  } catch {
    return null;
  }
}
/** 같은 파일은 같은 창(창 이름) */
export const fileWindowName = (host: string, sessionId: string, path: string) => `otto-file-${[...`${host}/${sessionId}/${path}`].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7).toString(36)}`;

// ── 오류 → 화면(명세 8절) ──
export type FailView =
  | { kind: "offline"; message: string }
  | { kind: "old"; message: string }
  | { kind: "session"; message: string }
  | { kind: "missing"; message: string }
  | { kind: "denied"; message: string; why: string }
  | { kind: "too-large"; message: string }
  | { kind: "other"; message: string };
export function failView(e: unknown): FailView {
  if (e instanceof AuthError) return { kind: "other", message: t("session.filesModelSignIn") };
  if (e instanceof FilesError) {
    if (e.code === "offline") return { kind: "offline", message: t("session.filesModelOffline") };
    if (e.code === "old_relay") return { kind: "old", message: t("session.filesModelOldRelay") };
    if (e.code === "session") return { kind: "session", message: t("session.filesModelNoSession") };
    if (e.status === 404) return { kind: "missing", message: t("session.filesModelMissing") };
    if (e.status === 400 || e.status === 403 || e.status === 415) return { kind: "denied", message: t("session.filesModelDenied"), why: e.message };
    if (e.status === 413) return { kind: "too-large", message: t("session.filesModelTooLarge") };
    return { kind: "other", message: e.message };
  }
  return { kind: "other", message: e instanceof Error ? e.message : String(e) };
}
