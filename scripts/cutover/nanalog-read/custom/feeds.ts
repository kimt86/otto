// OTTO U47: 모모 apps/web/src/nanalog/lib/custom/feeds.ts 에서 복사 — 바꾼 것은 상대 import 끝에 .ts 를 붙인 것뿐(node 가 바로 읽게).
// nanalog 447127a 에서 복사 — scripts/nanalog-sync.mjs. 손으로 고치지 말 것.
// 만든 앱 기록을 나날이의 오늘 요약과 캘린더에 — 순수. 날짜 칸(tab.date)이 있는 탭만, 읽기만 한다.

import type { Row } from '../store/schema.ts';
import type { TodayLine } from '../shell/today.ts';
import type { CalItem } from '../calendar/calendar.ts';
import { fillTemplate, measure, measureText } from './aggregate.ts';
import { appKey, type AppSpec } from './spec.ts';

/** 만든 앱의 탭 하나와 그 줄들. */
export interface CustomRows {
  spec: AppSpec;
  tab: number;
  rows: Row[];
}

const dayOf = (r: Row, key: string) => String(r.values[key] ?? '');
/** 목록 보기의 묶음 합계(있으면) — "오늘 1,250ml" 처럼. 없으면 개수. */
const summary = (p: CustomRows, rows: Row[]) => {
  const ct = p.spec.tabs[p.tab];
  const total = p.spec.views.find((v) => v.type === 'list' && v.tab === p.tab && v.total);
  return total && total.type === 'list' && total.total ? measureText(measure(rows, total.total, ct.date), total.total, ct) : `${rows.length}개`;
};

/** 오늘 적은 기록이 있는 만든 앱마다 한 줄(앱마다 날짜 있는 첫 탭). 없으면 줄을 넣지 않는다 — 요약이 만든 앱으로 길어지지 않게. */
export function customTodayLines(parts: CustomRows[], today: string): TodayLine[] {
  const out: TodayLine[] = [];
  const done = new Set<string>();
  for (const p of parts) {
    const ct = p.spec.tabs[p.tab];
    if (!ct?.date || done.has(p.spec.id)) continue;
    const mine = p.rows.filter((r) => dayOf(r, ct.date!) === today);
    if (!mine.length) continue;
    done.add(p.spec.id);
    out.push({
      app: appKey(p.spec.id),
      title: `${p.spec.name} — 오늘 ${summary(p, mine)}`,
      sub:
        mine
          .slice(-3)
          .map((r) => fillTemplate(ct.record.title, ct, r.values))
          .filter(Boolean)
          .join(' · ') || undefined,
      href: `#/${appKey(p.spec.id)}`,
    });
  }
  return out;
}

/** 캘린더 — 앱·탭·날마다 하나로 묶는다(물 마시기처럼 하루에 여러 번 적는 앱이 달력을 덮지 않게). 하나면 그 기록 이름. */
export function customCalItems(parts: CustomRows[], from: string, to: string, hue: (spec: AppSpec) => string): CalItem[] {
  const out: CalItem[] = [];
  for (const p of parts) {
    const ct = p.spec.tabs[p.tab];
    if (!ct?.date) continue;
    const by = new Map<string, Row[]>();
    for (const r of p.rows) {
      const d = dayOf(r, ct.date);
      if (d && d >= from && d <= to) by.set(d, [...(by.get(d) ?? []), r]);
    }
    const name = p.spec.tabs.length > 1 ? `${p.spec.name} ${ct.title}` : p.spec.name;
    for (const [d, rows] of by)
      out.push({
        key: `custom-${p.spec.id}-${p.tab}-${d}`,
        source: 'custom',
        title: rows.length === 1 ? fillTemplate(ct.record.title, ct, rows[0].values) || name : `${name} ${summary(p, rows)}`,
        start: d,
        end: d,
        href: `#/${appKey(p.spec.id)}${p.tab ? `/${p.tab}` : ''}`,
        color: hue(p.spec),
        calendar: name,
      });
  }
  return out;
}
