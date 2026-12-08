// OTTO U47: 모모 apps/web/src/nanalog/lib/workout/workout.ts 에서 복사 — 바꾼 것은 상대 import 끝에 .ts 를 붙인 것뿐(node 가 바로 읽게).
// nanalog 447127a 에서 복사 — scripts/nanalog-sync.mjs. 손으로 고치지 말 것.
// 운동 앱의 순수 로직 — 페이스·시간 글자, 달 고르기, 월 합계·통계, 직전 측정 대비 변화. 구글도 화면도 모른다.

import { isIsoDate, shiftMonth } from '../ledger/ledger.ts';
import type { Row } from '../store/schema.ts';

const str = (r: Row, k: string) => String(r.values[k] ?? '');
const numOf = (r: Row, k: string): number | null => (typeof r.values[k] === 'number' ? (r.values[k] as number) : null);

/** 최신 날짜 먼저(같은 날이면 시트 아래쪽 줄 먼저). 날짜 없는 줄은 맨 앞 — 고치라고. */
export const newestFirst = (a: Row, b: Row) => {
  const x = str(a, 'date');
  const y = str(b, 'date');
  return x === y ? b.row - a.row : !x ? -1 : !y ? 1 : x < y ? 1 : -1;
};

// ---------- 시간·페이스 ----------

/** 시간 글자 → 초. `mm:ss` · `h:mm:ss` · 분만(`45`). 빈칸은 null, 못 읽으면 false. */
export function parseDurationText(text: string): number | null | false {
  const s = text.trim();
  if (!s) return null;
  if (/^\d+$/.test(s)) return Number(s) * 60;
  const m = /^(?:(\d+):)?(\d+):(\d{1,2})$/.exec(s);
  if (!m) return false;
  const [h, mm, ss] = [Number(m[1] ?? 0), Number(m[2]), Number(m[3])];
  if (ss >= 60 || (m[1] != null && mm >= 60)) return false;
  return h * 3600 + mm * 60 + ss;
}

/** 1km 에 걸린 초 → `6'05"/km`(unit=false 면 `6'05"`). */
export function fmtPace(secPerKm: number | null, unit = true): string {
  if (secPerKm == null || !Number.isFinite(secPerKm) || secPerKm <= 0) return '–';
  const t = Math.round(secPerKm);
  return `${Math.floor(t / 60)}'${String(t % 60).padStart(2, '0')}"${unit ? '/km' : ''}`;
}

export const paceOf = (sec: number | null, km: number | null) => (sec && km ? sec / km : null);

/** 보일 페이스 — 적힌 글자가 있으면 그대로, 없으면 시간÷거리. */
export function runPace(r: Row): string {
  const t = str(r, 'pace').trim();
  if (t) return t;
  const p = paceOf(numOf(r, 'time'), numOf(r, 'distance'));
  return p == null ? '' : fmtPace(p);
}

// ---------- 달 ----------

/** 처음 보일 달 — 이번 달에 기록이 있으면 이번 달, 없으면 가장 최근 기록의 달. */
export function defaultMonth(rows: Row[], today: string): string {
  const thisMonth = today.slice(0, 7);
  let latest = '';
  for (const r of rows) {
    const d = str(r, 'date');
    if (d.startsWith(thisMonth)) return thisMonth;
    if (d > latest) latest = d;
  }
  return latest ? latest.slice(0, 7) : thisMonth;
}

/** 그 달의 줄(날짜 없는 줄도 — 고칠 수 있게), 최신 먼저. */
export const monthRows = (rows: Row[], month: string) =>
  rows.filter((r) => str(r, 'date').startsWith(month) || !str(r, 'date')).sort(newestFirst);

/** end 달까지 n 달의 합(오래된 달 먼저). */
export function monthlySums(rows: Row[], key: string, end: string, n = 12): { month: string; value: number }[] {
  const out = Array.from({ length: n }, (_, i) => ({ month: shiftMonth(end, i - n + 1), value: 0 }));
  const at = new Map(out.map((o) => [o.month, o]));
  for (const r of rows) {
    const o = at.get(str(r, 'date').slice(0, 7));
    const v = numOf(r, key);
    if (o && v != null) o.value += v;
  }
  for (const o of out) o.value = Math.round(o.value * 100) / 100;
  return out;
}

// ---------- 러닝 통계 ----------

export interface RunStats {
  count: number;
  distance: number; // km
  time: number; // 초
  /** 시간·거리가 둘 다 있는 기록만으로 — 총 시간 ÷ 총 거리. */
  pace: number | null;
  hr: number | null;
}

export function runStats(rows: Row[]): RunStats {
  let distance = 0;
  let time = 0;
  let pTime = 0;
  let pDist = 0;
  let hrSum = 0;
  let hrN = 0;
  for (const r of rows) {
    const d = numOf(r, 'distance');
    const t = numOf(r, 'time');
    const h = numOf(r, 'hr');
    if (d != null) distance += d;
    if (t != null) time += t;
    if (d && t) {
      pDist += d;
      pTime += t;
    }
    if (h != null) {
      hrSum += h;
      hrN++;
    }
  }
  return { count: rows.length, distance, time, pace: pDist ? pTime / pDist : null, hr: hrN ? hrSum / hrN : null };
}

// ---------- 체성분 ----------

/** 그 칸이 적힌 최근 두 측정 [지금, 직전]. */
export function latestPair(rows: Row[], key: string): [number | null, number | null] {
  const vs = rows
    .filter((r) => numOf(r, key) != null && str(r, 'date'))
    .sort(newestFirst)
    .map((r) => numOf(r, key));
  return [vs[0] ?? null, vs[1] ?? null];
}

/** 변화 → `−0.4kg` · `+1.2kg` · `±0kg`. 직전이 없으면 ''. */
export function fmtDelta(cur: number | null, prev: number | null, unit = '', digits = 1): string {
  if (cur == null || prev == null) return '';
  const f = 10 ** digits;
  const d = Math.round((cur - prev) * f) / f;
  if (d === 0) return `±0${unit}`;
  return `${d < 0 ? '−' : '+'}${Math.abs(d).toLocaleString('ko-KR', { maximumFractionDigits: digits })}${unit}`;
}

export const RANGES = ['3개월', '1년', '전체'] as const;
export type Range = (typeof RANGES)[number];

/** 기간의 첫날(이 날 이후만 그린다). 전체는 ''. */
export function rangeStart(range: Range, today: string): string {
  if (range === '전체') return '';
  return `${shiftMonth(today.slice(0, 7), range === '3개월' ? -3 : -12)}${today.slice(7)}`;
}

/** 차트 점 — 날짜 오름차순, 값 있는 것만. */
export function seriesOf(rows: Row[], key: string, from: string): { x: string; y: number }[] {
  return rows
    .filter((r) => isIsoDate(str(r, 'date')) && str(r, 'date') >= from && numOf(r, key) != null)
    .map((r) => ({ x: str(r, 'date'), y: numOf(r, key)! }))
    .sort((a, b) => (a.x < b.x ? -1 : a.x > b.x ? 1 : 0));
}
