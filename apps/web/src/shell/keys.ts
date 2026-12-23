// 단축키(O-38) — 마우스 없이 쓰기. 한 곳(이 파일)에서 열쇠를 읽고, 자리마다 목록(J/K)·「새로」(N)·옆 세션([ ])을 등록한다.
//   가기: G 다음 글자(1.2초 안) — C 대화 · O 오늘 · P 계획 · R 기록 · E 심부름 · W 작업실 · L 들은 것 · T 도구 · I 알림함.
//   어디서나: ? 단축키 표 · J/K 목록 아래·위 · Enter 고른 줄 열기 · Esc 덮개 닫기 → 글칸 벗어나기 → 한 단계 뒤로 · / OTTO 줄 · N 새로 · [ ] 옆 세션 · V 말로 조작 켜기·끄기(O-43). ⌘K 는 찾기(otto/find.tsx) 그대로.
// 열쇠는 물리 자리(KeyboardEvent.code)로 읽는다 — 한글 입력기가 켜져 있으면 e.key 가 「ㅎ」라서.
// 글칸(input·textarea·select·contenteditable)과 터미널(.xterm) 안, ⌘·Ctrl·Alt 와 함께, 한글 조합 중에는 받지 않는다(Esc 만 글칸을 벗어나게 한다).
// 다른 Esc(세션 입력칸 중지·슬래시 목록 닫기·시트·찾기·세션 바꾸기)는 먼저 돌고, preventDefault 했거나 덮개가 떠 있으면 손대지 않는다.
// DOM 을 직접 읽는 곳은 domKeyEnv 하나 — 나머지(열쇠 이름·차례·판단)는 순수라 시험이 DOM 없이 본다(keys.test.ts).
import { t } from "../i18n.ts";
import type { TabId } from "../nav.ts";
import { raiseLine } from "./line-events.ts";

// ── 열쇠 이름 ─────────────────────────────

/** G 를 누른 뒤 다음 글자를 기다리는 시간 */
export const SEQ_MS = 1200;

/** 가기 표: G 다음 글자 → 자리 또는 주소. 도구(#/tools)는 O-39 */
export type GoTarget = { tab: TabId } | { hash: string };
export const GO_KEYS: { key: string; label: string; to: GoTarget }[] = [
  { key: "c", get label() { return t("shell.talk"); }, to: { hash: "#/otto" } },
  { key: "o", get label() { return t("shell.tabToday"); }, to: { tab: "today" } },
  { key: "p", get label() { return t("shell.tabPlan"); }, to: { tab: "plan" } },
  { key: "r", get label() { return t("shell.tabRecords"); }, to: { tab: "records" } },
  { key: "e", get label() { return t("shell.tabErrands"); }, to: { tab: "errands" } },
  { key: "w", get label() { return t("shell.tabWorkshop"); }, to: { tab: "workshop" } },
  { key: "l", get label() { return t("shell.tabHeard"); }, to: { tab: "heard" } },
  { key: "t", get label() { return t("shell.tools"); }, to: { hash: "#/tools" } },
  { key: "i", get label() { return t("shell.inbox"); }, to: { hash: "#/inbox" } },
];
const GO_OF = new Map(GO_KEYS.map((g) => [g.key, g.to]));

/** 자리 → 「G O」 꼴(목차 단 title·표) */
export function goKeyOf(tab: TabId | string): string | null {
  const g = GO_KEYS.find((x) => ("tab" in x.to ? x.to.tab === tab : x.to.hash === tab));
  return g ? `G ${g.key.toUpperCase()}` : null;
}

export interface KeyLike {
  code: string;
  key: string;
  shiftKey: boolean;
  altKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  isComposing?: boolean;
  keyCode?: number;
}

/**
 * 물리 자리 → 열쇠 이름. 글자 a~z · "/" · "?"(Shift+/) · "[" · "]" · "enter" · "escape". 받지 않는 열쇠는 null.
 * Shift 는 ? 에만 — Shift+J 같은 것은 받지 않는다. ⌘·Ctrl·Alt 가 눌려 있으면 null.
 */
