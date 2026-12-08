// OTTO U47b: 모모 apps/web/src/nanalog/lib/vault/vault.ts 에서 복사 — 바꾼 것은 상대 import 끝에 .ts 를 붙인 것뿐(node 가 바로 읽게).
// nanalog 447127a 에서 복사 — scripts/nanalog-sync.mjs. 손으로 고치지 말 것.
// 비밀 보관함의 순수 계산 — 정렬·찾기·검사. 값(value)은 찾기에 쓰지 않는다(화면 밖으로 새지 않게).

import { isIsoDate } from '../ledger/ledger.ts';
import type { Row, Values } from '../store/schema.ts';

export const MASK = '••••••••';
/** 보기를 누른 값이 다시 가려지기까지. */
export const REVEAL_MS = 20_000;
export const COPIED_MS = 2_000;

export const str = (r: Row, k: string) => String(r.values[k] ?? '');
export const list = (r: Row, k: string) => (r.values[k] as string[] | null) ?? [];

/** 서비스 이름순, 같으면 계정순. */
export function byService(a: Row, b: Row): number {
  return str(a, 'service').localeCompare(str(b, 'service'), 'ko') || str(a, 'account').localeCompare(str(b, 'account'), 'ko') || a.row - b.row;
}

/** 서비스·계정·메모·태그로 찾고, 태그 하나로 거른다. */
export function filterSecrets(rows: Row[], q: string, tag: string | null): Row[] {
  const needle = q.trim().toLowerCase();
  return rows
    .filter(
      (r) =>
        (!tag || list(r, 'tags').includes(tag)) &&
        (!needle || [str(r, 'service'), str(r, 'account'), str(r, 'note'), ...list(r, 'tags')].some((s) => s.toLowerCase().includes(needle))),
    )
    .sort(byService);
}

/** 쓴 태그 — 많이 쓴 것 먼저. */
export function tagsOf(rows: Row[]): string[] {
  const n = new Map<string, number>();
  for (const r of rows) for (const t of list(r, 'tags')) n.set(t, (n.get(t) ?? 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'ko')).map(([t]) => t);
}

export function validateSecret(v: Values): string[] {
  const errs: string[] = [];
  if (!String(v.service ?? '').trim()) errs.push('서비스 이름을 적어 주세요');
  if (v.date && !isIsoDate(String(v.date))) errs.push('날짜를 다시 골라 주세요');
  return errs;
}

/** 폼 → 시트 한 줄. 글자 칸은 앞뒤 빈칸을 걷되 값은 그대로 둔다(비밀번호의 빈칸도 값이다). */
export function toValues(f: { service: string; account: string; value: string; note: string; tags: string[]; date: string }): Values {
  return {
    service: f.service.trim(),
    account: f.account.trim(),
    value: f.value,
    note: f.note.trim(),
    tags: f.tags,
    date: f.date || null,
  };
}
