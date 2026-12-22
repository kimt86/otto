// 모아 보기(O-81) — 「기록」 첫 화면. 원래 있던 기록 화면(렌즈)과 모아 보기에 둔 대시보드를 한 줄에 세운다.
// 기록 화면의 그림도 대시보드와 같은 정의로 적어 두고 같은 셈으로 그린다. 비밀 보관함은 들지 않는다.
import type { BoardPart, BoardSpec, BoardUnit, PartData } from "@otto/shared/board";
import type { DatabaseSync } from "node:sqlite";
import { partData } from "./spec.ts";
import { specOf, type Board, type BoardStore, type ShelfOrder } from "./store.ts";

export interface ShelfItem {
  key: string;
  /** 대시보드 이름. 기록 화면은 null(웹이 제 낱말로), 내가 만든 기록은 그 이름 */
  title: string | null;
  unit: BoardUnit;
  span: number;
  /** 그림 하나 */
  part: BoardPart;
  data: PartData;
  /** 가장 늦은 기록의 날 */
  last: string | null;
  /** 확인 목록이면 고른 것 */
  checks?: string[];
}

const one = (unit: BoardUnit, span: number, part: BoardPart): BoardSpec => ({ unit, spans: [span], span, parts: [part] });
/** 원래 있던 기록 화면(웹 렌즈 id) */
const LENSES: Record<string, BoardSpec> = {
  money: one("month", 6, { kind: "bars", q: { app: "ledger", field: "amount" } }),
  body: one("week", 8, { kind: "bars", q: { app: "workout", kind: "run,weight,other" } }),
  words: one("day", 28, { kind: "days", q: { app: "diary" } }),
  food: one("day", 28, { kind: "days", q: { app: "meal" } }),
  read: one("month", 12, { kind: "list", q: { app: "reading" }, limit: 3 }),
  place: one("month", 12, { kind: "list", q: { app: "travel" }, limit: 3 }),
};

export const lastOf = (d: PartData): string | null => (d.kind === "series" ? d.s.last : d.kind === "pair" ? ([d.a.last, d.b.last].filter((x) => x !== null).sort().at(-1) ?? null) : d.kind === "list" ? d.last : null);

/** 그림으로 세울 부품: 그래프 → 줄 → 숫자 → 확인 목록 */
const FACE: readonly BoardPart["kind"][] = ["pair", "bars", "days", "rank", "list", "number", "checks"];
export function faceOf(spec: BoardSpec): BoardPart {
  for (const k of FACE) {
    const p = spec.parts.find((x) => x.kind === k);
    if (p) return p;
  }
  return spec.parts[0]!;
}

function item(db: DatabaseSync, key: string, title: string | null, spec: BoardSpec, part: BoardPart, today: string): ShelfItem {
  let data: PartData;
  try {
    data = partData(db, { ...spec, spans: [spec.span] }, part, today);
  } catch {
    data = { kind: "error" };
  }
  if (data.kind === "list") data = { ...data, lines: data.lines.slice(0, 3) };
  return { key, title, unit: spec.unit, span: spec.span, part, data, last: lastOf(data) };
}

export const boardItem = (db: DatabaseSync, b: Board, today: string): ShelfItem => {
  const spec = specOf(b);
  const span = b.state.span && spec.spans.includes(b.state.span) ? b.state.span : spec.span;
  const face = faceOf(spec);
  const at = b.state.at?.[String(spec.parts.indexOf(face))];
  const x = item(db, `board:${b.id}`, b.title, { ...spec, span }, face.kind === "pair" && at !== undefined ? { ...face, at } : face, today);
  return x.part.kind === "checks" ? { ...x, last: b.updatedAt.slice(0, 10), checks: b.state.checks ?? [] } : x;
};

/** 모아 보기 한 장. 한 번도 적지 않은 기록 화면은 빼고 그 이름만 empty 로 */
export function shelf(d: { db: DatabaseSync; store: BoardStore; order: ShelfOrder }, today: string): { items: ShelfItem[]; empty: string[]; fixed: boolean } {
  const lens = Object.entries(LENSES).map(([id, spec]) => item(d.db, `lens:${id}`, null, spec, spec.parts[0]!, today));
  const custom = (d.db.prepare("SELECT id, name FROM custom_apps WHERE archived_at IS NULL ORDER BY id").all() as { id: number; name: string }[]).map((a) => {
    const spec = one("month", 6, { kind: "bars", q: { app: `custom:${a.id}` } });
    return item(d.db, `lens:custom-${a.id}`, a.name, spec, spec.parts[0]!, today);
  });
  const boards = d.store
    .list()
    .filter((b) => b.kept)
    .map((b) => boardItem(d.db, b, today));
  const rec = [...lens, ...custom];
  return { items: d.order.sort([...boards, ...rec.filter((x) => x.last)]), empty: rec.filter((x) => !x.last).map((x) => x.key), fixed: d.order.fixed };
}
