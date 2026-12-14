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

/**
 * 켜진 낱말이 여백(scroll-padding) 안에 온전히 들어오게 하는 가로 스크롤 값. 이미 들어와 있으면 null.
 * item 의 left·right 는 지금 스크롤 값을 더한 줄 안쪽 좌표(scrollLeft 0 기준)다.
 * scrollIntoView 는 scroll-snap(start)이 끼어들면 낱말을 다시 왼쪽 맞춤 자리로 되돌려 오른쪽 끝 낱말이 잘렸다(J3-1).
 */
export function railScrollTo(view: { scrollLeft: number; clientWidth: number; scrollWidth: number }, item: { left: number; right: number }, pad: { start: number; end: number }): number | null {
  const max = Math.max(0, view.scrollWidth - view.clientWidth);
  const lo = item.left - pad.start; // 이보다 크면 낱말 앞이 왼쪽 여백 밖
  const hi = item.right + pad.end - view.clientWidth; // 이보다 작으면 낱말 끝이 오른쪽 여백 밖
  let to = view.scrollLeft;
  if (to > lo) to = lo;
  else if (to < hi) to = hi;
  // 낱말 쪽으로 반올림 — 0.x px 이라도 여백 밖으로 남지 않게
  to = Math.max(0, Math.min(max, to > view.scrollLeft ? Math.ceil(to) : Math.floor(to)));
  return Math.abs(to - view.scrollLeft) < 1 ? null : to;
}

/** 켜진 낱말을 여백 안으로. 처음(그리고 글꼴·폭이 바뀐 뒤)은 바로, 누른 뒤는 부드럽게 */
function revealOn(rail: HTMLElement, smooth: boolean) {
  const el = rail.querySelector<HTMLElement>('[aria-selected="true"]');
  if (!el || typeof rail.scrollTo !== "function") return;
  const box = rail.getBoundingClientRect();
  const r = el.getBoundingClientRect();
  const cs = getComputedStyle(rail);
  const px = (v: string) => (Number.isFinite(parseFloat(v)) ? parseFloat(v) : 0);
  const left = r.left - box.left - rail.clientLeft + rail.scrollLeft;
  const to = railScrollTo(
    { scrollLeft: rail.scrollLeft, clientWidth: rail.clientWidth, scrollWidth: rail.scrollWidth },
    { left, right: left + r.width },
    { start: px(cs.scrollPaddingLeft), end: px(cs.scrollPaddingRight) },
  );
  if (to === null) return;
  const still = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
  rail.scrollTo({ left: to, behavior: smooth && !still ? "smooth" : "auto" });
}

/** 가로로 미는 낱말 줄. 켜진 낱말 ink + 아래 인주 점 4px. 켜진 낱말이 여백 안에 온전히 보이게 스크롤한다 */
export function LensRail<T extends string>({ items, value, onChange, label }: { items: readonly RailItem<T>[]; value: T; onChange: (id: T) => void; label: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const shown = useRef(false);
  useEffect(() => {
    const rail = ref.current;
    if (!rail) return;
    // 낱말이 늦게 붙어도(내가 만든 렌즈 등) 켜진 낱말을 다시 보이게
    revealOn(rail, shown.current);
    shown.current = true;
  }, [value, items.length]);
  useEffect(() => {
    const rail = ref.current;
    if (!rail) return;
    // 글꼴이 늦게 와 낱말 폭이 바뀌거나 줄 폭이 바뀌면 다시 맞춘다
    let gone = false;
    void document.fonts?.ready.then(() => !gone && revealOn(rail, false));
    if (typeof ResizeObserver !== "function") return () => void (gone = true);
    const ro = new ResizeObserver(() => revealOn(rail, false));
    ro.observe(rail);
    return () => {
      gone = true;
      ro.disconnect();
    };
  }, []);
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

/** 문지른 자리 → 칸 번호. 가로 눈금은 x 로, 세로 눈금은 y 로 센다(가로 줄을 y 로 세면 손가락이 조금만 떨려도 칸이 튄다) */
export function scaleIndexAt(box: { left: number; top: number; width: number; height: number }, x: number, y: number, n: number, horizontal: boolean): number {
  const f = horizontal ? (x - box.left) / box.width : (y - box.top) / box.height;
  return Math.max(0, Math.min(n - 1, Math.floor(f * n)));
}

/** 눈금(계획의 주·달·해·생). 기본은 세로 — 지금 칸은 인주 점, 누르거나 위아래로 문지르면 그 칸으로.
 *  horizontal: 폰 계획 화면 위에 붙는 가로 낱말 줄(O-48 — 세로 눈금이 본문 폭을 40px 먹었다). 좌우로 문지른다 */
export function Scale<T extends string>({ items, value, onChange, label, onScrub, orientation = "vertical" }: { items: readonly RailItem<T>[]; value: T; onChange: (id: T) => void; label: string; onScrub?: (id: T | null) => void; orientation?: "vertical" | "horizontal" }) {
  const ref = useRef<HTMLDivElement>(null);
  const scrubbing = useRef(false);
  const horizontal = orientation === "horizontal";
  const at = (e: { clientX: number; clientY: number }): T | null => {
    const box = ref.current?.getBoundingClientRect();
    if (!box || !items.length) return null;
    return items[scaleIndexAt(box, e.clientX, e.clientY, items.length, horizontal)]!.id;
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
    const id = at(e);
    onScrub?.(id);
    if (id && id !== value) onChange(id);
  };
  const onUp = () => {
    scrubbing.current = false;
    onScrub?.(null);
  };
  return (
    <div className={`d-scale${horizontal ? " d-scale--row" : ""}`} ref={ref} role="tablist" aria-orientation={orientation} aria-label={label} onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}
      onKeyDown={(e) => {
        const to = nextItem(items, value, e.key);
        if (!to || (horizontal ? e.key === "ArrowUp" || e.key === "ArrowDown" : e.key === "ArrowLeft" || e.key === "ArrowRight")) return;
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
