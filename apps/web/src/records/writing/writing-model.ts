// 일기·메모 글쓰기 지면의 셈(D2-5). 저장은 바뀐 칸만(제목·본문·날짜) — 새 글이면 만들고, 있던 글이면 PATCH. 화면 밖이라 시험한다.
import { fromMarkdown } from "../doc-blocks.ts";
import { previewLines } from "../preview.ts";
import { recordsApi, type RecordData, type RecordValue } from "../records-api.ts";

export type WritingApp = "diary" | "memo";

export interface WritingDoc {
  app: WritingApp;
  /** 있던 글 번호. 새 글이면 null */
  id: number | null;
  date: string;
  title: string;
  /** 본문 마크다운 */
  body: string;
  /** 읽기 지면 머리 아래 한 줄(기분·날씨·장소·사람) */
  meta?: string;
  /** 쓴 시각(HH:MM) */
  time?: string;
}

const s = (v: RecordValue | undefined) => (typeof v === "string" ? v : v == null ? "" : String(v));
const list = (v: RecordValue | undefined) => (Array.isArray(v) ? v : []);

/** 기록 한 줄 → 글 */
export function docOf(app: WritingApp, r: RecordData, time?: string): WritingDoc {
  const meta =
    app === "diary"
      ? [[s(r.mood), s(r.weather)].filter(Boolean).join(" "), s(r.place), list(r.people).join(", ")].filter(Boolean).join(" · ")
      : list(r.tags).join(" · ");
  return { app, id: r.id, date: s(r.date), title: s(r.title), body: s(r.bodyMd), ...(meta ? { meta } : {}), ...(time ? { time } : {}) };
}

export const blankDoc = (app: WritingApp, date: string): WritingDoc => ({ app, id: null, date, title: "", body: "" });

/** 본문 미리 보기 — 앞 문단 글을 한 줄로 이어(빈 줄·사진 빼고). 제목만 있으면 제목 */
export function previewText(doc: Pick<WritingDoc, "title" | "body">, max = 160): string {
  const t = previewLines(fromMarkdown(doc.body), 8, 400).join(" ").replace(/\s+/g, " ").trim();
  const out = t || doc.title.trim();
  return out.length > max ? `${out.slice(0, max - 1)}…` : out;
}

/** 글자 수(빈칸 빼고 — 원고지처럼) */
export const charCount = (text: string) => text.replace(/\s/g, "").length;

/** 저장할 것 — 새 글이면 비지 않은 칸 전부, 있던 글이면 바뀐 칸만. 쓸 게 없으면 null */
export function writePlan(before: WritingDoc, after: WritingDoc): { create: boolean; fields: Record<string, RecordValue> } | null {
  const fields: Record<string, RecordValue> = {};
  if (after.id === null) {
    if (!after.title.trim() && !after.body.trim()) return null;
    fields.date = after.date;
    if (after.title.trim()) fields.title = after.title;
    fields.bodyMd = after.body;
    return { create: true, fields };
  }
  if (after.title !== before.title) fields.title = after.title;
  if (after.body !== before.body) fields.bodyMd = after.body;
  if (after.date !== before.date) fields.date = after.date;
  return Object.keys(fields).length ? { create: false, fields } : null;
}

/** 저장하고 저장된 글(번호가 붙은)을 돌려준다. 쓸 게 없으면 그대로 */
export async function saveWriting(before: WritingDoc, after: WritingDoc, api: Pick<typeof recordsApi, "create" | "patch"> = recordsApi): Promise<WritingDoc> {
  const plan = writePlan(before, after);
  if (!plan) return after;
  if (plan.create) {
    const r = await api.create(after.app, plan.fields);
    return { ...after, id: r.record.id };
  }
  await api.patch(after.app, after.id!, plan.fields);
  return after;
}
