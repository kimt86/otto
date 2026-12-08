// OTTO U47: 모모 apps/web/src/nanalog/lib/reading/reading.ts 에서 복사 — 바꾼 것은 상대 import 끝에 .ts 를 붙인 것뿐(node 가 바로 읽게).
// nanalog 447127a 에서 복사 — scripts/nanalog-sync.mjs. 손으로 고치지 말 것.
// 독서 화면의 셈 — 순수 함수(구글 호출 없음). 줄 세우기·상태별 개수·올해 완독·찾기.

import type { Row } from '../store/schema.ts';
import { STATUSES } from './spec.ts';

export const str = (r: Row, k: string) => String(r.values[k] ?? '');
export const numOf = (r: Row, k: string): number | null => {
  const v = r.values[k];
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
};

/** 빈 날짜는 뒤로, 있으면 최근 먼저. */
const dateDesc = (a: string, b: string) => (a === b ? 0 : !a ? 1 : !b ? -1 : a < b ? 1 : -1);

/** 읽는 중 먼저 → 완독일 최근 순 → 시작일 최근 순 → 제목. */
export function sortBooks(rows: Row[]): Row[] {
  const reading = (r: Row) => (str(r, 'status') === '읽는 중' ? 0 : 1);
  return [...rows].sort(
    (a, b) =>
      reading(a) - reading(b) ||
      dateDesc(str(a, 'finished'), str(b, 'finished')) ||
      dateDesc(str(a, 'started'), str(b, 'started')) ||
      str(a, 'title').localeCompare(str(b, 'title'), 'ko'),
  );
}

/** 상태마다 몇 권 — 목록의 상태는 0 이어도 키가 있다. 목록 밖 값(시트에서 적은 것)도 센다. */
export function statusCounts(rows: Row[]): Record<string, number> {
  const out: Record<string, number> = Object.fromEntries(STATUSES.map((s) => [s, 0]));
  for (const r of rows) {
    const s = str(r, 'status');
    if (s) out[s] = (out[s] ?? 0) + 1;
  }
  return out;
}

/** 그 해에 다 읽은 책 — 완독일로 센다. */
export const finishedIn = (rows: Row[], year: string) => rows.filter((r) => str(r, 'finished').startsWith(`${year}-`)).length;

/** 상태('' = 전체)와 찾는 말(제목·저자)로 거른다. */
export function filterBooks(rows: Row[], status: string, q: string): Row[] {
  const needle = q.trim().toLowerCase();
  return rows.filter(
    (r) =>
      (!status || str(r, 'status') === status) &&
      (!needle || [str(r, 'title'), str(r, 'author')].some((s) => s.toLowerCase().includes(needle))),
  );
}

/** 2026-03-02 → 2026.3.2 */
export const dotDate = (iso: string) => (iso ? `${iso.slice(0, 4)}.${Number(iso.slice(5, 7))}.${Number(iso.slice(8, 10))}` : '');

/** 시작일 ~ 완독일. 둘 다 없으면 ''. */
export function period(started: string, finished: string): string {
  if (!started && !finished) return '';
  if (started === finished) return dotDate(started);
  return `${dotDate(started)} ~ ${dotDate(finished)}`.trim();
}

/** 링크 칸 — 스킴이 없으면 https 를 붙인다. 글자가 링크가 아니면 ''. */
export function normalizeUrl(s: string): string {
  const t = s.trim();
  if (!t) return '';
  if (/^https?:\/\//i.test(t)) return t;
  return /^[\w-]+(\.[\w-]+)+([/?#].*)?$/.test(t) ? `https://${t}` : t;
}
export const isHttp = (s: string) => /^https?:\/\/\S+$/i.test(s.trim());
