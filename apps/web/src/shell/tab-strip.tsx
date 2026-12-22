// 위쪽 탭 줄(O-77) — docs/design.md §4.4. 맨 앞 「OTTO」는 늘 있고 닫히지 않는다. 나머지는 사용자·OTTO 가 올린 것.
//   손: 누르기 · × · 끌어서 차례 바꾸기 · 가로로 굴리기. 자판: ←→ 초점, Enter 열기, Delete 닫기, Alt+←→ 차례 바꾸기.
//   새로 올라온 탭은 잠깐 인주 밑줄 + 화면 읽기 한 줄 — 보고 있는 화면은 넘어가지 않는다.
//   켜진 탭을 OTTO 가 올렸으면 오른쪽에 까닭 한 줄(그 밖의 탭은 title 과 더하기 시트에).
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { Icon } from "../design/icon.tsx";
import { useT } from "../i18n.ts";
import { RunRing } from "../running.tsx";
import { TALK_HASH } from "../nav.ts";
import { dropKey, moveKey, tabHref, tabName, tabWhy, type TabItem } from "./tabs.ts";
import "./tabs.css";

/** 새 탭을 강조하는 시간 */
export const FRESH_MS = 8000;

/** 새로 올라온 OTTO 탭(처음 읽은 것은 새것이 아니다) */
function useFresh(tabs: TabItem[]): { fresh: ReadonlySet<string>; said: TabItem | null } {
  const known = useRef<Set<string> | null>(null);
  const [state, setState] = useState<{ fresh: ReadonlySet<string>; said: TabItem | null }>({ fresh: new Set(), said: null });
  useEffect(() => {
    const before = known.current;
    // 아직 못 읽은 빈 목록은 처음으로 치지 않는다
    if (!before && tabs.length === 0) return;
    known.current = new Set(tabs.map((x) => x.key));
    if (!before) return;
    const born = tabs.filter((x) => x.by !== "me" && !before.has(x.key));
    if (!born.length) return;
    setState({ fresh: new Set(born.map((x) => x.key)), said: born.at(-1)! });
  }, [tabs]);
  useEffect(() => {
    if (!state.fresh.size) return;
    const h = setTimeout(() => setState({ fresh: new Set(), said: null }), FRESH_MS);
    return () => clearTimeout(h);
  }, [state]);
  return state;
}

export function TabStrip({
  tabs,
  active,
  talkOn,
  waiting,
  running = {},
  talkWaiting = 0,
  onAdd,
  onClose,
  onOrder,
}: {
  tabs: TabItem[];
  /** 지금 보는 대상의 열쇠 */
  active: string | null;
  talkOn: boolean;
  /** 탭 열쇠 → 기다리는 질문·승인 수 */
  waiting: Readonly<Record<string, number>>;
  /** 탭 열쇠 → 도는 세션 수(O-78) */
  running?: Readonly<Record<string, number>>;
  /** 대화에서 기다리는 승인 수 */
  talkWaiting?: number;
  onAdd: () => void;
  onClose: (key: string) => void;
  onOrder: (keys: string[]) => void;
}) {
  const t = useT();
  const list = useRef<HTMLUListElement>(null);
  const [drag, setDrag] = useState<string | null>(null);
  const { fresh, said } = useFresh(tabs);
  const keys = tabs.map((x) => x.key);
  const cur = tabs.find((x) => x.key === active);
  const why = cur ? tabWhy(cur) : "";

  // 켜진 탭이 굴려져 안 보이면 데려온다
  useEffect(() => {
    list.current?.querySelector?.(".tabs__item[data-on]")?.scrollIntoView?.({ inline: "nearest", block: "nearest" });
  }, [active, talkOn, tabs.length]);

  const links = () => [...(list.current?.querySelectorAll<HTMLElement>("a.tabs__link") ?? [])];
  const onKey = (e: KeyboardEvent<HTMLAnchorElement>, key: string | null) => {
    const by = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (by && e.altKey && key) {
      e.preventDefault();
      onOrder(moveKey(keys, key, by));
      return;
    }
    if (by && !e.metaKey && !e.ctrlKey) {
      e.preventDefault();
      const l = links();
      l[(l.indexOf(e.currentTarget) + by + l.length) % l.length]?.focus();
      return;
    }
    if ((e.key === "Delete" || e.key === "Backspace") && key) {
      e.preventDefault();
      const l = links();
      l[l.indexOf(e.currentTarget) - 1]?.focus();
      onClose(key);
    }
  };
  const count = (n: number) =>
    n > 0 && (
      <span className="tabs__count">
        <span aria-hidden="true">{n}</span>
        <span className="d-sr">{t("shell.tabWaiting", { count: n })}</span>
      </span>
    );

  return (
    <nav className="tabs" aria-label={t("shell.tabsLabel")}>
      <ul className="tabs__list" ref={list}>
        <li className="tabs__item" data-on={talkOn ? "" : undefined}>
          <a className="tabs__link tabs__link--talk" href={TALK_HASH} aria-current={talkOn ? "page" : undefined} onKeyDown={(e) => onKey(e, null)}>
            <span className="tabs__name">{t("shell.talk")}</span>
            {count(talkWaiting)}
          </a>
        </li>
        {tabs.map((x) => {
          const on = x.key === active;
          const name = tabName(x);
          const reason = tabWhy(x);
          return (
            <li
              key={x.key}
              className="tabs__item"
              data-on={on ? "" : undefined}
              data-by={x.by}
              data-fresh={fresh.has(x.key) ? "" : undefined}
              data-drag={drag === x.key ? "" : undefined}
              draggable
              onDragStart={(e) => {
                setDrag(x.key);
                e.dataTransfer.effectAllowed = "move";
              }}
              onDragOver={(e) => drag && e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                if (drag) onOrder(dropKey(keys, drag, x.key));
                setDrag(null);
              }}
              onDragEnd={() => setDrag(null)}
            >
              <a className="tabs__link" href={tabHref(x)} draggable={false} aria-current={on ? "page" : undefined} title={reason ? `${name} — ${reason}` : name} onKeyDown={(e) => onKey(e, x.key)}>
                {(running[x.key] ?? 0) > 0 && <RunRing size={13} label={t("shell.tabRunning", { count: running[x.key]! })} />}
                <span className="tabs__name">{name}</span>
                {count(waiting[x.key] ?? 0)}
              </a>
              <button type="button" className="tabs__close" aria-label={t("shell.tabCloseLabel", { name })} title={t("shell.tabClose")} onClick={() => onClose(x.key)}>
                <Icon name="close" size={14} />
              </button>
            </li>
          );
        })}
      </ul>
      <button type="button" className="tabs__add" aria-label={t("shell.tabAdd")} title={t("shell.tabAdd")} aria-haspopup="dialog" onClick={onAdd}>
        <Icon name="plus" size={18} />
      </button>
      {why && (
        <p className="tabs__why t-caption" title={why}>
          {why}
        </p>
      )}
      <p className="d-sr" role="status">
        {said ? t("shell.tabOpened", { name: tabName(said), why: tabWhy(said) }) : ""}
      </p>
    </nav>
  );
}
