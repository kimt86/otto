// 위쪽 탭과 주소를 잇는다(O-79) — 브라우저처럼:
//   메뉴·링크를 누르면 켜진 탭의 화면이 바뀐다(주소가 바뀌면 그 탭에 적는다) · 탭을 고르면 그 탭이 보여 주던 주소로 ·
//   단 그 화면이 다른 탭에 이미 열려 있으면 켜진 탭은 두고 그 탭으로 간다(O-85) ·
//   ⌘클릭(윈도우는 Ctrl)·가운데 단추는 새 탭으로(보던 화면은 그대로) · 켜진 탭이 닫히면 옆 탭 · 마지막 탭이 닫히면 새 OTTO 탭 · 뒤로 가기는 그때 켜져 있던 탭으로.
// 폰은 탭 줄이 없다(enabled=false) — 목록을 읽기만 하고 아무것도 적지 않는다. 폰에서 옮겨 다닌 것이 PC 의 탭을 바꾸지 않게.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { TALK_HASH } from "../nav.ts";
import { extraTabs, screenKey } from "./tab-group.ts";
import { closeTab, goTab, neighborTab, openTab, setActiveTab, storedHash, tabStore, useTabStore, type TabItem } from "./tabs.ts";

const isMac = (): boolean => typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.userAgent);

/** 이 누르기가 「새 탭으로」인가(순수) */
export const wantsNewTab = (e: Pick<MouseEvent, "button" | "metaKey" | "ctrlKey" | "shiftKey" | "altKey">, mac: boolean): boolean =>
  !e.shiftKey && !e.altKey && (e.button === 1 || (e.button === 0 && (e.metaKey || (e.ctrlKey && !mac))));

/** 처음에 켤 탭(순수): 이 창이 보던 탭 → 같은 화면의 탭 → 없으면 null(새로 연다) */
export const firstTab = (tabs: readonly TabItem[], stored: string | null, hash: string): string | null =>
  tabs.find((x) => x.id === stored)?.id ?? tabs.find((x) => x.hash === hash)?.id ?? null;

/** 주소가 바뀌었을 때 켤 다른 탭(순수, O-85): 켜진 탭이 보던 화면 그대로거나 처음 여는 화면이면 null */
export function jumpTo(tabs: readonly TabItem[], active: string, hash: string): string | null {
  const cur = tabs.find((x) => x.id === active);
  const key = screenKey(hash);
  if (!cur || screenKey(cur.hash) === key) return null;
  return tabs.find((x) => screenKey(x.hash) === key)?.id ?? null;
}

