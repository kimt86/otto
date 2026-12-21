// 주제 쪽(O-72) 웹 길 — core /api/pages*. 쪽 시트·찾기 「주제」 묶음·기록 앱 칩·대화 칩이 쓴다.
import { call, type OttoSourceHit } from "../api.ts";

export type PageKind = "person" | "project" | "topic" | "place" | "inbox";

export interface PageHit {
  id: number;
  kind: PageKind;
  title: string;
  summary: string;
  sourceCount: number;
  score?: number;
}

export interface PageProposal {
  id: number;
  kind: "new" | "merge";
  title: string;
  pageKind: PageKind | null;
  pageId: number | null;
  otherPageId: number | null;
  pageTitle?: string;
  otherTitle?: string;
  reason: string;
  createdAt: string;
}

/** 쪽 본문이 가리키는 근거(자료 또는 기억 사실). kind fact 면 기억, gone 이면 사라진 자료 */
export type PageCite = Omit<OttoSourceHit, "id" | "snippet"> & { marker: string; id: number | null };

export interface RecordPanel {
  app: string;
  label: string;
  filter: Record<string, unknown>;
  last30: { count: number; sum: number | null };
  prev30: { count: number; sum: number | null };
  unit: "won" | "km" | null;
  total: number;
  recent: { id: number; date: string; line: string }[];
}

export interface PageView {
  page: {
    id: number;
    kind: PageKind;
    title: string;
    summary: string;
    body: string;
    userLines: string[];
    aliases: string[];
    status: string;
    createdBy: string;
    dirtyAt: string | null;
    rewrittenAt: string | null;
    createdAt: string;
    updatedAt: string;
    sourceCount: number;
    pendingCount: number;
  };
  cites: PageCite[];
  links: { id: number; title: string; kind: PageKind; relation: string }[];
  revisions: { id: number; by: "otto" | "user" | "seed"; at: string; changes: string[]; sources: number }[];
  records: RecordPanel[];
  /** 이 쪽이 품은 합치기(O-74 — 되돌리기). 옛 core 면 없음 */
  merges?: { id: number; gone: { id: number; title: string }; at: string; undoable: boolean; undoneAt: string | null }[];
}

/** 정리 상태(O-74 GET /api/pages/metrics — 코드가 센 숫자 일부) */
export interface PagesHealth {
  pages: { active: number };
  duplicates: { openPairs: number; rate: number | null };
  merges: { total: number; undone: number; wrongRate: number | null };
  sources: { unused: number; attachable: number; unusedRate: number | null };
  attach: { attached: number; movedLater: number; accuracyProxy: number | null };
}

export const pagesApi = {
  search: (q: string) => call<{ pages: PageHit[] }>(`/api/pages?q=${encodeURIComponent(q)}`),
  list: () => call<{ pages: (PageHit & { pendingCount: number; updatedAt: string })[]; proposals: PageProposal[] }>("/api/pages"),
  get: (id: number) => call<PageView>(`/api/pages/${id}`),
  edit: (id: number, body: string) => call<PageView>(`/api/pages/${id}`, { method: "PUT", body: JSON.stringify({ body }) }),
  proposals: () => call<{ proposals: PageProposal[] }>("/api/pages/proposals"),
  decide: (id: number, accept: boolean) => call<{ ok: true; pageId: number | null }>(`/api/pages/proposals/${id}`, { method: "POST", body: JSON.stringify({ accept }) }),
  metrics: () => call<{ metrics: PagesHealth }>("/api/pages/metrics"),
  undoMerge: (id: number) => call<{ ok: true; pageId: number }>(`/api/pages/merges/${id}/undo`, { method: "POST", body: "{}" }),
  forRecord: (app: string, id?: number | string) => call<{ pages: { id: number; title: string; kind: PageKind }[] }>(`/api/pages/for-record?app=${encodeURIComponent(app)}${id !== undefined ? `&id=${encodeURIComponent(String(id))}` : ""}`),
};

