// 한마디(토스트): 앱 전체에 하나(<ToastHost /> 를 App 에 한 번). 어디서나 toast("제목", { body, tone, action }).
// 꼴은 「오늘호」 영수증 줄(docs/design.md §3 Receipt): 떠 있는 종이 한 줄 「제목 · 본문 — 동작」. 아이콘·색 상자 없음.
// 실패는 앞에 인주 눈썹 글 「확인 필요」, 됨은 OTTO 점 한 번 톡. 기본 6초 뒤 사라짐(timeout 0 이면 안 사라짐), 한꺼번에 4개까지.
// 동작(예: 「되돌리기」)을 누르면 닫고 실행. onClick 이 있으면 글을 누를 수 있고 누르면 닫힌다.
// 자리(quiet.css): 폰은 화면 위 한 줄, 700px 부터는 오른쪽 위 말풍선(탭 줄 아래, 새것이 위). 마우스를 올려 둔 동안은 사라지지 않는다.
import { t as tr } from "../i18n.ts";
import { useSyncExternalStore } from "react";
import { Icon } from "../design/icon.tsx";
import { OttoDot } from "../design/otto-dot.tsx";
import "./quiet.css";

export type ToastTone = "info" | "success" | "error" | "warn";

export interface ToastOptions {
  body?: string;
  tone?: ToastTone;
  /** ms. 0 이면 손으로 닫을 때까지 */
  timeout?: number;
  action?: { label: string; onClick: () => void };
  onClick?: () => void;
  /** 같은 key 의 토스트가 떠 있으면 새 것으로 바꾼다(같은 세션 알림이 쌓이지 않게) */
  key?: string;
}

export interface ToastItem extends ToastOptions {
  id: number;
  title: string;
  tone: ToastTone;
  leaving: boolean;
}

export const TOAST_MAX = 4;
export const TOAST_TIMEOUT = 6000;
/** 마우스가 떠난 뒤 */
export const TOAST_AFTER = 2500;
const LEAVE_MS = 250;

type Listener = () => void;

/** 토스트 목록 저장소(시험에서 따로 만들어 쓸 수 있게 클래스로) */
export class ToastStore {
  private items: ToastItem[] = [];
  private seq = 0;
  private listeners = new Set<Listener>();
  private timers = new Map<number, ReturnType<typeof setTimeout>>();

  subscribe = (l: Listener) => {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  };
  snapshot = () => this.items;

  private emit() {
    for (const l of this.listeners) l();
  }

  show(title: string, o: ToastOptions = {}): number {
    const id = ++this.seq;
    const item: ToastItem = { ...o, id, title, tone: o.tone ?? "info", leaving: false };
    let next = o.key ? this.items.filter((t) => t.key !== o.key) : [...this.items];
    for (const gone of this.items) if (!next.includes(gone)) this.clearTimer(gone.id);
    next.push(item);
    while (next.length > TOAST_MAX) {
      const old = next.shift()!;
      this.clearTimer(old.id);
    }
    this.items = next;
    const timeout = o.timeout ?? TOAST_TIMEOUT;
    if (timeout > 0) this.timers.set(id, setTimeout(() => this.dismiss(id), timeout));
    this.emit();
    return id;
  }

  /** 닫기: 잠깐 .leaving(사라지는 움직임) 뒤 지운다 */
  dismiss(id: number) {
    this.clearTimer(id);
    if (!this.items.some((t) => t.id === id && !t.leaving)) return;
    this.items = this.items.map((t) => (t.id === id ? { ...t, leaving: true } : t));
    this.emit();
    setTimeout(() => {
      this.items = this.items.filter((t) => t.id !== id);
      this.emit();
    }, LEAVE_MS);
  }

  /** 읽는 동안(마우스를 올림) 멈추고, 떠나면 잠깐 뒤 사라진다. 손으로 닫는 것은 그대로 */
  hold(id: number) {
    this.clearTimer(id);
  }
  release(id: number) {
    const t = this.items.find((x) => x.id === id && !x.leaving);
    if (!t || t.timeout === 0) return;
    this.clearTimer(id);
    this.timers.set(id, setTimeout(() => this.dismiss(id), TOAST_AFTER));
  }

  clear() {
    for (const id of this.timers.keys()) this.clearTimer(id);
    this.items = [];
    this.emit();
  }

  private clearTimer(id: number) {
    const t = this.timers.get(id);
    if (t) clearTimeout(t);
    this.timers.delete(id);
  }
}

/** 앱 전체에 하나 */
export const toasts = new ToastStore();
export const toast = (title: string, o?: ToastOptions) => toasts.show(title, o);
export const dismissToast = (id: number) => toasts.dismiss(id);

type Hover = { onHold?: ((id: number) => void) | undefined; onRelease?: ((id: number) => void) | undefined };

export function ToastView({ t, onDismiss, onHold, onRelease }: { t: ToastItem; onDismiss: (id: number) => void } & Hover) {
  const text = (
    <>
      {(t.tone === "error" || t.tone === "warn") && <span className="toast__flag">{t.tone === "error" ? tr("common.needsCheck") : tr("common.notice")}</span>}
      <span className="toast__title">{t.title}</span>
      {t.body && <span className="toast__body">{t.body}</span>}
    </>
  );
  return (
    <div className={`toast toast--${t.tone}${t.leaving ? " toast--leaving" : ""}`} role={t.tone === "error" ? "alert" : undefined} onPointerEnter={(e) => e.pointerType === "mouse" && onHold?.(t.id)} onPointerLeave={(e) => e.pointerType === "mouse" && onRelease?.(t.id)}>
      <span className="toast__mark" aria-hidden="true">
        <OttoDot state={t.tone === "success" ? "done" : "idle"} size={8} label="" />
      </span>
      {t.onClick ? (
        <button
          type="button"
          className="toast__text toast__text--click"
          onClick={() => {
            onDismiss(t.id);
            t.onClick?.();
          }}
        >
          {text}
        </button>
      ) : (
        <p className="toast__text">{text}</p>
      )}
      {t.action && (
        <button
          type="button"
          className="d-word d-word--seal toast__action"
          onClick={() => {
            onDismiss(t.id);
            t.action?.onClick();
          }}
        >
          <span className="d-word__text">{t.action.label}</span>
        </button>
      )}
      <button type="button" className="toast__close" aria-label={tr("common.close")} title={tr("common.close")} onClick={() => onDismiss(t.id)}>
        <Icon name="close" size={16} />
      </button>
    </div>
  );
}

export function ToastList({ items, onDismiss, ...hover }: { items: ToastItem[]; onDismiss: (id: number) => void } & Hover) {
  return (
    <div className="toasts" aria-live="polite" aria-relevant="additions">
      {items.map((t) => (
        <ToastView key={t.id} t={t} onDismiss={onDismiss} {...hover} />
      ))}
    </div>
  );
}

/** 앱에 한 번 둔다 */
export function ToastHost({ store = toasts }: { store?: ToastStore }) {
  const items = useSyncExternalStore(store.subscribe, store.snapshot, store.snapshot);
  return <ToastList items={items} onDismiss={(id) => store.dismiss(id)} onHold={(id) => store.hold(id)} onRelease={(id) => store.release(id)} />;
}
