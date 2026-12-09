// 갈라 넣기 움직임 — docs/design.md §6-1.
// 보낸 글이 OTTO 줄에서 떠올라(rise) 조각으로 갈라지고, 조각마다 오늘 장의 제자리 줄로 날아가 앉는다(--m-land, 600ms 튀는 곡선).
// transform·opacity 만 움직인다(Web Animations). prefers-reduced-motion 이면 움직이지 않는다(줄의 seal-wash 만 남는다).
// 순수 셈(landPlan)과 DOM 일(landPieces)을 나눠 시험한다.

export interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface Piece {
  /** 조각 글(줄의 주 내용) */
  text: string;
  /** 삶의 결 CSS 변수 이름(「--grain-money」) */
  grain: string;
  /** 앉을 줄 */
  to: Box;
}

/** 조각마다 날아가는 길: 출발점(줄 가운데 위로 갈라져 나란히) → 도착점(줄의 내용 칸 왼쪽 위) */
export function landPlan(from: Box, pieces: Piece[], lead = 58): { x0: number; y0: number; x1: number; y1: number; delay: number }[] {
  const n = pieces.length;
  return pieces.map((p, i) => {
    const spread = (i - (n - 1) / 2) * 22;
    return {
      x0: from.left + 18,
      y0: from.top - 28 + spread,
      x1: p.to.left + lead,
      y1: p.to.top + Math.min(16, p.to.height / 2 - 10),
      delay: 140 + i * 90,
    };
  });
}

const reduced = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/** OTTO 줄(데스크·여백 단)의 자리 — 없으면 화면 아래 가운데 */
export function lineOrigin(): Box {
  const el = document.querySelector<HTMLElement>(".shell-desk__card") ?? document.querySelector<HTMLElement>(".shell-desk");
  const r = el?.getBoundingClientRect();
  if (r && r.width) return { left: r.left, top: r.top, width: r.width, height: r.height };
  return { left: innerWidth / 2 - 80, top: innerHeight - 120, width: 160, height: 48 };
}

/** 조각을 띄워 줄로 앉힌다. 끝나면 resolve */
export function landPieces(pieces: Piece[], from: Box = lineOrigin()): Promise<void> {
  if (!pieces.length || reduced() || typeof document === "undefined" || !document.body.animate) return Promise.resolve();
  const plan = landPlan(from, pieces);
  const css = getComputedStyle(document.documentElement);
  const land = css.getPropertyValue("--m-land-e").trim() || "cubic-bezier(.34,1.3,.64,1)";
  const rise = css.getPropertyValue("--m-rise-e").trim() || "cubic-bezier(.16,1,.3,1)";
  const runs = pieces.map((p, i) => {
    const g = plan[i]!;
    const el = document.createElement("div");
    el.className = "book-ghost";
    el.setAttribute("aria-hidden", "true");
    el.style.setProperty("--g", `var(${p.grain})`);
    el.innerHTML = `<i></i><span></span>`;
    el.querySelector("span")!.textContent = p.text;
    document.body.appendChild(el);
    const startY = from.top + 6;
    const a = el.animate(
      [
        { transform: `translate3d(${g.x0}px, ${startY}px, 0) scale(.96)`, opacity: 0 },
        { transform: `translate3d(${g.x0}px, ${g.y0}px, 0) scale(1)`, opacity: 1, offset: 0.28, easing: land },
        { transform: `translate3d(${g.x1}px, ${g.y1}px, 0) scale(1)`, opacity: 1, offset: 0.86 },
        { transform: `translate3d(${g.x1}px, ${g.y1}px, 0) scale(1)`, opacity: 0 },
      ],
      { duration: 900, delay: g.delay, easing: rise, fill: "both" },
    );
    return a.finished.catch(() => {}).finally(() => el.remove());
  });
  return Promise.all(runs).then(() => {});
}