export function keyName(e: KeyLike): string | null {
  if (e.metaKey || e.ctrlKey || e.altKey) return null;
  if (e.code === "Escape" || e.key === "Escape") return e.shiftKey ? null : "escape";
  if (e.code === "Slash") return e.shiftKey ? "?" : "/";
  if (e.shiftKey) return null;
  const m = /^Key([A-Z])$/.exec(e.code);
  if (m) return m[1]!.toLowerCase();
  if (e.code === "BracketLeft") return "[";
  if (e.code === "BracketRight") return "]";
  if (e.code === "Enter" || e.code === "NumpadEnter") return "enter";
  return null;
}

// ── 어디서 받나 ─────────────────────────────

/** closest 만 있으면 되는 꼴(시험의 가짜 요소도 이것만 흉내 낸다) */
export interface ElLike {
  closest(sel: string): unknown;
  isContentEditable?: boolean;
  tagName?: string;
  getAttribute?(name: string): string | null;
}

/** 글자를 넣는 칸(이 안에서는 단축키를 받지 않는다). 체크·단추 꼴 input 은 글칸이 아니다 */
const EDITABLE = 'textarea, select, [contenteditable=""], [contenteditable="true"], [contenteditable="plaintext-only"]';
const NOT_TEXT = new Set(["checkbox", "radio", "button", "submit", "reset", "range", "color", "file", "image"]);
export function isEditable(t: ElLike | null | undefined): boolean {
  if (!t || typeof t.closest !== "function") return false;
  if (t.isContentEditable) return true;
  if (t.closest(EDITABLE)) return true;
  const input = t.closest("input") as ElLike | null;
  if (!input) return false;
  const type = (input.getAttribute?.("type") ?? "text").toLowerCase();
  return !NOT_TEXT.has(type);
}

/** 터미널(xterm) 안 — 모든 열쇠는 셸 것 */
export const inTerminal = (t: ElLike | null | undefined): boolean => !!t && typeof t.closest === "function" && !!t.closest(".xterm");

/** 떠 있는 덮개(이것이 있으면 Esc 는 덮개가 닫고, 다른 열쇠는 받지 않는다). 폰 대화 시트의 peek 은 덮개가 아니다(aria-modal 없음) */
export const OVERLAY_SELECTOR = '[aria-modal="true"], dialog[open], [role="alertdialog"], .ccs-switch-pop, .lightbox, .shv__pick';

// ── 판단(순수) ─────────────────────────────

export type KeyCommand =
  | { type: "pending" }
  | { type: "cancel" }
  | { type: "go"; to: GoTarget }
  | { type: "sheet" }
  | { type: "move"; by: 1 | -1 }
  | { type: "open" }
  | { type: "line" }
  | { type: "new" }
  | { type: "session"; by: 1 | -1 }
  | { type: "voice" }
  | { type: "escape" };

/** 열쇠 하나 → 할 일. gAt = G 를 누른 때(기다리는 중이 아니면 null). 다음 gAt 도 돌려준다 */
export function decide(key: string, gAt: number | null, now: number): { cmd: KeyCommand | null; gAt: number | null } {
  if (gAt !== null && now - gAt <= SEQ_MS) {
    const to = GO_OF.get(key);
    if (to) return { cmd: { type: "go", to }, gAt: null };
    // G 뒤 다른 열쇠: 기다림만 끝낸다(그 열쇠는 쓰지 않는다 — G 다음 J 가 줄을 옮기면 헷갈려서)
    return { cmd: { type: "cancel" }, gAt: null };
  }
  switch (key) {
    case "g":
      return { cmd: { type: "pending" }, gAt: now };
    case "?":
      return { cmd: { type: "sheet" }, gAt: null };
    case "j":
      return { cmd: { type: "move", by: 1 }, gAt: null };
    case "k":
      return { cmd: { type: "move", by: -1 }, gAt: null };
    case "enter":
      return { cmd: { type: "open" }, gAt: null };
    case "/":
      return { cmd: { type: "line" }, gAt: null };
    case "n":
      return { cmd: { type: "new" }, gAt: null };
    case "[":
      return { cmd: { type: "session", by: -1 }, gAt: null };
    case "]":
      return { cmd: { type: "session", by: 1 }, gAt: null };
    case "v":
      return { cmd: { type: "voice" }, gAt: null };
    case "escape":
      return { cmd: { type: "escape" }, gAt: null };
    default:
      return { cmd: null, gAt: null };
  }
}

