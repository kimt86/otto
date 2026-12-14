// 데스크 — docs/design.md §4.2. OTTO 줄(48px)과 자리 줄(40px)이 한 장으로 화면 아래에 떠 있다(폰).
// 넓은 화면은 OTTO 여백 단 맨 아래에 OTTO 줄만(DeskDock).
// 상태: idle · writing(뜻 칩 줄 「적기 · 할 일 · 묻기 · 시키기」, 기록 자리면 갈래 미리보기) · listening(받아쓰기) · receipt(영수증 6초) · countdown(시키기 5초 셈).
// 폰에서 자리 줄은 스크롤로 접지 않는다(O-46 — 어느 스크롤 위치에서도 여섯 자리로 1탭). 쓰는 중·받아쓰는 중에만 그 자리에 뜻 칩 줄이 온다(deskUnder).
// 폰 OTTO 줄의 왼쪽 OTTO 점은 「나와 OTTO」 시트를 여는 44×44 단추(연결 끊김·확인할 것 표시를 단다), 마이크 왼쪽에 말로 조작 켜기(O-46).
import { Fragment, useEffect, useId, useLayoutEffect, useRef, useSyncExternalStore, type FormEvent, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { applySaid, dictation, startSpot, type Spot } from "../dictate.ts";
import { setFieldValue } from "../dictate-button.tsx";
import { micSupported } from "../phone-mic.ts";
import { optionText, sendSentence, type DispatchState } from "../projects/dispatch-model.ts";
import type { DispatchOption } from "../projects/projects-api.ts";
import type { Tab } from "../nav.ts";
import { t, useT } from "../i18n.ts";
import { Icon } from "../design/icon.tsx";
import { OttoDot, type OttoState } from "../design/otto-dot.tsx";
import { Receipt as ReceiptLine } from "../design/words.tsx";
import type { ConnState } from "../events.ts";
import { SplitPreview } from "../records/book/split-preview.tsx";
import { INTENTS, type Intent } from "./route-line.ts";
import type { LineController, Receipt } from "./use-line.ts";

export type DeskState = "idle" | "writing" | "listening" | "receipt" | "countdown";

/** 데스크 상태(순수): 듣는 중 > 셈 > 쓰는 중 > 영수증 > 쉼 */
export function deskState(o: { listening: boolean; dispatch: DispatchState | null; focused: boolean; text: string; receipt: Receipt | null }): DeskState {
  if (o.listening) return "listening";
  if (o.dispatch && o.dispatch.phase === "countdown") return "countdown";
  if (o.focused || o.text.trim()) return "writing";
  if (o.receipt) return "receipt";
  return "idle";
}

/** 데스크 아래 칸(순수): 쓰는 중·받아쓰는 중이면 뜻 칩 줄, 아니면 자리 줄. 스크롤로는 접지 않는다(O-46) */
export function deskUnder(s: DeskState): "chips" | "places" {
  return s === "writing" || s === "listening" ? "chips" : "places";
}

/** 연결 낱말(status-dot.tsx CONN_WORD 와 같은 말 — 무거운 시트 모듈을 데스크에 끌어오지 않으려고 여기 둔다) */
const CONN_SAY: Record<ConnState, string> = { get open() { return t("shell.connOpen"); }, get connecting() { return t("shell.connConnecting"); }, get reconnecting() { return t("shell.connReconnecting"); } };

/** OTTO 점 단추 이름(순수): 「나와 OTTO 열기 — 이어짐, 확인할 것 있음」 */
export function meDotLabel(conn: ConnState, alert: boolean): string {
  return `${t("shell.meDotOpen", { conn: CONN_SAY[conn] })}${alert ? t("shell.needsCheck") : ""}`;
}

/** 폰 OTTO 점이 여는 「나와 OTTO」(O-46) */
export interface DeskMe {
  onOpen: () => void;
  conn: ConnState;
  alert: boolean;
}

/** 자리표시(한 줄을 넘지 않는다) */
export function placeholderOf(tab: Tab, room: { name: string } | null, token = false): string {
  // 토큰이 줄 앞에 그려져 있으면 그 뒤에 이어지는 말만(「#OTTO 새 화면」 + 「에 시키기」)
  if (room && token) return t("shell.phToToken");
  if (room) return t("shell.phToOtto");
  switch (tab) {
    case "plan":
      return t("shell.phPlan");
    case "records":
      return t("shell.phRecords");
    case "workshop":
      return t("shell.phWorkshop");
    case "heard":
      return t("shell.phHeard");
    default:
      return t("shell.phToOtto");
  }
}

/**
 * OTTO 점 상태: 듣는 중 · 셈 · 보내는 중(생각) · 쓰는 중 · 쉼.
 * 쓰는 중(점 옆 인주 세로선)은 글자가 하나라도 있을 때만 — 빈 줄에 초점만 있으면 입력 커서와 나란히 서 커서가 둘로 보인다(J5-4).
 */
export function dotState(s: DeskState, busy: boolean, dispatch: DispatchState | null, text: string): OttoState {
  if (s === "listening") return "listening";
  if (s === "countdown") return "countdown";
  if (busy || dispatch?.phase === "planning" || dispatch?.phase === "sending") return "thinking";
  if (s === "writing" && text.trim()) return "typing";
  return "idle";
}

/** 받아쓰기가 이 줄 것인가 */
function useMine(id: string): { on: boolean; kind: "off" | "starting" | "on" | "finishing" } {
  const s = useSyncExternalStore(dictation.subscribe, () => dictation.get(), () => dictation.get());
  const mine = s.kind !== "off" && s.owner === id;
  return { on: mine, kind: mine ? s.kind : "off" };
}

const HOLD_MS = 350;
const CANCEL_DX = -64;

/**
 * 마이크: 누르고 있는 동안 받아쓴다. 떼면 보냄, 왼쪽으로 밀어 떼면 취소. 짧게 한 번 누르면 계속 받아쓰기(다시 눌러 끝).
 * 글이 있으면 인주 원 안 ↑(보내기)로 바뀐다.
 */
function LineMic({ id, line, onFail }: { id: string; line: LineController; onFail: (m: string) => void }) {
  useT();
  const mine = useMine(id);
  const spot = useRef<Spot | null>(null);
  const press = useRef<{ x: number; at: number; hold: boolean; started: boolean } | null>(null);
  const before = useRef("");
  const sendAfter = useRef(false);
  const holdTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const has = line.text.trim().length > 0;

  const start = () => {
    const el = line.inputRef.current;
    if (!el) return;
    if (!micSupported()) {
      onFail(t("shell.noMic"));
      return;
    }
    before.current = el.value;
    const r = startSpot(el.value, false, null, null);
    if (r.value !== el.value) setFieldValue(el, r.value);
    spot.current = r.spot;
    void dictation.start(id, {
      onText: (final, partial) => {
        const f = line.inputRef.current;
        const sp = spot.current;
        if (!f || !sp) return;
        const x = applySaid(f.value, sp, final + partial);
        spot.current = x.spot;
        if (x.value !== f.value) setFieldValue(f, x.value);
      },
      onEnd: () => {
        spot.current = null;
        if (sendAfter.current) {
          sendAfter.current = false;
          void line.send(line.inputRef.current?.value ?? "");
        }
      },
      onError: (m) => onFail(m),
    });
  };

  const onDown = (e: PointerEvent<HTMLButtonElement>) => {
    if (has && !mine.on) return; // 보내기 단추(누름으로)
    e.preventDefault();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // 이미 놓친 포인터
    }
    if (mine.on) {
      // 계속 받아쓰는 중 — 한 번 더 누르면 끝
      press.current = null;
      dictation.stop();
      return;
    }
    press.current = { x: e.clientX, at: Date.now(), hold: false, started: true };
    start();
    holdTimer.current = setTimeout(() => {
      if (press.current) press.current.hold = true;
    }, HOLD_MS);
  };
  const onUp = (e: PointerEvent<HTMLButtonElement>) => {
    if (holdTimer.current) clearTimeout(holdTimer.current);
    const p = press.current;
    press.current = null;
    if (!p) return;
    const dx = e.clientX - p.x;
    if (dx < CANCEL_DX) {
      // 밀어 떼면 취소: 받아쓴 글을 지우고 끈다
      dictation.cancel();
      const el = line.inputRef.current;
      if (el) setFieldValue(el, before.current);
      return;
    }
    if (p.hold || Date.now() - p.at >= HOLD_MS) {
      // 누르고 있다가 뗌: 마무리 뒤 보낸다
      sendAfter.current = true;
      dictation.stop();
    }
    // 짧게 누름: 계속 받아쓰기(다시 눌러 끝)
  };
  useEffect(() => () => {
    if (holdTimer.current) clearTimeout(holdTimer.current);
    const now = dictation.get();
    if (now.kind !== "off" && now.owner === id) dictation.cancel();
  }, [id]);

  if (has && !mine.on)
    return (
      <button type="submit" className="shell-line__send" aria-label={t("shell.send")} disabled={line.busy} onMouseDown={(e) => e.preventDefault()}>
        <Icon name="send" size={20} />
      </button>
    );
  const label = mine.on ? (mine.kind === "finishing" ? t("shell.micFinishing") : t("shell.micStop")) : t("shell.micHold");
  return (
    <button
      type="button"
      className={`shell-line__mic${mine.on ? " shell-line__mic--on" : ""}`}
      aria-label={label}
      title={label}
      aria-pressed={mine.on}
      onPointerDown={onDown}
      onPointerUp={onUp}
      onPointerCancel={() => {
        if (holdTimer.current) clearTimeout(holdTimer.current);
        press.current = null;
      }}
      onMouseDown={(e) => e.preventDefault()}
      onContextMenu={(e) => e.preventDefault()}
    >
      <Icon name="mic" size={20} />
    </button>
  );
}

