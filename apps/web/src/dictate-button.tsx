// 입력창 마이크 단추(받아쓰기 — dictate.ts): 누르면 말한 것이 입력창에 바로 채워지고, 다시 누르면 멈춘다. 보내기는 사람이 한다.
//   - 넣는 자리: 입력창에 커서가 있으면 그 자리(고른 글은 바꾼다), 없으면 글 끝.
//   - 받는 동안 그 자리만 새 글로 바꾼다. 그사이 손으로 고치면 거기까지는 그대로 두고 나머지를 글 끝에 잇는다.
//   - 입력창이 비면(보냈음) 받아쓰기를 바로 끈다.
//   - React 가 다루는 입력창이라 값은 네이티브 setter + input 사건으로 바꾼다(onChange 가 그대로 돈다 — 메모 저절로 저장·입력창 높이 등).
// DictateButton: 단추 줄이 있는 입력창(세션·OTTO 채팅·메모·파일 편집·나날로그 본문)에. Dictate: 입력창을 감싸 오른쪽 위 귀퉁이에 단추를 얹는다(그 밖의 입력창).
import { useEffect, useId, useRef, useSyncExternalStore, type ReactNode } from "react";
import { applySaid, dictation, startSpot, type Spot } from "./dictate.ts";
import { micSupported } from "./phone-mic.ts";
import { btnClass, Icon, toast } from "./ui/index.ts";
import { useT } from "./i18n.ts";
import "./dictate.css";

type Field = HTMLTextAreaElement | HTMLInputElement;

/** React 가 다루는 입력창 값 바꾸기 — onChange 가 불린다 */
export function setFieldValue(el: Field, v: string): void {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, "value")?.set?.call(el, v);
  el.dispatchEvent(new Event("input", { bubbles: true }));
}

export function DictateButton({ target, className, size = "md", disabled = false }: { target: () => Field | null; className?: string; size?: "sm" | "md"; disabled?: boolean }) {
  const id = useId();
  const t = useT();
  const s = useSyncExternalStore(dictation.subscribe, () => dictation.get(), () => dictation.get());
  const mine = s.kind !== "off" && s.owner === id;
  const spot = useRef<Spot | null>(null);
  const tgt = useRef(target);
  tgt.current = target;

  // 화면에서 빠지면 끈다
  useEffect(() => () => {
    const now = dictation.get();
    if (now.kind !== "off" && now.owner === id) dictation.cancel();
  }, [id]);

  // 받는 동안 입력창이 비면(보냈음) 바로 끈다
  useEffect(() => {
    if (!mine) return;
    const timer = setInterval(() => {
      const el = tgt.current();
      if (el && spot.current?.put && el.value === "") dictation.cancel();
    }, 300);
    return () => clearInterval(timer);
  }, [mine]);

  if (!micSupported()) return null;

  const onText = (final: string, partial: string) => {
    const el = tgt.current();
    const sp = spot.current;
    if (!el || !sp) return;
    const r = applySaid(el.value, sp, final + partial);
    spot.current = r.spot;
    if (r.value !== el.value) setFieldValue(el, r.value);
    if (document.activeElement === el) {
      const end = r.spot.at + r.spot.put.length;
      el.setSelectionRange(end, end);
    }
  };

  const start = () => {
    const el = tgt.current();
    if (!el || el.disabled || el.readOnly) return;
    const r = startSpot(el.value, document.activeElement === el, el.selectionStart, el.selectionEnd);
    if (r.value !== el.value) setFieldValue(el, r.value);
    spot.current = r.spot;
    void dictation.start(id, {
      onText,
      onEnd: () => {
        spot.current = null;
      },
      onError: (message) => toast(message, { tone: "error", key: "dictate" }),
    });
  };

  const label = !mine ? t("voice.dictate") : s.kind === "finishing" ? t("voice.dictateFinishing") : s.kind === "starting" ? t("voice.dictateStarting") : t("voice.dictateStop");
  return (
    <button
      type="button"
      className={btnClass({ variant: mine && s.kind === "on" ? "danger" : "ghost", size, iconOnly: true, busy: mine && s.kind === "finishing", className: ["dict-btn", mine && `dict-btn--${s.kind}`, className].filter(Boolean).join(" ") })}
      title={label}
      aria-label={label}
      aria-pressed={mine}
      disabled={disabled || (mine && s.kind === "finishing")}
      // 입력창의 커서(초점)를 그대로 둔다
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => (mine ? dictation.stop() : start())}
    >
      <Icon name={mine && s.kind === "on" ? "stop" : "mic"} size={size === "sm" ? 15 : 17} />
    </button>
  );
}

/** 입력창 하나를 감싸 오른쪽 위 귀퉁이에 마이크 단추를 얹는다. 감싼 것 안의 첫 textarea·input 에 넣는다 */
export function Dictate({ children, className }: { children: ReactNode; className?: string }) {
  const box = useRef<HTMLDivElement>(null);
  const target = useRef(() => box.current?.querySelector<Field>("textarea, input") ?? null).current;
  return (
    <div ref={box} className={["dict-wrap", className].filter(Boolean).join(" ")}>
      {children}
      <DictateButton target={target} size="sm" className="dict-wrap__btn" />
    </div>
  );
}
