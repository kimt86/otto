// 토스트(설계서 §4.5·§5.0.10): 앱 전체에 하나(<ToastHost /> 를 App 에 한 번). 어디서나 toast("제목", { body, tone, action }).
// 카드(아이콘 + 제목·본문 + [동작 버튼] + 닫기). 기본 6초 뒤 사라짐(timeout 0 이면 안 사라짐), 한꺼번에 4개까지(넘으면 오래된 것부터).
// 동작 버튼(예: 「취소」)을 누르면 닫고 실행. onClick 이 있으면 글 영역을 누를 수 있고 누르면 닫힌다.
// 자리: PC 오른쪽 위, 폰 위(머리줄 아래) — 폰 아래쪽은 입력창·탭 막대·키보드 자리라서.
import { useSyncExternalStore } from "react";
import { Icon, type IconName } from "./icon.tsx";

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
const LEAVE_MS = 250;

const ICON: Record<ToastTone, IconName> = { info: "info", success: "checkCircle", error: "xCircle", warn: "alert" };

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

export function ToastView({ t, onDismiss }: { t: ToastItem; onDismiss: (id: number) => void }) {
  const text = (
    <>
      <span className="ui-toast__title">{t.title}</span>
      {t.body && <span className="ui-toast__body">{t.body}</span>}
    </>
  );
  return (
    <div className={`ui-toast tone-${t.tone}${t.leaving ? " leaving" : ""}`} role={t.tone === "error" ? "alert" : undefined}>
      <Icon name={ICON[t.tone]} size={18} className="ui-toast__icon" />
      {t.onClick ? (
        <button
          type="button"
          className="ui-toast__text ui-toast__text--click"
          onClick={() => {
            onDismiss(t.id);
            t.onClick?.();
          }}
        >
          {text}
        </button>
      ) : (
        <div className="ui-toast__text">{text}</div>
      )}
      {t.action && (
        <button
          type="button"
          className="ui-btn ui-btn--secondary ui-btn--sm ui-toast__action"
          onClick={() => {
            onDismiss(t.id);
            t.action?.onClick();
          }}
        >
          <span className="ui-btn__in">
            <span className="ui-btn__label">{t.action.label}</span>
          </span>
        </button>
      )}
      <button type="button" className="ui-btn ui-btn--ghost ui-btn--icon ui-btn--sm ui-toast__close" aria-label="닫기" title="닫기" onClick={() => onDismiss(t.id)}>
        <span className="ui-btn__in">
          <Icon name="x" size={15} />
        </span>
      </button>
    </div>
  );
}

export function ToastList({ items, onDismiss }: { items: ToastItem[]; onDismiss: (id: number) => void }) {
  return (
    <div className="ui-toasts" aria-live="polite" aria-relevant="additions">
      {items.map((t) => (
        <ToastView key={t.id} t={t} onDismiss={onDismiss} />
      ))}
    </div>
  );
}

/** 앱에 한 번 둔다 */
export function ToastHost({ store = toasts }: { store?: ToastStore }) {
  const items = useSyncExternalStore(store.subscribe, store.snapshot, store.snapshot);
  return <ToastList items={items} onDismiss={(id) => store.dismiss(id)} />;
}
