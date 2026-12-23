// 위쪽 탭 줄(O-79) — docs/design.md §4.4. 브라우저 탭과 같다: 누르면 고르기 · × 나 가운데 단추로 닫기 · + 로 새 탭 · 끌어서 차례 바꾸기(묶음 밖으로 끌면 묶음이 통째로 간다, 탭이 손을 따라오고 옆 탭이 비켜선다. Esc 는 되돌리기).
//   자판: ←→ 초점, Enter 고르기, Delete 닫기, Alt+←→ 차례 바꾸기.
//   사용자가 시켜 OTTO 가 연 탭도 보통 탭이다 — 막 열렸을 때만 잠깐 인주 밑줄 + 화면 읽기 한 줄(보던 화면은 넘어가지 않는다).
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type MouseEvent, type PointerEvent, type RefObject } from "react";
import { Icon } from "../design/icon.tsx";
import { useT } from "../i18n.ts";
import { TALK_HASH } from "../nav.ts";
import { TabCard, TabLead, TabTail } from "./tab-mark.tsx";
import type { TabState } from "./tab-state.ts";
import { groupShapes, placeTab, shortNames, type TabGroup } from "./tab-group.ts";
import { dragIndex, type TabItem } from "./tabs.ts";
import "./tabs.css";

/** 새 탭을 강조하는 시간 */
export const FRESH_MS = 8000;

/** OTTO 가 막 연 탭(처음 읽은 것은 새것이 아니다) */
function useFresh(tabs: readonly TabItem[]): ReadonlySet<string> {
  const known = useRef<Set<string> | null>(null);
  const [fresh, setFresh] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => {
    const before = known.current;
    // 아직 못 읽은 빈 목록은 처음으로 치지 않는다
    if (!before && tabs.length === 0) return;
    known.current = new Set(tabs.map((x) => x.id));
    const born = before ? tabs.filter((x) => x.by === "otto" && !before.has(x.id)) : [];
    if (born.length) setFresh(new Set(born.map((x) => x.id)));
  }, [tabs]);
  useEffect(() => {
    if (!fresh.size) return;
    const h = setTimeout(() => setFresh(new Set()), FRESH_MS);
    return () => clearTimeout(h);
  }, [fresh]);
  return fresh;
}

/** 굴려서 가려진 탭이 있는 쪽 끝을 옅게 하는 폭(O-102). 굴린 만큼 늘어 처음에 튀지 않는다. 켜진 탭의 scroll-margin 과 같아 켜진 탭은 옅어지지 않는다 */
export const EDGE_FADE = 32;
export function edgeFade(at: { scrollLeft: number; scrollWidth: number; clientWidth: number }): { left: number; right: number } {
  const cut = (n: number) => Math.min(EDGE_FADE, Math.max(0, Math.round(n) || 0));
  return { left: cut(at.scrollLeft), right: cut(at.scrollWidth - at.clientWidth - at.scrollLeft) };
}

/** 올려 둔 뒤 카드가 나오기까지 · 탭에서 카드로 건너가는 동안 기다리는 시간 */
const CARD_IN_MS = 350;
const CARD_OUT_MS = 160;
/** 카드 폭(tabs.css 와 같다) */
const CARD_W = { session: 380, project: 600 };

/** 상세 카드를 여닫기: 마우스는 잠깐 머물면, 자판은 초점이 오면. 열린 채 옆 탭으로 가면 바로 바뀐다 */
function useTabCard() {
  const [card, setCard] = useState<{ id: string; left: number; top: number } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const hold = useCallback(() => clearTimeout(timer.current), []);
  const close = useCallback(() => {
    clearTimeout(timer.current);
    setCard(null);
  }, []);
  const show = useCallback((id: string, el: HTMLElement, wait: number) => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      const r = el.getBoundingClientRect();
      setCard({ id, left: r.left, top: r.bottom + 6 });
    }, wait);
  }, []);
  const leave = useCallback(() => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setCard(null), CARD_OUT_MS);
  }, []);
  useEffect(() => hold, [hold]);
  const open = !!card;
  useEffect(() => {
    if (!open) return;
    const esc = (e: globalThis.KeyboardEvent) => e.key === "Escape" && close();
    addEventListener("keydown", esc);
    addEventListener("resize", close);
    return () => {
      removeEventListener("keydown", esc);
      removeEventListener("resize", close);
    };
  }, [open, close]);
  return { card, show, hold, leave, close };
}

