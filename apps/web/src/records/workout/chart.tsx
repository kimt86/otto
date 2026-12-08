// 운동 추이 그래프(G1-4 — 모모 nanalog/workout/chart.tsx 의 LineChart·niceTicks 를 OTTO 토큰으로 옮김, O-02 「모모 기능을 빼지 않는다」).
// 한 그래프에 한 계열만(단위가 다른 값은 다른 그래프로 — 한 그래프에 눈금 둘을 두지 않는다). 색은 앱 색(--nl-hue) 하나, 글자는 글자 토큰.
// 폭은 부모를 재어 그대로 쓰고 높이는 고정(늘려 그리면 넓은 화면에서 글자가 부푼다). 대면(마우스·초점·←→) 그 점의 값이 위 한 줄에,
// 화면 읽기에는 숨긴 표가 같은 값을 준다. 라이브러리 없이 SVG.
// 모모와 다른 점: 값 글을 바꾸는 format(페이스 5'05")·위아래를 뒤집는 invert(페이스는 빠를수록 위) 를 더했고, 점이 1개 이하면 그래프 대신 빈 안내.
//   모모 BarChart(월별 거리 막대)는 OTTO 러닝 화면이 달 넘기기를 안 해 옮기지 않았다(open-items G1-4).
import { useEffect, useMemo, useRef, useState } from "react";
import type { Row } from "../model.ts";
import { numOf, paceOf, str } from "./workout-model.ts";

const W0 = 640;
const PAD = { l: 44, r: 14, t: 12, b: 22 };