/** OTTO 줄: 왼쪽 OTTO 점 · 가운데 입력(자리표시 명조) · 오른쪽 마이크/보내기. 최대 5줄까지 자란다 */
export function OttoLine({
  line,
  placeholder,
  state,
  micId,
  onFail,
  label = t("shell.phToOtto"),
  me,
  voice,
}: {
  line: LineController;
  placeholder: string;
  state: DeskState;
  micId: string;
  onFail: (m: string) => void;
  label?: string;
  /** 있으면 OTTO 점이 「나와 OTTO」를 여는 단추(폰) */
  me?: DeskMe;
  /** 마이크 왼쪽 말로 조작 켜기(폰) */
  voice?: ReactNode;
}) {
  useT();
  const ref = line.inputRef;
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "0px";
    const cs = getComputedStyle(el);
    const lh = parseFloat(cs.lineHeight) || 24;
    // 최대 5줄 + 위아래 안 여백(첫 줄이 데스크 윗모서리에 붙지 않게)
    const max = lh * 5 + (parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.paddingBottom) || 0);
    el.style.height = `${Math.min(el.scrollHeight, max)}px`;
    if (el.scrollHeight > max + 1) el.setAttribute("data-tall", "");
    else el.removeAttribute("data-tall");
  }, [line.text, ref]);
  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    void line.send();
  };
  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void line.send();
    }
    if (e.key === "Escape") ref.current?.blur();
    // 맨 앞에서 백스페이스: #이름 토큰을 지운다(평소 OTTO 로)
    const el = ref.current;
    if (e.key === "Backspace" && line.token && el && el.selectionStart === 0 && el.selectionEnd === 0) {
      e.preventDefault();
      line.dropToken();
    }
  };
  return (
    <form className="shell-line" onSubmit={onSubmit} aria-label={label}>
      {/* 폰: OTTO 점 = 「나와 OTTO」 단추(O-46). 넓은 화면(여백 단·시트 안 줄)은 표식만 */}
      {me ? (
        <button
          type="button"
          className="shell-line__dot shell-line__me"
          data-conn={me.conn}
          data-alert={me.alert || undefined}
          aria-label={meDotLabel(me.conn, me.alert)}
          title={meDotLabel(me.conn, me.alert)}
          aria-haspopup="dialog"
          onMouseDown={(e) => e.preventDefault()}
          onClick={me.onOpen}
        >
          <OttoDot state={dotState(state, line.busy, line.dispatch, line.text)} size={14} label="" />
        </button>
      ) : (
        <span className="shell-line__dot">
          <OttoDot state={dotState(state, line.busy, line.dispatch, line.text)} size={14} label="" />
        </span>
      )}
      {line.token && (
        <button
          type="button"
          className="shell-line__token"
          aria-label={t("shell.tokenLabel", { name: line.token.name })}
          title={t("shell.clear")}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            line.dropToken();
            ref.current?.focus();
          }}
        >
          #{line.token.name}
        </button>
      )}
      <textarea
        ref={ref}
        className={`shell-line__input${line.text ? "" : " shell-line__input--empty"}`}
        rows={1}
        value={line.text}
        placeholder={placeholder}
        aria-label={label}
        enterKeyHint="send"
        onChange={(e) => line.setText(e.target.value)}
        onKeyDown={onKey}
        onFocus={() => line.setFocused(true)}
        onBlur={() => line.setFocused(false)}
      />
      {voice}
      <LineMic id={micId} line={line} onFail={onFail} />
    </form>
  );
}

