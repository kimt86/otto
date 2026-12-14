// 큰 숫자 시각 조작 — docs/design.md §5.7 「시각은 바퀴가 아니라 큰 숫자(serif 34)를 위아래로 끌거나 누르는 조작」.
// 자리(시·분)마다: 가운데 큰 숫자, 위아래에 흐린 이웃 숫자. 이웃을 누르면 그 값으로(보이는 길 — §1-7), 숫자를 위아래로 끌면 칸마다 바뀐다
// (손가락을 1:1 로 따라오고 놓으면 제자리로). 키보드는 ↑↓(spinbutton). 값은 바로 onChange — 저장은 부른 쪽이 모아서 한다.
import { useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { dragSteps, neighbor, stepTime } from "./me-model.ts";
import { useT } from "../i18n.ts";

const CELL = 28;

function Column({
  shown,
  above,
  below,
  label,
  now,
  min,
  max,
  onStep,
}: {
  shown: string;
  above: string;
  below: string;
  label: string;
  now: number;
  min: number;
  max: number;
  onStep: (delta: number) => void;
}) {
  const [dy, setDy] = useState(0);
  const drag = useRef<{ y: number; used: number; id: number } | null>(null);
  const down = (e: PointerEvent<HTMLSpanElement>) => {
    drag.current = { y: e.clientY, used: 0, id: e.pointerId };
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };
  const move = (e: PointerEvent<HTMLSpanElement>) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    const raw = e.clientY - d.y - d.used;
    const n = dragSteps(raw, CELL);
    if (n !== 0) {
      onStep(n);
      d.used += -n * CELL;
    }
    setDy(Math.max(-CELL, Math.min(CELL, e.clientY - d.y - d.used)));
  };
  const up = () => {
    drag.current = null;
    setDy(0);
  };
  const key = (e: KeyboardEvent<HTMLSpanElement>) => {
    if (e.key === "ArrowUp") onStep(1);
    else if (e.key === "ArrowDown") onStep(-1);
    else if (e.key === "PageUp") onStep(3);
    else if (e.key === "PageDown") onStep(-3);
    else return;
    e.preventDefault();
  };
  return (
    <span className="me-dial__col">
      <button type="button" className="me-dial__peek" tabIndex={-1} aria-label={`${label} ${above}`} onClick={() => onStep(-1)}>
        {above}
      </button>
      <span
        className={`me-dial__num${dy ? " me-dial__num--drag" : ""}`}
        role="spinbutton"
        tabIndex={0}
        aria-label={label}
        aria-valuenow={now}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuetext={shown}
        style={dy ? { transform: `translate3d(0, ${dy}px, 0)` } : undefined}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
        onKeyDown={key}
      >
        {shown}
      </span>
      <button type="button" className="me-dial__peek" tabIndex={-1} aria-label={`${label} ${below}`} onClick={() => onStep(1)}>
        {below}
      </button>
    </span>
  );
}

/** 「07:30」 한 벌. step 은 분 칸(기본 5분) */
export function TimeDial({ label, value, onChange, step = 5 }: { label: string; value: string; onChange: (v: string) => void; step?: number }) {
  const t = useT();
  const h = value.slice(0, 2);
  const m = value.slice(3, 5);
  return (
    <div className="me-dial" role="group" aria-label={`${label} ${value}`}>
      <span className="t-label me-dial__label">{label}</span>
      <span className="me-dial__face">
        <Column shown={h} above={neighbor(value, "h", -1, step)} below={neighbor(value, "h", 1, step)} label={t("me.dialHour", { label })} now={Number(h)} min={0} max={23} onStep={(d) => onChange(stepTime(value, "h", d, step))} />
        <span className="me-dial__colon" aria-hidden="true">
          :
        </span>
        <Column shown={m} above={neighbor(value, "m", -1, step)} below={neighbor(value, "m", 1, step)} label={t("me.dialMinute", { label })} now={Number(m)} min={0} max={59} onStep={(d) => onChange(stepTime(value, "m", d, step))} />
      </span>
    </div>
  );
}

/** 숫자 하나(0~max) — 하루 권유 상한 */
export function CountDial({ label, value, onChange, max = 10, unit }: { label: string; value: number; onChange: (v: number) => void; max?: number; unit?: string }) {
  const clamp = (n: number) => Math.max(0, Math.min(max, n));
  return (
    <div className="me-dial" role="group" aria-label={`${label} ${value}`}>
      <span className="t-label me-dial__label">{label}</span>
      <span className="me-dial__face">
        <Column
          shown={String(value)}
          above={value > 0 ? String(value - 1) : ""}
          below={value < max ? String(value + 1) : ""}
          label={label}
          now={value}
          min={0}
          max={max}
          onStep={(d) => onChange(clamp(value + d))}
        />
        {unit && <span className="me-dial__unit t-ui">{unit}</span>}
      </span>
    </div>
  );
}