// ── 등록(자리마다) ─────────────────────────────

/** J/K 목록 하나: 그릇과 줄 고르개. open = Enter 로 누를 줄 안 요소(없으면 줄이 a·button 이면 그것, 아니면 줄 안 첫 a·button) */
export interface KeyList {
  el: () => HTMLElement | null;
  items: string;
  open?: string;
}
export type KeyActionName = "new" | "prevSession" | "nextSession";

const lists = new Set<KeyList>();
const actions = new Map<KeyActionName, (() => void)[]>();

export function registerList(l: KeyList): () => void {
  lists.add(l);
  return () => void lists.delete(l);
}
/** 같은 이름이 여럿이면 나중에 등록한 것(더 깊은 화면)이 받는다 */
export function registerAction(name: KeyActionName, fn: () => void): () => void {
  const stack = actions.get(name) ?? [];
  actions.set(name, [...stack, fn]);
  return () => actions.set(name, (actions.get(name) ?? []).filter((f) => f !== fn));
}
export const actionOf = (name: KeyActionName): (() => void) | null => actions.get(name)?.at(-1) ?? null;
export const registeredLists = (): KeyList[] => [...lists];

/** 줄 옮기기(순수): 지금 줄 번호(없으면 -1) → 다음 번호. 끝에서 돌지 않는다. 줄이 없으면 null */
export function stepIndex(cur: number, n: number, by: 1 | -1): number | null {
  if (n <= 0) return null;
  if (cur < 0) return by > 0 ? 0 : n - 1;
  return Math.max(0, Math.min(n - 1, cur + by));
}

// ── 받기 ─────────────────────────────

/** 받는 쪽이 하는 일(App 이 넘긴다) + DOM 읽기(domKeyEnv). 시험은 가짜로 넣는다 */
export interface KeyEnv {
  now(): number;
  go(to: GoTarget): void;
  /** 한 단계 뒤로(뒤로 갈 데가 없으면 false) */
  back(): boolean;
  /** 단축키 표 */
  sheetOpen(): boolean;
  setSheet(open: boolean): void;
  /** G… 표시 */
  setPending(on: boolean): void;
  /** 덮개(시트·찾기·사진 크게 보기 등)가 떠 있나 — 단축키 표는 빼고 */
  overlayOpen(): boolean;
  /** 열쇠를 받은 요소가 덮개 안인가 */
  inOverlay(t: ElLike | null): boolean;
  /** 초점 요소에서 벗어나기(글칸 — 글은 그대로) */
  blur(t: ElLike | null): void;
  /** J/K: by 만큼 옮김 — 옮겼으면 true */
  move(by: 1 | -1): boolean;
  /** Enter: 고른 줄 열기 — 열었으면 true(줄이 a·button 이면 브라우저가 열므로 false) */
  open(): boolean;
  /** / : OTTO 줄(세션 화면은 지시 칸)에 초점 */
  focusLine(): boolean;
  /** N 의 등록이 없을 때(자리마다 기본) */
  fallbackNew(): boolean;
  /** V: 말로 조작 켜기·끄기(O-43) — 못 쓰는 브라우저면 false */
  voice(): boolean;
}

export interface KeyEventLike extends KeyLike {
  target: unknown;
  defaultPrevented: boolean;
  preventDefault(): void;
}

