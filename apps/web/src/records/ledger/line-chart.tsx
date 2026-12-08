// 달별 선 그래프(G1-3 — 모모 nanalog/ledger/line-chart.tsx 를 여러 선으로). 라이브러리 없이 SVG.
// 폭은 부모를 재어 그대로 쓰고 높이는 고정(viewBox 를 늘리면 넓은 화면에서 글자가 부푼다). 선 색은 CSS(.nlg-chart__line--<tone>).
// 모모와 다른 점: 선이 여럿(지출·수입), x 는 달 차례(모든 선이 같은 달 목록), 대어 보기는 점마다 <title>(대면 그 달 값) + 아래 범례.
import { useEffect, useMemo, useRef, useState } from "react";
import { monthLabel, monthTick, niceTicks } from "./ledger-model.ts";

export interface Series {
  name: string;
  /** 선 색 — CSS .nlg-chart__line--<tone> */
  tone: "out" | "in" | "net";
  /** months 와 같은 길이 */
  values: number[];
}

const PAD = { l: 48, r: 12, t: 12, b: 22 };

function useWidth(initial = 640) {
  const ref = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(initial);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(([e]) => e && setW(Math.max(200, Math.round(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

export function LineChart({ label, months, series, format, full = format, height = 180 }: { label: string; months: string[]; series: Series[]; format: (v: number) => string; full?: (v: number) => string; height?: number }) {
  const [box, W] = useWidth();
  const geo = useMemo(() => {
    if (!months.length || !series.length) return null;
    const ys = series.flatMap((s) => s.values);
    let y0 = Math.min(0, ...ys);
    let y1 = Math.max(0, ...ys);
    const pad = (y1 - y0) * 0.08 || 1;
    if (y0 < 0) y0 -= pad;
    y1 += pad;
    const n = months.length;
    const sx = (i: number) => PAD.l + (n === 1 ? 0.5 : i / (n - 1)) * (W - PAD.l - PAD.r);
    const sy = (v: number) => PAD.t + (1 - (v - y0) / (y1 - y0)) * (height - PAD.t - PAD.b);
    return { sx, sy, ticks: niceTicks(y0, y1) };
  }, [months, series, height, W]);
  if (!geo)
    return (
      <div ref={box} className="nlg-chart nlg-chart--empty">
        기록이 없어요
      </div>
    );
  const years = new Set(months.map((m) => m.slice(0, 4))).size > 1;
  const first = months[0]!;
  const last = months[months.length - 1]!;
  const r = (v: number) => Math.round(v * 10) / 10;
  return (
    <div className="nlg-chart" ref={box}>
      <svg viewBox={`0 0 ${W} ${height}`} width={W} height={height} role="img" aria-label={`${label} — ${monthLabel(first)}부터 ${monthLabel(last)}까지`}>
        {geo.ticks.map((v) => (
          <g key={v}>
            <line x1={PAD.l} x2={W - PAD.r} y1={r(geo.sy(v))} y2={r(geo.sy(v))} className="nlg-chart__grid" />
            <text x={PAD.l - 6} y={r(geo.sy(v)) + 4} className="nlg-chart__tick" textAnchor="end">
              {format(v)}
            </text>
          </g>
        ))}
        {(months.length > 1 ? [0, months.length - 1] : [0]).map((i) => (
          <text key={i} x={r(geo.sx(i))} y={height - 4} className="nlg-chart__tick" textAnchor={months.length === 1 ? "middle" : i ? "end" : "start"}>
            {monthTick(months[i]!, years)}
          </text>
        ))}
        {series.map((s) => (
          <g key={s.name} className={`nlg-chart__series nlg-chart__line--${s.tone}`} data-series={s.name}>
            <polyline fill="none" className="nlg-chart__line" points={s.values.map((v, i) => `${r(geo.sx(i))},${r(geo.sy(v))}`).join(" ")} />
            {s.values.map((v, i) => (
              <circle key={months[i]} className="nlg-chart__dot" cx={r(geo.sx(i))} cy={r(geo.sy(v))} r={3}>
                <title>{`${monthLabel(months[i]!)} ${s.name} ${full(v)}`}</title>
              </circle>
            ))}
          </g>
        ))}
      </svg>
      {series.length > 1 && (
        <ul className="nlg-legend">
          {series.map((s) => (
            <li key={s.name} className={`nlg-chart__line--${s.tone}`}>
              <i aria-hidden="true" />
              {s.name} <span className="nlg-num nlg-muted">{full(s.values[s.values.length - 1] ?? 0)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