/** 이만큼 움직여야 끌기다(그 안은 누르기) */
const DRAG_START = 5;
/** 줄 끝에 이만큼 다가가면 줄이 굴러간다 */
const DRAG_EDGE = 36;

interface Drag {
  id: string;
  from: number;
  to: number;
  dx: number;
  /** 끄는 탭의 폭 — 비켜서는 거리 */
  width: number;
}
/** 끌어서 차례 바꾸기: 놓을 때까지 화면만 옮기고, 놓으면 차례를 한 번 보낸다. 손가락은 줄을 굴리는 데 쓴다 */
function useTabDrag(list: RefObject<HTMLUListElement | null>, ids: readonly string[], onDrop: (id: string, to: number) => void) {
  const [drag, setDrag] = useState<Drag | null>(null);
  const latest = useRef({ ids, onDrop });
  latest.current = { ids, onDrop };
  const stop = useRef<(() => void) | null>(null);
  /** 끌고 난 뒤의 click 은 누르기가 아니다 */
  const moved = useRef(false);
  useEffect(() => () => stop.current?.(), []);

  const start = useCallback(
    (e: PointerEvent<HTMLLIElement>, id: string) => {
      moved.current = false;
      const ul = list.current;
      if (e.button !== 0 || e.pointerType === "touch" || e.ctrlKey || !ul || (e.target as Element).closest("button")) return;
      const startIds = [...latest.current.ids];
      const from = startIds.indexOf(id);
      const at = [...ul.children].map((el) => ({ left: (el as HTMLElement).offsetLeft, width: (el as HTMLElement).offsetWidth }));
      if (from < 0 || at.length !== startIds.length || at.length < 2) return;
      const { clientX: x0, pointerId } = e;
      const scroll0 = ul.scrollLeft;
      const me = at[from]!;
      const low = at[0]!.left - me.left;
      const high = at.at(-1)!.left + at.at(-1)!.width - me.left - me.width;
      let x = x0;
      let raf = 0;
      let to = from;
      const draw = () => {
        const dx = Math.min(high, Math.max(low, x - x0 + ul.scrollLeft - scroll0));
        to = dragIndex(at, from, dx);
        setDrag({ id, from, to, dx, width: me.width });
      };
      const roll = () => {
        const r = ul.getBoundingClientRect();
        const by = x < r.left + DRAG_EDGE ? -8 : x > r.right - DRAG_EDGE ? 8 : 0;
        const before = ul.scrollLeft;
        if (by) ul.scrollLeft += by;
        if (ul.scrollLeft !== before) draw();
        raf = requestAnimationFrame(roll);
      };
      const move = (m: globalThis.PointerEvent) => {
        if (m.pointerId !== pointerId) return;
        x = m.clientX;
        if (!moved.current) {
          if (Math.abs(x - x0) < DRAG_START) return;
          moved.current = true;
          raf = requestAnimationFrame(roll);
        }
        draw();
      };
      const end = (keep: boolean) => {
        stop.current?.();
        const now = latest.current;
        if (keep && moved.current && to !== from) now.onDrop(id, now.ids.indexOf(startIds[to]!));
      };
      const up = (m: globalThis.PointerEvent) => m.pointerId === pointerId && end(true);
      const cancel = () => end(false);
      const key = (k: globalThis.KeyboardEvent) => {
        if (k.key !== "Escape" || !moved.current) return;
        k.preventDefault();
        k.stopPropagation();
        end(false);
      };
      stop.current?.();
      addEventListener("pointermove", move);
      addEventListener("pointerup", up);
      addEventListener("pointercancel", cancel);
      addEventListener("blur", cancel);
      addEventListener("keydown", key, true);
      stop.current = () => {
        stop.current = null;
        cancelAnimationFrame(raf);
        removeEventListener("pointermove", move);
        removeEventListener("pointerup", up);
        removeEventListener("pointercancel", cancel);
        removeEventListener("blur", cancel);
        removeEventListener("keydown", key, true);
        setDrag(null);
      };
    },
    [list],
  );
  const styleOf = (i: number): CSSProperties | undefined => {
    if (!drag) return undefined;
    if (i === drag.from) return { transform: `translateX(${drag.dx}px)` };
    const by = i > drag.from && i <= drag.to ? -drag.width : i < drag.from && i >= drag.to ? drag.width : 0;
    return by ? { transform: `translateX(${by}px)` } : undefined;
  };
  return { drag, start, styleOf, moved };
}