/** 한 번 만들어 window keydown 에 단다. 돌려준 함수가 처리했으면 preventDefault 를 부른다 */
export function createKeymap(env: KeyEnv): (e: KeyEventLike) => void {
  let gAt: number | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const stopPending = () => {
    gAt = null;
    if (timer) clearTimeout(timer);
    timer = null;
    env.setPending(false);
  };
  return (e) => {
    if (e.defaultPrevented) return;
    // 한글 조합 중(isComposing)은 입력기 것. keyCode 229 는 글칸 안에서만 생기고 글칸은 아래에서 거르므로 따로 보지 않는다
    // (가설: macOS 한글 입력기에서 글칸 밖 keydown 이 229 로 오면 그것까지 버리면 단축키가 아예 안 먹는다)
    if (e.isComposing) return;
    const t = (e.target ?? null) as ElLike | null;
    if (inTerminal(t)) return;
    const name = keyName(e);
    if (!name) return;
    const editable = isEditable(t);

    if (name === "escape") {
      if (gAt !== null) {
        stopPending();
        e.preventDefault();
        return;
      }
      if (env.sheetOpen()) {
        env.setSheet(false);
        e.preventDefault();
        return;
      }
      // 덮개 안·덮개가 떠 있으면 그 덮개가 닫는다(Sheet·찾기·사진·세션 바꾸기 — 각자 window·dialog Esc)
      if (env.inOverlay(t) || env.overlayOpen()) return;
      if (editable) {
        env.blur(t);
        e.preventDefault();
        return;
      }
      if (env.back()) e.preventDefault();
      return;
    }

    if (editable) return;
    if (env.sheetOpen()) {
      if (name === "?") {
        env.setSheet(false);
        e.preventDefault();
      }
      return;
    }
    if (env.overlayOpen()) return;

    const now = env.now();
    // 기다림이 지났으면 표시를 끈다(타이머보다 열쇠가 먼저 올 때)
    if (gAt !== null && now - gAt > SEQ_MS) stopPending();
    const r = decide(name, gAt, now);
    const cmd = r.cmd;
    if (!cmd) return;
    if (cmd.type === "pending") {
      if (timer) clearTimeout(timer);
      gAt = r.gAt;
      env.setPending(true);
      timer = setTimeout(stopPending, SEQ_MS);
      e.preventDefault();
      return;
    }
    if (gAt !== null) stopPending();
    let done = true;
    switch (cmd.type) {
      case "cancel":
        break;
      case "go":
        env.go(cmd.to);
        break;
      case "sheet":
        env.setSheet(true);
        break;
      case "move":
        done = env.move(cmd.by);
        break;
      case "open":
        done = env.open();
        break;
      case "line":
        done = env.focusLine();
        break;
      case "new": {
        const f = actionOf("new");
        if (f) f();
        else done = env.fallbackNew();
        break;
      }
      case "session": {
        const f = actionOf(cmd.by > 0 ? "nextSession" : "prevSession");
        if (f) f();
        else done = false;
        break;
      }
      case "voice":
        done = env.voice();
        break;
      case "escape":
        break;
    }
    if (done) e.preventDefault();
  };
}

// ── DOM 쪽(브라우저에서만) ─────────────────────────────

const visible = (el: Element): boolean => el.getClientRects().length > 0;
const FOCUSABLE = "a[href], button, input, select, textarea, [tabindex]";