/** 뜻 칩 줄: 적기 · 할 일 · 묻기 · 시키기 + # 프로젝트 · @ 날짜 · + 사진. 누를 때 줄의 초점을 지킨다 */
export function IntentChips({ line }: { line: LineController }) {
  useT();
  const keep = (e: { preventDefault: () => void }) => e.preventDefault();
  const file = useRef<HTMLInputElement | null>(null);
  const insert = (token: string) => {
    const el = line.inputRef.current;
    const t = line.text;
    const next = token === "#" ? (t.startsWith("#") ? t : `#${t}`) : `${t}${t && !t.endsWith(" ") ? " " : ""}${token}`;
    line.setText(next);
    requestAnimationFrame(() => {
      el?.focus();
      const at = token === "#" ? 1 : next.length;
      el?.setSelectionRange(at, at);
    });
  };
  return (
    <div className="shell-chips" role="radiogroup" aria-label={t("shell.chipsLabel")}>
      {INTENTS.map((c, i) => (
        <Fragment key={c.id}>
          {i > 0 && (
            <span className="shell-chips__sep" aria-hidden="true">
              ·
            </span>
          )}
          <button type="button" role="radio" aria-checked={line.intent === c.id} className={`shell-chip${line.intent === c.id ? " shell-chip--on" : ""}`} onMouseDown={keep} onClick={() => line.pickIntent(c.id as Intent)}>
            {c.label}
          </button>
        </Fragment>
      ))}
      <span className="shell-chips__gap" />
      <button type="button" className="shell-chip shell-chip--token" onMouseDown={keep} onClick={() => insert("#")} aria-label={t("shell.chipProjectLabel")} title={t("shell.chipProjectTitle")}>
        <span className="shell-chip__sym">#</span>
        <span className="shell-chip__word">{t("shell.chipProject")}</span>
      </button>
      <button type="button" className="shell-chip shell-chip--token" onMouseDown={keep} onClick={() => insert("@")} aria-label={t("shell.chipDateLabel")} title={t("shell.chipDateTitle")}>
        <span className="shell-chip__sym">@</span>
        <span className="shell-chip__word">{t("shell.chipDate")}</span>
      </button>
      <button type="button" className="shell-chip shell-chip--token" onMouseDown={keep} onClick={() => file.current?.click()} aria-label={t("shell.chipPhotoLabel")} title={t("shell.chipPhotoTitle")}>
        <span className="shell-chip__sym">+</span>
        <span className="shell-chip__word">{t("shell.chipPhoto")}</span>
      </button>
      <input
        ref={file}
        type="file"
        accept="image/*"
        hidden
        onChange={(e) => {
          const f = e.currentTarget.files?.[0];
          e.currentTarget.value = "";
          if (f) void line.attach(f);
        }}
      />
    </div>
  );
}

