// 줄 — docs/design.md §3 Row·SwipeRow.
// Row: 왼쪽 44px 칸(시각·점) + 본문 + 오른쪽 숫자. 아래 1px 괘선. 최소 높이 52. expanded 면 그 자리에서 펼친다.
// SwipeRow: 좌우로 밀면 뒤에 낱말 동작이 보인다. 같은 동작이 펼친 줄 안에도 낱말 링크로 있어야 한다(§1-7).
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { clampRubber, createDrag, shouldCommit } from "./gesture.ts";
import { animateSpring } from "./spring.ts";

export function Row({
  lead,
  children,
  sub,
  trail,
  expanded = false,
  detail,
  onClick,
  done = false,
  muted = false,
  fresh = false,
  mine = false,
  as: Tag = "div",
  ariaLabel,
  index,
}: {
  /** 왼쪽 44px 칸: 시각(caption)·점 */
  lead?: ReactNode;
  children: ReactNode;
  /** 본문 아래 caption 한 줄 */
  sub?: ReactNode;
  /** 오른쪽 숫자 */
  trail?: ReactNode;
  expanded?: boolean;
  /** 펼친 자리(expanded 일 때 그린다) */
  detail?: ReactNode;
  onClick?: () => void;
  /** 끝냄: 줄이 그어지고 ink-3 */
  done?: boolean;
  /** 지난 것: ink-3 */
  muted?: boolean;
  /** 방금 넣은 줄: 인주 물 4초 */
  fresh?: boolean;
  /** 승인 기다림 등 손이 필요한 줄: 인주 물 바탕 */
  mine?: boolean;
  as?: "div" | "li";
  ariaLabel?: string;
  /** 화면 들어옴 차례(.d-enter 안에서) */
  index?: number;
}) {
  const cls = `d-row${done ? " d-row--done" : ""}${muted ? " d-row--muted" : ""}${fresh ? " d-fresh" : ""}${mine ? " d-row--mine" : ""}${expanded ? " d-row--open" : ""}`;
  const main = (
    <>
      <span className="d-row__lead">{lead}</span>
      <span className="d-row__main">
        <span className="d-row__text t-body">
          <span className="d-row__strike">{children}</span>
        </span>
        {sub !== undefined && <span className="d-row__sub t-caption">{sub}</span>}
      </span>
      {trail !== undefined && <span className="d-row__trail">{trail}</span>}
    </>
  );
  return (
    <Tag className={cls} style={index !== undefined ? ({ "--i": index } as CSSProperties) : undefined}>
      {onClick ? (
        <button type="button" className="d-row__line" onClick={onClick} aria-expanded={detail !== undefined ? expanded : undefined} aria-label={ariaLabel}>
          {main}
        </button>
      ) : (
        <div className="d-row__line" aria-label={ariaLabel}>
          {main}
        </div>
      )}
      {expanded && detail !== undefined && <div className="d-row__detail">{detail}</div>}
    </Tag>
  );
}

export interface SwipeAction {
  label: string;
  onAct: () => void;
  /** 인주 낱말(끝냄·승인 기다림) */
  seal?: boolean;
}

/** 좌우 밀기 줄. right = 오른쪽으로 밀 때(왼쪽에 보이는 동작), left = 왼쪽으로 밀 때 */
export function SwipeRow({ children, right, left, as: Tag = "div" }: { children: ReactNode; right?: SwipeAction; left?: SwipeAction; as?: "div" | "li" }) {
  const ref = useRef<HTMLElement>(null);
  const [x, setX] = useState(0);
  const stop = useRef<() => void>(() => {});
  /** 끌었으면 손을 뗄 때 생기는 누름을 먹는다(줄 펼침이 같이 일어나지 않게) */
  const moved = useRef(false);
  useEffect(() => () => stop.current(), []);
  const width = () => ref.current?.offsetWidth ?? 320;
  const settle = (from: number, to: number, v: number, then?: () => void) => {
    stop.current();
    stop.current = animateSpring({ from, to, velocity: v, onUpdate: setX, onDone: then });
  };
  const drag = createDrag({
    axis: "x",
    onStart: () => {
      stop.current();
      moved.current = true;
    },
    onMove: ({ dx }) => {
      const w = width();
      setX(clampRubber(dx, left ? -w : 0, right ? w : 0, w));
    },
    onEnd: ({ dx, velocity }) => {
      const w = width();
      const act = dx > 0 ? right : left;
      if (act && shouldCommit(dx, w, velocity)) {
        settle(dx, Math.sign(dx) * w, velocity, () => {
          act.onAct();
          setX(0);
        });
      } else settle(dx, 0, velocity);
    },
  });
  const show = x > 0 ? right : x < 0 ? left : undefined;
  return (
    <Tag className="d-swipe" ref={ref as never}>
      {show && (
        <div className={`d-swipe__under${x > 0 ? " d-swipe__under--left" : " d-swipe__under--right"}`} aria-hidden="true">
          <span className={`t-ui${show.seal ? " t-seal" : ""}`}>{show.label}</span>
        </div>
      )}
      <div
        className="d-swipe__top"
        style={{ transform: x ? `translate3d(${x}px,0,0)` : undefined }}
        onPointerDown={drag.onPointerDown}
        onPointerMove={drag.onPointerMove}
        onPointerUp={drag.onPointerUp}
        onPointerCancel={drag.onPointerCancel}
        onClickCapture={(e) => {
          if (!moved.current) return;
          moved.current = false;
          e.stopPropagation();
          e.preventDefault();
        }}
        onPointerDownCapture={() => {
          moved.current = false;
        }}
      >
        {children}
      </div>
    </Tag>
  );
}
