// 대시보드의 그림(O-81) — 막대·둘 견주기·날 칸. 색은 갈래 차례(slot)로만 정하고 끄고 켜도 바뀌지 않는다. 세로축은 둘을 겹치지 않는다.
import { byKey, bucketEnd, bucketOf, buckets, commonBuckets, fold, foldIn, plusDays, within, type BoardUnit, type Series } from "@otto/shared/board";
import type { ReactNode } from "react";
import { t } from "../i18n.ts";
import { bucketText, dayText, keyText, shortText, tickText, valueText } from "./format.ts";

const label = (start: string, u: BoardUnit, today: string) => bucketText(start, u, bucketOf(today, u));
/** 이름을 다 적으면 겹칠 때 몇 개마다 하나씩 */
export const tickEvery = (n: number): number => (n <= 14 ? 1 : Math.ceil(n / 8));

function Col({ children, name, tip, on, dim, onPick }: { children: ReactNode; name: string; tip: string; on?: boolean; dim?: boolean; onPick?: (() => void) | undefined }) {
  const inner = (
    <>
      {children}
      <span className="bd-tip t-caption" aria-hidden="true">
        {tip}
      </span>
    </>
  );
  const p = { className: "bd-col", "data-on": on ? "" : undefined, "data-dim": dim ? "" : undefined, "aria-label": `${name} ${tip}` };
  return onPick ? (
    <button type="button" {...p} aria-pressed={!!on} onClick={onPick}>
      {inner}
    </button>
  ) : (
    <span role="img" {...p}>
      {inner}
    </span>
  );
}

/** 기간마다 막대. keys 가 둘 이상이면 갈래로 쌓는다(keys 의 자리 = 색) */
export function Bars({ s, unit, span, today, keys, slotOf, picked, onPick, small = false }: { s: Series; unit: BoardUnit; span: number; today: string; keys: readonly string[]; slotOf: (k: string) => number; picked?: string; onPick?: (b: string) => void; small?: boolean }) {
  const bs = buckets(today, unit, span);
  const cols = bs.map((b) => {
    const rows = within(s.rows, b, bucketEnd(b, unit));
    return { b, v: fold(rows, s.op), parts: keys.length > 1 ? byKey(rows, s.op) : [] };
  });
  const top = Math.max(1e-9, ...cols.map((c) => c.v ?? 0));
  const every = tickEvery(bs.length);
  return (
    <div className="bd-bars" data-small={small ? "" : undefined} data-many={bs.length > 14 ? "" : undefined} data-mid={bs.length > 8 && bs.length <= 14 ? "" : undefined}>
      {cols.map((c, i) => (
        <Col key={c.b} name={label(c.b, unit, today)} tip={valueText(c.v, s.unit)} on={c.b === picked} dim={picked !== undefined && c.b !== picked} onPick={onPick && (() => onPick(c.b))}>
          <span className="bd-col__plot">
            {!small && <span className="bd-col__val">{c.v ? shortText(c.v, s.unit) : ""}</span>}
            <span className="bd-col__bar" style={{ height: `${((c.v ?? 0) / top) * 100}%` }}>
              {c.parts.length
                ? keys.flatMap((k) => {
                    const p = c.parts.filter((x) => slotOf(x.key) === slotOf(k) && (slotOf(k) < 5 ? x.key === k : true));
                    const v = p.reduce((a, x) => a + x.value, 0);
                    return v > 0 ? [<span key={k} className="bd-seg" data-slot={slotOf(k)} style={{ flexGrow: v }} />] : [];
                  })
                : (c.v ?? 0) > 0 && <span className="bd-seg" data-slot={0} style={{ flexGrow: 1 }} />}
            </span>
          </span>
          {!small && <span className="bd-col__tick">{(bs.length - 1 - i) % every === 0 ? tickText(c.b, unit) : ""}</span>}
        </Col>
      ))}
    </div>
  );
}