/** 기록 자리 갈래 미리보기(조각 둘) — 기록장 단위(records/book/split-preview.tsx)가 그린다 */
export const BranchPreview = SplitPreview;

const optLabel = (o: DispatchOption) => o.label?.trim() || optionText(o);

/** 시키기 상태 한 줄(셈 · 고르기 · 비슷한 이름) — 데스크 위에 */
export function DispatchNotice({ line }: { line: LineController }) {
  useT();
  const s = line.dispatch;
  if (!s) return null;
  if (s.phase === "planning" || s.phase === "sending")
    return (
      <div className="shell-notice" role="status">
        <OttoDot state="thinking" size={10} label="" />
        <span className="t-ui">{s.phase === "planning" ? t("shell.planning", { name: s.name }) : `${optLabel(s.option)}`}</span>
      </div>
    );
  if (s.phase === "countdown") {
    const o = s.plan.options[0]!;
    return (
      // 고리는 줄의 OTTO 점 하나에만(여기는 문장 + 「취소」) — docs/design.md §4.2 countdown
      <div className="shell-notice shell-notice--count" role="status">
        <span className="shell-notice__what t-ui">{sendSentence(o)}</span>
        <span className="shell-notice__acts">
          <button type="button" className="shell-notice__act" onClick={line.cancelDispatch}>
            {t("shell.cancel")}
          </button>
        </span>
      </div>
    );
  }
  if (s.phase === "choose" || s.phase === "cancelled")
    return (
      <div className="shell-notice shell-notice--choose" role="group" aria-label={t("shell.whereToLabel")}>
        <span className="t-label shell-notice__eyebrow">{t("shell.whereTo", { name: s.plan.project.name })}</span>
        <span className="shell-notice__opts">
          {s.plan.options.map((o, i) => (
            <button key={i} type="button" className="shell-notice__act" onClick={() => line.pickOption(o)}>
              {optLabel(o)}
            </button>
          ))}
          <button type="button" className="shell-notice__act shell-notice__act--quiet" onClick={line.closeDispatch}>
            {t("shell.stop")}
          </button>
        </span>
      </div>
    );
  if (s.phase === "not_found")
    return (
      <div className="shell-notice shell-notice--choose" role="group" aria-label={t("shell.similarProjects")}>
        <span className="t-label shell-notice__eyebrow t-seal">{s.message}</span>
        <span className="shell-notice__opts">
          {s.similar.map((x) => (
            <button key={x.id} type="button" className="shell-notice__act" onClick={() => line.pickSimilar(x.id, x.name)}>
              {x.name}
            </button>
          ))}
          <button type="button" className="shell-notice__act shell-notice__act--quiet" onClick={line.closeDispatch}>
            {t("shell.stop")}
          </button>
        </span>
      </div>
    );
  return null;
}

