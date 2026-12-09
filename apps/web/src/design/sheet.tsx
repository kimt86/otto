// 시트와 어두운 판 — docs/design.md §2.3·§3 Sheet·Stage.
// Sheet: 아래에서 오른다. 멈춤 자리 peek(30%)·half·full(92%). 윗모서리 24, 손잡이 36×4. 아래로 끌어 닫는다(손가락 1:1, 놓으면 스프링).
// 뜨는 동안 <html data-sheet="open"> — 뒤 화면(.d-behind)이 0.97 로 물러나고 overlay 가 깔린다. 시트 위 시트는 쓰지 않는다.
// 손잡이 끌기의 보이는 길: 머리 오른쪽 「닫기」 낱말, 손잡이를 누르면 다음 멈춤 자리.
import { useEffect, useId, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { clampRubber, createDrag, shouldCommit } from "./gesture.ts";
import { animateSpring } from "./spring.ts";

export type Detent = "peek" | "half" | "full";
export const DETENTS: Record<Detent, number> = { peek: 0.3, half: 0.55, full: 0.92 };
const ORDER: Detent[] = ["peek", "half", "full"];

/** 놓은 높이(화면 비율)와 속도로 갈 멈춤 자리. 닫을 만큼 내렸으면 null */
export function pickDetent(ratio: number, velocityDown: number, from: Detent): Detent | null {
  const fromH = DETENTS[from];
  // 맨 아래 멈춤 자리보다 더 내려 넘김 판정을 넘으면 닫는다
  if (from === "peek" && shouldCommit(fromH - ratio, fromH, velocityDown)) return null;
  if (velocityDown > 500) {
    const i = ORDER.indexOf(from);
    return i > 0 ? ORDER[i - 1]! : null;
  }
  if (velocityDown < -500) {
    const i = ORDER.indexOf(from);
    return ORDER[Math.min(ORDER.length - 1, i + 1)]!;
  }
  let best: Detent = "peek";
  for (const d of ORDER) if (Math.abs(DETENTS[d] - ratio) < Math.abs(DETENTS[best] - ratio)) best = d;
  return best;
}

export function Sheet({
  open,
  onClose,
  title,
  eyebrow,
  detent: detentProp = "half",
  onDetentChange,
  children,
  foot,
  actions,
}: {
  open: boolean;
  onClose: () => void;
  title?: ReactNode;
  eyebrow?: ReactNode;
  detent?: Detent;
  onDetentChange?: (d: Detent) => void;
  children?: ReactNode;
  /** 아래 붙는 자리(OTTO 줄 등) */
  foot?: ReactNode;
  /** 머리 오른쪽 낱말 링크(대화: 「지난 대화 · 새 대화」). 주면 머리가 한 줄이 되고 「닫기」는 화면 읽기용으로만 남는다(아래로 끌기·바깥 누르기·Esc 로 닫음) */
  actions?: ReactNode;
}) {
  const [detent, setDetent] = useState<Detent>(detentProp);
  useEffect(() => setDetent(detentProp), [detentProp]);
  const [offset, setOffset] = useState(0); // 멈춤 자리에서 아래로 내려간 px
  const [shown, setShown] = useState(open);
  const panel = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const stop = useRef<() => void>(() => {});
  const headId = useId();
  const vh = () => (typeof window !== "undefined" ? window.innerHeight : 800);

  useEffect(() => {
    if (open) {
      setShown(true);
      setOffset(0);
    }
  }, [open]);
  // onClose 는 부르는 쪽이 매 렌더 새로 만들 수 있다 — 효과가 렌더마다 다시 돌아 초점을 빼앗지 않도록 ref 로 받는다
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  useEffect(() => {
    if (!shown) return;
    const root = document.documentElement;
    root.dataset.sheet = "open";
    const prev = document.activeElement as HTMLElement | null;
    // 처음 보일 때 한 번만 판에 초점. 초점이 이미 시트 안(foot 의 OTTO 줄 포함)에 있으면 옮기지 않는다
    if (!panel.current?.contains(document.activeElement)) panel.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCloseRef.current();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      delete root.dataset.sheet;
      window.removeEventListener("keydown", onKey);
      prev?.focus?.({ preventScroll: true });
    };
  }, [shown]);
  useEffect(() => () => stop.current(), []);
  // 닫힘: 아래로 내려간 뒤 없앤다
  useEffect(() => {
    if (open || !shown) return;
    const h = DETENTS[detent] * vh();
    stop.current();
    stop.current = animateSpring({ from: offset, to: h, onUpdate: setOffset, onDone: () => setShown(false) });
  }, [open]);

  const go = (d: Detent) => {
    setDetent(d);
    onDetentChange?.(d);
  };
  const drag = createDrag({
    axis: "y",
    // 위로 끌기는 가장 큰 자리가 아닐 때만, 아래로 끌기는 안쪽이 맨 위로 스크롤돼 있을 때만(나머지는 안쪽 스크롤)
    canStart: ({ dy }) => (dy < 0 ? detent !== "full" : (body.current?.scrollTop ?? 0) <= 0),
    onStart: () => stop.current(),
    onMove: ({ dy }) => {
      const h = DETENTS[detent] * vh();
      const top = (DETENTS.full - DETENTS[detent]) * vh();
      setOffset(clampRubber(dy, -top, h, vh()));
    },
    onEnd: ({ dy, velocity }) => {
      const ratio = DETENTS[detent] - dy / vh();
      const to = pickDetent(ratio, velocity, detent);
      if (to === null) {
        onClose();
        return;
      }
      // 새 멈춤 자리 기준으로 지금 위치를 다시 잡고 0 으로 스프링
      const from = dy - (DETENTS[detent] - DETENTS[to]) * vh();
      go(to);
      setOffset(from);
      stop.current();
      stop.current = animateSpring({ from, to: 0, velocity, onUpdate: setOffset });
    },
  });

  if (!shown || typeof document === "undefined") return null;
  const style = { "--sheet-h": `${DETENTS[detent] * 100}dvh`, transform: offset ? `translate3d(0, ${offset}px, 0)` : undefined } as CSSProperties;
  const next = ORDER[(ORDER.indexOf(detent) + 1) % ORDER.length]!;
  return createPortal(
    <div className={`d-sheet-layer${open ? " d-sheet-layer--open" : ""}`}>
      <div className="d-sheet-overlay" onClick={onClose} aria-hidden="true" />
      <div
        className="d-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby={title !== undefined ? headId : undefined}
        tabIndex={-1}
        ref={panel}
        style={style}
        data-detent={detent}
        onPointerDown={drag.onPointerDown}
        onPointerMove={drag.onPointerMove}
        onPointerUp={drag.onPointerUp}
        onPointerCancel={drag.onPointerCancel}
      >
        <button type="button" className="d-sheet__grip" onClick={() => go(next)} aria-label={next === "peek" ? "작게" : "더 크게"}>
          <span />
        </button>
        <div className={`d-sheet__head${actions !== undefined ? " d-sheet__head--line" : ""}`}>
          <div className="d-sheet__headtext">
            {eyebrow !== undefined && <p className="t-label d-sheet__eyebrow">{eyebrow}</p>}
            {title !== undefined && (
              <h2 className="t-title d-sheet__title" id={headId}>
                {title}
              </h2>
            )}
          </div>
          {actions}
          <button type="button" className={`d-word${actions !== undefined ? " d-sheet__close--quiet" : ""}`} onClick={onClose}>
            <span className="d-word__text">닫기</span>
          </button>
        </div>
        <div className="d-sheet__body" ref={body}>
          {children}
        </div>
        {foot !== undefined && <div className="d-sheet__foot">{foot}</div>}
      </div>
    </div>,
    document.body,
  );
}

/** 어두운 판(듣는 중·세션). 안에서는 어두운 테마 토큰을 강제한다 */
export function Stage({ children, className, label }: { children: ReactNode; className?: string; label?: string }) {
  return (
    <section className={`d-dark d-stage${className ? ` ${className}` : ""}`} aria-label={label}>
      {children}
    </section>
  );
}
