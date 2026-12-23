// 보이는 창 따라가기(2026-12-14 사용자 「폰에서 입력하려 하면 입력창이 키보드 위로 안 올라온다 — 10번 중 8번」).
// iOS(홈 화면 PWA 포함)는 자판이 올라와도 레이아웃 창(100dvh·fixed 의 기준)은 그대로 두고, 보이는 창(visualViewport)만 줄이고 옮긴다.
// 옛 길(--app-h 만 줄이고 window.scrollTo(0,0))은 iOS 가 초점 칸을 보이려고 보이는 창을 아래로 민 뒤(offsetTop>0)에 높이만 줄여,
// 앱이 위로 밀린 채 잘리거나 scrollTo 와 iOS 의 밀기가 서로 다퉈 입력 줄이 자판 뒤에 남았다.
// 이제는 앱(.shell)과 시트 판을 보이는 창 자리 그대로(top = offsetTop, 높이 = height)에 붙인다 — iOS 가 창을 어디로 밀든 앱이 따라간다.
// 자판이 올라오고 내려가는 동안 iOS 가 resize·scroll 을 빠뜨리는 때가 있어, 초점이 바뀌면 1초 동안 매 프레임 다시 잰다.

export interface ViewportBox {
  /** 보이는 창 윗변(레이아웃 창 기준 px) */
  top: number;
  /** 보이는 창 높이(px) */
  height: number;
}

/** visualViewport(없으면 창) → 앱이 붙을 자리. 줌으로 확대된 때(scale>1)는 옮기지 않는다 — 손으로 확대한 화면을 끌어당기지 않게 */
export function viewportBox(vv: { height: number; offsetTop: number; scale?: number } | null, innerHeight: number): ViewportBox {
  if (!vv) return { top: 0, height: Math.round(innerHeight) };
  if ((vv.scale ?? 1) > 1.01) return { top: 0, height: Math.round(innerHeight) };
  return { top: Math.max(0, Math.round(vv.offsetTop)), height: Math.round(vv.height) };
}

/** 자판이 올라와 있나: 보이는 창이 레이아웃 창보다 150px 넘게 낮다(주소 막대가 접히는 폭보다 크게) */
export const keyboardUp = (b: ViewportBox, innerHeight: number): boolean => innerHeight - b.height > 150;

/** 문서 뿌리에 --app-top · --app-h 를 달고 보이는 창을 따라간다. 돌려주는 함수로 끈다 */
export function followViewport(): () => void {
  if (typeof window === "undefined") return () => {};
  const root = document.documentElement;
  const vv = window.visualViewport ?? null;
  let last = "";
  const apply = () => {
    const b = viewportBox(vv, window.innerHeight);
    const key = `${b.top}/${b.height}`;
    if (key === last) return;
    last = key;
    root.style.setProperty("--app-top", `${b.top}px`);
    root.style.setProperty("--app-h", `${b.height}px`);
    // 자판이 올라온 동안 폰 아래 메뉴는 비킨다(shell.css — O-100)
    root.toggleAttribute("data-kb", keyboardUp(b, window.innerHeight));
    // 문서는 움직이지 않는다(.shell 이 fixed 라 문서 높이 = 창). iOS 가 문서를 밀었으면 되돌린다 — 보이는 창 밀기(offsetTop)는 건드리지 않는다
    if (window.scrollY !== 0 && b.top === 0) window.scrollTo(0, 0);
  };
  // 초점 칸이 데스크(떠 있는 OTTO 줄) 뒤에 숨지 않게: 자판이 자리 잡은 뒤 본문 단 안의 초점 칸을 보이는 데로
  const reveal = () => {
    const el = document.activeElement as HTMLElement | null;
    if (!el || !el.closest(".shell-main") || typeof el.scrollIntoView !== "function") return;
    el.scrollIntoView({ block: "nearest" });
  };
  let raf = 0;
  let until = 0;
  const tick = () => {
    apply();
    if (performance.now() < until) raf = requestAnimationFrame(tick);
    else {
      raf = 0;
      reveal();
    }
  };
  const burst = () => {
    until = performance.now() + 1000;
    if (!raf) raf = requestAnimationFrame(tick);
  };
  apply();
  vv?.addEventListener("resize", burst);
  vv?.addEventListener("scroll", apply);
  window.addEventListener("resize", burst);
  window.addEventListener("orientationchange", burst);
  document.addEventListener("focusin", burst);
  document.addEventListener("focusout", burst);
  return () => {
    if (raf) cancelAnimationFrame(raf);
    vv?.removeEventListener("resize", burst);
    vv?.removeEventListener("scroll", apply);
    window.removeEventListener("resize", burst);
    window.removeEventListener("orientationchange", burst);
    document.removeEventListener("focusin", burst);
    document.removeEventListener("focusout", burst);
  };
}
