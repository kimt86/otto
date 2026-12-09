// 낱말 줄과 눈금 — LensRail(가로로 미는 낱말 줄) · Scale(오른쪽 가장자리 세로 눈금, 누르거나 문지른다). docs/design.md §3.
import { useEffect, useRef, type KeyboardEvent, type PointerEvent } from "react";

export interface RailItem<T extends string> {
  id: T;
  label: string;
  /** 오른쪽 위 인주 점(때가 됨·새 것) */
  dot?: boolean;
}

/** ←/→/Home/End 로 다음 칸(끝에서 돌아감) */
export function nextItem<T extends string>(items: readonly RailItem<T>[], current: T, key: string): T | null {
  const i = items.findIndex((t) => t.id === current);
  if (i < 0 || !items.length) return null;
  const n = items.length;
  const to =
    key === "ArrowRight" || key === "ArrowDown"
      ? (i + 1) % n
      : key === "ArrowLeft" || key === "ArrowUp"
        ? (i - 1 + n) % n
        : key === "Home"
          ? 0
          : key === "End"
            ? n - 1
            : -1;
  return to < 0 ? null : items[to]!.id;
}

/** 가로로 미는 낱말 줄. 켜진 낱말 ink + 아래 인주 점 4px. 켜진 낱말이 보이게 스크롤한다 */
export function LensRail<T extends string>({ items, value, onChange, label }: { items: readonly RailItem<T>[]; value: T; onChange: (id: T) => void; label: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current?.querySelector<HTMLElement>('[aria-selected="true"]');
    if (el && typeof el.scrollIntoView === "function") el.scrollIntoView({ block: "nearest", inline: "nearest" });
    // 낱말이 늦게 붙어도(내가 만든 렌즈 등) 켜진 낱말을 다시 보이게
  }, [value, items.length]);
  const onKey = (e: KeyboardEvent) => {
    const to = nextItem(items, value, e.key);
    if (!to || e.key === "ArrowUp" || e.key === "ArrowDown") return;
    e.preventDefault();
    onChange(to);
    ref.current?.querySelector<HTMLElement>(`[data-id="${CSS.escape(to)}"]`)?.focus();
  };
  return (
    <div className="d-rail" role="tablist" aria-label={label} ref={ref} onKeyDown={onKey}>
      {items.map((it) => {
        const on = it.id === value;
        return (
          <button
            key={it.id}
            type="button"
            role="tab"
            data-id={it.id}
            aria-selected={on}
            tabIndex={on ? 0 : -1}
            className={`d-rail__item t-ui${it.dot ? " d-rail__item--dot" : ""}`}
            onClick={() => onChange(it.id)}
          >
            {it.label}
          </button>
        );
      })}
    </div>
  );
}

/** 세로 눈금(계획의 주·달·해·생, 기록의 달 눈금). 지금 칸은 인주 점. 누르거나 위아래로 문지르면 그 칸으로 */
export function Scale<T extends string>({ items, value, onChange, label, onScrub }: { items: readonly RailItem<T>[]; value: T; onChange: (id: T) => void; label: string; onScrub?: (id: T | null) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const scrubbing = useRef(false);
  const at = (clientY: number): T | null => {
    const box = ref.current?.getBoundingClientRect();
    if (!box || !items.length) return null;
    const i = Math.floor(((clientY - box.top) / box.height) * items.length);
    return items[Math.max(0, Math.min(items.length - 1, i))]!.id;
  };
  const onDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === "mouse") return; // 마우스는 낱말을 누른다
    scrubbing.current = true;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // 이미 놓친 포인터
    }
  };
  const onMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!scrubbing.current) return;
    const id = at(e.clientY);
    onScrub?.(id);
    if (id && id !== value) onChange(id);
  };
  const onUp = () => {
    scrubbing.current = false;
    onScrub?.(null);
  };
  return (
    <div className="d-scale" ref={ref} role="tablist" aria-orientation="vertical" aria-label={label} onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}
      onKeyDown={(e) => {
        const to = nextItem(items, value, e.key);
        if (!to || e.key === "ArrowLeft" || e.key === "ArrowRight") return;
        e.preventDefault();
        onChange(to);
        ref.current?.querySelector<HTMLElement>(`[data-id="${CSS.escape(to)}"]`)?.focus();
      }}
    >
      {items.map((it) => {
        const on = it.id === value;
        return (
          <button key={it.id} type="button" role="tab" data-id={it.id} aria-selected={on} tabIndex={on ? 0 : -1} className="d-scale__item t-caption" onClick={() => onChange(it.id)}>
            <span className="d-scale__tick" aria-hidden="true" />
            {it.label}
          </button>
        );
      })}
    </div>
  );
}
