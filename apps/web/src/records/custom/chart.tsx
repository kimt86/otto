// 직접 만드는 앱 보기 그림(G1-4 — 모모 nanalog/custom/chart.tsx 의 막대·선을 옮기고 도넛을 더함, O-02 「모모 기능을 빼지 않는다」).
// 막대: 기간마다 하나(목표선 점선). 선: 나눠 보기(by)면 값마다 한 줄 + 범례. 도넛: by 칸 값마다 몫 + 범례(값·%).
// 색은 CSS 갈래(nlcu-c0~7 — 첫째는 앱 색 --nl-hue, 나머지는 --hue-c-*) — 직접 색을 쓰지 않는다(tokens.test).
// 숫자 글은 막대 위에(값이 0 이면 안 적음). 화면 읽기에는 값 요약을 aria-label 로 준다. 라이브러리 없이 SVG.
// 정의의 views 를 읽어 그릴 것만 고르는 셈은 views.ts. 보기가 없으면 CustomViews 는 아무것도 그리지 않는다(지금 목록 화면 그대로).
// G2-2: 카드 격자에 통계·잔디 카드(summary.tsx)도 같이 놓는다. 목록·체크리스트·칸반·카드 보기는 목록 자리(bodies.tsx).
import type { CustomSpecInfo } from "../extra-api.ts";
import { localToday, type Row } from "../model.ts";
import { HabitCard, StatsCard } from "./summary.tsx";
import { bucketLabel, customViewsOf, isBodyView, lastBuckets, pctText, series, sharesOf, SPAN, splitRows, type ChartView, type Measure, type Per, type TopView } from "./views.ts";

const W = 600;
const H = 200;
const PAD = { top: 18, right: 8, bottom: 24, left: 8 };
/** 나눠 본 값마다 색 갈래 수 */
export const HUE_COUNT = 8;
const hue = (i: number) => `nlcu-c${i % HUE_COUNT}`;

const fmt = (n: number, unit?: string) => `${n.toLocaleString("ko-KR", { maximumFractionDigits: 1 })}${unit ?? ""}`;

/** 위 끝 — 가장 큰 값·목표 중 큰 것의 1.15배(0 이면 1). 모모 그대로 */
export const topOf = (values: number[], goal?: number) => Math.max(1, ...values, goal ?? 0) * 1.15;

export function BarChart({ bars, unit, goal }: { bars: { label: string; value: number }[]; unit?: string | undefined; goal?: number | undefined }) {
  const top = topOf(
    bars.map((b) => b.value),
    goal,
  );
  const inner = { w: W - PAD.left - PAD.right, h: H - PAD.top - PAD.bottom };
  const step = inner.w / Math.max(1, bars.length);
  const bw = Math.max(4, step * 0.62);
  const y = (v: number) => PAD.top + inner.h - (v / top) * inner.h;
  // 눈금 글은 많으면 하나 걸러
  const every = bars.length > 8 ? 2 : 1;
  return (
    <svg className="nlcu-chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={bars.map((b) => `${b.label} ${fmt(b.value, unit)}`).join(", ")}>
      <line x1={PAD.left} x2={W - PAD.right} y1={y(0)} y2={y(0)} className="nlcu-chart__axis" />
      {bars.map((b, i) => {
        const x = PAD.left + i * step + (step - bw) / 2;
        return (
          <g key={`${b.label}-${i}`}>
            <rect x={x} y={y(b.value)} width={bw} height={Math.max(0, y(0) - y(b.value))} rx={3} className={`nlcu-chart__bar ${hue(0)}`} />
            {b.value > 0 && (
              <text x={x + bw / 2} y={y(b.value) - 4} className="nlcu-chart__num" textAnchor="middle">
                {fmt(b.value)}
              </text>
            )}
            {i % every === 0 && (
              <text x={x + bw / 2} y={H - 6} className="nlcu-chart__tick" textAnchor="middle">
                {b.label}
              </text>
            )}
          </g>
        );
      })}
      {goal != null && <line x1={PAD.left} x2={W - PAD.right} y1={y(goal)} y2={y(goal)} className="nlcu-chart__goal" />}
    </svg>
  );
}

export interface LineSeries {
  label: string;
  unit?: string | undefined;
  points: { x: string; y: number }[];
}

/** 기간 열쇠(YYYY-MM-DD · YYYY-MM) → 짧은 눈금 */
const tickLabel = (k: string) => (/^\d{4}-\d\d$/.test(k) ? `${Number(k.slice(5))}월` : /^\d{4}-\d\d-\d\d$/.test(k) ? `${Number(k.slice(5, 7))}.${Number(k.slice(8))}` : k);

