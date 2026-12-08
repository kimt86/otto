// OTTO U47: 모모 apps/web/src/nanalog/lib/diary/diary.ts 에서 복사 — 바꾼 것은 상대 import 끝에 .ts 를 붙인 것뿐(node 가 바로 읽게).
// nanalog 447127a 에서 복사 — scripts/nanalog-sync.mjs. 손으로 고치지 말 것.
// 일기 시트의 모양 — 한 줄 = 일기 하나, 본문은 그 줄의 구글 문서다.
// 칸은 실사용 일기 481건이 정착한 필드 그대로(TEMPLATES 의 diary): 제목·기분·날씨·장소·사람·태그·날짜.
// 이미 쌓인 일기 시트(503편)와 열 순서·이름이 같아야 한다 — 바꾸면 옛 시트를 못 읽는다.

import type { Block } from '../doc/blocks.ts';
import type { DocHome } from '../doc/store.ts';
import type { FileSpec, Row, TabSpec, Values } from '../store/schema.ts';
import { isIsoDate, shiftMonth } from '../ledger/ledger.ts';

// 옵션은 실 DB 의 값 그대로(TEMPLATES).
export const MOODS = ['🥰', '😊', '🙂', '😌', '😐', '😔', '😢', '😣', '😡', '😴', '🤩', '🤔'];
export const WEATHERS = ['☀️', '⛅', '☁️', '🌧️', '⛈️', '🌨️', '🌫️', '🌈'];

export const ENTRIES: TabSpec = {
  sheetId: 0,
  title: '일기',
  cols: [
    { key: 'date', header: '날짜', kind: 'date', required: true },
    { key: 'title', header: '제목', kind: 'text', width: 260 },
    { key: 'mood', header: '기분', kind: 'select', options: MOODS },
    { key: 'weather', header: '날씨', kind: 'select', options: WEATHERS },
    { key: 'place', header: '장소', kind: 'text', width: 140 },
    { key: 'people', header: '사람', kind: 'list' },
    { key: 'tags', header: '태그', kind: 'list' },
    { key: 'body', header: '본문', kind: 'doc', width: 120 },
  ],
};

export const DIARY: FileSpec = { prop: 'diary', name: '나날로그 일기', app: 'nanalog 일기', version: 1, tabs: [ENTRIES] };

/** 본문 문서는 `나날로그/일기/<연도>`, 사진은 `나날로그/일기/사진`(처음 정한 표시 그대로). */
export const DIARY_HOME: DocHome = { key: 'diary', path: [['일기', 'diary-folder']] };

export function validateMeta(v: Values): string[] {
  const errs: string[] = [];
  if (!isIsoDate(String(v.date ?? ''))) errs.push('날짜를 골라 주세요');
  if (!String(v.title ?? '').trim()) errs.push('제목을 적어 주세요');
  return errs;
}

/** 문서 이름 — 드라이브에서 날짜순으로 줄 서게 날짜를 앞에. */
export const docName = (v: Values) => `${v.date} ${String(v.title ?? '').trim()}`;

// ---------- 피드 — 기간·찾기 ----------

export const PERIODS = ['전체', '이번 달', '올해', '1년', '직접'] as const;
export type Period = (typeof PERIODS)[number];

/** 날짜 범위(양 끝 포함, YYYY-MM-DD). 빈 글자는 그쪽 끝이 열려 있다는 뜻. */
export interface Range {
  from: string;
  to: string;
}
export const ALL: Range = { from: '', to: '' };

export function periodRange(p: Period, today: string): Range {
  if (p === '이번 달') return monthRange(today.slice(0, 7));
  if (p === '올해') return { from: `${today.slice(0, 4)}-01-01`, to: `${today.slice(0, 4)}-12-31` };
  if (p === '1년') {
    const d = new Date(`${today}T00:00:00Z`);
    d.setUTCFullYear(d.getUTCFullYear() - 1);
    d.setUTCDate(d.getUTCDate() + 1);
    return { from: d.toISOString().slice(0, 10), to: today };
  }
  return ALL;
}

export function monthRange(month: string): Range {
  const last = new Date(Date.UTC(+month.slice(0, 4), +month.slice(5, 7), 0)).getUTCDate();
  return { from: `${month}-01`, to: `${month}-${String(last).padStart(2, '0')}` };
}

export const isAll = (r: Range) => !r.from && !r.to;

/** 날짜가 없는 일기(확인 필요)는 기간을 걸지 않았을 때만 보인다. */
export function inRange(date: string, r: Range): boolean {
  if (isAll(r)) return true;
  if (!date) return false;
  return (!r.from || date >= r.from) && (!r.to || date <= r.to);
}

/** 찾는 말 — 띄어 쓴 낱말마다 따로, 모두 맞아야 한다. */
export const tokensOf = (q: string) => [...new Set(q.trim().toLowerCase().split(/\s+/).filter(Boolean))];

