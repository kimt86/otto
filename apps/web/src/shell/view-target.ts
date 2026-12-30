// 지금 보는 것(O-77 「하나의 OTTO」) — 주소 하나를 「무엇을 보고 있나」(종류·id·이름·고른 날)로 바꾼다.
//   대화를 보낼 때 맥락으로 함께 가서 OTTO 가 「이거」를 알아듣고(core <view>), 위쪽 탭의 이름을 지을 때도 쓴다.
//   이름은 화면이 읽은 것을 여기 적어 둔다(rememberName) — 주소만으로는 id 밖에 모른다. 비밀 보관함은 대상이 되지 않는다.
import { boardHash, DAY_BOOK_HASH, docHash, LENS_ALIAS, PAGES_HASH, pageHash, PLAN_HASH, RECORDS_HASH, tabPathHash, TODAY_HASH, WORKSHOP_LIST_HASH, type Route } from "../nav.ts";

/** core 의 <view> 가 아는 종류 */
export type TargetKind = "project" | "record" | "page" | "doc" | "board" | "today" | "plan";
export interface ViewTarget {
  kind: TargetKind;
  id: string;
  name?: string;
  date?: string;
}

const names = new Map<string, string>();
export const targetKey = (t: Pick<ViewTarget, "kind" | "id">): string => `${t.kind}:${t.id}`;
/** 읽은 이름을 적어 둔다(탭·프로젝트 목록·쪽·문서) */
export function rememberName(kind: TargetKind, id: string | number, name: string): void {
  if (name.trim()) names.set(`${kind}:${id}`, name.trim().slice(0, 200));
}
/** 터미널 이름(대상 종류가 아니라서 따로 — O-120) */
export const rememberTerm = (host: string, pane: string, name: string): void => void names.set(`term:${host}/${pane}`, name.slice(0, 200));
export const nameOf = (key: string): string | undefined => names.get(key);

export const vaultView = (r: Route): boolean => r.view === "tab" && r.tab === "records" && (r.path[0] ?? "").startsWith("vault");

const DATE = /^\d{4}(-\d\d){0,2}$/;

/** 주소 → 대상(없으면 null — 대화·심부름·들은 것·설정 등) */
export function targetOf(r: Route): ViewTarget | null {
  const t = bare(r);
  if (!t) return null;
  const name = nameOf(targetKey(t));
  return { ...t, ...(name ? { name } : {}) };
}

function bare(r: Route): ViewTarget | null {
  if (r.view === "doc") return { kind: "doc", id: r.id };
  if (r.view === "board") return { kind: "board", id: r.id };
  if (r.view === "pages") return r.id === undefined ? { kind: "record", id: "topics" } : { kind: "page", id: String(r.id) };
  if (r.view !== "tab" || vaultView(r)) return null;
  if (r.tab === "today") return { kind: "today", id: "today", ...(r.path[0] === "diary" && DATE.test(r.path[1] ?? "") ? { date: r.path[1]! } : {}) };
  if (r.tab === "plan") return { kind: "plan", id: "plan" };
  if (r.tab === "workshop") return r.path[0] === "projects" && r.path[1] ? { kind: "project", id: r.path[1] } : null;
  if (r.tab === "records") {
    if (!r.path.length) return { kind: "record", id: "shelf" };
    const lens = r.path[0] ? (LENS_ALIAS[r.path[0]] ?? r.path[0]) : "all";
    const date = r.path.find((x, i) => i > 0 && DATE.test(x));
    return { kind: "record", id: lens, ...(date ? { date } : {}) };
  }
  return null;
}

/** 대상 → 주소 */
export function hashOfTarget(kind: TargetKind, id: string): string {
  switch (kind) {
    case "project":
      return `${WORKSHOP_LIST_HASH}/${encodeURIComponent(id)}`;
    case "page":
      return pageHash(id);
    case "doc":
      return docHash(id);
    case "board":
      return boardHash(id);
    case "today":
      return TODAY_HASH;
    case "plan":
      return PLAN_HASH;
    case "record":
      return id === "topics" ? PAGES_HASH : id === "shelf" ? RECORDS_HASH : id === "all" ? DAY_BOOK_HASH : tabPathHash("records", id);
  }
}
