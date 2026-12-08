// 넓은 화면 왼쪽 목록 폭 조절 손잡이(12-04 「왼쪽 세션목록바도 폭 조절할 수 있게」). 값·키 규칙은 nav-width.ts.
// 목록 칸 오른쪽 선 위에 겹쳐 선다(frame.css). 폭은 :root 의 --sidenav-w 로 — 코드·Aside·기록 목록이 같은 폭을 쓴다.
// role separator(세로) · aria-valuenow/min/max · 끌기(포인터 캡처) · ←/→(Shift)·Home·End · 더블클릭 기본 폭 — 세션 화면 패널 손잡이(side-resizer.tsx)와 같은 꼴.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { clampNav, loadNav, NAV_DEFAULT, NAV_KEY, NAV_MIN, navDragWidth, navKeyWidth, navMax, saveNav } from "./nav-width.ts";

const apply = (w: number | null) => {
  if (w === null) document.documentElement.style.removeProperty("--sidenav-w");
  else document.documentElement.style.setProperty("--sidenav-w", `${w}px`);
};

export function NavResizer() {
  const [width, setWidth] = useState<number | null>(() => loadNav());
  const [vw, setVw] = useState(() => (typeof window === "undefined" ? 1440 : window.innerWidth));
  const [dragging, setDragging] = useState(false);
  const live = useRef<number | null>(null);
  const self = useRef<HTMLDivElement>(null);
  const shown = width === null ? null : clampNav(width, vw);
  useLayoutEffect(() => apply(shown), [shown]);
  // 목록이 사라지면(설정·홈 등) 기본 폭으로 — 다시 그려질 때 저장값을 다시 건다
  useEffect(() => () => apply(null), []);
  useEffect(() => {
    const onResize = () => setVw(window.innerWidth);
    const onStore = (e: StorageEvent) => {
      if (e.key === NAV_KEY || e.key === null) setWidth(loadNav());
    };
    addEventListener("resize", onResize);
    addEventListener("storage", onStore);
    return () => {
      removeEventListener("resize", onResize);
      removeEventListener("storage", onStore);
    };
  }, []);
  useEffect(() => {
    if (!dragging) return;
    document.body.classList.add("resizing");
    return () => document.body.classList.remove("resizing");
  }, [dragging]);
  const set = (w: number | null, persist = true) => {
    setWidth(w);
    if (persist) saveNav(w);
  };
  const now = () => shown ?? NAV_DEFAULT;
  // 목록 왼쪽 끝 = 손잡이 오른쪽 끝 − 지금 폭
  const listLeft = () => (self.current?.getBoundingClientRect().right ?? 0) - now();
  return (
    <div
      ref={self}
      className={`snav-resizer${dragging ? " snav-resizer--drag" : ""}`}
      role="separator"
      aria-orientation="vertical"
      aria-label="목록 폭"
      aria-valuenow={now()}
      aria-valuemin={NAV_MIN}
      aria-valuemax={navMax(vw)}
      tabIndex={0}
      title="끌어서 목록 폭 조절, 더블클릭하면 기본 폭"
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        live.current = null;
        (e.currentTarget as HTMLElement).dataset.left = String(listLeft());
        setDragging(true);
      }}
      onPointerMove={(e) => {
        if (!dragging) return;
        const left = Number((e.currentTarget as HTMLElement).dataset.left ?? 0);
        live.current = navDragWidth(e.clientX, left, window.innerWidth);
        set(live.current, false);
      }}
      onPointerUp={(e) => {
        if (!dragging) return;
        e.currentTarget.releasePointerCapture(e.pointerId);
        setDragging(false);
        if (live.current !== null) set(live.current);
      }}
      onPointerCancel={() => setDragging(false)}
      onDoubleClick={() => set(null)}
      onKeyDown={(e) => {
        const w = navKeyWidth(e.key, e.shiftKey, now(), window.innerWidth);
        if (w === null) return;
        e.preventDefault();
        set(w);
      }}
    >
      <span className="snav-resizer__grip" aria-hidden="true" />
    </div>
  );
}
