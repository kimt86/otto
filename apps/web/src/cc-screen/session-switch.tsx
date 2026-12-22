// 세션 바꾸기 — 2026-12-10 사용자 「다른 프로젝트 세션으로 이동하려면 프로젝트 클릭 → 세션 클릭 2단계라 불편해」.
// 세션 화면 머리의 프로젝트·세션 이름을 누르면(넓은 화면은 ⌘K / Ctrl+K 도) 모든 프로젝트의 세션이 한 목록에 뜬다. 한 번 누르면 그 세션으로.
//   폰: 시트(full). 넓은 화면: 이름 아래 팝오버(--paper-raised, --lift-desk).
//   줄: 상태 점(승인 기다림·오류 인주 · 도는 중 먹 숨쉬기 · 쉬는 중 ink-3 · 끝 빈 점) + 세션 이름 + 언제, 아래 mono caption 「프로젝트 · 마지막 한 줄」.
//   차례: 질문·승인 카드를 기다리는 세션 먼저(줄 강조 + 「질문」·「승인」 낱말 — asking.tsx, O-68), 그다음 최근에 움직인 것부터.
//   자료: 찾기 글자가 없으면 GET /api/cc/sessions/recent(끝나지 않은 것 + 7일 안에 바뀐 것, 최근 50) + App 의 목록,
//   글자가 있으면 같은 API 의 ?q= 로 전체(2,224개 — 숨긴 것·오래된 것 포함)에서 찾는다(250ms 쉬고 묻는다).
import { serviceShort } from "@otto/shared/agents";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import { api, AuthError, type CcSession } from "../api.ts";
import { workspaceName } from "@otto/shared/workspace";
import { Sheet } from "../design/index.ts";
import { isFindKey } from "../otto/find.tsx";
import { sessionHash, sessionKey } from "../sessions.tsx";
import { lastLineOf, shortAgo } from "./cc-home-model.ts";
import { matchesQuery } from "./list-model.ts";
import { sessionOwnTitle } from "./session-header.tsx";
import { t, useT } from "../i18n.ts";
import { RunRing, runHl } from "../running.tsx";
import { AskMark, askHl, askingOf, useAsking, type AskKind, type AskKinds } from "../asking.tsx";
import "./session-switch.css";

/** 상태 점(사실만 — O-30): ask = 승인·질문 카드 기다림 · error = 오류 · working = 일하는 중 · rest = 쉬는 중 · ended = 끝 */
export type SwitchMark = "ask" | "error" | "working" | "rest" | "ended";
export const MARK_WORD: Record<SwitchMark, string> = {
  get ask() { return t("session.sessionSwitchMarkAsk"); },
  get error() { return t("session.sessionSwitchMarkError"); },
  get working() { return t("session.sessionSwitchMarkWorking"); },
  get rest() { return t("session.sessionSwitchMarkRest"); },
  get ended() { return t("session.sessionSwitchMarkEnded"); },
};

export interface SwitchRow {
  key: string;
  href: string;
  title: string;
  project: string;
  /** 서비스 표지(「Claude」·「Antigravity」 — O-58) */
  svc: string;
  last: string;
  when: string;
  mark: SwitchMark;
  /** 질문·승인 카드를 기다림(asking.tsx — 줄 강조 + 낱말 표) */
  asking: AskKind | null;
  current: boolean;
}

/** 보일 줄 수 */
export const SWITCH_LIMIT = 50;

export function markOf(s: CcSession, pending: number): SwitchMark {
  if (pending > 0 || s.state === "needs_attention") return "ask";
  if (s.state === "error") return "error";
  if (s.state === "working") return "working";
  if (s.state === "ended") return "ended";
  return "rest";
}

const atOf = (s: CcSession) => Date.parse(s.updatedAt ?? s.stateAt) || 0;

/**
 * 세션 바꾸기 줄(순수). listed = App 이 읽어 둔 목록(상태가 더 새로움), found = /recent 답(아직 없으면 null).
 * 글자가 있으면 listed 는 그 글자에 맞는 것만 더한다. 같은 세션은 한 번(listed 쪽 값).
 */
