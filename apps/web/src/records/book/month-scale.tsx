// 달 눈금 — docs/design.md §5.3 「줌 · 날」: 오른쪽 가장자리 세로 눈금. 문지르면 「2026 · 9월」이 크게 뜨며 그 달로 뛴다.
// 눈금은 지난 12달(위가 이번 달). 손가락으로 문지르는 동안 큰 글자만 바뀌고 손을 떼면 뛴다. 누르기·화살표 키도 된다(원칙 7).
import { useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { useT } from "../../i18n.ts";
import { monthName, yearMonthText } from "./dates.ts";

export function MonthScale({ months, current, onPick, thisYear }: { months: string[]; current: string; onPick: (month: string) => void; thisYear: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const t = useT();
  const [scrub, setScrub] = useState<string | null>(null);
  const at = (y: number): string | null => {
    const box = ref.current?.getBoundingClientRect();
    if (!box || !months.length) return null;
    const i = Math.floor(((y - box.top) / box.height) * months.length);
    return months[Math.max(0, Math.min(months.length - 1, i))]!;
  };
  const down = (e: PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === "mouse") return;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // 놓친 포인터
    }
    setScrub(at(e.clientY));
  };
  const move = (e: PointerEvent<HTMLDivElement>) => {
    if (scrub !== null) setScrub(at(e.clientY));
  };
  const up = () => {
    if (scrub && scrub !== current) onPick(scrub);
    setScrub(null);
  };
  const key = (e: KeyboardEvent) => {
    const i = months.indexOf(current);
    const to = e.key === "ArrowDown" ? months[i + 1] : e.key === "ArrowUp" ? months[i - 1] : undefined;
    if (!to) return;
    e.preventDefault();
    onPick(to);
  };
  const label = (m: string) => `${Number(m.slice(5, 7))}`;
  return (
    <>
      <div className="book-scale" ref={ref} role="tablist" aria-orientation="vertical" aria-label={t("records.scaleLabel")} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={() => setScrub(null)} onKeyDown={key}>
        {months.map((m) => {
          const on = m === (scrub ?? current);
          const yearStart = m.endsWith("-01") || m === months.at(-1);
          return (
            <button key={m} type="button" role="tab" aria-selected={m === current} tabIndex={m === current ? 0 : -1} aria-label={yearMonthText(m)} className={`book-scale__m${on ? " book-scale__m--on" : ""}`} onClick={() => onPick(m)}>
              <span className="book-scale__label">{on || yearStart ? label(m) : ""}</span>
              <span className="book-scale__tick" />
            </button>
          );
        })}
      </div>
      {scrub && (
        <div className="book-scrub" aria-live="polite">
          <span className="book-scrub__year">{scrub.slice(0, 4)}</span>
          <span className="book-scrub__month">{monthName(Number(scrub.slice(5, 7)), true)}</span>
          {scrub.slice(0, 4) !== thisYear && <span className="d-sr">{t("records.lastYear")}</span>}
        </div>
      )}
    </>
  );
}