/** 둘을 같은 기간 위에 위아래로. 기준을 못 넘은 기간과 견줄 수 없는 기간은 옅게 */
export function Pair({ a, b, unit, span, today, at, small = false }: { a: Series; b: Series; unit: BoardUnit; span: number; today: string; at: number; small?: boolean }) {
  const bs = buckets(today, unit, span);
  const common = new Set(commonBuckets(bs, unit, a, b));
  const cols = bs.map((k) => ({ k, x: foldIn(a, k, unit), y: foldIn(b, k, unit), ok: common.has(k) }));
  const [ta, tb] = [Math.max(at, 1e-9, ...cols.map((c) => c.x ?? 0)), Math.max(1e-9, ...cols.map((c) => c.y ?? 0))];
  const dots = b.unit === "count" && tb <= 8;
  const every = tickEvery(bs.length);
  return (
    <div className="bd-pair" data-small={small ? "" : undefined} data-many={bs.length > 14 ? "" : undefined} data-mid={bs.length > 8 && bs.length <= 14 ? "" : undefined}>
      {cols.map((c, i) => (
        <Col key={c.k} name={label(c.k, unit, today)} tip={`${valueText(c.x, a.unit)} · ${valueText(c.y, b.unit)}`} dim={!c.ok || (c.x ?? 0) < at}>
          <span className="bd-col__plot">
            {!small && <span className="bd-col__val">{c.x ? shortText(c.x, a.unit) : ""}</span>}
            <span className="bd-col__bar" style={{ height: `${((c.x ?? 0) / ta) * 100}%` }}>
              {(c.x ?? 0) > 0 && <span className="bd-seg" data-slot={0} style={{ flexGrow: 1 }} />}
            </span>
          </span>
          {!small && <span className="bd-col__tick">{(bs.length - 1 - i) % every === 0 ? tickText(c.k, unit) : ""}</span>}
          <span className="bd-col__below">
            {dots ? (
              Array.from({ length: Math.round(c.y ?? 0) }, (_, n) => <span key={n} className="bd-dot" />)
            ) : (
              <span className="bd-col__down" style={{ height: `${((c.y ?? 0) / tb) * 100}%` }} />
            )}
          </span>
        </Col>
      ))}
    </div>
  );
}

/** 날마다 칸 하나. 세로 = 요일, 가로 = 주. 농담 네 단계 */
export function Days({ s, from, today, small = false }: { s: Series; from: string; today: string; small?: boolean }) {
  const by = new Map<string, number>();
  for (const r of within(s.rows, from, today)) by.set(r[0], (by.get(r[0]) ?? 0) + r[2]);
  const xs = [...by.values()].filter((v) => v > 0).sort((a, b) => a - b);
  const q = (p: number) => xs[Math.min(xs.length - 1, Math.floor(xs.length * p))] ?? 0;
  const flat = xs[0] === xs.at(-1);
  const level = (v: number) => (v <= 0 ? 0 : flat ? 3 : v > q(0.75) ? 4 : v > q(0.5) ? 3 : v > q(0.25) ? 2 : 1);
  const out: ReactNode[] = [];
  for (let d = bucketOf(from, "week"); d <= today; d = plusDays(d, 1)) {
    const v = by.get(d) ?? 0;
    const tip = v ? valueText(v, s.unit) : t("boards.nothing");
    out.push(d < from ? <span key={d} /> : (
      <span key={d} role="img" className="bd-day" data-level={level(v)} aria-label={`${dayText(d)} ${tip}`}>
        <span className="bd-tip t-caption" aria-hidden="true">
          {dayText(d)} · {tip}
        </span>
      </span>
    ));
  }
  return (
    <div className="bd-days" data-small={small ? "" : undefined}>
      {out}
    </div>
  );
}

export function Legend({ items }: { items: readonly { key: string; slot: number }[] }) {
  return (
    <p className="bd-legend t-caption">
      {items.map((x) => (
        <span key={x.key} className="bd-legend__in">
          <span className="bd-swatch" data-slot={x.slot} aria-hidden="true" />
          {keyText(x.key)}
        </span>
      ))}
    </p>
  );
}
