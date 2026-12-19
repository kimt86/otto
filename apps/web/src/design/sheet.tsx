// 시트와 어두운 판 — docs/design.md §2.3·§3 Sheet·Stage.
// Sheet: 아래에서 오른다. 멈춤 자리 peek(30%)·half·full(92%). 윗모서리 24, 손잡이 36×4. 아래로 끌어 닫는다(손가락 1:1, 놓으면 스프링).
// half·full 로 뜨는 동안 <html data-sheet="open"> — 뒤 화면(.d-behind)이 0.97 로 물러나고 overlay 가 깔린다. 시트 위 시트는 쓰지 않는다(시트끼리 넘어가는 동안 잠깐 둘이 겹칠 뿐).
// peek 은 「화면은 그대로 보인다」(§5.6): <html data-sheet="peek"> — 덮개·scale 없이 뒤 화면을 그대로 보이고 누를 수 있다(시트 판만 손을 받는다).
// 손잡이 끌기의 보이는 길: 머리 오른쪽 「닫기」 낱말, 손잡이를 누르면 다음 멈춤 자리.
import { useEffect, useId, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { clampRubber, createDrag, shouldCommit } from "./gesture.ts";
import { animateSpring } from "./spring.ts";
import { t as tr } from "../i18n.ts";

export type Detent = "peek" | "half" | "full";
export const DETENTS: Record<Detent, number> = { peek: 0.3, half: 0.55, full: 0.92 };
const ORDER: Detent[] = ["peek", "half", "full"];

/** 놓은 높이(화면 비율)와 속도로 갈 멈춤 자리. 닫을 만큼 내렸으면 null */
export function pickDetent(ratio: number, velocityDown: number, from: Detent, heights: Record<Detent, number> = DETENTS): Detent | null {
  const fromH = heights[from];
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
  for (const d of ORDER) if (Math.abs(heights[d] - ratio) < Math.abs(heights[best] - ratio)) best = d;
  return best;
}

/** 아래로 끌어 시트를 내릴 수 있나: peek 이거나 본문 밖(손잡이·머리·아래 줄)에서 시작했으면 늘, 본문이면 맨 위일 때만 */
export function canDragDown(peek: boolean, fromBody: boolean, scrollTop: number): boolean {
  return peek || !fromBody || scrollTop <= 0;
}

/** 멈춤 자리 높이: half 는 full-0.1 을, peek 은 half-0.05 를 넘지 않는다 */
export function sheetHeights(peekAt?: number, halfAt?: number): Record<Detent, number> {
  const half = halfAt ? Math.min(halfAt, DETENTS.full - 0.1) : DETENTS.half;
  return { peek: Math.min(peekAt ?? DETENTS.peek, half - 0.05), half, full: DETENTS.full };
}

// 떠 있는 시트들의 뒤 화면 표시. 하나라도 half·full 이면 open, peek 만 있으면 peek, 없으면 지운다
const openSheets = new Map<object, "peek" | "open">();
function syncSheetMark() {
  const root = document.documentElement;
  const marks = [...openSheets.values()];
  if (marks.includes("open")) root.dataset.sheet = "open";
  else if (marks.length > 0) root.dataset.sheet = "peek";
  else delete root.dataset.sheet;
}

type Box = { left: number; top: number; width: number; height: number };
/** Stage 의 변형 없는 상자. 다른 시트가 떠 있어 뒤 화면(.d-behind)이 scale(0.97)로 물러나 있어도 원래 크기·자리를 준다(J4-3 다듬기).
 *  크기는 offsetWidth/offsetHeight(변형 무관), 자리는 .d-behind 의 배율과 transform-origin 으로 되돌려 계산한다.
 *  재는 동안 transform 을 빼지 않는다 — 물러나는 전이를 끊지 않기 위해서 */
export function stageBox(stage: Element): Box | null {
  const sr = stage.getBoundingClientRect();
  const el = stage as HTMLElement;
  const width = el.offsetWidth || sr.width;
  const height = el.offsetHeight || sr.height;
  const behind = stage.closest?.(".d-behind") as HTMLElement | null | undefined;
  if (!behind || !behind.offsetWidth) return { left: sr.left, top: sr.top, width, height };
  const br = behind.getBoundingClientRect();
  const s = br.width / behind.offsetWidth;
  if (!(s > 0) || Math.abs(s - 1) < 1e-4) return { left: sr.left, top: sr.top, width, height };
  // transform-origin(계산값은 px). 읽지 못하면 base.css 의 「50% 0」
  const origin = String((window.getComputedStyle?.(behind) as CSSStyleDeclaration | undefined)?.transformOrigin ?? "").split(" ");
  const ox = origin[0]?.endsWith("px") ? parseFloat(origin[0]) : behind.offsetWidth / 2;
  const oy = origin[1]?.endsWith("px") ? parseFloat(origin[1]) : 0;
  const left0 = br.left - ox * (1 - s);
  const top0 = br.top - oy * (1 - s);
  // 되돌린 자리의 부동소수 찌꺼기(1e-5px 따위)는 0.01px 에서 자른다
  const r2 = (n: number) => Math.round(n * 100) / 100;
  return { left: r2(left0 + (sr.left - br.left) / s), top: r2(top0 + (sr.top - br.top) / s), width, height };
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
  peekAt,
  halfAt,
  dark = false,
  within = false,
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
  /** 머리 오른쪽 낱말 링크(대화: 따로 연 대화를 볼 때 「지금 이야기로」). 주면 머리가 한 줄이 되고 「닫기」는 화면 읽기용으로만 남는다(아래로 끌기·바깥 누르기·Esc 로 닫음) */
  actions?: ReactNode;
  /** peek 높이(화면 비율) — 아래에 OTTO 줄이 붙는 대화 시트는 답 한 덩이가 보이게 조금 높다. 기본 DETENTS.peek */
  peekAt?: number;
  /** half 높이(화면 비율) — peek 이 높은 대화 시트는 half 도 그만큼 올려 두 자리가 눈에 띄게 다르다. 기본 DETENTS.half */
  halfAt?: number;
  /** 어두운 판(Stage — 세션 화면·듣는 중) 위에서 여는 시트: 시스템·손으로 고른 테마와 무관하게 어두운 토큰(.d-dark)으로 그린다.
   *  시트는 document.body 로 포털되어 Stage 의 .d-dark 를 물려받지 못하므로 부르는 쪽이 알려 준다(J4-3).
   *  층(덮개·시트)은 그 Stage 의 자리 안에만 놓인다 — 넓은 화면에서 목차 단을 덮지 않고 어두운 판 안에서 열린다.
   *  Stage 는 연 단추가 든 판(초점), 없으면 화면의 첫 .d-stage. 둘 다 없으면 화면 전체 */
  dark?: boolean;
  /** 판(Stage) 자리 안에만 여는 시트 — dark 와 같지만 색은 테마를 따른다(종이 판인 세션 화면 위 시트) */
  within?: boolean;
}) {
  const H = sheetHeights(peekAt, halfAt);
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
    const prev = document.activeElement as HTMLElement | null;
    // 처음 보일 때 한 번만 판에 초점. 초점이 이미 시트 안(foot 의 OTTO 줄 포함)에 있으면 옮기지 않는다
    if (!panel.current?.contains(document.activeElement)) panel.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCloseRef.current();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      prev?.focus?.({ preventScroll: true });
    };
  }, [shown]);
  // 뒤 화면 물러남: half·full 만. peek 은 뒤 화면 그대로(덮개·scale 없음)
  const peek = detent === "peek";
  // 시트끼리 넘어갈 때(⋯ 더보기 → 이름 바꾸기) 닫히는 시트의 정리가 새 시트의 표시를 지우지 않도록 열린 시트를 모두 세어 정한다
  const sheetKey = useRef({});
  useEffect(() => {
    if (!shown) return;
    const key = sheetKey.current;
    openSheets.set(key, peek ? "peek" : "open");
    syncSheetMark();
    return () => {
      openSheets.delete(key);
      syncSheetMark();
    };
  }, [shown, peek]);
  useEffect(() => () => stop.current(), []);
  // 어두운 시트의 자리: Stage 의 변형 없는 상자(창 크기가 바뀌면 다시 잰다)
  const [box, setBox] = useState<Box | null>(null);
  useEffect(() => {
    if (!shown || !(dark || within) || typeof document === "undefined") return;
    const active = document.activeElement;
    const stage = (active && active !== document.body ? active.closest?.(".d-stage") : null) ?? document.querySelector?.(".d-stage");
    if (!stage?.getBoundingClientRect) return;
    const measure = () => {
      const r = stageBox(stage);
      setBox(r && r.width > 0 && r.height > 0 ? r : null);
    };
    measure();
    // 뒤 화면(.d-behind)이 물러나거나 돌아오는 변형이 끝날 때도 다시 잰다 — 변형을 뺀 값이라 같아야 하지만 자리 이동(스크롤 등)을 따라간다
    const behind = stage.closest?.(".d-behind");
    window.addEventListener("resize", measure);
    behind?.addEventListener?.("transitionend", measure);
    return () => {
      window.removeEventListener("resize", measure);
      behind?.removeEventListener?.("transitionend", measure);
      setBox(null);
    };
  }, [shown, dark, within]);
  // 닫힘: 아래로 내려간 뒤 없앤다
  useEffect(() => {
    if (open || !shown) return;
    const h = H[detent] * vh();
    stop.current();
    stop.current = animateSpring({ from: offset, to: h, onUpdate: setOffset, onDone: () => setShown(false) });
  }, [open]);

  const go = (d: Detent) => {
    setDetent(d);
    onDetentChange?.(d);
  };
  // half·full: 안쪽이 맨 위일 때 아래로 끌면 브라우저 스크롤(→ iOS pointercancel) 대신 시트 끌기가 손을 받게 한다.
  // touchmove 는 passive:false 로 달아야 preventDefault 가 듣는다(React 의 onTouchMove 는 passive)
  useEffect(() => {
    const el = body.current;
    if (!el || !shown) return;
    let y0 = 0;
    let top0 = false;
    const onStart = (e: TouchEvent) => {
      y0 = e.touches[0]?.clientY ?? 0;
      top0 = el.scrollTop <= 0;
    };
    const onMove = (e: TouchEvent) => {
      const dy = (e.touches[0]?.clientY ?? 0) - y0;
      if (top0 && dy > 0 && el.scrollTop <= 0 && e.cancelable) e.preventDefault();
    };
    el.addEventListener("touchstart", onStart, { passive: true });
    el.addEventListener("touchmove", onMove, { passive: false });
    return () => {
      el.removeEventListener("touchstart", onStart);
      el.removeEventListener("touchmove", onMove);
    };
  }, [shown]);
  // 끌기를 시작한 자리가 본문(스크롤되는 안쪽)인가
  const fromBody = useRef(false);
  // peek 은 덮개가 없어 뒤 화면을 누를 수 있다 — 시트 밖을 누르면 그 누름은 그대로 두고 시트는 닫는다(2026-12-19 폰 보고 「밖을 눌러도 안 내려가」)
  useEffect(() => {
    if (!shown || !open || !peek) return;
    const onDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (target && panel.current?.contains(target)) return;
      onCloseRef.current();
    };
    document.addEventListener("pointerdown", onDown, true);
    return () => document.removeEventListener("pointerdown", onDown, true);
  }, [shown, open, peek]);
  const drag = createDrag({
    axis: "y",
    // 위로 끌기는 가장 큰 자리가 아닐 때만.
    // 아래로 끌기: 손잡이·머리·아래 줄에서 시작했거나 peek(안쪽을 손으로 스크롤하지 않음)이면 늘, 본문에서 시작했으면 안쪽이 맨 위일 때만.
    // peek 은 대화가 본문을 「그 답의 처음」으로 스크롤해 두어 scrollTop 만 보면 끌기가 늘 막혔다(2026-12-19 폰 보고 「끌어 내려도 안 내려가」)
    canStart: ({ dy }) => (dy < 0 ? detent !== "full" : canDragDown(peek, fromBody.current, body.current?.scrollTop ?? 0)),
    onStart: () => stop.current(),
    onMove: ({ dy }) => {
      const h = H[detent] * vh();
      const top = (H.full - H[detent]) * vh();
      setOffset(clampRubber(dy, -top, h, vh()));
    },
    onEnd: ({ dy, velocity }) => {
      const ratio = H[detent] - dy / vh();
      const to = pickDetent(ratio, velocity, detent, H);
      if (to === null) {
        onClose();
        return;
      }
      // 새 멈춤 자리 기준으로 지금 위치를 다시 잡고 0 으로 스프링
      const from = dy - (H[detent] - H[to]) * vh();
      go(to);
      setOffset(from);
      stop.current();
      stop.current = animateSpring({ from, to: 0, velocity, onUpdate: setOffset });
    },
  });

  if (!shown || typeof document === "undefined") return null;
  const style = { "--sheet-h": `calc(var(--app-h, 100dvh) * ${H[detent]})`, transform: offset ? `translate3d(0, ${offset}px, 0)` : undefined } as CSSProperties;
  const next = ORDER[(ORDER.indexOf(detent) + 1) % ORDER.length]!;
  return createPortal(
    <div
      className={`d-sheet-layer${open ? " d-sheet-layer--open" : ""}${dark ? " d-dark" : ""}${box ? " d-sheet-layer--within" : ""}`}
      data-detent={detent}
      style={box ? { left: box.left, top: box.top, width: box.width, height: box.height } : undefined}
    >
      <div className="d-sheet-overlay" onClick={peek ? undefined : onClose} aria-hidden="true" />
      <div
        className="d-sheet"
        role="dialog"
        aria-modal={peek ? undefined : "true"}
        aria-labelledby={title !== undefined ? headId : undefined}
        tabIndex={-1}
        ref={panel}
        style={style}
        data-detent={detent}
        onPointerDown={(e) => {
          fromBody.current = !!body.current?.contains(e.target as Node);
          drag.onPointerDown(e);
        }}
        onPointerMove={drag.onPointerMove}
        onPointerUp={drag.onPointerUp}
        onPointerCancel={drag.onPointerCancel}
      >
        <button type="button" className="d-sheet__grip" onClick={() => go(next)} aria-label={next === "peek" ? tr("common.sheetSmaller") : tr("common.sheetBigger")}>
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
            <span className="d-word__text">{tr("common.close")}</span>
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

/** 판(듣는 중·세션) 한 장. tone "dark"(기본 — 듣는 중)는 안에서 어두운 테마 토큰을 강제한다.
 *  tone "paper"(세션 화면 — 2026-12-10 사용자 보고 「세션 화면이 다크모드로 나와」)는 테마를 따르는 종이 판: 밝은 테마면 종이, 어두운 테마면 먹지 */
export function Stage({ children, className, label, tone = "dark" }: { children: ReactNode; className?: string; label?: string; tone?: "dark" | "paper" }) {
  return (
    <section className={`${tone === "dark" ? "d-dark " : ""}d-stage${tone === "paper" ? " d-stage--paper" : ""}${className ? ` ${className}` : ""}`} aria-label={label}>
      {children}
    </section>
  );
}
