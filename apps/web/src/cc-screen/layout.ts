// Claude Code 화면 배치 경계(계획 D3·M2): <900 한 칸(단계 이동), 900~1099 두 칸(목록 | 세션, 패널은 대화 위로 접어 올림),
// ≥1100 세 칸(목록 | 세션 | 오른쪽 패널). CSS 의 @media 와 같은 값 — cc-screen.css 를 바꾸면 여기도.
import { useEffect, useState } from "react";

export type CcLayout = "narrow" | "mid" | "wide";

export const WIDE_MIN = 1100;
export const MID_MIN = 900;

export const layoutOf = (width: number): CcLayout => (width >= WIDE_MIN ? "wide" : width >= MID_MIN ? "mid" : "narrow");

/** 패널(서브 에이전트·최근 작업·상태 문서·세션 정보)을 늘 펼쳐 둘까: 세 칸일 때만. 그 아래는 「세션 정보」 토글로 */
export const sideAlwaysOpen = (l: CcLayout) => l === "wide";

/** 이 세션 승인 카드를 한 줄 요약으로 접어 시작할까: 폰(<900)만(설계서 §5.5 compact) */
export const approvalsCollapsed = (l: CcLayout) => l === "narrow";

/** 창 폭에 따라 바뀌는 배치(서버 렌더·시험에서는 fallback) */
export function useCcLayout(fallback: CcLayout = "narrow"): CcLayout {
  const get = () => (typeof window === "undefined" || typeof matchMedia === "undefined" ? fallback : matchMedia(`(min-width: ${WIDE_MIN}px)`).matches ? "wide" : matchMedia(`(min-width: ${MID_MIN}px)`).matches ? "mid" : "narrow");
  const [l, setL] = useState<CcLayout>(get);
  useEffect(() => {
    if (typeof matchMedia === "undefined") return;
    const a = matchMedia(`(min-width: ${WIDE_MIN}px)`);
    const b = matchMedia(`(min-width: ${MID_MIN}px)`);
    const on = () => setL(a.matches ? "wide" : b.matches ? "mid" : "narrow");
    a.addEventListener("change", on);
    b.addEventListener("change", on);
    on();
    return () => {
      a.removeEventListener("change", on);
      b.removeEventListener("change", on);
    };
  }, []);
  return l;
}