export function TabStrip({
  tabs,
  active,
  nameOf,
  states = {},
  groupOf,
  onSelect,
  onAdd,
  onClose,
  onOrder,
}: {
  tabs: readonly TabItem[];
  active: string | null;
  nameOf: (x: TabItem) => string;
  /** 탭 번호 → 그 탭의 세션 상태(tab-state.ts) */
  states?: Readonly<Record<string, TabState | null>>;
  /** 탭의 묶음(tab-group.ts). tabs 는 이미 묶어 세운 차례다 */
  groupOf: (x: TabItem) => TabGroup;
  onSelect: (id: string) => void;
  onAdd: () => void;
  onClose: (id: string) => void;
  onOrder: (ids: string[]) => void;
}) {
  const t = useT();
  const list = useRef<HTMLUListElement>(null);
  const fresh = useFresh(tabs);
  const ids = tabs.map((x) => x.id);
  const groups = tabs.map(groupOf);
  const shapes = groupShapes(groups);
  const parts = shortNames(tabs.map(nameOf), groups, shapes);
  const place = (id: string, to: number) => {
    const next = placeTab(ids, groups.map((g) => g.key), id, to);
    if (next.some((x, i) => x !== ids[i])) onOrder(next);
  };
  const { drag, start, styleOf, moved } = useTabDrag(list, ids, place);
  const activeAt = ids.indexOf(active ?? "");
  // 하나 남은 OTTO 탭은 닫아도 같은 탭이 새로 열릴 뿐이다
  const closable = tabs.length > 1 || tabs[0]?.hash !== TALK_HASH;

  // 켜진 탭이 굴려져 안 보이면 데려온다
  useEffect(() => {
    list.current?.querySelector?.(".tabs__item[data-on]")?.scrollIntoView?.({ inline: "nearest", block: "nearest" });
  }, [active, activeAt, tabs.length]);

  const fade = useCallback(() => {
    const ul = list.current;
    if (!ul?.style?.setProperty) return;
    const { left, right } = edgeFade(ul);
    ul.style.setProperty("--fade-left", `${left}px`);
    ul.style.setProperty("--fade-right", `${right}px`);
  }, []);
  // 탭 수·이름이 바뀌면 넘치는 폭도 바뀐다
  useLayoutEffect(fade);
  useEffect(() => {
    if (!list.current || typeof ResizeObserver === "undefined") return;
    const watch = new ResizeObserver(fade);
    watch.observe(list.current);
    return () => watch.disconnect();
  }, [fade]);

  const onKey = (e: KeyboardEvent<HTMLAnchorElement>, id: string) => {
    const links = [...(list.current?.querySelectorAll<HTMLElement>("a.tabs__link") ?? [])];
    const i = links.indexOf(e.currentTarget);
    const by = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (by && e.altKey) {
      e.preventDefault();
      place(id, i + by);
    } else if (by && !e.metaKey && !e.ctrlKey) {
      e.preventDefault();
      links[(i + by + links.length) % links.length]?.focus();
    } else if ((e.key === "Delete" || e.key === "Backspace") && closable) {
      e.preventDefault();
      (links[i + 1] ?? links[i - 1])?.focus();
      onClose(id);
    }
  };
  const onAux = (e: MouseEvent, id: string) => {
    if (e.button !== 1 || !closable) return;
    e.preventDefault();
    onClose(id);
  };
  const { card, show, hold, leave, close } = useTabCard();
  const cardTab = card && !drag ? tabs.find((x) => x.id === card.id) : undefined;
  const cardAt = cardTab ? tabs.indexOf(cardTab) : -1;
  const cardState = cardTab ? states[cardTab.id] : null;
  const said = tabs.filter((x) => fresh.has(x.id)).at(-1);

  return (
    <nav className="tabs" aria-label={t("shell.tabsLabel")}>
      <ul className="tabs__list" ref={list} data-dragging={drag ? "" : undefined} onScroll={() => {
          close();
          fade();
        }}>
        {tabs.map((x, i) => {
          const on = x.id === active;
          const name = nameOf(x);
          const state = states[x.id];
          const hasCard = !!state && state.kind !== "asks";
          return (
            <li
              key={x.id}
              className="tabs__item"
              data-on={on ? "" : undefined}
              data-fresh={fresh.has(x.id) ? "" : undefined}
              data-drag={drag?.id === x.id ? "" : undefined}
              data-gap={shapes[i]!.gap ? "" : undefined}
              data-hue={shapes[i]!.hue ?? undefined}
              data-edge={shapes[i]!.edge ?? undefined}
              style={styleOf(i)}
              onPointerEnter={(e) => e.pointerType === "mouse" && !drag && (hasCard ? show(x.id, e.currentTarget, card ? 0 : CARD_IN_MS) : close())}
              onPointerLeave={leave}
              onPointerDown={(e) => {
                close();
                start(e, x.id);
              }}
              onClickCapture={(e) => {
                if (!moved.current) return;
                moved.current = false;
                e.preventDefault();
                e.stopPropagation();
              }}
              onMouseDown={(e) => e.button === 1 && e.preventDefault()}
              onAuxClick={(e) => onAux(e, x.id)}
            >
              {/* 주소가 아니라 탭을 고른다 — 같은 화면을 연 탭이 둘일 수 있다. data-tab-link: ⌘클릭 새 탭에서 뺀다 */}
              <a
                className="tabs__link"
                href={x.hash}
                data-tab-link=""
                draggable={false}
                aria-current={on ? "page" : undefined}
                {...(hasCard ? {} : { title: name })}
                onFocus={(e) => hasCard && e.currentTarget.matches(":focus-visible") && show(x.id, e.currentTarget, 0)}
                onBlur={leave}
                onClick={(e) => {
                  e.preventDefault();
                  onSelect(x.id);
                }}
                onKeyDown={(e) => onKey(e, x.id)}
              >
                <TabLead state={state} />
                <span className="tabs__name">
                  {parts[i]!.head && <span className={parts[i]!.hide ? "d-sr" : "tabs__head"}>{parts[i]!.head}</span>}
                  {parts[i]!.rest}
                </span>
                <TabTail state={state} />
              </a>
              {on && <span className="tabs__foot" aria-hidden="true" />}
              {closable && (
                <button type="button" className="tabs__close" aria-label={t("shell.tabCloseLabel", { name })} title={t("shell.tabClose")} onClick={() => onClose(x.id)}>
                  <Icon name="close" size={14} />
                </button>
              )}
            </li>
          );
        })}
      </ul>
      <button type="button" className="tabs__add" aria-label={t("shell.tabAdd")} title={t("shell.tabAdd")} onClick={onAdd}>
        <Icon name="plus" size={18} />
      </button>
      {card && cardTab && cardState && cardState.kind !== "asks" && (
        <div
          className="tab-card"
          data-kind={cardState.kind}
          style={{ top: card.top, left: Math.max(12, Math.min(card.left, innerWidth - CARD_W[cardState.kind] - 12)) }}
          onPointerEnter={hold}
          onPointerLeave={leave}
          onClick={close}
        >
          <TabCard name={nameOf(cardTab)} state={cardState} group={shapes[cardAt]?.hue == null ? undefined : { label: groups[cardAt]!.label, hue: shapes[cardAt]!.hue! }} />
        </div>
      )}
      <p className="d-sr" role="status">
        {said ? t("shell.tabOpened", { name: nameOf(said) }) : ""}
      </p>
    </nav>
  );
}
