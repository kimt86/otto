// 위쪽 탭 줄(O-79) — docs/design.md §4.4. 브라우저 탭과 같다: 누르면 고르기 · × 나 가운데 단추로 닫기 · + 로 새 탭 · 끌어서 차례 바꾸기.
//   자판: ←→ 초점, Enter 고르기, Delete 닫기, Alt+←→ 차례 바꾸기.
//   사용자가 시켜 OTTO 가 연 탭도 보통 탭이다 — 막 열렸을 때만 잠깐 인주 밑줄 + 화면 읽기 한 줄(보던 화면은 넘어가지 않는다).
import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type MouseEvent } from "react";
import { Icon } from "../design/icon.tsx";
import { useT } from "../i18n.ts";
import { TALK_HASH } from "../nav.ts";
import { TabCard, TabLead, TabTail } from "./tab-mark.tsx";
import type { TabState } from "./tab-state.ts";
import { dropKey, moveKey, type TabItem } from "./tabs.ts";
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

export function TabStrip({
  tabs,
  active,
  nameOf,
  states = {},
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
  onSelect: (id: string) => void;
  onAdd: () => void;
  onClose: (id: string) => void;
  onOrder: (ids: string[]) => void;
}) {
  const t = useT();
  const list = useRef<HTMLUListElement>(null);
  const [drag, setDrag] = useState<string | null>(null);
  const fresh = useFresh(tabs);
  const ids = tabs.map((x) => x.id);
  // 하나 남은 OTTO 탭은 닫아도 같은 탭이 새로 열릴 뿐이다
  const closable = tabs.length > 1 || tabs[0]?.hash !== TALK_HASH;

  // 켜진 탭이 굴려져 안 보이면 데려온다
  useEffect(() => {
    list.current?.querySelector?.(".tabs__item[data-on]")?.scrollIntoView?.({ inline: "nearest", block: "nearest" });
  }, [active, tabs.length]);

  const onKey = (e: KeyboardEvent<HTMLAnchorElement>, id: string) => {
    const links = [...(list.current?.querySelectorAll<HTMLElement>("a.tabs__link") ?? [])];
    const i = links.indexOf(e.currentTarget);
    const by = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (by && e.altKey) {
      e.preventDefault();
      onOrder(moveKey(ids, id, by));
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
  const cardState = cardTab ? states[cardTab.id] : null;
  const said = tabs.filter((x) => fresh.has(x.id)).at(-1);

  return (
    <nav className="tabs" aria-label={t("shell.tabsLabel")}>
      <ul className="tabs__list" ref={list} onScroll={close}>
        {tabs.map((x) => {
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
              data-drag={drag === x.id ? "" : undefined}
              draggable
              onPointerEnter={(e) => e.pointerType === "mouse" && (hasCard ? show(x.id, e.currentTarget, card ? 0 : CARD_IN_MS) : close())}
              onPointerLeave={leave}
              onPointerDown={close}
              onMouseDown={(e) => e.button === 1 && e.preventDefault()}
              onAuxClick={(e) => onAux(e, x.id)}
              onDragStart={(e) => {
                setDrag(x.id);
                e.dataTransfer.effectAllowed = "move";
              }}
              onDragOver={(e) => drag && e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                if (drag) onOrder(dropKey(ids, drag, x.id));
                setDrag(null);
              }}
              onDragEnd={() => setDrag(null)}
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
                <span className="tabs__name">{name}</span>
                <TabTail state={state} />
              </a>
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
          <TabCard name={nameOf(cardTab)} state={cardState} />
        </div>
      )}
      <p className="d-sr" role="status">
        {said ? t("shell.tabOpened", { name: nameOf(said) }) : ""}
      </p>
    </nav>
  );
}