export function switchRows(listed: CcSession[], found: CcSession[] | null, pendingBySession: Map<string, number>, now: number, query: string, current: string | null, kinds: AskKinds = new Map()): SwitchRow[] {
  const q = query.trim();
  const pool = new Map<string, CcSession>();
  for (const s of found ?? []) pool.set(sessionKey(s), s);
  for (const s of listed) if (!q || matchesQuery(s, q)) pool.set(sessionKey(s), s);
  const rows = [...pool.values()].map((s) => {
    const pending = pendingBySession.get(sessionKey(s)) ?? 0;
    return { s, mark: markOf(s, pending), asking: askingOf(s, kinds) ?? (pending > 0 ? ("approval" as const) : null) };
  });
  // 질문·승인 카드를 기다리는 세션 맨 위(O-68), 그다음 최근에 움직인 것부터
  rows.sort((a, b) => (a.asking ? 0 : 1) - (b.asking ? 0 : 1) || atOf(b.s) - atOf(a.s));
  return rows.slice(0, SWITCH_LIMIT).map(({ s, mark, asking }) => ({
    key: sessionKey(s),
    href: sessionHash(s),
    title: sessionOwnTitle(s),
    project: workspaceName(s),
    svc: serviceShort(s.agent),
    last: lastLineOf(s),
    when: shortAgo(s.updatedAt ?? s.stateAt, now),
    mark,
    asking,
    current: sessionKey(s) === current,
  }));
}

/**
 * ⌘K / Ctrl+K 로 열기(넓은 화면 세션 화면). 앱 전체 ⌘K 는 「무엇이든 찾기」(otto/find.tsx)라, 세션 화면에서는 이것이 먼저 받고
 * 찾기는 열지 않는다(window 잡기 단계 + stopImmediatePropagation — App 의 같은 window 듣기보다 먼저 돈다).
 * 같은 규칙(isFindKey): 터미널 안 Ctrl+K 는 셸 것. 찾기 창(dialog)이 이미 떠 있으면 손대지 않는다(App 이 닫는다).
 */
export function useSwitchKey(enabled: boolean, open: () => void) {
  const ref = useRef(open);
  ref.current = open;
  useEffect(() => {
    if (!enabled) return;
    const on = (e: globalThis.KeyboardEvent) => {
      if (!isFindKey(e, e.target as Element | null)) return;
      if (document.querySelector("dialog[open]")) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      ref.current();
    };
    window.addEventListener("keydown", on, true);
    return () => window.removeEventListener("keydown", on, true);
  }, [enabled]);
}

/** /recent 를 읽는다: 열릴 때 한 번, 글자가 바뀌면 250ms 쉬고. 늦게 온 옛 답은 버린다 */
function useFound(open: boolean, query: string, onError: (e: unknown) => void): { found: CcSession[] | null; busy: boolean } {
  const [state, setState] = useState<{ q: string; list: CcSession[] } | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!open) return;
    const q = query.trim();
    let off = false;
    const t = setTimeout(
      () => {
        setBusy(true);
        api.ccSessionsRecent(q).then(
          (r) => {
            if (off) return;
            setState({ q, list: r.sessions });
            setBusy(false);
          },
          (e) => {
            if (off) return;
            setBusy(false);
            if (e instanceof AuthError) onError(e);
          },
        );
      },
      q ? 250 : 0,
    );
    return () => {
      off = true;
      clearTimeout(t);
    };
  }, [open, query, onError]);
  // 지금 글자에 맞는 답만 쓴다(글자를 바꾸는 사이에는 App 목록에서 맞는 것만)
  return { found: state && state.q === query.trim() ? state.list : null, busy };
}

