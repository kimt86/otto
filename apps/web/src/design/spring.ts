// 움직임 값과 rAF 스프링(의존성 없음) — docs/design.md §2.4.
// MOTION 은 motion.css 의 --m-* 와 같은 값이다(design/design.test.ts 가 본다). JS 로 움직일 때(Web Animations·스프링) 여기 값을 쓴다.

export const MOTION = {
  quick: { ms: 150, ease: "cubic-bezier(.3, 0, .2, 1)" },
  settle: { ms: 300, ease: "cubic-bezier(.3, 0, .1, 1)" },
  rise: { ms: 480, ease: "cubic-bezier(.2, .9, .25, 1)" },
  land: { ms: 560, ease: "cubic-bezier(.34, 1.45, .6, 1)" },
  turn: { ms: 700, ease: "cubic-bezier(.65, 0, .35, 1)" },
  breathe: { ms: 2400, ease: "ease-in-out" },
} as const;
export type MotionName = keyof typeof MOTION;

/** 손을 놓은 뒤 멈추는 스프링(§2.4: 강성 320, 감쇠 30) */
export const SPRING = { stiffness: 320, damping: 30, mass: 1 } as const;

export interface SpringConfig {
  stiffness: number;
  damping: number;
  mass: number;
}
export interface SpringState {
  x: number;
  v: number;
}

/** 스프링 한 걸음(반암시적 오일러). dt 는 초. 큰 dt 는 잘게 나눠 터지지 않게 한다 */
export function stepSpring(s: SpringState, target: number, dt: number, cfg: SpringConfig = SPRING): SpringState {
  let { x, v } = s;
  const steps = Math.max(1, Math.ceil(dt / (1 / 240)));
  const h = dt / steps;
  for (let i = 0; i < steps; i++) {
    const a = (-cfg.stiffness * (x - target) - cfg.damping * v) / cfg.mass;
    v += a * h;
    x += v * h;
  }
  return { x, v };
}

/** 멈췄다고 볼 만큼 가까운가(위치 0.5px, 속도 5px/s 안) */
export const atRest = (s: SpringState, target: number) => Math.abs(s.x - target) < 0.5 && Math.abs(s.v) < 5;

export function prefersReducedMotion(): boolean {
  try {
    return typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
}

/**
 * from → to 로 스프링 움직임. velocity 는 손가락에서 이어받은 속도(px/s).
 * onUpdate 로 매 프레임 값을 준다. 돌려준 함수를 부르면 멈춘다.
 * 움직임 줄이기(prefers-reduced-motion)면 바로 끝값으로 간다.
 */
export function animateSpring(opts: {
  from: number;
  to: number;
  velocity?: number | undefined;
  config?: Partial<SpringConfig> | undefined;
  onUpdate: (x: number) => void;
  onDone?: (() => void) | undefined;
}): () => void {
  const cfg: SpringConfig = { ...SPRING, ...opts.config };
  if (prefersReducedMotion() || typeof requestAnimationFrame !== "function") {
    opts.onUpdate(opts.to);
    opts.onDone?.();
    return () => {};
  }
  let s: SpringState = { x: opts.from, v: opts.velocity ?? 0 };
  let last = 0;
  let id = 0;
  let stopped = false;
  const frame = (t: number) => {
    if (stopped) return;
    const dt = last ? Math.min(0.064, (t - last) / 1000) : 1 / 60;
    last = t;
    s = stepSpring(s, opts.to, dt, cfg);
    if (atRest(s, opts.to)) {
      opts.onUpdate(opts.to);
      opts.onDone?.();
      return;
    }
    opts.onUpdate(s.x);
    id = requestAnimationFrame(frame);
  };
  id = requestAnimationFrame(frame);
  return () => {
    stopped = true;
    cancelAnimationFrame(id);
  };
}
