// 넓은 화면 왼쪽 목록(공간 목록 — 코드 세션 · Aside · 기록) 폭(12-04 「왼쪽 세션목록바도 폭 조절할 수 있게」). 손잡이는 nav-resizer.tsx.
// 폭: 저장값이 없으면 CSS 기본(--sidenav-w 300px — side-nav.css). 범위 최소 240px, 최대 min(600, 창 폭 − 아이콘 줄 64 − 화면에 남길 480).
// 키: → 넓힘 · ← 좁힘 16px(Shift 64px), Home 최소, End 최대. 더블클릭 = 기본 폭(저장값 지움).
// 저장은 이 브라우저에만(localStorage) — 막혀 있으면 저장 없이 그 자리에서만. 세션 화면 오른쪽 패널 폭(cc-screen/side-width.ts)과 같은 규칙.
import { saveSide } from "./cc-screen/side-width.ts";

export const NAV_MIN = 240;
export const NAV_MAX_CAP = 600;
export const NAV_DEFAULT = 300;
/** 아이콘 줄 + 화면에 남길 폭 */
export const NAV_KEEP = 64 + 480;
export const NAV_KEY = "otto.navListWidth";
const STEP = 16;
const STEP_BIG = 64;

export const navMax = (viewport: number) => Math.max(NAV_MIN, Math.min(NAV_MAX_CAP, viewport - NAV_KEEP));
export const clampNav = (w: number, viewport: number) => Math.round(Math.min(navMax(viewport), Math.max(NAV_MIN, w)));

/** 키 하나 → 새 폭(다루지 않는 키면 null) */
export function navKeyWidth(key: string, shift: boolean, current: number, viewport: number): number | null {
  const step = shift ? STEP_BIG : STEP;
  if (key === "ArrowRight") return clampNav(current + step, viewport);
  if (key === "ArrowLeft") return clampNav(current - step, viewport);
  if (key === "Home") return NAV_MIN;
  if (key === "End") return navMax(viewport);
  return null;
}

/** 끄는 중: 포인터 x 에서 목록 폭(목록 왼쪽 끝부터) */
export const navDragWidth = (clientX: number, listLeft: number, viewport: number) => clampNav(clientX - listLeft, viewport);

/** 저장한 폭(없거나 못 읽으면 null) */
export function loadNav(s: Pick<Storage, "getItem"> | null = safeStore()): number | null {
  try {
    const raw = s?.getItem(NAV_KEY);
    if (raw === null || raw === undefined) return null;
    const v = Number(raw);
    return Number.isFinite(v) && v >= NAV_MIN ? Math.round(v) : null;
  } catch {
    return null;
  }
}
function safeStore(): Storage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}
export const saveNav = (w: number | null) => saveSide(w, undefined, NAV_KEY);
