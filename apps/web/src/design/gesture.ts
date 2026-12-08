// 손동작 물리 — docs/design.md §2.4.
// 손가락을 1:1 로 따라가고, 놓으면 그 속도를 이어받아 스프링으로 멈춘다(spring.ts).
// 넘김 판정은 거리 35% 또는 속도 500px/s. 끝을 넘으면 고무줄 0.55. 가로 끌기는 처음 10px 의 방향으로 잠근다.
// 모든 손동작에는 같은 일을 하는 보이는 낱말·단추가 따로 있어야 한다(§1-7) — 여기는 손의 길만 다룬다.

export const GESTURE = {
  commitRatio: 0.35,
  commitVelocity: 500,
  rubber: 0.55,
  lockDistance: 10,
} as const;

/** 끝을 넘어 끈 거리 → 실제로 움직일 거리(고무줄). dimension 은 판의 크기 */
export function rubberBand(overshoot: number, dimension: number, c: number = GESTURE.rubber): number {
  if (overshoot === 0 || dimension <= 0) return 0;
  const sign = Math.sign(overshoot);
  const d = Math.abs(overshoot);
  return sign * (1 - 1 / ((d * c) / dimension + 1)) * dimension;
}

/** 0..max 범위 밖은 고무줄로 */
export function clampRubber(x: number, min: number, max: number, dimension: number): number {
  if (x < min) return min + rubberBand(x - min, dimension);
  if (x > max) return max + rubberBand(x - max, dimension);
  return x;
}

/** 넘길까: 거리가 판 크기의 35% 이상이거나, 같은 방향으로 500px/s 이상 */
export function shouldCommit(distance: number, size: number, velocity: number): boolean {
  if (size <= 0) return false;
  if (Math.abs(distance) >= size * GESTURE.commitRatio) return true;
  return Math.abs(velocity) >= GESTURE.commitVelocity && Math.sign(velocity) === Math.sign(distance || velocity);
}

/** 처음 10px 이 어느 방향이었나. 아직 모르면 null */
export function lockAxis(dx: number, dy: number, threshold: number = GESTURE.lockDistance): "x" | "y" | null {
  if (Math.hypot(dx, dy) < threshold) return null;
  return Math.abs(dx) > Math.abs(dy) ? "x" : "y";
}

/** 최근 100ms 의 움직임으로 속도(px/s)를 잰다 */
export class VelocityTracker {
  private samples: { t: number; x: number }[] = [];
  add(x: number, t: number = now()): void {
    this.samples.push({ t, x });
    const cut = t - 100;
    while (this.samples.length > 2 && this.samples[0]!.t < cut) this.samples.shift();
  }
  velocity(): number {
    const s = this.samples;
    if (s.length < 2) return 0;
    const a = s[0]!;
    const b = s[s.length - 1]!;
    const dt = b.t - a.t;
    return dt > 0 ? ((b.x - a.x) / dt) * 1000 : 0;
  }
  reset(): void {
    this.samples = [];
  }
}

const now = () => (typeof performance !== "undefined" ? performance.now() : Date.now());

export interface DragInfo {
  /** 시작점에서 움직인 거리 */
  dx: number;
  dy: number;
  /** 잠긴 축의 속도(px/s) */
  velocity: number;
}

/**
 * 포인터 끌기. 잠근 축(axis)으로만 onMove 를 부르고, 다른 축으로 시작하면 손을 놓아 스크롤에 맡긴다.
 * 요소에 붙일 핸들러를 돌려준다(React onPointerDown 등에 그대로).
 */
export function createDrag(opts: {
  axis: "x" | "y";
  onStart?: () => void;
  onMove: (d: DragInfo) => void;
  onEnd: (d: DragInfo) => void;
  /** 이 축으로 시작할 수 있나(예: 시트는 안쪽이 맨 위로 스크롤돼 있을 때만) */
  canStart?: (d: { dx: number; dy: number }) => boolean;
}) {
  let start: { x: number; y: number; id: number } | null = null;
  let locked: "x" | "y" | null = null;
  const vt = new VelocityTracker();
  const info = (e: { clientX: number; clientY: number }): DragInfo => {
    const dx = e.clientX - start!.x;
    const dy = e.clientY - start!.y;
    return { dx, dy, velocity: vt.velocity() };
  };
  type P = { clientX: number; clientY: number; pointerId: number };
  const onPointerUp = (e: P) => {
    if (!start || e.pointerId !== start.id) return;
    const was = locked === opts.axis;
    const d = info(e);
    start = null;
    locked = null;
    if (was) opts.onEnd(d);
  };
  return {
    onPointerDown(e: P & { button?: number }) {
      if (e.button !== undefined && e.button !== 0) return;
      start = { x: e.clientX, y: e.clientY, id: e.pointerId };
      locked = null;
      vt.reset();
    },
    onPointerMove(e: P & { currentTarget?: EventTarget | null }) {
      if (!start || e.pointerId !== start.id) return;
      const dx = e.clientX - start.x;
      const dy = e.clientY - start.y;
      if (!locked) {
        locked = lockAxis(dx, dy);
        if (!locked) return;
        if (locked !== opts.axis || (opts.canStart && !opts.canStart({ dx, dy }))) {
          start = null;
          return;
        }
        const el = e.currentTarget as (Element & { setPointerCapture?: (id: number) => void }) | null;
        try {
          el?.setPointerCapture?.(e.pointerId);
        } catch {
          // 이미 놓친 포인터
        }
        opts.onStart?.();
      }
      vt.add(opts.axis === "x" ? e.clientX : e.clientY);
      opts.onMove(info(e));
    },
    onPointerUp,
    onPointerCancel: onPointerUp,
  };
}
