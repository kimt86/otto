// 폰 손짓(docs/ui-redesign.md §2.5): 깊이 1 화면에서 왼쪽 가장자리를 오른쪽으로 밀면 "뒤로"(iOS 습관과 같게).
// 손가락을 따라 화면이 밀리고, 놓을 때 거리·속도로 뒤로 갈지 정한다. 세로로 먼저 움직이면(스크롤) 손대지 않는다.
// 홈 화면 앱(standalone)에서만 — 브라우저 탭에선 브라우저가 이미 같은 손짓으로 뒤로 간다.
import { useEffect, type RefObject } from "react";

/** 이 폭 안에서 시작한 오른쪽 밀기만 "뒤로"로 본다(본문 가로 스크롤과 안 겹치게) */
export const EDGE = 24;
/** 가로·세로 중 어느 쪽인지 정하기 전에 움직여야 하는 거리 */
const LOCK = 10;

/**
 * 놓을 때 뒤로 갈지: 화면 폭의 1/3 을 넘게 밀었거나, 빠르게(0.4px/ms 넘게) 오른쪽으로 튕겼으면.
 * dx: 시작점에서 가로로 움직인 거리(오른쪽 +), vx: 놓기 직전 가로 속도(px/ms).
 */
export function settleBack(dx: number, vx: number, width: number): boolean {
  return (dx > 0 && dx > width / 3) || vx > 0.4;
}

/** 손가락을 따라갈 때 화면 위치(translateX, px): 0 ~ 폭 */
export const backOffset = (dx: number, width: number): number => Math.max(0, Math.min(width, dx));

/** 폰 홈 화면 앱인가(iOS 는 navigator.standalone) */
const standalone = () =>
  window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;

/** 폰(900px 아래)·홈 화면 앱에서, enabled 일 때(깊이 1 화면이고 터미널 창이 덮고 있지 않을 때) 왼쪽 가장자리 밀기 → onBack */
export function useEdgeBack(target: RefObject<HTMLElement | null>, enabled: boolean, onBack: () => void): void {
  useEffect(() => {
    if (!enabled) return;
    const narrow = window.matchMedia("(max-width: 899px)");
    let g: { x: number; y: number; lastX: number; lastT: number; vx: number; locked: boolean } | null = null;

    const reset = () => {
      const el = target.current;
      if (el) {
        el.style.transform = "";
        el.style.transition = "";
      }
    };
    const onStart = (e: TouchEvent) => {
      g = null;
      if (!narrow.matches || !standalone() || e.touches.length !== 1) return;
      const t = e.touches[0]!;
      if (t.clientX <= EDGE) g = { x: t.clientX, y: t.clientY, lastX: t.clientX, lastT: e.timeStamp, vx: 0, locked: false };
    };
    const onMove = (e: TouchEvent) => {
      const el = target.current;
      if (!g || !el) return;
      const t = e.touches[0]!;
      const dx = t.clientX - g.x;
      const dy = t.clientY - g.y;
      if (!g.locked) {
        if (Math.abs(dy) > LOCK && Math.abs(dy) > Math.abs(dx)) {
          g = null; // 세로 스크롤
          return;
        }
        if (Math.abs(dx) < LOCK) return;
        g.locked = true;
        el.style.transition = "none";
      }
      const dt = e.timeStamp - g.lastT;
      if (dt > 0) g.vx = (t.clientX - g.lastX) / dt;
      g.lastX = t.clientX;
      g.lastT = e.timeStamp;
      el.style.transform = `translateX(${backOffset(dx, el.offsetWidth)}px)`;
    };
    const onEnd = () => {
      const el = target.current;
      if (!g || !g.locked || !el) {
        g = null;
        return;
      }
      const go = settleBack(g.lastX - g.x, g.vx, el.offsetWidth);
      g = null;
      reset();
      if (go) onBack();
    };

    document.addEventListener("touchstart", onStart, { passive: true });
    document.addEventListener("touchmove", onMove, { passive: true });
    document.addEventListener("touchend", onEnd);
    document.addEventListener("touchcancel", onEnd);
    return () => {
      document.removeEventListener("touchstart", onStart);
      document.removeEventListener("touchmove", onMove);
      document.removeEventListener("touchend", onEnd);
      document.removeEventListener("touchcancel", onEnd);
      reset();
    };
  }, [target, enabled, onBack]);
}

/** 아래로 밀어 내리기(터미널 창 머리줄). 세로로 60px 넘게, 가로보다 크게 움직였으면 true. */
export function isSwipeDown(dx: number, dy: number): boolean {
  return dy > 60 && dy > Math.abs(dx) * 1.5;
}
