// OTTO U47: 모모 apps/web/src/nanalog/lib/custom/aggregate.ts 에서 복사 — 바꾼 것은 상대 import 끝에 .ts 를 붙인 것뿐(node 가 바로 읽게).
// nanalog 447127a 에서 복사 — scripts/nanalog-sync.mjs. 손으로 고치지 말 것.
// 만든 앱의 모으기·글 만들기 — 순수 함수. 정의서가 고른 방법(sum·avg …)과 기간(일·주·월)만 한다. 식은 없다.

import { fmtDuration, type Col, type Row, type Value } from '../store/schema.ts';
import type { CustomCol, CustomTab, Measure, Per } from './spec.ts';

const WEEK = ['일', '월', '화', '수', '목', '금', '토'];

/** 값 하나를 사람이 읽는 글로(빈 값은 ''). */
export function valueText(c: Col, v: Value): string {
  if (v == null || v === '' || (Array.isArray(v) && !v.length)) return '';
  switch (c.kind) {
    case 'date': {
      const s = String(v);
      return `${Number(s.slice(5, 7))}월 ${Number(s.slice(8, 10))}일`;
    }
    case 'number':
      return `${Number(v).toLocaleString('ko-KR', { maximumFractionDigits: 2 })}${c.unit ?? ''}`;
    case 'duration':
      return fmtDuration(Number(v));
    case 'rating':
      return `★${v}`;
    case 'check':
      return v === true ? '✓' : '';
    case 'list':
      return (v as string[]).join(', ');
    default:
      return String(v).replace(/\s+/g, ' ').trim();
  }
}

/** `{칸 key}` 를 값 글로 바꾼다. 비면 지우고 남은 띄어쓰기·구분점을 정리한다. */
export function fillTemplate(tpl: string, tab: CustomTab, values: Record<string, Value>): string {
  const out = tpl.replace(/\{([^{}]*)\}/g, (_, k: string) => {
    const c = tab.cols.find((x) => x.key === k);
    return c ? valueText(c, values[k] ?? null) : '';
  });
  return out
    .replace(/\s+/g, ' ')
    .replace(/(^[\s·,/-]+)|([\s·,/-]+$)/g, '')
    .replace(/\s*·\s*(·\s*)+/g, ' · ')
    .trim();
}

// ---------- 기간 ----------

const toDate = (iso: string) => new Date(`${iso}T00:00:00Z`);
const isoOf = (d: Date) => d.toISOString().slice(0, 10);
export const addDays = (iso: string, n: number) => isoOf(new Date(toDate(iso).getTime() + n * 864e5));

/** 날짜가 든 기간의 열쇠 — 일: 그날, 주: 그 주 월요일, 월: YYYY-MM. */
export function bucketOf(iso: string, per: Per): string {
  if (per === 'month') return iso.slice(0, 7);
  if (per === 'week') return addDays(iso, -((toDate(iso).getUTCDay() + 6) % 7));
  return iso;
}

/** 오늘이 든 기간부터 거슬러 n 개(오래된 것부터). */
export function lastBuckets(today: string, per: Per, n: number): string[] {
  const out: string[] = [];
  let cur = bucketOf(today, per);
  for (let i = 0; i < n; i++) {
    out.unshift(cur);
    if (per === 'month') {
      const [y, m] = cur.split('-').map(Number);
      cur = m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
    } else cur = addDays(cur, per === 'week' ? -7 : -1);
  }
  return out;
}

/** 기간 열쇠 → 짧은 이름(차트 눈금·통계). */
export function bucketLabel(key: string, per: Per): string {
  if (per === 'month') return `${Number(key.slice(5, 7))}월`;
  const md = `${Number(key.slice(5, 7))}.${Number(key.slice(8, 10))}`;
  return per === 'week' ? `${md}~` : `${md}(${WEEK[toDate(key).getUTCDay()]})`;
}

/** 기간 열쇠 → 긴 이름(목록 묶음 머리). */
export function groupLabel(key: string, per: Per | 'none', today: string): string {
  if (per === 'none') return '';
  if (per === 'month') return `${key.slice(0, 4)}년 ${Number(key.slice(5, 7))}월`;
  if (per === 'week') return `${Number(key.slice(5, 7))}월 ${Number(key.slice(8, 10))}일 주`;
  const rel = key === today ? '오늘 · ' : key === addDays(today, -1) ? '어제 · ' : '';
  return `${rel}${Number(key.slice(5, 7))}월 ${Number(key.slice(8, 10))}일 ${WEEK[toDate(key).getUTCDay()]}요일`;
}

// ---------- 모으기 ----------

const numOf = (v: Value) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const dateOf = (r: Row, key?: string) => (key ? String(r.values[key] ?? '') : '');

/** 거르기(where)에 맞는 줄. */
export const matching = (rows: Row[], m: Measure) => (m.where ? rows.filter((r) => r.values[m.where!.col] === m.where!.is) : rows);

