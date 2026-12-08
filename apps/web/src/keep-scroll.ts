// 목록 스크롤 자리 기억(2026-12-03 리디자인 7 — 사용자 「이전 메뉴에서의 위치를 기억해줘」): 공간을 오가면 목록 칸이 새로 그려져 맨 위로 돌아가던 것을,
// 칸마다(key) 마지막 스크롤 자리를 적어 두고 다시 그릴 때 되돌린다. 앱이 떠 있는 동안만(메모리) — 앱을 다시 열면 맨 위.
import { useCallback, useRef } from "react";

const tops = new Map<string, number>();

/** 시험용 */
export const keptScroll = (key: string) => tops.get(key) ?? 0;

/**
 * 스크롤 칸에 붙이는 ref(콜백): 칸이 붙을 때 적어 둔 자리로 되돌리고, 스크롤할 때마다 적는다.
 * 콜백 ref 라 같은 부품 안에서 칸이 빠졌다 다시 붙어도(코드 목록 ↔ 기록 목록) 다시 건다.
 */
export function useKeepScroll<T extends HTMLElement>(key: string): (el: T | null) => void {
  const off = useRef<(() => void) | null>(null);
  return useCallback(
    (el: T | null) => {
      off.current?.();
      off.current = null;
      if (!el) return;
      const top = tops.get(key);
      if (top) el.scrollTop = top;
      const on = () => tops.set(key, el.scrollTop);
      el.addEventListener("scroll", on, { passive: true });
      off.current = () => el.removeEventListener("scroll", on);
    },
    [key],
  );
}
