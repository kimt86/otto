// OTTO U47: 모모 apps/web/src/nanalog/lib/memo/memo.ts 에서 복사 — 바꾼 것은 상대 import 끝에 .ts 를 붙인 것뿐(node 가 바로 읽게).
// nanalog 447127a 에서 복사 — scripts/nanalog-sync.mjs. 손으로 고치지 말 것.
// 메모 화면의 순수 계산 — 고정 먼저·최신순 정렬, 찾기, 카드 미리보기 글자. 구글 호출 없음.

import type { Block } from '../doc/blocks.ts';
import type { Row, Values } from '../store/schema.ts';
import { COLOR_VAR } from './spec.ts';

export const str = (r: Row, k: string) => String(r.values[k] ?? '');
export const list = (r: Row, k: string) => (r.values[k] as string[] | null) ?? [];

/** 카드 바탕 — 기본(또는 모르는 색)은 표면색. */
export const cardColor = (color: string) => COLOR_VAR[color] ?? 'var(--surface)';

/** 최신 먼저 — 날짜, 같으면 시트 아래 줄. 날짜 없는 줄은 맨 뒤. */
export function newestFirst(a: Row, b: Row): number {
  const [ad, bd] = [str(a, 'date'), str(b, 'date')];
  if (ad !== bd) return !ad ? 1 : !bd ? -1 : ad < bd ? 1 : -1;
  return b.row - a.row;
}

/** 고정됨 / 나머지 — 둘 다 최신순. */
export function splitPinned(rows: Row[]): { pinned: Row[]; others: Row[] } {
  const sorted = [...rows].sort(newestFirst);
  return { pinned: sorted.filter((r) => r.values.pinned === true), others: sorted.filter((r) => r.values.pinned !== true) };
}

/** 제목·라벨로 찾고, 라벨 하나로 거른다. */
export function filterMemos(rows: Row[], q: string, label: string | null): Row[] {
  const needle = q.trim().toLowerCase();
  return rows.filter(
    (r) =>
      (!label || list(r, 'labels').includes(label)) &&
      (!needle || [str(r, 'title'), ...list(r, 'labels')].some((s) => s.toLowerCase().includes(needle))),
  );
}

/** 쓴 라벨 — 많이 쓴 것 먼저. */
export function labelsOf(rows: Row[]): string[] {
  const n = new Map<string, number>();
  for (const r of rows) for (const t of list(r, 'labels')) n.set(t, (n.get(t) ?? 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'ko')).map(([t]) => t);
}

/** 카드 미리보기 — 본문 앞쪽의 글 문단에서 몇 줄. 빈 줄은 건너뛰고 글머리는 •, 긴 줄은 자른다. */
export function previewLines(blocks: Block[], max = 6, width = 120): string[] {
  const out: string[] = [];
  for (const b of blocks) {
    if (b.kind !== 'text') continue;
    for (const line of b.text.split('\n')) {
      const t = line.trim();
      if (!t) continue;
      const s = t.length > width ? `${t.slice(0, width - 1)}…` : t;
      out.push(b.bullet ? `• ${s}` : s);
      if (out.length >= max) return out;
    }
  }
  return out;
}

/** 문서 이름 — 제목이 없으면 날짜로. */
export const docName = (v: Values, today: string) => String(v.title ?? '').trim() || `메모 ${v.date || today}`;
