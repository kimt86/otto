// HTML 글자 편집의 칸 ↔ 화면 메시지 규약(decisions O-24, 명세 docs/ref/teo-files-tab.md 6.5·6.7절).
// 모든 메시지는 { type: 'otto-edit', v: 1, kind, … }. 화면(web)은 parseFrameMessage 를 통과한 것만 받는다 — 칸 안의 덱 스크립트도
// 같은 꼴을 보낼 수 있으므로 저장은 이 메시지로 하지 않는다(save 는 저장 단추에 포커스만).
// web 이 쓰므로 zod·이름 참조 표(html-entities.ts)를 들이지 않는다.
import { EDIT_MAX, EDIT_TEXT_MAX, EDIT_TOTAL_MAX } from "./files.ts";

export const EDIT_MSG_TYPE = "otto-edit";
/** 편집 모드 질의 열쇠 — 질의가 정확히 `otto-edit=1` 일 때만 편집 모드 */
export const EDIT_QUERY_KEY = "otto-edit";
export const EDIT_QUERY = `${EDIT_QUERY_KEY}=1`;
/** 조각 앞 주석 본문(`<!--otto-edit:<nonce>:<i>-->`) */
export const editMarker = (nonce: string, i: number) => `${EDIT_MSG_TYPE}:${nonce}:${i}`;
/** hash(주소의 #…) 길이 상한 */
export const EDIT_HASH_MAX = 2000;
/** flush id 길이 상한 */
export const EDIT_FLUSH_ID_MAX = 100;

export interface EditItem {
  i: number;
  /** 원래 글(조각 표의 text) */
  old: string;
  /** 바꾼 글 */
  text: string;
}

/** 칸 → 화면 */
export type FrameMsg =
  | { type: typeof EDIT_MSG_TYPE; v: 1; kind: "ready"; sha256: string; count: number; hash: string }
  | { type: typeof EDIT_MSG_TYPE; v: 1; kind: "edits"; edits: EditItem[]; hash: string; flush?: string }
  | { type: typeof EDIT_MSG_TYPE; v: 1; kind: "save" }
  | { type: typeof EDIT_MSG_TYPE; v: 1; kind: "nav"; hash: string };

/** 화면 → 칸 */
export type ParentMsg =
  | { type: typeof EDIT_MSG_TYPE; v: 1; kind: "revert" }
  | { type: typeof EDIT_MSG_TYPE; v: 1; kind: "set"; edits: { i: number; text: string }[] }
  | { type: typeof EDIT_MSG_TYPE; v: 1; kind: "flush"; id: string };

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null && !Array.isArray(x);
const isIndex = (x: unknown): x is number => typeof x === "number" && Number.isInteger(x) && x >= 0 && x < 1e7;
const hashOk = (x: unknown): x is string => typeof x === "string" && x.length <= EDIT_HASH_MAX;
const SHA_RE = /^[0-9a-f]{64}$/;

/** 바뀐 곳 목록 검사: 200개, 글 하나 20,000자(old·text 각각), 합계 400,000자, 번호 중복 없음 */
export function editsOk(xs: unknown): xs is EditItem[] {
  if (!Array.isArray(xs) || xs.length > EDIT_MAX) return false;
  const seen = new Set<number>();
  let total = 0;
  for (const e of xs) {
    if (!isObj(e) || !isIndex(e.i) || typeof e.old !== "string" || typeof e.text !== "string") return false;
    if (e.old.length > EDIT_TEXT_MAX || e.text.length > EDIT_TEXT_MAX) return false;
    if (seen.has(e.i)) return false;
    seen.add(e.i);
    total += e.old.length + e.text.length;
    if (total > EDIT_TOTAL_MAX) return false;
  }
  return true;
}

/** 칸에서 온 메시지 모양 검사. 통과하지 못하면 null(받지 않음). 모르는 칸은 버린 새 객체를 돌려준다 */
export function parseFrameMessage(data: unknown): FrameMsg | null {
  if (!isObj(data) || data.type !== EDIT_MSG_TYPE || data.v !== 1) return null;
  const head = { type: EDIT_MSG_TYPE, v: 1 } as const;
  switch (data.kind) {
    case "ready":
      if (typeof data.sha256 !== "string" || !SHA_RE.test(data.sha256) || !isIndex(data.count) || !hashOk(data.hash)) return null;
      return { ...head, kind: "ready", sha256: data.sha256, count: data.count, hash: data.hash };
    case "edits": {
      if (!editsOk(data.edits) || !hashOk(data.hash)) return null;
      if (data.flush !== undefined && (typeof data.flush !== "string" || data.flush.length > EDIT_FLUSH_ID_MAX)) return null;
      const edits = data.edits.map((e) => ({ i: e.i, old: e.old, text: e.text }));
      return { ...head, kind: "edits", edits, hash: data.hash, ...(typeof data.flush === "string" ? { flush: data.flush } : {}) };
    }
    case "save":
      return { ...head, kind: "save" };
    case "nav":
      return hashOk(data.hash) ? { ...head, kind: "nav", hash: data.hash } : null;
    default:
      return null;
  }
}

/**
 * 충돌 뒤 다시 적용(6.7): 같은 번호의 조각 글이 원래 글과 같으면 그 번호, 아니면 원래 글이 같은 조각 중 아직 안 쓴 것 가운데
 * 번호가 가장 가까운 것(같으면 작은 번호), 없으면 실패. applied 는 새 번호를 단다.
 */
export function reapplyEdits(mine: readonly EditItem[], pieces: readonly { i: number; text: string }[]): { applied: EditItem[]; failed: EditItem[] } {
  const byI = new Map(pieces.map((p) => [p.i, p.text]));
  const used = new Set<number>();
  const at = new Map<EditItem, number>();
  // 먼저 제자리 그대로인 것
  for (const m of mine) {
    if (byI.get(m.i) === m.old && !used.has(m.i)) {
      used.add(m.i);
      at.set(m, m.i);
    }
  }
  for (const m of mine) {
    if (at.has(m)) continue;
    let best: number | null = null;
    for (const p of pieces) {
      if (p.text !== m.old || used.has(p.i)) continue;
      if (best === null || Math.abs(p.i - m.i) < Math.abs(best - m.i) || (Math.abs(p.i - m.i) === Math.abs(best - m.i) && p.i < best)) best = p.i;
    }
    if (best !== null) {
      used.add(best);
      at.set(m, best);
    }
  }
  const applied: EditItem[] = [];
  const failed: EditItem[] = [];
  for (const m of mine) {
    const i = at.get(m);
    if (i === undefined) failed.push(m);
    else applied.push({ i, old: m.old, text: m.text });
  }
  return { applied, failed };
}
