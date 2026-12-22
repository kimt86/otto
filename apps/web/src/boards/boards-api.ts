// 대시보드(O-81)의 웹 길 — core /api/boards*·/api/shelf*. 바뀌면 SSE boards.updated → window "otto:boards"(App 이 낸다).
import type { BoardPart, BoardSpec, BoardState, BoardUnit, PartData } from "@otto/shared/board";
import { useEffect, useSyncExternalStore } from "react";
import { call } from "../api.ts";
import { boardHash, LENS_ALIAS, tabPathHash, type Route } from "../nav.ts";
import { recordName } from "../shell/tabs.ts";
import { rememberName, vaultView } from "../shell/view-target.ts";

export interface BoardHead {
  id: string;
  title: string;
  updatedAt: string;
  kept: boolean;
  v: number;
}
export interface BoardView extends BoardHead {
  spec: BoardSpec;
  state: BoardState;
  /** 새 판부터 */
  versions: { n: number; at: string; note: string | null }[];
}
export interface BoardGot {
  board: BoardView;
  data: PartData[];
  today: string;
}
export interface ShelfItem {
  key: string;
  title: string | null;
  unit: BoardUnit;
  span: number;
  part: BoardPart;
  data: PartData;
  last: string | null;
  checks?: string[];
}
export interface ShelfGot {
  items: ShelfItem[];
  /** 한 번도 적지 않은 기록 화면 */
  empty: string[];
  fixed: boolean;
  today: string;
}

const send = <T>(url: string, body: unknown, method = "POST") => call<T>(url, { method, body: JSON.stringify(body) });
export const boardsApi = {
  get: (id: string) => call<BoardGot>(`/api/boards/${id}`),
  saveState: (id: string, state: BoardState) => send<{ ok: true }>(`/api/boards/${id}/state`, { state }, "PUT"),
  keep: (id: string, kept: boolean) => send<{ board: BoardHead }>(`/api/boards/${id}/keep`, { kept }),
  restore: (id: string, version: number, note: string) => send<BoardGot>(`/api/boards/${id}/restore`, { version, note }),
  shelf: () => call<ShelfGot>("/api/shelf"),
  order: (keys: string[] | null) => send<{ ok: true }>("/api/shelf/order", { keys }),
  open: (key: string) => send<{ ok: true }>("/api/shelf/open", { key }),
};

export const BOARDS_CHANGED = "otto:boards";
export function relayBoard(id: string, why: string): void {
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent<{ id: string; why: string }>(BOARDS_CHANGED, { detail: { id, why } }));
}
export function onBoards(fn: (e: { id: string; why: string }) => void): () => void {
  if (typeof window === "undefined") return () => {};
  const h = (e: Event) => fn((e as CustomEvent<{ id: string; why: string }>).detail);
  window.addEventListener(BOARDS_CHANGED, h);
  return () => window.removeEventListener(BOARDS_CHANGED, h);
}

// ── 모아 보기 항목의 이름과 주소 ─────────────────────────────

export const shelfHref = (key: string): string => (key.startsWith("board:") ? boardHash(key.slice(6)) : tabPathHash("records", key.slice(5)));
export const shelfName = (x: Pick<ShelfItem, "key" | "title">): string => x.title ?? recordName(x.key.replace(/^lens:/, ""));

/** 지금 화면 → 모아 보기 열쇠(연 횟수). 보관함·장부 전체·모아 보기 자신은 세지 않는다 */
export function openedKey(r: Route): string | null {
  if (r.view === "board") return `board:${r.id}`;
  if (r.view !== "tab" || r.tab !== "records" || !r.path[0] || vaultView(r)) return null;
  const lens = LENS_ALIAS[r.path[0]] ?? r.path[0];
  return lens !== "all" && lens !== "new" && /^[a-z0-9-]{1,40}$/.test(lens) ? `lens:${lens}` : null;
}
export function useOpened(route: Route): void {
  const key = openedKey(route);
  useEffect(() => {
    if (!key) return;
    // 스치고 지나간 화면은 세지 않는다
    const t = setTimeout(() => void boardsApi.open(key).catch(() => {}), 1500);
    return () => clearTimeout(t);
  }, [key]);
}

// ── 왼쪽 단에 세울 셋(창 하나에 한 벌) ─────────────────────────────

let shelfNow: ShelfGot | null = null;
const subs = new Set<() => void>();
export function putShelf(v: ShelfGot): void {
  shelfNow = v;
  for (const x of v.items) if (x.key.startsWith("board:") && x.title) rememberName("board", x.key.slice(6), x.title);
  for (const f of subs) f();
}
let timer: ReturnType<typeof setTimeout> | undefined;
/** 다시 읽기 — 잇달아 온 것은 한 번으로. 아무도 보지 않으면 읽지 않는다 */
export function refreshShelf(wait = 300): void {
  if (!subs.size) return;
  clearTimeout(timer);
  timer = setTimeout(() => void boardsApi.shelf().then(putShelf, () => {}), wait);
}
export function useShelf(enabled = true): ShelfGot | null {
  const v = useSyncExternalStore(
    (f) => {
      subs.add(f);
      return () => subs.delete(f);
    },
    () => shelfNow,
    () => null,
  );
  useEffect(() => {
    if (enabled) refreshShelf(0);
  }, [enabled]);
  return v;
}
const NONE: ShelfItem[] = [];
export function useShelfTop(enabled: boolean, n = 3): ShelfItem[] {
  const s = useShelf(enabled);
  return enabled && s ? s.items.slice(0, n) : NONE;
}