/** 쪽 시트 열림 이벤트(window) — 찾기·대화 칩·기록 앱 칩이 낸다. id 가 없으면 제안 목록 */
export const PAGE_SHEET_EVENT = "otto:page-sheet";
export type PageSheetOpen = { id?: number };

export function openPageSheet(detail: PageSheetOpen, target: EventTarget | null = typeof window === "undefined" ? null : window): void {
  target?.dispatchEvent(new CustomEvent<PageSheetOpen>(PAGE_SHEET_EVENT, { detail }));
}

export function onPageSheet(fn: (d: PageSheetOpen) => void, target: EventTarget | null = typeof window === "undefined" ? null : window): () => void {
  const h = (e: Event) => fn((e as CustomEvent<PageSheetOpen>).detail);
  target?.addEventListener(PAGE_SHEET_EVENT, h);
  return () => target?.removeEventListener(PAGE_SHEET_EVENT, h);
}

// ── 본문 조판(순수) ─────────────────────────────

/** 쪽을 고쳤다(시트 → 뒤에 열린 주제로 보기 화면이 다시 읽는다, O-77) */
const PAGE_EDITED = "otto:page-edited";
export function relayPageEdited(id: number): void {
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent<number>(PAGE_EDITED, { detail: id }));
}
export function onPageEdited(fn: (id: number) => void): () => void {
  if (typeof window === "undefined") return () => {};
  const h = (e: Event) => fn((e as CustomEvent<number>).detail);
  window.addEventListener(PAGE_EDITED, h);
  return () => window.removeEventListener(PAGE_EDITED, h);
}

export interface BodyLine {
  kind: "head" | "line" | "blank";
  text: string;
  /** 근거 번호(각주 차례, 1부터)와 표시 */
  cites: { n: number; marker: string }[];
  /** 근거 없는 글 줄 = OTTO 의 추론 */
  inferred: boolean;
  /** 「이전엔 …」 — 지난 주장 */
  past: boolean;
  /** 사용자가 쓴 줄 */
  mine: boolean;
  bullet: boolean;
}

const CITE = /\[(c|f):(\d+)\]/g;

/** 본문 → 줄들 + 근거 차례(처음 나온 차례로 번호) */
export function bodyLines(body: string, userLines: string[]): { lines: BodyLine[]; order: string[] } {
  const order: string[] = [];
  const mine = new Set(userLines.map((l) => l.trim()));
  const lines = body.split("\n").map((raw): BodyLine => {
    const l = raw.trim();
    if (!l) return { kind: "blank", text: "", cites: [], inferred: false, past: false, mine: false, bullet: false };
    if (/^#{1,6}\s/.test(l)) return { kind: "head", text: l.replace(/^#+\s*/, ""), cites: [], inferred: false, past: false, mine: false, bullet: false };
    const cites: { n: number; marker: string }[] = [];
    for (const m of l.matchAll(CITE)) {
      const marker = `${m[1]}:${m[2]}`;
      let i = order.indexOf(marker);
      if (i < 0) i = order.push(marker) - 1;
      if (!cites.some((c) => c.marker === marker)) cites.push({ n: i + 1, marker });
    }
    const bullet = /^[-*]\s+/.test(l);
    const text = l.replace(CITE, "").replace(/^[-*]\s+/, "").trim();
    return { kind: "line", text, cites, inferred: !cites.length && !mine.has(l), past: /^이전엔\s/.test(text), mine: mine.has(l), bullet };
  });
  return { lines, order };
}

/** 대화 말의 meta.pageNote(붙임 한 줄·아침 한 줄) → 칩에 쓸 쪽·제안. 아니면 null(순수) */
export function pageNoteOf(meta: Record<string, unknown> | null | undefined): { pages: { id: number; title: string }[]; proposals: number } | null {
  if (!meta || (meta.pageNote !== "attach" && meta.pageNote !== "night")) return null;
  const pages = Array.isArray(meta.pages) ? meta.pages.filter((p): p is { id: number; title: string } => !!p && typeof p.id === "number" && typeof p.title === "string") : [];
  const proposals = Array.isArray(meta.proposals) ? meta.proposals.length : 0;
  return { pages, proposals };
}