/** 지금 J/K 가 움직일 목록: 초점이 든 목록, 없으면 화면에 보이는 목록 중 문서 앞의 것 */
export function activeList(active: Element | null): { list: KeyList; el: HTMLElement; items: HTMLElement[] } | null {
  const shown = registeredLists()
    .map((list) => ({ list, el: list.el() }))
    .filter((x): x is { list: KeyList; el: HTMLElement } => !!x.el && x.el.isConnected && visible(x.el))
    .sort((a, b) => (a.el.compareDocumentPosition(b.el) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
  const pick = (active && shown.find((x) => x.el.contains(active))) || shown.find((x) => itemsOf(x.el, x.list).length > 0);
  return pick ? { ...pick, items: itemsOf(pick.el, pick.list) } : null;
}
const itemsOf = (el: HTMLElement, l: KeyList): HTMLElement[] => [...el.querySelectorAll<HTMLElement>(l.items)].filter(visible);

/** 줄에 초점(줄 자체 — 초점을 못 받는 줄은 tabindex=-1). 화면 안으로 굴린다 */
export function focusRow(el: HTMLElement): void {
  if (!el.matches(FOCUSABLE)) el.setAttribute("tabindex", "-1");
  el.focus({ preventScroll: true });
  el.scrollIntoView({ block: "nearest" });
}

/** OTTO 줄(보이는 것) → 없으면 세션 지시 칸 */
const LINE_SELECTORS = ["textarea.shell-line__input", ".ccs-composer textarea"];

export function domKeyEnv(p: { go(to: GoTarget): void; back(): boolean; sheetOpen(): boolean; setSheet(open: boolean): void; setPending(on: boolean): void; fallbackNew(): boolean; voice(): boolean }): KeyEnv {
  return {
    ...p,
    now: () => Date.now(),
    overlayOpen: () => [...document.querySelectorAll(OVERLAY_SELECTOR)].some((el) => !el.closest(".keysheet") && !el.closest('[aria-hidden="true"]')),
    inOverlay: (t) => !!t && typeof t.closest === "function" && !!(t.closest(OVERLAY_SELECTOR) as Element | null),
    blur: (t) => (t as unknown as HTMLElement | null)?.blur?.(),
    move: (by) => {
      const a = activeList(document.activeElement);
      if (!a) return false;
      const cur = a.items.findIndex((it) => it === document.activeElement || it.contains(document.activeElement));
      const at = stepIndex(cur, a.items.length, by);
      if (at === null) return false;
      focusRow(a.items[at]!);
      return true;
    },
    open: () => {
      const active = document.activeElement as HTMLElement | null;
      const a = activeList(active);
      if (!a || !active) return false;
      const row = a.items.find((it) => it === active || it.contains(active));
      // 줄 자체가 아닌 줄 안 단추에 초점이 있으면 브라우저 기본(그 단추)
      if (!row || row !== active) return false;
      if (row.matches("a[href], button")) return false;
      const target = (a.list.open ? row.querySelector<HTMLElement>(a.list.open) : null) ?? row.querySelector<HTMLElement>("a[href], button");
      if (!target) return false;
      target.click();
      return true;
    },
    focusLine: () => {
      for (const sel of LINE_SELECTORS) {
        const el = [...document.querySelectorAll<HTMLElement>(sel)].find(visible);
        if (el) {
          el.focus();
          return true;
        }
      }
      // OTTO 줄이 없는 자리(ASIDE · WORK · LIVE · TOOL — O-107): 대화 시트를 열고 그 줄에 초점
      return raiseLine();
    },
  };
}

/** 단축키 표 열기(⌘K 「단축키」·설정) — KeyLayer 가 듣는다 */
export const KEYSHEET_EVENT = "otto:keysheet";
export const openKeySheet = (): void => void window.dispatchEvent(new Event(KEYSHEET_EVENT));

/** 키보드가 있을 법한 기기(마우스·트랙패드). 손가락만 쓰는 폰은 단축키 안내를 숨긴다 */
export const keyboardLike = (): boolean => typeof matchMedia !== "undefined" && matchMedia("(any-hover: hover)").matches;

// ── 표(? 로 여는 단축키 표) ─────────────────────────────

export interface SheetRow {
  keys: string[];
  label: string;
}
export function sheetGroups(findKey: string, voice = false): { title: string; rows: SheetRow[] }[] {
  return [
    { title: t("shell.keysGo"), rows: GO_KEYS.map((g) => ({ keys: ["G", g.key.toUpperCase()], label: g.label })) },
    {
      title: t("shell.keysList"),
      rows: [
        { keys: ["J"], label: t("shell.keysDown") },
        { keys: ["K"], label: t("shell.keysUp") },
        { keys: ["Enter"], label: t("shell.keysOpen") },
        { keys: ["Esc"], label: t("shell.keysEsc") },
      ],
    },
    {
      title: t("shell.keysAnywhere"),
      rows: [
        { keys: ["/"], label: t("shell.keysLine") },
        { keys: ["N"], label: t("shell.keysNew") },
        { keys: ["[", "]"], label: t("shell.keysPrevNext") },
        ...(voice ? [{ keys: ["V"], label: t("shell.keysVoice") }] : []),
        { keys: [findKey], label: t("shell.keysFind") },
        { keys: ["?"], label: t("shell.keysThis") },
      ],
    },
  ];
}