export function useTabNav(o: {
  enabled: boolean;
  /** 빈 주소로 연 앱인가 — 그러면 보던 탭의 화면으로 돌아간다 */
  blank: boolean;
  /** 지금 주소의 제목 */
  title: string;
  /** 주소가 바뀐 것을 아는 열쇠(App 의 route) */
  route: unknown;
  /** 같은 묶음끼리 붙여 세우기(tab-group.ts arrangeTabs) */
  arrange: (tabs: TabItem[]) => TabItem[];
  onError: (e: unknown) => void;
  /** 탭을 골라 옮긴다(뒤로 줄이 앞 화면이 아니라 그 자리 첫 화면으로 가게) */
  onJump: () => void;
}): { tabs: TabItem[]; active: string | null; select: (id: string) => void; add: () => void; close: (id: string) => void } {
  const { tabs: stored, active } = useTabStore();
  const { arrange } = o;
  const tabs = useMemo(() => stored && arrange(stored), [stored, arrange]);
  const ref = useRef(o);
  ref.current = o;
  const before = useRef<string[]>([]);
  const tidied = useRef(false);
  const fail = useCallback((e: unknown) => ref.current.onError(e), []);

  const select = useCallback((id: string) => {
    const x = tabStore().tabs?.find((y) => y.id === id);
    if (!x) return;
    // 주소를 먼저 바꾼다: location.hash 는 바로 바뀌므로 아래 「적기」가 새 탭에 옛 화면을 적지 않는다
    if (storedHash(location.hash) !== x.hash) {
      ref.current.onJump();
      location.hash = x.hash;
    }
    setActiveTab(id);
  }, []);
  const add = useCallback(() => {
    const { id, done } = openTab(TALK_HASH);
    done.catch(fail);
    select(id);
  }, [select, fail]);
  const close = useCallback((id: string) => void closeTab(id).catch(fail), [fail]);

  // 켜진 탭이 있게 한다: 처음 읽었을 때와, 켜진 탭이 닫혔을 때(내가·다른 창이·OTTO 가)
  useEffect(() => {
    if (!o.enabled || !tabs) return;
    const ids = tabs.map((x) => x.id);
    const was = before.current;
    before.current = ids;
    if (was.length === 0) {
      const id = firstTab(tabs, active, storedHash(location.hash));
      if (!id) {
        const made = openTab(location.hash, { title: ref.current.title });
        made.done.catch(fail);
        setActiveTab(made.id);
      } else if (ref.current.blank) select(id);
      else setActiveTab(id);
      return;
    }
    if (active && ids.includes(active)) return;
    // 겹친 탭이라 다른 창이 닫았으면 보던 화면의 남은 탭으로, 아니면 옆 탭으로
    const here = active && was.includes(active) ? tabs.find((x) => screenKey(x.hash) === screenKey(location.hash)) : undefined;
    const next = neighborTab(was, ids, active ?? "");
    if (here) setActiveTab(here.id);
    else if (next) select(next);
    else add();
  }, [o.enabled, tabs, active, select, add, fail]);

  // 주소·제목이 바뀌면 켜진 탭에 적는다. tabs 는 일부러 보지 않는다 — 같은 탭을 켠 두 창이 서로의 화면을 되돌려 쓰지 않게
  const loaded = tabs !== null;
  // 그리기 전에 한다: 켜진 탭의 이름이 잠깐 바뀌었다 돌아오지 않게
  useLayoutEffect(() => {
    if (!o.enabled || !loaded || !active) return;
    const all = tabStore().tabs ?? [];
    const jump = jumpTo(all, active, storedHash(location.hash));
    const cur = all.find((x) => x.id === (jump ?? active));
    if (!cur) return;
    if (jump) setActiveTab(jump);
    if (cur.hash !== storedHash(location.hash) || cur.title !== o.title) goTab(cur.id, location.hash, o.title).catch(fail);
    const was = history.state as { ottoTab?: string } | null;
    if (was?.ottoTab !== cur.id) history.replaceState({ ...was, ottoTab: cur.id }, "");
  }, [o.enabled, loaded, active, o.route, o.title, fail]);

  // 겹친 탭은 닫는다. 이 창이 탭을 읽었을 때와 켜진 탭을 바꿨을 때만 본다 — 다른 창이 막 `+` 로 연 탭을 이 창이 닫지 않게
  useEffect(() => {
    if (!o.enabled || !loaded || !active) return;
    const all = tabStore().tabs ?? [];
    if (!all.some((x) => x.id === active)) return;
    // 처음 읽었을 때는 이 창에서 `+` 를 누른 적이 없으니 OTTO 탭도 하나만
    const pair = tidied.current;
    tidied.current = true;
    for (const id of extraTabs(all, active, pair)) closeTab(id).catch(fail);
  }, [o.enabled, loaded, active, fail]);

  useEffect(() => {
    if (!o.enabled) return;
    const onPop = (e: PopStateEvent) => {
      const id = (e.state as { ottoTab?: string } | null)?.ottoTab;
      if (id && tabStore().tabs?.some((x) => x.id === id)) setActiveTab(id);
    };
    const onClick = (e: MouseEvent) => {
      if (!wantsNewTab(e, isMac())) return;
      const a = (e.target as Element | null)?.closest?.("a[href]:not([data-tab-link])");
      const hash = a?.getAttribute("href") ?? "";
      if (!hash.startsWith("#/")) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      // 이미 열린 화면은 둘로 늘리지 않고 그리로 간다
      if (tabStore().tabs?.some((x) => screenKey(x.hash) === screenKey(hash))) location.hash = hash;
      else openTab(hash, { after: tabStore().active }).done.catch(fail);
    };
    window.addEventListener("popstate", onPop);
    document.addEventListener("click", onClick, true);
    document.addEventListener("auxclick", onClick, true);
    return () => {
      window.removeEventListener("popstate", onPop);
      document.removeEventListener("click", onClick, true);
      document.removeEventListener("auxclick", onClick, true);
    };
  }, [o.enabled, fail]);

  return { tabs: tabs ?? [], active, select, add, close };
}