export function SessionSwitch({
  open,
  narrow,
  current,
  sessions,
  pendingBySession,
  now,
  onClose,
  onError,
}: {
  open: boolean;
  /** 폰: 시트, 그 밖: 팝오버 */
  narrow: boolean;
  /** 지금 세션 키 「host/sessionId」 */
  current: string | null;
  sessions: CcSession[];
  pendingBySession: Map<string, number>;
  now: number;
  onClose: () => void;
  onError: (e: unknown) => void;
}) {
  const t = useT();
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const { found, busy } = useFound(open, query, onError);
  const { kinds } = useAsking();
  const rows = useMemo(() => switchRows(sessions, found, pendingBySession, now, query, current, kinds), [sessions, found, pendingBySession, now, query, current, kinds]);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  useEffect(() => {
    if (!open) return;
    setQuery("");
    setActive(0);
  }, [open]);
  useEffect(() => setActive(0), [query]);
  // 폰은 자판이 화면을 가리지 않게 바로 초점을 주지 않는다(찾기 칸을 누르면 자판). 넓은 화면은 팝오버가 보이게 된 뒤 찾기 칸에
  // (SwitchPopover 가 자리를 재기 전에는 visibility: hidden 이라 그때 focus() 는 아무 일도 안 한다 — 2026-12-11 ⌘K 뒤 글자·화살표가 안 먹던 까닭)
  useEffect(() => {
    list.current?.querySelector<HTMLElement>(`[data-i="${active}"]`)?.scrollIntoView?.({ block: "nearest" });
  }, [active]);

  const go = (r: SwitchRow | undefined) => {
    if (!r) return;
    onClose();
    if (!r.current) location.hash = r.href;
  };
  /** 목록 키(↑↓ Enter Esc). 받았으면 true */
  const nav = (key: string): boolean => {
    if (key === "ArrowDown") setActive((i) => Math.min(rows.length - 1, i + 1));
    else if (key === "ArrowUp") setActive((i) => Math.max(0, i - 1));
    else if (key === "Enter") go(rows[active]);
    else if (key === "Escape") onClose();
    else return false;
    return true;
  };
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
    if (nav(e.key)) e.preventDefault();
  };

  const q = query.trim();
  const note = rows.length === 0 ? (found === null || busy ? t("session.sessionSwitchFinding") : q ? t("session.sessionSwitchNoMatch", { q }) : t("session.sessionSwitchNoRecent")) : q ? t("session.sessionSwitchFound", { n: `${rows.length}${rows.length >= SWITCH_LIMIT ? "+" : ""}` }) : t("session.sessionSwitchRecent");
  const body = (
    <div className="ccs-switch">
      <input
        ref={input}
        className="ccs-switch__find"
        type="search"
        placeholder={t("session.sessionSwitchPlaceholder")}
        aria-label={t("session.sessionSwitchFindAria")}
        aria-controls="ccs-switch-list"
        aria-activedescendant={rows[active] ? `ccs-switch-${active}` : undefined}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={onKey}
        enterKeyHint="go"
        autoComplete="off"
        spellCheck={false}
      />
      <p className="ccs-switch__note t-caption" aria-live="polite">
        {note}
      </p>
      <ul className="ccs-switch__list" id="ccs-switch-list" role="listbox" aria-label={t("session.sessionSwitchListAria")} ref={list}>
        {rows.map((r, i) => (
          <li key={r.key} role="option" id={`ccs-switch-${i}`} aria-selected={i === active} aria-current={r.current ? "page" : undefined} data-i={i} className={`${askHl(r.asking)}${runHl(!r.asking && r.mark === "working")}`.trim() || undefined}>
            <a
              className={`ccs-switch__row${i === active ? " ccs-switch__row--on" : ""}${r.current ? " ccs-switch__row--now" : ""}`}
              href={r.href}
              tabIndex={-1}
              onMouseEnter={() => setActive(i)}
              onClick={(e) => {
                e.preventDefault();
                go(r);
              }}
            >
              {r.mark === "working" && !r.asking ? <RunRing size={13} label={MARK_WORD.working} className="ccs-switch__ring" /> : <span className={`ccs-switch__dot ccs-switch__dot--${r.mark}`} role="img" aria-label={MARK_WORD[r.mark]} />}
              <span className="ccs-switch__title">{r.title}</span>
              {r.asking ? <AskMark kind={r.asking} className="ccs-switch__ask" /> : <span className="ccs-switch__when">{r.current ? t("session.sessionSwitchNow") : r.when}</span>}
              <span className="ccs-switch__last">
                <span className="svc-tag">{r.svc}</span>
                {" · "}
                {r.project && <span className="ccs-switch__proj">{r.project}</span>}
                {r.project && " · "}
                {r.last}
              </span>
            </a>
          </li>
        ))}
      </ul>
    </div>
  );

  if (narrow)
    return (
      <Sheet open={open} onClose={onClose} eyebrow={t("session.sessionSwitchEyebrow")} title={t("session.sessionSwitchTitle")} detent="full" within>
        {body}
      </Sheet>
    );
  return open ? (
    <SwitchPopover onClose={onClose} input={input} onNav={nav}>
      {body}
    </SwitchPopover>
  ) : null;
}

