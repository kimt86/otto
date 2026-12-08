// OTTO U47: 모모 apps/web/src/nanalog/lib/travel/travel.ts 에서 복사 — 바꾼 것은 상대 import 끝에 .ts 를 붙인 것뿐(node 가 바로 읽게).
// nanalog 447127a 에서 복사 — scripts/nanalog-sync.mjs. 손으로 고치지 말 것.
// 여행 화면의 순수 계산 — 기간 글자(박/일)·연도 묶기·찾기·검사. 구글 호출 없음.

import { isIsoDate } from '../ledger/ledger.ts';
import type { Row, Values } from '../store/schema.ts';

export const str = (r: Row, k: string) => String(r.values[k] ?? '');
export const list = (r: Row, k: string) => (r.values[k] as string[] | null) ?? [];

const dayNo = (iso: string) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) / 86_400_000;
/** 2025-05-21 → 2025.5.21 */
const ymd = (iso: string) => `${iso.slice(0, 4)}.${Number(iso.slice(5, 7))}.${Number(iso.slice(8, 10))}`;
const md = (iso: string) => `${Number(iso.slice(5, 7))}.${Number(iso.slice(8, 10))}`;

/** 묵은 밤 수 — 끝이 없거나 시작과 같으면 0, 끝이 시작보다 앞이면 null. */
export function nights(start: string, end: string | null): number | null {
  if (!end || end === start) return 0;
  const n = dayNo(end) - dayNo(start);
  return n < 0 ? null : n;
}

/** 4박 5일 / 당일 — 끝이 시작보다 앞이면 null. */
export function durationLabel(start: string, end: string | null): string | null {
  const n = nights(start, end);
  return n == null ? null : n === 0 ? '당일' : `${n}박 ${n + 1}일`;
}

/** 2025.5.21 – 5.25 · 4박 5일 / 2025.5.21 · 당일 / 해를 넘기면 끝에도 연도. */
export function rangeLabel(start: string | null, end: string | null): string {
  if (!start) return end ? `~ ${ymd(end)}` : '날짜 없음';
  const d = durationLabel(start, end);
  if (d === '당일') return `${ymd(start)} · 당일`;
  const to = end!.slice(0, 4) === start.slice(0, 4) ? md(end!) : ymd(end!);
  return `${ymd(start)} – ${to}${d ? ` · ${d}` : ''}`;
}

/** 최신 여행 먼저 — 시작일, 같으면 종료일, 같으면 시트 아래 줄. */
export function newestFirst(a: Row, b: Row): number {
  const [as, bs] = [str(a, 'start'), str(b, 'start')];
  if (as !== bs) return as < bs ? 1 : -1;
  const [ae, be] = [str(a, 'end'), str(b, 'end')];
  if (ae !== be) return ae < be ? 1 : -1;
  return b.row - a.row;
}

/** 시작 연도로 묶는다(최신 연도 먼저, 날짜 없는 줄은 맨 뒤). */
export function groupByYear(rows: Row[]): [string, Row[]][] {
  const m = new Map<string, Row[]>();
  for (const r of [...rows].sort(newestFirst)) {
    const y = str(r, 'start').slice(0, 4) || '날짜 없음';
    m.set(y, [...(m.get(y) ?? []), r]);
  }
  return [...m].sort(([a], [b]) => (a === '날짜 없음' ? 1 : b === '날짜 없음' ? -1 : a < b ? 1 : a > b ? -1 : 0));
}

/** 제목·태그·비고로 찾고, 태그 하나로 거른다. */
export function filterTrips(rows: Row[], q: string, tag: string | null): Row[] {
  const needle = q.trim().toLowerCase();
  return rows.filter(
    (r) =>
      (!tag || list(r, 'tags').includes(tag)) &&
      (!needle || [str(r, 'title'), str(r, 'note'), ...list(r, 'tags')].some((s) => s.toLowerCase().includes(needle))),
  );
}

/** 쓴 태그 — 많이 쓴 것 먼저. */
export function tagsOf(rows: Row[]): string[] {
  const n = new Map<string, number>();
  for (const r of rows) for (const t of list(r, 'tags')) n.set(t, (n.get(t) ?? 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'ko')).map(([t]) => t);
}

export function validateTrip(v: Values): string[] {
  const errs: string[] = [];
  const start = String(v.start ?? '');
  const end = String(v.end ?? '');
  if (!String(v.title ?? '').trim()) errs.push('어디로 다녀왔는지 적어 주세요');
  if (!isIsoDate(start)) errs.push('시작일을 골라 주세요');
  if (end && !isIsoDate(end)) errs.push('종료일을 다시 골라 주세요');
  else if (end && isIsoDate(start) && end < start) errs.push('종료일이 시작일보다 앞이에요');
  return errs;
}

/** 문서 이름 — 드라이브에서 날짜순으로 줄 서게 시작일을 앞에. */
export const docName = (v: Values) => `${v.start} ${String(v.title ?? '').trim()}`;
