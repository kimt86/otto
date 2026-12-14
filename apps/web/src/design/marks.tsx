// 숫자와 표시 — Progress(진척 선) · DotRow(점 줄) · Spark(가는 차트) · Numeral(큰 숫자 + 굴림) · GrainDot(삶의 결 점).
// 차트는 먹 농담 + 인주 한 점(오늘·최댓값). 종류를 가를 때만 삶의 결 색(docs/design.md §2.1).
import { useLayoutEffect, useRef, type CSSProperties, type ReactNode } from "react";
import { MOTION, prefersReducedMotion } from "./spring.ts";
import { t as tr, useT } from "../i18n.ts";

/** 기록 종류 → 삶의 결 변수. 모르는 종류(내가 만든 렌즈)는 ink-3 */
export const GRAINS = ["money", "body", "food", "words", "read", "place", "seen"] as const;
export type Grain = (typeof GRAINS)[number];
export const grainVar = (g: string): string => ((GRAINS as readonly string[]).includes(g) ? `var(--grain-${g})` : "var(--ink-3)");

/** 삶의 결 6px 점. pair 면 두 점을 가는 선으로 잇는다(한 입력에서 갈라진 것) */
export function GrainDot({ grain, pair, label }: { grain: string; pair?: string; label?: string }) {
  const one = (g: string) => <span className="d-grain__dot" style={{ "--g": grainVar(g) } as CSSProperties} />;
  return (
    <span className={`d-grain${pair ? " d-grain--pair" : ""}`} role={label ? "img" : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
      {one(grain)}
      {pair && (
        <>
          <span className="d-grain__tie" />
          {one(pair)}
        </>
      )}
    </span>
  );
}

/** 진척 선: 폭 전체 1px 괘선 위 달성분 2px 먹(다 이루면 솔). 오른쪽 「3/4」(serif). ticks 면 눈금 칸 */
export function Progress({ value, max, label, ticks, count = true }: { value: number; max: number; label?: string; ticks?: number; count?: boolean }) {
  const t = useT();
  const ratio = max > 0 ? Math.max(0, Math.min(1, value / max)) : 0;
  const done = max > 0 && value >= max;
  return (
    <div className={`d-progress${done ? " d-progress--done" : ""}`}>
      <div
        className="d-progress__track"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={max}
        aria-valuenow={Math.min(value, max)}
        aria-label={label ?? t("common.progressOf", { value, max })}
      >
        <span className="d-progress__fill" style={{ transform: `scaleX(${ratio})` }} />
        {ticks !== undefined && ticks > 1 && (
          <span className="d-progress__ticks" aria-hidden="true">
            {Array.from({ length: ticks - 1 }, (_, i) => (
              <i key={i} style={{ left: `${((i + 1) / ticks) * 100}%` }} />
            ))}
          </span>
        )}
      </div>
      {count && (
        <span className="d-progress__count" aria-hidden="true">
          {value}
          <span className="d-progress__slash">/</span>
          {max}
        </span>
      )}
    </div>
  );
}

/** 요일 일곱 칸 눈금(월요일부터) — 글 묶음에 쉼표로 */
const weekDays = (): string[] => tr("common.weekdaysShort").split(",");

/** 점 줄 ●●●○. week 면 요일 일곱 칸 눈금 위(오늘 칸에 인주 밑점) */
/** 점 줄. soft 칸은 채운 점이 아니라 고리 안 작은 점(세는 것에는 안 들지만 무언가 있던 날 — 목표 밖 운동) */
export function DotRow({ filled, total, week, today, label, soft }: { filled: boolean[] | number; total?: number; week?: boolean; today?: number; label?: string; soft?: boolean[] }) {
  const t = useT();
  const days = weekDays();
  const marks = Array.isArray(filled) ? filled : Array.from({ length: total ?? 0 }, (_, i) => i < filled);
  const n = marks.filter(Boolean).length;
  return (
    <div className={`d-dots${week ? " d-dots--week" : ""}`} role="img" aria-label={label ?? t("common.dotsOf", { n, total: marks.length })}>
      {marks.map((on, i) => (
        <span key={i} className={`d-dots__cell${today === i ? " d-dots__cell--today" : ""}`}>
          <span className={`d-dots__dot${on ? " d-dots__dot--on" : soft?.[i] ? " d-dots__dot--soft" : ""}`} />
          {week && <span className="d-dots__day t-caption">{days[i % 7]}</span>}
        </span>
      ))}
    </div>
  );
}

/** 가는 선·막대 차트(높이 40~72). 먹색, highlight(오늘)·최댓값만 인주. grain 을 주면 선을 그 결 색으로 */
export function Spark({
  data,
  kind = "bar",
  height = 56,
  highlight,
  markMax = false,
  grain,
  label,
}: {
  data: number[];
  kind?: "bar" | "line";
  height?: number;
  highlight?: number;
  markMax?: boolean;
  grain?: string;
  label: string;
}) {
  const n = data.length;
  const max = Math.max(0, ...data);
  const min = kind === "line" ? Math.min(...data) : 0;
  const span = max - min || 1;
  const W = Math.max(1, n) * 10;
  const y = (v: number) => height - 2 - ((v - min) / span) * (height - 6);
  const maxAt = markMax ? data.indexOf(max) : -1;
  const style = (grain ? { "--spark": grainVar(grain) } : undefined) as CSSProperties | undefined;
  return (
    <svg className={`d-spark d-spark--${kind}`} viewBox={`0 0 ${W} ${height}`} preserveAspectRatio="none" height={height} role="img" aria-label={label} style={style}>
      <line className="d-spark__base" x1="0" x2={W} y1={height - 0.5} y2={height - 0.5} vectorEffect="non-scaling-stroke" />
      {kind === "bar"
        ? data.map((v, i) => (
            <rect
              key={i}
              className={i === highlight || i === maxAt ? "d-spark__bar d-spark__bar--seal" : "d-spark__bar"}
              x={i * 10 + 3}
              width={4}
              y={y(v)}
              height={Math.max(0, height - 1 - y(v))}
            />
          ))
        : n > 0 && (
            <>
              <polyline className="d-spark__line" points={data.map((v, i) => `${i * 10 + 5},${y(v)}`).join(" ")} vectorEffect="non-scaling-stroke" />
              {[highlight, maxAt >= 0 ? maxAt : undefined]
                .filter((i): i is number => i !== undefined && i >= 0 && i < n)
                .map((i) => (
                  // 늘어나는 viewBox 에서도 둥글게: 길이 0 의 둥근 끝 선(굵기는 화면 px)
                  <line key={i} className="d-spark__dot" x1={i * 10 + 5} x2={i * 10 + 5} y1={y(data[i]!)} y2={y(data[i]!)} vectorEffect="non-scaling-stroke" />
                ))}
            </>
          )}
    </svg>
  );
}

/** 큰 숫자 + 숫자 굴림: 값이 바뀌면 바뀐 자리만 위로 굴러 바뀐다(자리마다 30ms 차). 처음 그릴 때와 움직임 줄이기면 바로 보인다 */
export function Numeral({ value, size = "xl", unit, label, tone }: { value: number | string; size?: "xl" | "display" | "title"; unit?: ReactNode; label?: string; tone?: "seal" | "pine" }) {
  const text = typeof value === "number" ? value.toLocaleString("ko-KR") : value;
  const cls = size === "xl" ? "t-numeral-xl" : size === "display" ? "t-display" : "t-title";
  const chars = [...text];
  // 오른쪽 끝에서 센 자리 + 글자를 키로: 바뀐 자리만 새 요소가 되어 굴러 들어온다
  const keys = chars.map((c, i) => `${chars.length - i}-${c}`);
  const box = useRef<HTMLSpanElement>(null);
  const seen = useRef<Set<string> | null>(null);
  useLayoutEffect(() => {
    const prev = seen.current;
    seen.current = new Set(keys);
    if (!prev || !box.current || prefersReducedMotion()) return;
    let n = 0;
    for (const el of box.current.querySelectorAll<HTMLElement>("[data-k]")) {
      if (prev.has(el.dataset.k!) || typeof el.animate !== "function") continue;
      el.animate([{ transform: "translateY(60%)", opacity: 0 }, { transform: "none", opacity: 1 }], {
        duration: MOTION.settle.ms,
        easing: MOTION.settle.ease,
        delay: n++ * 30,
        fill: "backwards",
      });
    }
  });
  return (
    <span className={`d-numeral ${cls}${tone ? ` t-${tone}` : ""}`} role="img" aria-label={label ?? `${text}${typeof unit === "string" ? unit : ""}`}>
      <span className="d-numeral__digits" aria-hidden="true" ref={box}>
        {chars.map((c, i) => (
          <span key={keys[i]} data-k={keys[i]} className="d-numeral__d">
            {c}
          </span>
        ))}
      </span>
      {unit !== undefined && (
        <span className="d-numeral__unit t-ui" aria-hidden="true">
          {unit}
        </span>
      )}
    </span>
  );
}
