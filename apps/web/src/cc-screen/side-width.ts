// 세션 화면 오른쪽 패널 폭(설계서 §5.4 「폭 조절 손잡이」·§8.3 7번, S3 고침 2). ≥1100px 세 칸에서만.
// 폭: 저장값이 없으면 CSS 기본(cc-screen.css: 27vw 를 320~392 로, 아주 넓은 창은 대화 1180 을 빼고 남는 폭을 860 까지). 범위 최소 260px, 최대 max(260, min(860, 본문 폭 − 420)).
// 키: ← 넓힘 · → 좁힘 16px(Shift 64px), Home 최대, End 최소. 더블클릭 = 기본 폭(저장값 지움).
// 저장은 이 브라우저에만(localStorage, 보는 사람마다) — 막혀 있으면(사생활 창 등) 저장 없이 그 자리에서만.

export const SIDE_MIN = 260;
export const SIDE_MAX_CAP = 860;
/** 대화 칸에 남길 최소 폭(설계서: 상세 폭 − 420) */
export const MAIN_KEEP = 420;
export const STEP = 16;
export const STEP_BIG = 64;
export const SIDE_KEY = "otto.sideWidth";
// 패널 탭(정보·터미널·파일·메모·자료실)은 모두 같은 폭 하나를 쓴다 — 마지막으로 조절한 폭을 모든 세션에서(11-26 「탭 바꿀 때마다 폭이 다름」.
// 그날 잠깐 탭마다 따로 기억했다가 되돌림)

/** 본문(대화 + 손잡이 + 패널) 폭에서 패널 최대 폭 */
export const sideMax = (bodyWidth: number) => Math.max(SIDE_MIN, Math.min(SIDE_MAX_CAP, bodyWidth - MAIN_KEEP));

export const clampSide = (w: number, bodyWidth: number) => Math.round(Math.min(sideMax(bodyWidth), Math.max(SIDE_MIN, w)));

/** 키 하나 → 새 폭(이 손잡이가 다루지 않는 키면 null) */
export function keyWidth(key: string, shift: boolean, current: number, bodyWidth: number): number | null {
  const step = shift ? STEP_BIG : STEP;
  if (key === "ArrowLeft") return clampSide(current + step, bodyWidth);
  if (key === "ArrowRight") return clampSide(current - step, bodyWidth);
  if (key === "Home") return sideMax(bodyWidth);
  if (key === "End") return SIDE_MIN;
  return null;
}

/** 끄는 중: 포인터 x 에서 패널 폭(본문 오른쪽 끝 − x − 손잡이 반) */
export const dragWidth = (clientX: number, bodyRight: number, bodyWidth: number, handle = 9) => clampSide(bodyRight - clientX - handle / 2, bodyWidth);

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;
const store = (): Store | null => {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
};

/** 저장한 폭(없거나 못 읽으면 null) */
export function loadSide(s: Store | null = store(), key: string = SIDE_KEY): number | null {
  try {
    const raw = s?.getItem(key);
    if (raw === null || raw === undefined) return null;
    const v = Number(raw);
    return Number.isFinite(v) && v >= SIDE_MIN ? Math.round(v) : null;
  } catch {
    return null;
  }
}

/** null 이면 지운다(기본 폭) */
export function saveSide(w: number | null, s: Store | null = store(), key: string = SIDE_KEY): void {
  try {
    if (w === null) s?.removeItem(key);
    else s?.setItem(key, String(Math.round(w)));
  } catch {
    /* 저장이 막힌 브라우저: 이 화면에서만 */
  }
}