/** 영수증·OTTO 한 마디(데스크 위 6초) */
export function DeskReceipt({ line, onOpen }: { line: LineController; onOpen: (href: string) => void }) {
  useT();
  const r = line.receipt;
  if (!r) return null;
  if (r.say)
    return (
      <div className="shell-say" role="status" key={r.key}>
        <OttoDot state="done" size={10} label="" />
        <p className="shell-say__text">{r.what}</p>
        <span className="shell-say__acts">
          {r.open && (
            <button type="button" className="shell-notice__act shell-notice__act--seal" onClick={() => onOpen(r.open!)}>
              {t("shell.toChat")}
            </button>
          )}
          <button type="button" className="shell-notice__act shell-notice__act--quiet" onClick={line.clearReceipt}>
            {t("shell.close")}
          </button>
        </span>
        <Expire ttl={r.ttl ?? 6000} onExpire={line.clearReceipt} />
      </div>
    );
  return (
    <ReceiptLine
      key={r.key}
      floating
      what={r.what}
      {...(r.where ? { where: r.where } : {})}
      {...(r.undo ? { onUndo: line.undo } : {})}
      {...(r.open ? { onOpen: () => onOpen(r.open!) } : {})}
      {...(r.fail && r.retry ? { onRetry: () => void line.send(r.retry) } : {})}
      fail={!!r.fail}
      ttlMs={r.ttl ?? (r.fail ? 9000 : 6000)}
      onExpire={line.clearReceipt}
    />
  );
}

