// 본문(마크다운) 기록 저장(U37a — 모모 nanalog/doc-save.ts 를 옮김). 화면 밖 함수로 떼어 시험한다.
// 모모: 구글 문서 만들기 → 문서 3-way 병합(충돌이면 고르기) → 시트 줄 더하기·바뀐 칸만 고치기 → 문서 이름 바꾸기.
// OTTO: 본문이 기록 줄의 마크다운 칸(body_md)이라 한 번에 —
//   새 기록: POST /api/records/:app {칸들 + 본문}(빈 칸은 뺌).
//   있던 기록: 칸과 본문을 읽은 값과 맞대어 **바뀐 칸만** PATCH(모모 NOTES 21행 — 못 읽은 칸을 빈칸으로 덮지 않게). 바뀐 게 없으면 서버에 가지 않는다.
// 문서 충돌 고르기(ConflictDialog)는 없다 — 원본이 DB 한 곳이고, 다른 기기에서 고친 것은 PATCH 가 바꾼 칸만 덮는다(같은 칸이면 나중 것이 이긴다, 가설: 1인용이라 충분).
import { blank, changedValues } from "./record-save.ts";
import { fromMarkdown, toMarkdown, type Block } from "./doc-blocks.ts";
import type { Col, Values } from "./model.ts";
import { recordsApi, type RecordData } from "./records-api.ts";

export interface DocSaveInput {
  app: string;
  cols: Col[];
  /** 본문 칸 key(bodyMd) */
  docKey: string;
  /** 있던 기록 번호(새 기록이면 null) */
  rowId: string | null;
  /** 읽은(또는 마지막으로 저장한) 본문 마크다운 */
  base: string;
  mine: Block[];
  meta: Values;
  /** 읽은(또는 마지막으로 저장한) 칸 값 — 본문 칸 빼고. 새 기록이면 null */
  savedMeta: Values | null;
}

export interface DocSaveResult {
  rowId: string;
  /** 저장한 본문 마크다운과 그것을 다시 읽은 블록 */
  md: string;
  fresh: Block[];
  isNew: boolean;
  /** 서버에 보낸 칸 key 들(바뀐 게 없으면 빈 목록) */
  wrote: string[];
  record: RecordData | null;
}

export async function saveDocEntry(i: DocSaveInput, api: Pick<typeof recordsApi, "create" | "patch"> = recordsApi): Promise<DocSaveResult> {
  const md = toMarkdown(i.mine);
  const values: Values = { ...i.meta, [i.docKey]: md };
  const known = new Set(i.cols.map((c) => c.key));
  if (!i.rowId) {
    const fields: Values = {};
    for (const [k, v] of Object.entries(values)) if (known.has(k) && !blank(v)) fields[k] = v;
    const r = await api.create(i.app, fields);
    const saved = typeof r.record[i.docKey] === "string" ? (r.record[i.docKey] as string) : md;
    return { rowId: String(r.record.id), md: saved, fresh: fromMarkdown(saved), isNew: true, wrote: Object.keys(fields), record: r.record };
  }
  const changed = changedValues({ ...(i.savedMeta ?? {}), [i.docKey]: i.base }, values, i.cols);
  const wrote = Object.keys(changed);
  const r = wrote.length ? await api.patch(i.app, i.rowId, changed) : null;
  return { rowId: i.rowId, md, fresh: fromMarkdown(md), isNew: false, wrote, record: r?.record ?? null };
}
