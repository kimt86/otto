// 문서 탭(3차 D) 데이터: 목록은 세션마다 60초 기억하고(원문 6.3절) 「새로고침」으로 다시 읽는다(core 의 60초 기억도 건너뜀).
// 글은 고른 문서마다 한 번 묻는다(주기로 묻지 않는다). 실패는 까닭 종류(옛 relay·옛 core·끊김·그 밖)로 나눠 화면 안내에 쓴다.
import { useCallback, useEffect, useRef, useState } from "react";
import { api, AuthError, ConflictError, NotFoundError, type CcDocDir, type CcDocFile, type DirEntry, type DocItem } from "../api.ts";
import { lineCount, parseCurrent } from "./docs-model.ts";

export const DOCS_TTL_MS = 60_000;

/** old: 옛 relay(409 「relay 업데이트가 필요합니다」) / offline: relay 끊김(409) / missing: 옛 core·끝난 세션(404) / error: 그 밖 */
export type DocsFail = { why: "old" | "offline" | "missing" | "error"; message: string };
export type DocsList = { kind: "loading" } | { kind: "ok"; items: DocItem[]; at: number } | { kind: "fail"; fail: DocsFail };

const cache = new Map<string, { items: DocItem[]; at: number }>();

/** 시험용 */
export function resetDocsCache(): void {
  cache.clear();
  dirCache.clear();
}

// ── 파일 탭 「모든 파일」: 폴더마다 펼 때 한 번 읽고 60초 기억(「새로고침」은 resetDirCache 뒤 reloadKey) ──
const dirCache = new Map<string, { dir: CcDocDir; at: number }>();
const dirKey = (host: string, sessionId: string, path: string) => `${host}/${sessionId}\n${path}`;

export function resetDirCache(): void {
  dirCache.clear();
}

/** 시험용: 폴더 목록을 미리 기억해 둔다 */
export function primeDirCache(host: string, sessionId: string, path: string, dir: CcDocDir): void {
  dirCache.set(dirKey(host, sessionId, path), { dir, at: Date.now() });
}

/** 이미 읽은 부모 폴더 목록에서 그 파일의 크기·시각(보기 머리·내려받기용). 모르면 null */
export function cachedEntry(host: string, sessionId: string, path: string): DirEntry | null {
  const i = path.lastIndexOf("/");
  const c = dirCache.get(dirKey(host, sessionId, i < 0 ? "" : path.slice(0, i)));
  if (!c || c.dir.status !== "ok") return null;
  const name = path.slice(i + 1);
  return c.dir.entries.find((e) => e.name === name && !e.dir) ?? null;
}

export type DirState = { kind: "loading" } | { kind: "ok"; dir: CcDocDir } | { kind: "fail"; fail: DocsFail };

/** 폴더 하나의 목록. reloadKey 가 바뀌면 기억을 건너뛰고 다시 읽는다 */
export function useDir(host: string, sessionId: string, path: string, reloadKey: number, onError: (e: unknown) => void): DirState {
  const key = dirKey(host, sessionId, path);
  const hit = () => {
    const c = dirCache.get(key);
    return c && Date.now() - c.at < DOCS_TTL_MS ? c.dir : null;
  };
  const [st, setSt] = useState<DirState>(() => {
    const c = hit();
    return c ? { kind: "ok", dir: c } : { kind: "loading" };
  });
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;
  const seenReload = useRef(reloadKey);
  useEffect(() => {
    const forced = seenReload.current !== reloadKey;
    seenReload.current = reloadKey;
    const c = forced ? null : hit();
    if (c) {
      setSt({ kind: "ok", dir: c });
      return;
    }
    let alive = true;
    setSt((s) => (s.kind === "ok" ? s : { kind: "loading" }));
    api.ccDocDir(host, sessionId, path).then(
      (dir) => {
        dirCache.set(key, { dir, at: Date.now() });
        if (alive) setSt({ kind: "ok", dir });
      },
      (e: unknown) => {
        if (!alive) return;
        if (e instanceof AuthError) return onErrorRef.current(e);
        setSt({ kind: "fail", fail: docsFail(e) });
      },
    );
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- hit 는 key 로 정해진다
  }, [key, reloadKey]);
  return st;
}

export function docsFail(e: unknown): DocsFail {
  const message = e instanceof Error ? e.message : String(e);
  if (e instanceof ConflictError) return { why: message.includes("업데이트") ? "old" : "offline", message };
  if (e instanceof NotFoundError) return { why: "missing", message };
  return { why: "error", message };
}