function Expire({ ttl, onExpire }: { ttl: number; onExpire: () => void }) {
  const f = useRef(onExpire);
  f.current = onExpire;
  useEffect(() => {
    const t = setTimeout(() => f.current(), ttl);
    return () => clearTimeout(t);
  }, [ttl]);
  return null;
}

export interface DeskProps {
  line: LineController;
  tab: Tab;
  /** 자리 줄(폰). 없으면 OTTO 줄만(넓은 화면 여백 단·가운데 데스크) */
  places?: ReactNode;
  /** 영수증·물음의 「넣은 자리」·「대화로」 */
  onOpen: (href: string) => void;
  /** 떠 있는 데스크(폰) / 단 안에 붙은 줄(넓은 화면) */
  variant?: "float" | "dock";
  /** 데스크 윗변 사용량 괘선(폰, O-40) */
  usage?: ReactNode;
  /** OTTO 점 단추 → 「나와 OTTO」(폰, O-46) */
  me?: DeskMe;
  /** 마이크 왼쪽 말로 조작 켜기(폰, O-46) */
  voice?: ReactNode;
  /** 말로 조작이 듣는 중 — 빈 줄 자리표시가 「말로 조작 듣는 중」 */
  voiceOn?: boolean;
}

/** 데스크 한 장 */
export function Desk({ line, tab, places, onOpen, variant = "float", usage, me, voice, voiceOn = false }: DeskProps) {
  useT();
  const micId = useId();
  const mine = useMine(micId);
  const state = deskState({ listening: mine.on, dispatch: line.dispatch, focused: line.focused, text: line.text, receipt: line.receipt });
  const writing = state === "writing" || state === "listening";
  const under = deskUnder(state) === "chips" ? <IntentChips line={line} /> : places;
  const placeholder = voiceOn && !line.token ? t("shell.phVoice") : placeholderOf(tab, line.room, !!line.token);
  return (
    <div className={`shell-desk shell-desk--${variant}`} data-state={state} data-voice={voiceOn ? "" : undefined}>
      {/* 영수증·시키기 한 줄과 데스크는 한 장(괘선 하나로 나눔) — 둘 사이 틈으로 뒤 본문이 비치지 않게(J2-5) */}
      {usage}
      <div className="shell-desk__sheet">
        <div className="shell-desk__above" aria-live="polite">
          <DispatchNotice line={line} />
          {!line.dispatch && <DeskReceipt line={line} onOpen={onOpen} />}
        </div>
        <div className="shell-desk__card">
          {writing && tab === "records" && <BranchPreview text={line.text} />}
          <OttoLine line={line} placeholder={placeholder} state={state} micId={micId} onFail={line.fail} {...(me ? { me } : {})} {...(voice ? { voice } : {})} />
          {under !== undefined && under !== null && <div className="shell-desk__under">{under}</div>}
        </div>
      </div>
    </div>
  );
}