/** 넓은 화면 팝오버: 머리 세션 이름 바로 아래(body 에 붙임). 바깥을 누르거나 Esc 로 닫는다 */
function SwitchPopover({
  onClose,
  input,
  onNav,
  children,
}: {
  onClose: () => void;
  /** 찾기 칸 — 보이게 되면 초점을 준다 */
  input: RefObject<HTMLInputElement | null>;
  /** 초점이 찾기 칸 밖일 때 ↑↓ Enter 를 넘긴다(받았으면 true) */
  onNav: (key: string) => boolean;
  children: ReactNode;
}) {
  const t = useT();
  const box = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState<{ left: number; top: number } | null>(null);
  useLayoutEffect(() => {
    // 넓은 화면 머리의 이름 묶음은 display: contents 라 상자가 없다(재면 0) — 이름 단추(h1 안)를 잰다
    const a = (document.querySelector("h1 .ccs-head__switch") ?? document.querySelector("[data-switch-anchor]"))?.getBoundingClientRect();
    setAt(a ? { left: Math.max(12, a.left - 12), top: a.bottom + 8 } : { left: 24, top: 96 });
  }, []);
  // 자리를 잰 뒤(보이게 된 뒤)에 초점 — 숨긴(visibility: hidden) 칸에는 focus() 가 먹지 않는다
  const shown = at !== null;
  useLayoutEffect(() => {
    if (shown) input.current?.focus();
  }, [shown, input]);
  const navRef = useRef(onNav);
  navRef.current = onNav;
  // 초점이 팝오버 밖(본문·작성 칸·터미널)에 남아 있어도 키보드로 쓰게: 잡기 단계에서 먼저 받아
  // ↑↓ Enter 는 목록으로, 글자는 찾기 칸으로 초점을 옮겨 그대로 들어가게 한다(keydown 중 초점을 옮기면 그 글자는 새 칸에 들어간다)
  useEffect(() => {
    const steer = (e: globalThis.KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229) return;
      const target = e.target as Node | null;
      if (target && box.current?.contains(target)) return;
      if (e.key === "ArrowDown" || e.key === "ArrowUp" || e.key === "Enter") {
        e.preventDefault();
        e.stopImmediatePropagation();
        input.current?.focus();
        navRef.current(e.key);
      } else if (e.key.length === 1 && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.stopImmediatePropagation();
        input.current?.focus();
      }
    };
    window.addEventListener("keydown", steer, true);
    return () => window.removeEventListener("keydown", steer, true);
  }, [input]);
  useEffect(() => {
    const down = (e: PointerEvent) => {
      const target = e.target as Node;
      if (box.current?.contains(target)) return;
      // 이름을 다시 누르면 머리 단추가 닫는다(여기서 닫으면 바로 다시 열린다)
      if ((target as Element).closest?.(".ccs-head__switch")) return;
      onClose();
    };
    const key = (e: globalThis.KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("pointerdown", down);
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("pointerdown", down);
      window.removeEventListener("keydown", key);
    };
  }, [onClose]);
  const pop = (
    <div className="ccs-switch-pop" role="dialog" aria-label={t("session.sessionSwitchEyebrow")} ref={box} style={at ? { left: at.left, top: at.top } : { visibility: "hidden" }}>
      {children}
    </div>
  );
  // body 로 옮긴다 — 세션 판(Stage)·물러난 뒤 화면(.d-behind)의 transform 안에서는 position: fixed 가 화면이 아니라 판을 기준으로 잡혀 엉뚱한 자리에 떴다
  return typeof document === "undefined" ? pop : createPortal(pop, document.body);
}