/** 부모 폭(px) — 처음엔 W0(시험·첫 그림). */
function useWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(W0);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(([e]) => e && setW(Math.max(200, Math.round(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

/** 눈금 — cover 면 맨 위 눈금이 hi 를 덮게 한 칸 더(막대가 위로 뚫고 나가지 않게). 모모 그대로 */
export function niceTicks(lo: number, hi: number, n = 4, cover = false): number[] {
  if (lo === hi) return [lo];
  const step0 = (hi - lo) / n;
  const mag = 10 ** Math.floor(Math.log10(step0));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= step0) ?? step0;
  const out: number[] = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) out.push(+v.toFixed(6));
  if (cover && (out.at(-1) ?? lo) < hi - 1e-9) out.push(+((out.at(-1) ?? Math.ceil(lo / step) * step - step) + step).toFixed(6));
  return out;
}

const toTime = (x: string) => Date.parse(`${x}T00:00:00Z`);
export const fmtNum = (v: number, digits = 1) => v.toLocaleString("ko-KR", { maximumFractionDigits: digits });
/** 2026-10-01 → 10.1 (해가 섞이면 26.10.1) */
export const dayText = (x: string, years: boolean) => `${years ? `${x.slice(2, 4)}.` : ""}${Number(x.slice(5, 7))}.${Number(x.slice(8, 10))}`;

export interface Point {
  x: string; // YYYY-MM-DD
  y: number;
}

// ── 셈(화면 밖 — 시험이 바로 부른다) ──

/** 줄들 → 날짜순(오래된 것부터) 점. 날짜·값이 없는 줄은 뺀다. 같은 날 여러 줄은 만든 순서대로 둘 다 */
export function trendOf(rows: Row[], pick: (r: Row) => number | null): Point[] {
  return rows
    .flatMap((r) => {
      const x = str(r, "date");
      const y = pick(r);
      return /^\d{4}-\d{2}-\d{2}$/.test(x) && y != null && Number.isFinite(y) ? [{ x, y, id: Number(r.id) || 0 }] : [];
    })
    .sort((a, b) => (a.x === b.x ? a.id - b.id : a.x < b.x ? -1 : 1))
    .map(({ x, y }) => ({ x, y }));
}

/** 러닝 거리(km) — distanceM 에서 */
export const runKm = (r: Row) => {
  const m = numOf(r, "distanceM");
  return m == null || m <= 0 ? null : m / 1000;
};
/** 러닝 페이스(1km 당 초) — 거리·시간에서 */
export const runPaceSec = (r: Row) => paceOf(runKm(r), numOf(r, "durationS"));
/** 초 → 5'05" (단위 /km 는 붙이지 않음) */
export const paceText = (sec: number) => {
  const t = Math.round(sec);
  return `${Math.floor(t / 60)}'${String(t % 60).padStart(2, "0")}"`;
};

export interface TrendSpec {
  key: string;
  label: string;
  unit: string;
  points: Point[];
  digits?: number;
  format?: (v: number) => string;
  invert?: boolean;
}

/** 러닝 추이 둘 — 거리·페이스(페이스는 빠를수록 위) */
export function runTrends(rows: Row[]): TrendSpec[] {
  return [
    { key: "distance", label: "거리", unit: "km", points: trendOf(rows, runKm), digits: 2 },
    { key: "pace", label: "페이스", unit: "/km", points: trendOf(rows, runPaceSec), format: paceText, invert: true },
  ];
}

/** 몸 추이 셋 — 체중(70대)·골격근(30대)을 한 눈금에 그리면 둘 다 납작해져 따로. 값이 하나도 없는 계열은 뺀다(체중은 늘 둔다) */
export function bodyTrends(rows: Row[]): TrendSpec[] {
  return [
    { key: "weight", label: "체중", unit: "kg", points: trendOf(rows, (r) => numOf(r, "weightKg")) },
    { key: "muscle", label: "골격근", unit: "kg", points: trendOf(rows, (r) => numOf(r, "muscleKg")) },
    { key: "fatpct", label: "체지방률", unit: "%", points: trendOf(rows, (r) => numOf(r, "fatPct")) },
  ].filter((s) => s.key === "weight" || s.points.length > 0);
}

/** 그릴 점이 모자랄 때(1개 이하) 안내 글 */
export const TOO_FEW = "두 번 이상 적으면 추이를 그려요";

// ── 그림 ──

/** 추이 선 하나 — 위 한 줄에 마지막 측정 값(대면 그 점의 날짜·값). 점이 1개 이하면 빈 안내 */
export function LineChart({ label, unit, points, height = 170, digits = 1, format, invert = false }: { label: string; unit: string; points: Point[]; height?: number; digits?: number; format?: ((v: number) => string) | undefined; invert?: boolean }) {
  const [box, W] = useWidth();
  const [hover, setHover] = useState<number | null>(null);
  const show = format ?? ((v: number) => fmtNum(v, digits));
  const geo = useMemo(() => {
    if (points.length < 2) return null;
    const xs = points.map((p) => toTime(p.x));
    const ys = points.map((p) => p.y);
    const x0 = Math.min(...xs);
    const x1 = Math.max(...xs);
    let y0 = Math.min(...ys);
    let y1 = Math.max(...ys);
    const pad = (y1 - y0) * 0.12 || Math.abs(y1) * 0.05 || 1;
    y0 -= pad;
    y1 += pad;
    // 같은 날만 여럿이면 x 를 순서대로 고르게 편다
    const sx = (t: number, i: number) => PAD.l + (x1 === x0 ? i / Math.max(1, points.length - 1) : (t - x0) / (x1 - x0)) * (W - PAD.l - PAD.r);
    const frac = (v: number) => (v - y0) / (y1 - y0);
    const sy = (v: number) => PAD.t + (invert ? frac(v) : 1 - frac(v)) * (height - PAD.t - PAD.b);
    return { x0, x1, sx, sy, ticks: niceTicks(y0, y1, 3) };
  }, [points, height, W, invert]);
  if (!geo)
    return (
      <div ref={box} className="nlw-chart nlw-chart--empty">
        {TOO_FEW}
      </div>
    );
  const years = new Set(points.map((p) => p.x.slice(0, 4))).size > 1;
  const lastIx = points.length - 1;
  const last = points[lastIx]!;
  const h = hover != null ? (points[hover] ?? null) : null;
  const px = (i: number) => geo.sx(toTime(points[i]!.x), i);
  const pick = (clientX: number, rect: DOMRect) => {
    const at = ((clientX - rect.left) / rect.width) * W;
    let best = 0;
    points.forEach((_, i) => {
      if (Math.abs(px(i) - at) < Math.abs(px(best) - at)) best = i;
    });
    setHover(best);
  };
  return (
    <div className="nlw-chart" ref={box}>
      <p className="nlw-chart__tip" aria-hidden="true">
        {/* 대면 그 점, 아니면 마지막 측정 */}
        <span className="nlw-chart__tipday">{h ? dayText(h.x, true) : `최근 ${dayText(last.x, true)}`}</span> <b className="num">{show((h ?? last).y)}</b>
        {unit}
      </p>
      <svg
        className="nlw-chart__svg"
        viewBox={`0 0 ${W} ${height}`}
        height={height}
        role="img"
        aria-label={`${label} 추이, 마지막 ${dayText(last.x, true)} ${show(last.y)}${unit}`}
        tabIndex={0}
        onMouseLeave={() => setHover(null)}
        onMouseMove={(e) => pick(e.clientX, e.currentTarget.getBoundingClientRect())}
        onBlur={() => setHover(null)}
        onKeyDown={(e) => {
          if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
          e.preventDefault();
          const cur = hover ?? lastIx;
          setHover(Math.min(lastIx, Math.max(0, cur + (e.key === "ArrowRight" ? 1 : -1))));
        }}
      >
        {geo.ticks.map((v) => (
          <g key={v}>
            <line x1={PAD.l} x2={W - PAD.r} y1={geo.sy(v)} y2={geo.sy(v)} className="nlw-chart__grid" />
            <text x={PAD.l - 6} y={geo.sy(v) + 4} className="nlw-chart__tick" textAnchor="end">
              {show(v)}
            </text>
          </g>
        ))}
        {[0, lastIx].map((i, k) => (
          <text key={k} x={px(i)} y={height - 4} className="nlw-chart__tick" textAnchor={k ? "end" : "start"}>
            {dayText(points[i]!.x, years)}
          </text>
        ))}
        <polyline className="nlw-chart__line" fill="none" points={points.map((p, i) => `${px(i)},${geo.sy(p.y)}`).join(" ")} />
        {points.map((p, i) => (
          <circle key={i} className={`nlw-chart__dot${i === lastIx ? " nlw-chart__dot--last" : ""}`} cx={px(i)} cy={geo.sy(p.y)} r={i === lastIx ? 4 : 2.5} />
        ))}
        {h && hover != null && (
          <g>
            <line x1={px(hover)} x2={px(hover)} y1={PAD.t} y2={height - PAD.b} className="nlw-chart__cursor" />
            <circle className="nlw-chart__dot nlw-chart__dot--last" cx={px(hover)} cy={geo.sy(h.y)} r={5} />
          </g>
        )}
      </svg>
      <table className="visually-hidden">
        <caption>{label}</caption>
        <tbody>
          {points.map((p, i) => (
            <tr key={i}>
              <th scope="row">{p.x}</th>
              <td>
                {show(p.y)}
                {unit}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** 러닝·몸 탭 위 그래프 묶음 — 그 탭 줄이 1개 이하면 그래프 대신 빈 안내 한 줄 */
export function WorkoutTrends({ rows, kind }: { rows: Row[]; kind: "run" | "body" }) {
  const specs = useMemo(() => (kind === "run" ? runTrends(rows) : bodyTrends(rows)), [rows, kind]);
  if (rows.length === 0) return null;
  if (rows.length < 2) return <p className="nlw-trends-empty">{TOO_FEW}</p>;
  return (
    <div className="nlw-trends" aria-label={kind === "run" ? "러닝 추이" : "몸 추이"}>
      {specs.map((s) => (
        <section key={s.key} className="nlw-trend" aria-label={`${s.label} 추이`}>
          <h3 className="nlw-trend__title">
            {s.label} <span>{s.unit}</span>
          </h3>
          <LineChart label={s.label} unit={s.unit} points={s.points} digits={s.digits ?? 1} format={s.format} invert={s.invert ?? false} />
        </section>
      ))}
    </div>
  );
}