export function LineChart({ series: lines, ticks }: { series: LineSeries[]; ticks?: string[] }) {
  const xs = ticks ?? [...new Set(lines.flatMap((s) => s.points.map((p) => p.x)))].sort();
  const top = topOf(lines.flatMap((s) => s.points.map((p) => p.y)));
  const inner = { w: W - PAD.left - PAD.right, h: H - PAD.top - PAD.bottom };
  const x = (k: string) => PAD.left + (xs.length <= 1 ? inner.w / 2 : (xs.indexOf(k) / (xs.length - 1)) * inner.w);
  const y = (v: number) => PAD.top + inner.h - (v / top) * inner.h;
  const every = xs.length > 8 ? Math.ceil(xs.length / 6) : 1;
  return (
    <>
      <svg className="nlcu-chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={lines.map((s) => `${s.label}: ${s.points.map((p) => fmt(p.y, s.unit)).join(", ")}`).join(" / ")}>
        <line x1={PAD.left} x2={W - PAD.right} y1={y(0)} y2={y(0)} className="nlcu-chart__axis" />
        {lines.map((s, i) => (
          <g key={s.label} className={hue(i)}>
            <polyline points={s.points.map((p) => `${x(p.x)},${y(p.y)}`).join(" ")} className="nlcu-chart__line" />
            {s.points.map((p) => (
              <circle key={p.x} cx={x(p.x)} cy={y(p.y)} r={3.5} className="nlcu-chart__dot" />
            ))}
          </g>
        ))}
        {xs.map((k, i) =>
          i % every === 0 ? (
            <text key={k} x={x(k)} y={H - 6} className="nlcu-chart__tick" textAnchor="middle">
              {tickLabel(k)}
            </text>
          ) : null,
        )}
      </svg>
      {lines.length > 1 && (
        <ul className="nlcu-legend">
          {lines.map((s, i) => (
            <li key={s.label}>
              <i className={`nlcu-legend__sw ${hue(i)}`} aria-hidden="true" />
              {s.label}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

/** 도넛 한 조각 자리 — 둘레 길이 기준 [길이, 시작] (12시부터 시계 방향) */
export function donutArcs(shares: number[], circ: number): { len: number; start: number }[] {
  let at = 0;
  return shares.map((s) => {
    const len = Math.max(0, s) * circ;
    const arc = { len, start: at };
    at += len;
    return arc;
  });
}

const R = 44;
const CIRC = 2 * Math.PI * R;

/** 도넛 — 값마다 몫, 가운데 합계, 옆 범례(이름·값·%) */
export function DonutChart({ slices, unit, label }: { slices: { label: string; value: number; share: number }[]; unit?: string | undefined; label: string }) {
  if (!slices.length) return <p className="nlcu-chart-empty">아직 그릴 값이 없어요</p>;
  const total = slices.reduce((a, s) => a + s.value, 0);
  const arcs = donutArcs(
    slices.map((s) => s.share),
    CIRC,
  );
  return (
    <div className="nlcu-donut">
      <svg className="nlcu-donut__svg" viewBox="0 0 120 120" role="img" aria-label={`${label}: ${slices.map((s) => `${s.label} ${fmt(s.value, unit)} ${pctText(s.share)}`).join(", ")}`}>
        <circle cx={60} cy={60} r={R} className="nlcu-donut__track" />
        {arcs.map((a, i) => (
          <circle key={slices[i]!.label} cx={60} cy={60} r={R} className={`nlcu-donut__seg ${hue(i)}`} strokeDasharray={`${a.len.toFixed(2)} ${CIRC.toFixed(2)}`} strokeDashoffset={(-a.start).toFixed(2)} transform="rotate(-90 60 60)" />
        ))}
        <text x={60} y={64} className="nlcu-donut__total" textAnchor="middle">
          {fmt(total, unit)}
        </text>
      </svg>
      <ul className="nlcu-legend nlcu-legend--col">
        {slices.map((s, i) => (
          <li key={s.label}>
            <i className={`nlcu-legend__sw ${hue(i)}`} aria-hidden="true" />
            <span className="nlcu-legend__name">{s.label}</span>
            <span className="nlcu-legend__val">{fmt(s.value, unit)}</span>
            <span className="nlcu-legend__pct">{pctText(s.share)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

// ── 보기 묶음 ──

const PER_EACH: Record<Per, string> = { day: "날마다", week: "주마다", month: "달마다" };
const SPAN_UNIT: Record<Per, string> = { day: "일", week: "주", month: "달" };

/** 모은 값의 단위·배율 — 줄 수는 「개」, 시간(초) 칸은 분으로, 그 밖엔 칸 단위 */
export function unitOf(spec: CustomSpecInfo, m: Measure): { unit: string; scale: number } {
  if (m.op === "count") return { unit: "개", scale: 1 };
  const c = spec.cols.find((x) => x.key === m.col);
  if (c?.kind === "duration") return { unit: "분", scale: 1 / 60 };
  return { unit: c?.unit ?? "", scale: 1 };
}

/** 보기 제목 — 정의서 title, 없으면 모양에서 */
export function viewTitle(spec: CustomSpecInfo, v: ChartView): string {
  if (v.title) return v.title;
  const colName = (k?: string) => spec.cols.find((c) => c.key === k)?.header;
  if (v.kind === "donut") return `${colName(v.by) ?? v.by}별 ${v.value.op === "count" ? "줄 수" : (colName(v.value.col) ?? "")}`.trim();
  return `${PER_EACH[v.per]} ${colName(v.value.col) ?? "개수"}`;
}

export function ViewCard({ spec, view, rows, today }: { spec: CustomSpecInfo; view: ChartView; rows: Row[]; today: string }) {
  const { unit, scale } = unitOf(spec, view.value);
  const title = viewTitle(spec, view);
  if (view.kind === "donut") {
    const col = spec.cols.find((c) => c.key === view.by)!;
    const slices = sharesOf(rows, col, view.value, spec.date).map((s) => ({ ...s, value: s.value * scale }));
    return (
      <section className="nlcu-card" aria-label={title}>
        <h3 className="nlcu-card__title">
          {title} <span>전체 {rows.length}줄</span>
        </h3>
        <DonutChart slices={slices} unit={unit} label={title} />
      </section>
    );
  }
  const dateKey = spec.date!;
  const keys = lastBuckets(today, view.per, SPAN[view.per]);
  const data = series(rows, view.value, dateKey, view.per, keys).map((d) => ({ key: d.key, value: d.value == null ? null : d.value * scale }));
  const goal = view.goal != null ? view.goal * scale : undefined;
  const met = goal != null ? data.filter((d) => d.value != null && d.value >= goal).length : null;
  const byCol = view.by ? spec.cols.find((c) => c.key === view.by) : undefined;
  // 나눠 보기면 값마다 선 하나(막대는 한 색이라 선으로)
  const split = byCol
    ? splitRows(rows, byCol).map((g) => ({
        label: g.label,
        unit,
        points: series(g.rows, view.value, dateKey, view.per, keys).map((d) => ({ x: d.key, y: (d.value ?? 0) * scale })),
      }))
    : null;
  const colName = spec.cols.find((c) => c.key === view.value.col)?.header ?? "개수";
  return (
    <section className="nlcu-card" aria-label={title}>
      <h3 className="nlcu-card__title">
        {title}
        <span>
          {SPAN[view.per]}
          {SPAN_UNIT[view.per]}
          {met != null && `, 목표 ${goal!.toLocaleString("ko-KR", { maximumFractionDigits: 1 })}${unit} 넘긴 때 ${met}번`}
        </span>
      </h3>
      {split ? (
        <LineChart series={split} ticks={keys} />
      ) : view.kind === "line" ? (
        <LineChart series={[{ label: colName, unit, points: data.filter((d) => d.value != null).map((d) => ({ x: d.key, y: d.value! })) }]} ticks={keys} />
      ) : (
        <BarChart bars={data.map((d) => ({ label: bucketLabel(d.key, view.per), value: d.value ?? 0 }))} unit={unit} goal={goal} />
      )}
    </section>
  );
}

/** 정의서 views 중 목록 위 카드들(그림·통계·잔디) — 그릴 보기가 없으면 null(지금 화면 그대로) */
export function CustomViews({ spec, rows, today = localToday() }: { spec: CustomSpecInfo; rows: Row[]; today?: string }) {
  const views = customViewsOf(spec).filter((v): v is TopView => !isBodyView(v));
  if (!views.length) return null;
  return (
    <div className="nlcu-views" aria-label="보기">
      {views.map((v, i) =>
        v.kind === "stats" ? (
          <StatsCard key={i} spec={spec} view={v} rows={rows} today={today} />
        ) : v.kind === "habit" ? (
          <HabitCard key={i} spec={spec} view={v} rows={rows} today={today} />
        ) : (
          <ViewCard key={i} spec={spec} view={v} rows={rows} today={today} />
        ),
      )}
    </div>
  );
}
