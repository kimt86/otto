// 대화 안 문서(O-77)의 웹 길 — core /api/docs*. 문서가 바뀌면 SSE docs.updated → window "otto:docs"(App 이 낸다).
import { call, type Message } from "../api.ts";

export interface DocMeta {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  /** 새 판부터 */
  versions: { n: number; at: string; note: string | null; bytes: number }[];
}
/** 답에 붙은 문서(core 가 meta.docs 에 남긴다) */
export interface TurnDoc {
  id: string;
  v: number;
  title: string;
  /** 대시보드(O-81). 없으면 HTML 문서 */
  kind?: "board";
}

export const docsApi = {
  list: () => call<{ docs: { id: string; title: string; updatedAt: string; v: number }[] }>("/api/docs"),
  get: (id: string) => call<{ doc: DocMeta }>(`/api/docs/${id}`),
  saveState: (id: string, state: Record<string, unknown>) => call<{ ok: true }>(`/api/docs/${id}/state`, { method: "PUT", body: JSON.stringify({ state }) }),
  restore: (id: string, version: number, note: string) => call<{ doc: DocMeta }>(`/api/docs/${id}/restore`, { method: "POST", body: JSON.stringify({ version, note }) }),
};

export const docViewUrl = (id: string, v: number, daylight: "day" | "night") => `/api/docs/${id}/view?v=${v}&daylight=${daylight}`;

/** 메시지의 문서(꼴이 맞는 것만) */
export function docsOf(m: Pick<Message, "meta">): TurnDoc[] {
  const l = m.meta?.docs;
  return Array.isArray(l) ? (l as TurnDoc[]).filter((d) => d && /^[a-z0-9]{10}$/.test(String(d.id)) && Number.isInteger(d.v) && d.v > 0 && typeof d.title === "string") : [];
}

/** 문서마다 마지막으로 나온 말 번호 — 그 말에만 띄우고 앞의 것은 한 줄로 */
export function lastShown(ms: readonly Pick<Message, "id" | "meta">[]): ReadonlyMap<string, string> {
  const out = new Map<string, string>();
  for (const m of ms) for (const d of docsOf(m)) out.set(d.id, m.id);
  return out;
}

export const DOCS_CHANGED = "otto:docs";
export function relayDoc(id: string): void {
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent<string>(DOCS_CHANGED, { detail: id }));
}
export function onDoc(fn: (id: string) => void): () => void {
  if (typeof window === "undefined") return () => {};
  const h = (e: Event) => fn((e as CustomEvent<string>).detail);
  window.addEventListener(DOCS_CHANGED, h);
  return () => window.removeEventListener(DOCS_CHANGED, h);
}