export function useDocsList(host: string, sessionId: string, want: boolean, onError: (e: unknown) => void): { list: DocsList; refresh: () => void; refreshing: boolean } {
  const key = `${host}/${sessionId}`;
  const fresh = () => {
    const c = cache.get(key);
    return c && Date.now() - c.at < DOCS_TTL_MS ? ({ kind: "ok", items: c.items, at: c.at } as const) : null;
  };
  const [list, setList] = useState<DocsList>(() => fresh() ?? { kind: "loading" });
  const [refreshing, setRefreshing] = useState(false);
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;
  const seq = useRef(0);

  const load = useCallback(
    (force: boolean) => {
      const n = ++seq.current;
      if (force) setRefreshing(true);
      api.ccDocs(host, sessionId, force).then(
        (r) => {
          const at = Date.now();
          cache.set(key, { items: r.items, at });
          if (n === seq.current) {
            setList({ kind: "ok", items: r.items, at });
            setRefreshing(false);
          }
        },
        (e: unknown) => {
          if (n !== seq.current) return;
          setRefreshing(false);
          if (e instanceof AuthError) return onErrorRef.current(e);
          // 다시 읽기가 실패해도 이미 받은 목록은 그대로 둔다
          setList((prev) => (force && prev.kind === "ok" ? prev : { kind: "fail", fail: docsFail(e) }));
        },
      );
    },
    [host, sessionId, key],
  );

  useEffect(() => {
    if (!want) return;
    const hit = fresh();
    if (hit) {
      setList(hit);
      return;
    }
    setList({ kind: "loading" });
    load(false);
    return () => {
      seq.current++;
    };
  }, [key, want, load]);

  return { list, refresh: () => load(true), refreshing };
}

export type DocText = { kind: "idle" } | { kind: "loading" } | { kind: "ok"; file: CcDocFile } | { kind: "fail"; fail: DocsFail };

/** 고른 문서 글(path 가 null 이면 묻지 않음). reloadKey 가 바뀌면 다시 읽는다 */
export function useDocText(host: string, sessionId: string, path: string | null, reloadKey: number, onError: (e: unknown) => void): DocText {
  const [st, setSt] = useState<DocText>({ kind: "idle" });
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;
  useEffect(() => {
    if (!path) {
      setSt({ kind: "idle" });
      return;
    }
    let alive = true;
    setSt({ kind: "loading" });
    api.ccDocFile(host, sessionId, path).then(
      (file) => alive && setSt({ kind: "ok", file }),
      (e: unknown) => {
        if (!alive) return;
        if (e instanceof AuthError) return onErrorRef.current(e);
        setSt({ kind: "fail", fail: docsFail(e) });
      },
    );
    return () => {
      alive = false;
    };
  }, [host, sessionId, path, reloadKey]);
  return st;
}

/** 사이드바 핵심 묶음 꼬리(A안 범위 3): CURRENT 「답해야 할 것」 수·오래됨, NOTES 줄 수. 못 읽으면 그 꼬리는 비운다 */
export interface DocTails {
  current: { ask: number; stale: boolean } | null;
  notes: { lines: number } | null;
}
const NO_TAILS: DocTails = { current: null, notes: null };
const tailCache = new Map<string, { tails: DocTails; at: number }>();

/** 시험용 */
export function resetDocTailsCache(): void {
  tailCache.clear();
}

/** 목록에 CURRENT.md·NOTES.md 가 있으면 한 번씩 읽어 꼬리를 만든다(목록과 같이 60초 기억, reloadKey 가 바뀌면 다시 읽음) */
export function useDocTails(host: string, sessionId: string, has: { current: boolean; notes: boolean }, reloadKey: number, now: number): DocTails {
  const key = `${host}/${sessionId}`;
  const [tails, setTails] = useState<DocTails>(() => tailCache.get(key)?.tails ?? NO_TAILS);
  const nowRef = useRef(now);
  nowRef.current = now;
  const lastReload = useRef(reloadKey);
  useEffect(() => {
    if (!has.current && !has.notes) return;
    const c = tailCache.get(key);
    const forced = lastReload.current !== reloadKey;
    lastReload.current = reloadKey;
    if (c && !forced && Date.now() - c.at < DOCS_TTL_MS) {
      setTails(c.tails);
      return;
    }
    let alive = true;
    const read = (path: string) =>
      api.ccDocFile(host, sessionId, path).then(
        (f) => (f.status === "ok" ? f.text : null),
        () => null,
      );
    void Promise.all([has.current ? read("CURRENT.md") : null, has.notes ? read("NOTES.md") : null]).then(([cur, notes]) => {
      const cd = cur !== null ? parseCurrent(cur, nowRef.current) : null;
      const t: DocTails = { current: cd ? { ask: cd.askCount, stale: cd.stale } : null, notes: notes !== null ? { lines: lineCount(notes) } : null };
      tailCache.set(key, { tails: t, at: Date.now() });
      if (alive) setTails(t);
    });
    return () => {
      alive = false;
    };
  }, [host, sessionId, key, has.current, has.notes, reloadKey]);
  return tails;
}
