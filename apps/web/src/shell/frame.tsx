// 앱 뼈대 — docs/design.md §4. 위 머리 막대·아이콘 탭·아이콘 레일·「더보기」 없음.
//   폰(<700px): 지면 한 장 + 아래 메뉴(돌 다섯, O-100). 왼쪽 단은 「메뉴」 시트에, 대화는 #/otto 에 있다.
//   중간(700~1099px): 목차 단(264) + 본문 단, 본문 단 아래에 OTTO 줄만 떠 있다. 대화는 아래 시트.
//   넓은(≥1100px): 목차 단(264) · 본문 단(32 띄워, 읽는 폭 720) · OTTO 여백 단(360, 대화가 늘 열림 + 맨 아래 OTTO 줄).
//   세션 화면만 본문 단 + 여백 단을 합쳐 쓴다.
// 이 파일은 상태 없는 틀(시험이 그대로 그린다)과 틀이 쓰는 작은 훅(넓이·자리 바꿈 전환)을 든다.
// 폰 아래 메뉴는 스크롤로 접지 않는다(O-46). 자판이 올라온 동안만 비킨다.
import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { flushSync } from "react-dom";
import { isDeep, isAuto, parentHash, WORKSHOP_MACHINES_HASH, tabLabel, tabOf, type Route } from "../nav.ts";
import { Icon } from "../design/icon.tsx";
import { t as tt, useT } from "../i18n.ts";

export type Layout = "phone" | "mid" | "wide";
export const MID_MIN = 700;
export const WIDE_MIN = 1100;

/** 창 넓이 → 꼴(순수) */
export const layoutOf = (w: number): Layout => (w >= WIDE_MIN ? "wide" : w >= MID_MIN ? "mid" : "phone");

export function useLayout(): Layout {
  const read = () => (typeof window === "undefined" ? "phone" : layoutOf(window.innerWidth));
  const [l, setL] = useState<Layout>(read);
  useEffect(() => {
    if (typeof matchMedia === "undefined") return;
    const qs = [matchMedia(`(min-width: ${MID_MIN}px)`), matchMedia(`(min-width: ${WIDE_MIN}px)`)];
    const on = () => setL(read());
    for (const q of qs) q.addEventListener("change", on);
    return () => {
      for (const q of qs) q.removeEventListener("change", on);
    };
  }, []);
  return l;
}

/** 자리 바꿈 전환이 판 색을 넘기는가(순수): 바뀌기 전·뒤 틀 바탕색이 다르면 「turn」 — 저녁판(먹지) ↔ 다른 자리(종이) */
export const placeVtMode = (before: string, after: string): "turn" | null => (before && after && before !== after ? "turn" : null);

/** 전환 중에만 <html data-vt> 를 달아 shell.css 가 판 색이 넘어가는 자리 바꿈을 --m-turn 으로 그리게 한다 */
export const VT_ATTR = "data-vt";

type VtDoc = Document & { startViewTransition?: (f: () => void) => { finished: Promise<unknown> } };

/** 자리 바꿈 전환: View Transitions API 가 있으면 그것으로(본문 단 한 장이 통째로 교차 페이드 + 8px), 없으면 바로 바꾼다.
 *  판 색이 다른 두 화면 사이(저녁판 ↔ 다른 자리)면 뿌리·본문 단·데스크가 같은 --m-turn 으로 한꺼번에 넘어간다(J5-2).
 *  줄인 움직임이어도 View Transitions 를 쓴다 — shell.css 가 120ms 페이드만 남긴다. */
export function placeTransition(change: () => void, from: string, to: string): void {
  const doc = typeof document === "undefined" ? null : (document as VtDoc);
  if (!doc?.startViewTransition || from === to) {
    change();
    return;
  }
  const html = doc.documentElement;
  const paper = () => {
    const shell = doc.querySelector(".shell");
    return shell && typeof getComputedStyle === "function" ? getComputedStyle(shell).backgroundColor : "";
  };
  const before = paper();
  const vt = doc.startViewTransition(() => {
    // flushSync 는 사라지는 화면의 effect 정리(저녁판이 shell 뿌리에 단 d-dark 떼기)까지 마친다 — 그 뒤 색을 잰다
    flushSync(change);
    if (placeVtMode(before, paper()) === "turn") html.setAttribute(VT_ATTR, "turn");
    else html.removeAttribute(VT_ATTR);
  });
  void vt?.finished?.finally(() => html.removeAttribute(VT_ATTR));
}

