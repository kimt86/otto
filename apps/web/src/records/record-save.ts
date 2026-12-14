// 기록 저장 규칙(낡은 col-form.tsx 의 논리 부분만 옮김 — 화면부는 지웠다. docs/design.md §7).
// 고치기는 바뀐 칸만 쓴다(changedValues → PATCH /api/records/:app/:id).
import type { Col, Value, Values } from "./model.ts";
import { recordsApi } from "./records-api.ts";
import { t } from "../i18n.ts";

export const blank = (v: Value | undefined) => v == null || v === "" || (Array.isArray(v) && !v.length);

/** 꼭 채울 칸이 비었는지 — 숨긴 칸·본문 칸은 묻지 않는다 */
export function missing(cols: Col[], v: Values): string[] {
  return cols.filter((c) => c.required && !c.hidden && c.kind !== "doc" && blank(v[c.key])).map((c) => t("records.fillIn", { header: c.header }));
}

const same = (a: Value | undefined, b: Value | undefined) => (blank(a) && blank(b)) || JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** 고치기 전(읽은 값)과 고친 뒤를 맞대어 바뀐 칸만. 빈 값끼리(null·''·[])는 같다고 본다 */
export function changedValues(before: Values, after: Values, cols: Col[]): Values {
  const out: Values = {};
  for (const c of cols) if (c.key in after && !same(before[c.key], after[c.key])) out[c.key] = after[c.key] ?? null;
  return out;
}

/** 있던 기록 고치기 — 바뀐 칸만 PATCH(바뀐 게 없으면 서버에 가지 않는다). 쓴 칸 key 들을 돌려준다 */
export async function saveChanged(app: string, id: string, before: Values, after: Values, cols: Col[], api: Pick<typeof recordsApi, "patch"> = recordsApi): Promise<string[]> {
  const changed = changedValues(before, after, cols);
  const keys = Object.keys(changed);
  if (keys.length) await api.patch(app, id, changed);
  return keys;
}

/** 새 기록 만들기 — 칸 정의에 있는 값 중 빈 것은 빼고 보낸다(서버가 기본값을 넣는다). 만든 기록 번호(글자) */
export async function createRecord(app: string, values: Values, cols: Col[], api: Pick<typeof recordsApi, "create"> = recordsApi): Promise<string> {
  const fields: Values = {};
  for (const c of cols) if (!blank(values[c.key])) fields[c.key] = values[c.key] ?? null;
  const r = await api.create(app, fields);
  return String(r.record.id);
}

/** 입력에서 글 칸의 앞뒤 빈칸 정리(비밀 값은 그대로) */
export function tidy(cols: Col[], v: Values): Values {
  const out: Values = { ...v };
  for (const c of cols) if (c.kind !== "secret" && typeof out[c.key] === "string") out[c.key] = (out[c.key] as string).trim() || null;
  return out;
}
