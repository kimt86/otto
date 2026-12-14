// 세션 화면 오른쪽 패널 폭 조절 손잡이(설계서 §5.4, ≥1100px 세 칸에서만). 값·키 규칙은 side-width.ts.
// role separator(세로) · aria-valuenow/min/max · 끌기(포인터 캡처) · ←/→(Shift)·Home·End · 더블클릭 기본 폭.
import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { clampSide, dragWidth, keyWidth, loadSide, saveSide, SIDE_KEY, SIDE_MIN, sideMax } from "./side-width.ts";
import { useT } from "../i18n.ts";

/** 패널 폭 상태: null = CSS 기본. 본문 폭이 바뀌면 범위 안으로 다시 맞춘다. sideWidth: 지금 그려진 패널 폭(aria 값) */
/** 패널 폭(모든 탭·모든 세션이 같은 값 — 이 브라우저에 저장) */
export function useSideWidth(bodyRef: RefObject<HTMLElement | null>, sideRef: RefObject<HTMLElement | null>, active: boolean) {
  const [width, setWidth] = useState<number | null>(() => loadSide());
  // 다른 창(탭)에서 폭을 바꾸면 이 창도 따른다
  useEffect(() => {
    const on = (e: StorageEvent) => {
      if (e.key === SIDE_KEY || e.key === null) setWidth(loadSide());
    };
    addEventListener("storage", on);
    return () => removeEventListener("storage", on);
  }, []);
  const [bodyWidth, setBodyWidth] = useState(0);
  const [sideWidth, setSideWidth] = useState(0);
  useEffect(() => {
    const el = bodyRef.current;
    if (!active || !el) return;
    const on = () => {
      setBodyWidth(el.getBoundingClientRect().width);
      setSideWidth(Math.round(sideRef.current?.getBoundingClientRect().width ?? 0));
    };
    on();
    if (typeof ResizeObserver === "undefined") {
      addEventListener("resize", on);
      return () => removeEventListener("resize", on);
    }
    const ro = new ResizeObserver(on);
    ro.observe(el);
    if (sideRef.current) ro.observe(sideRef.current);
    return () => ro.disconnect();
  }, [bodyRef, sideRef, active]);
  const shown = width !== null && bodyWidth > 0 ? clampSide(width, bodyWidth) : width;
  /** persist: 저장할까(끄는 중에는 안 하고 놓을 때 — 설계서 「놓을 때·키를 누를 때 저장」) */
  const set = useCallback((w: number | null, persist = true) => {
    setWidth(w);
    if (persist) saveSide(w);
  }, []);
  return { width: shown, bodyWidth, sideWidth, set };
}

export function SideResizer({
  bodyRef,
  width,
  bodyWidth,
  sideWidth,
  onChange,
}: {
  /** 대화 + 손잡이 + 패널 칸 */
  bodyRef: RefObject<HTMLElement | null>;
  width: number | null;
  bodyWidth: number;
  /** 지금 그려진 패널 폭(기본 폭일 때 키 조절의 출발점) */
  sideWidth: number;
  onChange: (w: number | null, persist?: boolean) => void;
}) {
  const t = useT();
  const [dragging, setDragging] = useState(false);
  const live = useRef<number | null>(null);
  const now = () => width ?? (sideWidth || 340);
  useEffect(() => {
    if (!dragging) return;
    document.body.classList.add("resizing");
    return () => document.body.classList.remove("resizing");
  }, [dragging]);
  const max = bodyWidth > 0 ? sideMax(bodyWidth) : undefined;
  return (
    <div
      className={`ccs-resizer${dragging ? " ccs-resizer--drag" : ""}`}
      role="separator"
      aria-orientation="vertical"
      aria-label={t("session.sideResizerLabel")}
      aria-valuenow={now()}
      aria-valuemin={SIDE_MIN}
      aria-valuemax={max}
      tabIndex={0}
      title={t("session.sideResizerTitle")}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        live.current = null; // 움직이지 않고 놓으면(누르기만·더블클릭) 저장하지 않는다
        setDragging(true);
      }}
      onPointerMove={(e) => {
        if (!dragging) return;
        const r = bodyRef.current?.getBoundingClientRect();
        if (!r) return;
        live.current = dragWidth(e.clientX, r.right, r.width);
        onChange(live.current, false);
      }}
      onPointerUp={(e) => {
        if (!dragging) return;
        e.currentTarget.releasePointerCapture(e.pointerId);
        setDragging(false);
        if (live.current !== null) onChange(live.current);
      }}
      onPointerCancel={() => setDragging(false)}
      onDoubleClick={() => onChange(null)}
      onKeyDown={(e) => {
        const w = keyWidth(e.key, e.shiftKey, now(), bodyWidth || bodyRef.current?.getBoundingClientRect().width || 0);
        if (w === null) return;
        e.preventDefault();
        onChange(w);
      }}
    >
      <span className="ccs-resizer__grip" aria-hidden="true" />
    </div>
  );
}