/** 줄들을 하나의 값으로. 모을 게 없으면 null(count 는 0). `last` 는 날짜가 가장 늦은 줄의 값(같으면 시트 아래쪽). */
export function measure(rows: Row[], m: Measure, dateKey?: string): number | string | null {
  const hit = matching(rows, m);
  if (m.op === 'count') return m.col ? hit.filter((r) => !blank(r.values[m.col!])).length : hit.length;
  if (m.op === 'last') {
    const has = hit.filter((r) => !blank(r.values[m.col!]));
    if (!has.length) return null;
    const last = has.reduce((a, b) => (dateOf(b, dateKey) >= dateOf(a, dateKey) ? b : a));
    const v = last.values[m.col!];
    return typeof v === 'number' ? v : Array.isArray(v) ? v.join(', ') : typeof v === 'boolean' ? (v ? '예' : '아니요') : String(v);
  }
  const ns = hit.map((r) => numOf(r.values[m.col!])).filter((n): n is number => n != null);
  if (!ns.length) return m.op === 'sum' ? 0 : null;
  switch (m.op) {
    case 'sum':
      return ns.reduce((a, b) => a + b, 0);
    case 'avg':
      return ns.reduce((a, b) => a + b, 0) / ns.length;
    case 'min':
      return Math.min(...ns);
    case 'max':
      return Math.max(...ns);
  }
}

const blank = (v: Value) => v == null || v === '' || (Array.isArray(v) && !v.length);

/** 기간마다 모은 값 — 열쇠는 `keys` 그대로(빈 기간은 sum·count 면 0, 그 밖엔 null). */
export function series(rows: Row[], m: Measure, dateKey: string, per: Per, keys: string[]): { key: string; value: number | null }[] {
  const by = new Map<string, Row[]>();
  for (const r of rows) {
    const d = dateOf(r, dateKey);
    if (!d) continue;
    const k = bucketOf(d, per);
    by.set(k, [...(by.get(k) ?? []), r]);
  }
  return keys.map((key) => {
    const v = measure(by.get(key) ?? [], m, dateKey);
    return { key, value: typeof v === 'number' ? v : null };
  });
}

/** 목록 묶음 — 날짜 늦은 것부터(날짜 없는 줄은 맨 뒤 '날짜 없음'). 묶지 않으면 시트 아래쪽(최근에 넣은 것)부터. */
export function groupRows(rows: Row[], dateKey: string | undefined, per: Per | 'none'): { key: string; rows: Row[] }[] {
  if (per === 'none' || !dateKey) return rows.length ? [{ key: '', rows: [...rows].sort((a, b) => b.row - a.row) }] : [];
  const sorted = [...rows].sort((a, b) => dateOf(b, dateKey).localeCompare(dateOf(a, dateKey)) || b.row - a.row);
  const out: { key: string; rows: Row[] }[] = [];
  for (const r of sorted) {
    const d = dateOf(r, dateKey);
    const k = d ? bucketOf(d, per) : '날짜 없음';
    if (out.at(-1)?.key === k) out.at(-1)!.rows.push(r);
    else out.push({ key: k, rows: [r] });
  }
  return out;
}

/** 모은 값 → 글(단위 포함). */
export function measureText(v: number | string | null, m: Measure, tab: CustomTab): string {
  if (v == null) return '–';
  if (typeof v === 'string') return v;
  if (m.op === 'count') return `${v.toLocaleString('ko-KR')}개`;
  const c = tab.cols.find((x) => x.key === m.col);
  if (c?.kind === 'duration') return fmtDuration(Math.round(v));
  const n = v.toLocaleString('ko-KR', { maximumFractionDigits: m.op === 'avg' ? 1 : 2 });
  return c?.unit ? `${n}${c.unit}` : n;
}

// ---------- 나눠 보기(by) ----------

/** 칸 값으로 나눈 묶음 — 드롭다운은 고를 값 순서대로(시트에 적힌 목록 밖 값도 뒤에), 체크는 예·아니요. 줄이 없는 묶음은 뺀다. */
export function splitRows(rows: Row[], col: CustomCol): { label: string; rows: Row[] }[] {
  if (col.kind === 'check')
    return [
      { label: '예', rows: rows.filter((r) => r.values[col.key] === true) },
      { label: '아니요', rows: rows.filter((r) => r.values[col.key] !== true) },
    ].filter((g) => g.rows.length);
  const seen = [...new Set(rows.map((r) => String(r.values[col.key] ?? '').trim()).filter(Boolean))];
  const order = [...(col.options ?? []), ...seen.filter((v) => !col.options?.includes(v))];
  const out = order.map((label) => ({ label, rows: rows.filter((r) => String(r.values[col.key] ?? '').trim() === label) }));
  const none = rows.filter((r) => !String(r.values[col.key] ?? '').trim());
  return [...out, { label: '(비어 있음)', rows: none }].filter((g) => g.rows.length);
}

// ---------- 잔디(habit) ----------

export interface Habit {
  /** 주마다 월~일(오래된 주부터). 오늘 뒤의 날은 future. */
  weeks: { day: string; hit: boolean; future: boolean }[][];
  /** 오늘(오늘 아직 안 했으면 어제)까지 이어 한 날 수. */
  streak: number;
  /** 이번 달에 한 날 수. */
  month: number;
}

export function habit(rows: Row[], dateKey: string, where: Measure['where'], today: string, weeks: number): Habit {
  const days = new Set(matching(rows, { op: 'count', where }).map((r) => dateOf(r, dateKey)).filter(Boolean));
  const start = addDays(bucketOf(today, 'week'), -7 * (weeks - 1));
  const grid = Array.from({ length: weeks }, (_, w) =>
    Array.from({ length: 7 }, (_, d) => {
      const day = addDays(start, w * 7 + d);
      return { day, hit: days.has(day), future: day > today };
    }),
  );
  let streak = 0;
  for (let d = days.has(today) ? today : addDays(today, -1); days.has(d); d = addDays(d, -1)) streak++;
  const month = [...days].filter((d) => d.slice(0, 7) === today.slice(0, 7) && d <= today).length;
  return { weeks: grid, streak, month };
}
