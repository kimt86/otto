// 앱 뼈대 — docs/design.md §4. 위 머리 막대·아이콘 탭·아이콘 레일·「더보기」 없음.
//   폰(<700px): 지면 한 장 + 오른쪽 위 상태 점 + 아래에 떠 있는 데스크(OTTO 줄 + 자리 줄).
//   중간(700~1099px): 목차 단(232) + 본문 단, 본문 단 아래에 OTTO 줄만 떠 있다. 대화는 아래 시트.
//   넓은(≥1100px): 목차 단(232) · 본문 단(72 띄워, 읽는 폭 640) · OTTO 여백 단(360, 대화가 늘 열림 + 맨 아래 OTTO 줄).
//   세션 화면만 본문 단 + 여백 단을 합쳐 쓴다.
// 이 파일은 상태 없는 틀(시험이 그대로 그린다)과 틀이 쓰는 작은 훅(넓이·스크롤 접힘·자리 바꿈 전환)을 든다.
import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { flushSync } from "react-dom";
import { isDeep, parentHash, tabLabel, tabOf, type Route } from "../nav.ts";
import { Icon } from "../design/icon.tsx";

export type Layout = "phone" | "mid" | "wide";
export const MID_MIN = 700;
export const WIDE_MIN = 1100;

/** 창 넓이 → 꼴(순수) */
export const layoutOf = (w: number): Layout => (w >= WIDE_MIN ? "wide" : w >= MID_MIN ? "mid" : "phone");

export function useLayout(): Layout {
  const read = () => (typeof window === "undefined" ? "phone" : layoutOf(window.innerWidth));
  const [l, setL] = useState<Layout>(read);
  useEffect(() => {
    const qs = [matchMedia(`(min-width: ${MID_MIN}px)`), matchMedia(`(min-width: ${WIDE_MIN}px)`)];
    const on = () => setL(read());
    for (const q of qs) q.addEventListener("change", on);
    return () => {
      for (const q of qs) q.removeEventListener("change", on);
    };
  }, []);
  return l;
}

/** 접힘 판정(순수): 아래로 24px 넘게 내려가면 접고, 위로 올리거나 끝에 닿으면 편다 */
export function nextFold(prev: { folded: boolean; anchor: number }, y: number, lastY: number, atEnd: boolean): { folded: boolean; anchor: number } {
  if (atEnd || y <= 4) return { folded: false, anchor: y };
  if (y < lastY - 2) return { folded: false, anchor: y };
  if (!prev.folded && y > lastY && y - prev.anchor > 24) return { folded: true, anchor: y };
  if (y < lastY) return { ...prev, anchor: y };
  return prev;
}

/** 본문 스크롤로 자리 줄 접기. resetKey 가 바뀌면(자리 옮김) 편다 */
export function useScrollFold(ref: RefObject<HTMLElement | null>, resetKey: string): boolean {
  const [folded, setFolded] = useState(false);
  const st = useRef({ folded: false, anchor: 0, last: 0 });
  useEffect(() => {
    st.current = { folded: false, anchor: 0, last: 0 };
    setFolded(false);
    const el = ref.current;
    if (!el) return;
    const onScroll = () => {
      const y = el.scrollTop;
      const atEnd = el.scrollHeight - el.clientHeight - y < 4;
      const n = nextFold(st.current, y, st.current.last, atEnd);
      st.current = { ...n, last: y };
      setFolded(n.folded);
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => el.removeEventListener("scroll", onScroll);
  }, [ref, resetKey]);
  return folded;
}

/** 자리 바꿈 전환: View Transitions API 가 있으면 그것으로(본문 단만 교차 페이드 + 8px), 없으면 CSS 교차 페이드 */
export function placeTransition(change: () => void, from: string, to: string): void {
  const doc = typeof document === "undefined" ? null : (document as Document & { startViewTransition?: (f: () => void) => unknown });
  const reduce = typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (!doc?.startViewTransition || from === to || reduce) {
    change();
    return;
  }
  doc.startViewTransition(() => flushSync(change));
}

/** 깊이 1 화면의 위 한 줄 「← 기록」(머리 막대 대신 지면 안 낱말) */
export function BackLine({ route, onBack }: { route: Route; onBack: () => void }) {
  const t = tabOf(route);
  const name = t === "settings" ? "나와 OTTO" : tabLabel(t);
  return (
    <div className="shell-back">
      <a
        className="shell-back__link"
        href={parentHash(route)}
        onClick={(e) => {
          e.preventDefault();
          onBack();
        }}
      >
        <Icon name="back" size={18} />
        <span>{name}</span>
      </a>
    </div>
  );
}

export interface FrameProps {
  route: Route;
  layout: Layout;
  /** 화면 자리 */
  children?: ReactNode;
  /** 오래 가는 상태 한 줄(새 버전·로그인 만료) */
  notice?: ReactNode;
  /** 목차 단(중간·넓은) */
  contents?: ReactNode;
  /** OTTO 여백 단(넓은) */
  margin?: ReactNode;
  /** 떠 있는 데스크(폰·중간, 넓은 화면에서 여백 단을 접었을 때) */
  desk?: ReactNode;
  /** 오른쪽 위 상태 점(폰) */
  status?: ReactNode;
  /** 화면이 제 머리를 그린다(세션 화면) — 뒤로 줄을 그리지 않는다 */
  bare?: boolean;
  /** 데스크 자리줄 접힘 */
  folded?: boolean;
  onBack: () => void;
  mainRef?: RefObject<HTMLDivElement | null>;
}

/** 틀(상태 없음) */
export function Frame(p: FrameProps) {
  const { route, layout } = p;
  const tab = tabOf(route);
  const session = route.view === "session";
  const deep = isDeep(route);
  const hasMargin = layout === "wide" && !!p.margin && !session;
  return (
    <div className="shell" data-layout={layout} data-tab={tab} data-session={session ? "" : undefined} data-margin={hasMargin ? "" : undefined} data-desk={p.desk ? "" : undefined}>
      {layout !== "phone" && p.contents}
      <div className="shell-main d-behind" ref={p.mainRef} data-folded={p.folded ? "" : undefined}>
        {p.notice && <div className="shell-notice-bar">{p.notice}</div>}
        {deep && !p.bare && <BackLine route={route} onBack={p.onBack} />}
        <div className="shell-screen">{p.children}</div>
        {layout === "phone" && p.status && <div className="shell-main__status">{p.status}</div>}
      </div>
      {hasMargin && <aside className="shell-margin" aria-label="OTTO">{p.margin}</aside>}
      {p.desk}
    </div>
  );
}