const str = (r: Row, k: string) => String(r.values[k] ?? '');
const list = (r: Row, k: string) => (r.values[k] as string[] | null) ?? [];

/** 낱말 하나가 일기의 칸(제목·장소·사람·태그·기분·날씨)에 있나. 태그는 '#러닝' 처럼 찾아도 된다. */
export function metaHas(r: Row, token: string): boolean {
  const t = token.replace(/^#/, '');
  return [str(r, 'title'), str(r, 'place'), str(r, 'mood'), str(r, 'weather'), ...list(r, 'people'), ...list(r, 'tags')].some((s) =>
    s.toLowerCase().includes(t),
  );
}

/**
 * 기간과 찾는 말로 거른다, 최신 먼저. `body` 는 낱말마다 본문에 그 낱말이 든 문서 id(드라이브 전문 검색) —
 * 아직 모르면 null(칸만 본다). 낱말마다 칸이나 본문 어느 한쪽에 있으면 된다.
 */
export function filterEntries(rows: Row[], r: Range, q: string, body: Map<string, Set<string>> | null): Row[] {
  const tokens = tokensOf(q);
  const doc = (row: Row) => (row.values.body as string | null) ?? '';
  return rows
    .filter((row) => inRange(str(row, 'date'), r))
    .filter((row) => tokens.every((t) => metaHas(row, t) || (!!doc(row) && !!body?.get(t)?.has(doc(row)))))
    .sort(newestFirst);
}

/** 최신 날짜 먼저, 같은 날은 시트 아래쪽(나중에 쓴 것) 먼저. */
export const newestFirst = (a: Row, b: Row) =>
  str(a, 'date') === str(b, 'date') ? b.row - a.row : str(a, 'date') < str(b, 'date') ? 1 : -1;

/** 본문이 아닌 칸에서만 찾았나 — 본문에서 찾은 일기에 표시를 달려고. */
export const foundInBodyOnly = (r: Row, q: string) => tokensOf(q).some((t) => !metaHas(r, t));

// ---------- 달력 ----------

/** 그 달의 주들 — 일요일부터, 그 달이 아닌 칸은 null. */
export function calendarWeeks(month: string): (string | null)[][] {
  const first = new Date(Date.UTC(+month.slice(0, 4), +month.slice(5, 7) - 1, 1));
  const days = new Date(Date.UTC(+month.slice(0, 4), +month.slice(5, 7), 0)).getUTCDate();
  const cells: (string | null)[] = Array(first.getUTCDay()).fill(null);
  for (let d = 1; d <= days; d++) cells.push(`${month}-${String(d).padStart(2, '0')}`);
  while (cells.length % 7) cells.push(null);
  return Array.from({ length: cells.length / 7 }, (_, i) => cells.slice(i * 7, i * 7 + 7));
}

export { shiftMonth };

// ---------- 카드 미리보기 ----------

type TextBlock = Extract<Block, { kind: 'text' }>;

/**
 * 카드에 보일 본문 앞부분 — 문단·목록·제목·줄바꿈은 그대로 두고 눈에 보이는 줄 수(`lines`, 한 줄 ≈ `width` 글자)만큼 자른다.
 * 사진·표는 뺀다(사진은 카드가 따로 보인다). 빈 문단은 간격이라 반 줄로 센다. 잘렸으면 마지막 글 뒤에 '…'.
 */
export function previewBlocks(blocks: Block[], lines = 5, width = 36): { blocks: TextBlock[]; cut: boolean } {
  const out: TextBlock[] = [];
  let used = 0;
  let cut = false;
  for (const b of blocks) {
    if (b.kind !== 'text') continue;
    if (!b.text.trim()) {
      if (out.length && out[out.length - 1].text.trim()) {
        out.push(b);
        used += 0.5;
      }
      continue;
    }
    if (used >= lines) {
      cut = true;
      break;
    }
    const kept: string[] = [];
    for (const part of b.text.split('\n')) {
      const cost = Math.max(1, Math.ceil(part.length / width));
      if (used + cost <= lines) {
        kept.push(part);
        used += cost;
        continue;
      }
      const room = Math.floor(lines - used);
      if (room > 0) kept.push(part.slice(0, room * width - 1).trimEnd());
      used = lines;
      cut = true;
      break;
    }
    if (kept.length) out.push({ ...b, text: kept.join('\n') });
    if (cut) break;
  }
  while (out.length && !out[out.length - 1].text.trim()) out.pop();
  if (!cut) cut = out.length < blocks.filter((b) => b.kind === 'text' && b.text.trim()).length;
  const last = out[out.length - 1];
  if (cut && last && !last.text.endsWith('…')) out[out.length - 1] = { ...last, text: `${last.text}…` };
  return { blocks: out, cut };
}

/** 본문 속 사진 주소(문서에 박힌 순서). */
export const photosOf = (blocks: Block[]) =>
  blocks.flatMap((b) => (b.kind === 'image' && b.uri ? [b.uri] : []));
