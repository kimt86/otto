// 데스크 — docs/design.md §4.2. OTTO 줄(48px) 한 장. 넓은 화면은 OTTO 여백 단 맨 아래, 중간 화면은 본문 단 아래에 떠 있고, 폰은 OTTO 대화 맨 아래에 있다(O-100).
// 줄에 친 글은 늘 OTTO 와의 대화다(O-84 — 뜻 칩 줄·갈래 미리보기를 없앴다).
// 상태: idle · writing · listening(받아쓰기) · receipt(영수증 6초) · countdown(시키기 5초 셈).
import { useEffect, useId, useLayoutEffect, useRef, useSyncExternalStore, type FormEvent, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { applySaid, dictation, startSpot, type Spot } from "../dictate.ts";
import { setFieldValue } from "../dictate-button.tsx";
import { micSupported } from "../phone-mic.ts";
import { optionText, sendSentence, type DispatchState } from "../projects/dispatch-model.ts";
import type { DispatchOption } from "../projects/projects-api.ts";
import { t, useT } from "../i18n.ts";
import { Icon } from "../design/icon.tsx";
import { OttoDot, type OttoState } from "../design/otto-dot.tsx";
import { Receipt as ReceiptLine } from "../design/words.tsx";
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

/**
 * OTTO 점 상태: 듣는 중 · 셈 · 시킬 곳 고르는 중(생각) · 쓰는 중 · 쉼.
 * 쓰는 중(점 옆 인주 세로선)은 글자가 하나라도 있을 때만 — 빈 줄에 초점만 있으면 입력 커서와 나란히 서 커서가 둘로 보인다(J5-4).
 */
export function dotState(s: DeskState, dispatch: DispatchState | null, text: string): OttoState {
  if (s === "listening") return "listening";
  if (s === "countdown") return "countdown";
  if (dispatch?.phase === "planning" || dispatch?.phase === "sending") return "thinking";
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
          line.send(line.inputRef.current?.value ?? "");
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
      <button type="submit" className="shell-line__send" aria-label={t("shell.send")} onMouseDown={(e) => e.preventDefault()}>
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
  voice,
}: {
  line: LineController;
  placeholder: string;
  state: DeskState;
  micId: string;
  onFail: (m: string) => void;
  label?: string;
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
    line.send();
  };
  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      line.send();
    }
    if (e.key === "Escape") ref.current?.blur();
  };
  return (
    <form className="shell-line" onSubmit={onSubmit} aria-label={label}>
      <span className="shell-line__dot">
        <OttoDot state={dotState(state, line.dispatch, line.text)} size={14} label="" />
      </span>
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

/** 영수증(데스크 위 6초) */
export function DeskReceipt({ line, onOpen }: { line: LineController; onOpen: (href: string) => void }) {
  useT();
  const r = line.receipt;
  if (!r) return null;
  return (
    <ReceiptLine
      key={r.key}
      floating
      what={r.what}
      {...(r.where ? { where: r.where } : {})}
      {...(r.undo ? { onUndo: line.undo } : {})}
      {...(r.open ? { onOpen: () => onOpen(r.open!) } : {})}
      {...(r.fail && r.retry ? { onRetry: () => line.send(r.retry) } : {})}
      fail={!!r.fail}
      ttlMs={r.ttl ?? (r.fail ? 9000 : 6000)}
      onExpire={line.clearReceipt}
    />
  );
}

export interface DeskProps {
  line: LineController;
  /** 영수증의 「넣은 자리」 */
  onOpen: (href: string) => void;
  /** 떠 있는 데스크(중간) / 단 안에 붙은 줄(넓은 화면·대화) */
  variant?: "float" | "dock";
  /** 마이크 왼쪽 말로 조작 켜기(폰 대화, O-46) */
  voice?: ReactNode;
  /** 말로 조작이 듣는 중 — 빈 줄 자리표시가 「말로 조작 듣는 중」 */
  voiceOn?: boolean;
}

/** 데스크 한 장 */
export function Desk({ line, onOpen, variant = "float", voice, voiceOn = false }: DeskProps) {
  useT();
  const micId = useId();
  const mine = useMine(micId);
  const state = deskState({ listening: mine.on, dispatch: line.dispatch, focused: line.focused, text: line.text, receipt: line.receipt });
  const placeholder = voiceOn ? t("shell.phVoice") : t("shell.phToOtto");
  return (
    <div className={`shell-desk shell-desk--${variant}`} data-state={state} data-voice={voiceOn ? "" : undefined}>
      {/* 영수증·시키기 한 줄과 데스크는 한 장(괘선 하나로 나눔) — 둘 사이 틈으로 뒤 본문이 비치지 않게(J2-5) */}
      <div className="shell-desk__sheet">
        <div className="shell-desk__above" aria-live="polite">
          <DispatchNotice line={line} />
          {!line.dispatch && <DeskReceipt line={line} onOpen={onOpen} />}
        </div>
        <div className="shell-desk__card">
          <OttoLine line={line} placeholder={placeholder} state={state} micId={micId} onFail={line.fail} {...(voice ? { voice } : {})} />
        </div>
      </div>
    </div>
  );
}

/** 폰의 대화 밖 화면(O-100): 입력 줄은 OTTO 대화에만 있고, 그 화면에서 한 일의 영수증·되돌리기만 아래 메뉴 위에 잠깐 선다 */
export function DeskNews({ line, onOpen }: { line: LineController; onOpen: (href: string) => void }) {
  return (
    <div className="shell-desk__above shell-news" aria-live="polite">
      <DispatchNotice line={line} />
      {!line.dispatch && <DeskReceipt line={line} onOpen={onOpen} />}
    </div>
  );
}