// ── 주소가 바뀌면 덮개를 닫는다(J4-6) ─────────────────────────────
// 찾기 지면과 「설정」 시트는 지면 위를 덮는 한 장이다. 알림·결과 줄·뒤로 가기로 주소가 바뀌었는데 덮개만 남아
// 뒤 화면이 바뀐 것을 가리면 어디로 왔는지 모른다. 그래서 주소(자리·조각·물음)가 바뀌면 덮개를 닫는다.

/** 주소 비교 열쇠(순수): 앞 「#」·「#/」과 끝 「/」를 떼고, 빈 주소는 오늘 */
export const navKey = (hash: string): string => hash.replace(/^#\/?/, "").replace(/\/+$/, "") || "today";

/** 주소 바뀜 지켜보기: hashchange·popstate 에서 열쇠가 달라졌을 때만 onNav. 끄개를 돌려준다(시험은 EventTarget 으로 부른다) */
export function watchNav(target: EventTarget, read: () => string, onNav: (from: string, to: string) => void): () => void {
  let last = navKey(read());
  const on = () => {
    const now = navKey(read());
    if (now === last) return;
    const from = last;
    last = now;
    onNav(from, now);
  };
  target.addEventListener("hashchange", on);
  target.addEventListener("popstate", on);
  return () => {
    target.removeEventListener("hashchange", on);
    target.removeEventListener("popstate", on);
  };
}

/** 주소가 바뀌면 close 를 부른다(찾기 지면·「설정」 시트 닫기) */
export function useCloseOnNav(close: () => void): void {
  const ref = useRef(close);
  ref.current = close;
  useEffect(() => watchNav(window, () => location.hash, () => ref.current()), []);
}

// ── 간 자리의 그 줄 보이기(J4-6) ─────────────────────────────
// 찾기 결과의 기록 줄을 누르면 기록장의 그 날로 가고, 그 줄을 화면 가운데로 데려와 인주 물을 잠깐 들인다.
// 기록장은 줄에 data-entry 를 단다. 어떤 id 꼴이 그 줄인지는 찾는 쪽이 안다(find.tsx recordLineIds).

export const REVEAL_EVENT = "otto:reveal";
/** 줄이 그려지길 기다리는 시간(기록장은 14일씩 읽는다) */
export const REVEAL_WAIT_MS = 5000;
/** 인주 물이 머무는 시간(CSS shell-reveal 과 같다) */
export const REVEAL_WASH_MS = 3200;

/** 다음 지면에서 이 줄(data-entry 가운데 하나)을 보여 달라 */
export function revealAfterNav(ids: string[]): void {
  if (!ids.length || typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(REVEAL_EVENT, { detail: ids }));
}

/** data-entry 고르개(순수) */
export const revealSelector = (ids: string[]): string => ids.map((id) => `[data-entry="${id.replace(/["\\]/g, "\\$&")}"]`).join(",");

/** 보여 달라는 줄을 기다렸다가 가운데로 데려와 물들인다. 옛 지면의 같은 줄이 잠깐 남아 있어도 새로 그려진 줄로 다시 옮긴다 */
export function useRevealLine(): void {
  useEffect(() => {
    let timer: ReturnType<typeof setInterval> | undefined;
    let unwash: ReturnType<typeof setTimeout> | undefined;
    let marked: HTMLElement | null = null;
    const stop = () => {
      clearInterval(timer);
      timer = undefined;
    };
    const wash = (el: HTMLElement) => {
      marked?.removeAttribute("data-reveal");
      marked = el;
      el.setAttribute("data-reveal", "");
      el.scrollIntoView?.({ block: "center", behavior: "smooth" });
      clearTimeout(unwash);
      unwash = setTimeout(() => el.removeAttribute("data-reveal"), REVEAL_WASH_MS);
    };
    const on = (e: Event) => {
      const ids = (e as CustomEvent<string[]>).detail;
      if (!Array.isArray(ids) || !ids.length) return;
      stop();
      const sel = revealSelector(ids);
      const start = Date.now();
      let foundAt = 0;
      timer = setInterval(() => {
        // 주소가 바뀌고 지면이 맨 위로 돌아간 뒤에 본다(옛 지면의 같은 줄을 잡지 않게)
        if (Date.now() - start < 300) return;
        const el = document.querySelector<HTMLElement>(sel);
        if (el && el !== marked) {
          wash(el);
          foundAt = Date.now();
        }
        // 찾은 뒤 0.9초 더 보고(지면이 다시 그려질 수 있다) 그친다. 끝내 없으면 기다림 끝에 그친다
        if ((foundAt && Date.now() - foundAt > 900) || Date.now() - start > REVEAL_WAIT_MS) stop();
      }, 150);
    };
    window.addEventListener(REVEAL_EVENT, on);
    return () => {
      window.removeEventListener(REVEAL_EVENT, on);
      stop();
      clearTimeout(unwash);
    };
  }, []);
}

/** 깊이 1 화면의 위 한 줄 「← 기록」(머리 막대 대신 지면 안 낱말) */
export function BackLine({ route, onBack }: { route: Route; onBack: () => void }) {
  useT();
  const t = tabOf(route);
  const name = route.view === "doc" || isAuto(route) ? tt("shell.talk") : route.view === "pages" ? tt("shell.recByTopic") : route.view === "tools" && route.path.length > 0 ? tt("shell.tools") : parentHash(route) === WORKSHOP_MACHINES_HASH ? tt("workshop.mcTitle") : t === "settings" ? tt("shell.settings") : tabLabel(t);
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

/** 제 내용이 화면 폭을 다 쓰는 자리(O-107): ASIDE · WORK · LIVE · TOOL. OTTO 여백 단도 떠 있는 OTTO 줄도 없다(세션 화면은 제 틀이 있다) */
export function ownsWidth(route: Route): boolean {
  if (route.view === "tools") return true;
  return route.view === "tab" && (route.tab === "errands" || route.tab === "heard" || route.tab === "workshop");
}

export interface FrameProps {
  route: Route;
  layout: Layout;
  /** 화면 자리 */
  children?: ReactNode;
  /** 떠 있는 쪽지(새 버전 — App UpdateSlip). 흐름 밖이라 본문 높이를 바꾸지 않는다 */
  notice?: ReactNode;
  /** 목차 단(중간·넓은) */
  contents?: ReactNode;
  /** OTTO 여백 단(넓은) */
  margin?: ReactNode;
  /** 떠 있는 데스크(폰·중간, 넓은 화면에서 여백 단을 접었을 때) */
  desk?: ReactNode;
  /** 아래 메뉴(폰 — place-row.tsx) */
  bar?: ReactNode;
  /** 화면이 제 머리를 그린다(세션 화면) — 뒤로 줄을 그리지 않는다 */
  bare?: boolean;
  /** 위쪽 탭 줄(O-79 — 폰에는 없다) */
  tabs?: ReactNode;
  onBack: () => void;
  mainRef?: RefObject<HTMLDivElement | null>;
}

/** 틀(상태 없음) */
export function Frame(p: FrameProps) {
  const { route, layout } = p;
  const tab = tabOf(route);
  const session = route.view === "session";
  // 알림함·도구 첫 화면은 왼쪽 단(폰은 「메뉴」)의 제 줄이라 뒤로 줄이 없다(O-79 · O-100)
  const deep = isDeep(route) && route.view !== "inbox" && !(route.view === "tools" && route.path.length === 0);
  // 대화 한 장(#/otto): 같은 대화 단이 본문 자리까지 넓어진다 — 다른 탭으로 가도 같은 단이라 흘러오는 답이 끊기지 않는다(O-77)
  const talk = route.view === "talk" && !!p.margin;
  const hasMargin = talk || (layout === "wide" && !!p.margin && !session);
  return (
    <div className="shell" data-layout={layout} data-tab={tab} data-session={session ? "" : undefined} data-own={ownsWidth(route) ? "" : undefined} data-margin={hasMargin ? "" : undefined} data-desk={p.desk || p.bar ? "" : undefined} data-talk={talk ? "" : undefined} data-tabs={p.tabs ? "" : undefined}>
      {layout !== "phone" && p.contents}
      {p.tabs && <div className="shell-tabs">{p.tabs}</div>}
      <div className="shell-main d-behind" ref={p.mainRef}>
        {deep && !p.bare && <BackLine route={route} onBack={p.onBack} />}
        <div className="shell-screen">{p.children}</div>
      </div>
      {hasMargin && <aside className="shell-margin" aria-label="OTTO">{p.margin}</aside>}
      {p.desk}
      {layout === "phone" && p.bar}
      {/* 새 버전 쪽지: 흐름 밖(본문 단 위에 떠 있음) — 세션 화면 높이를 밀지 않는다(O-32) */}
      {p.notice}
    </div>
  );
}
