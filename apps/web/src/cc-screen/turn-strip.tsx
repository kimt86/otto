// 차례 띠 「구슬 줄」(O-94 · O-99): 대화 맨 위에 붙는 한 줄. 차례마다 구슬 하나 = 상태. 지금 보는 차례만 시각이 붙는다. 누르면 그 차례로 간다.
//   지시 글은 띠에 적지 않는다(두세 글자만 보여 읽히지 않았다). 구슬에 마우스를 올리거나 키보드로 들어오거나 손가락으로 길게 누르면 아래 쪽지에 시각 · 걸린 시간 · 상태와 함께 나온다.
//   오른쪽 끝은 「직전 지시 ↑」(O-114). 띠에 있어 글을 가리지 않는다. 기록을 거슬러 찾는 동안은 도는 고리와 「찾는 중」이고, 다시 누르면 그만둔다.
//   수십 개면 가로로 밀고, 지금 보는 차례를 늘 띠 안에 둔다. 키보드는 한 칸(Tab)으로 들어와 ← → Home End 로 옮긴다.
import { memo, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { promptSourceLabel, promptView } from "@otto/shared/cc-prompt";
import { bubbleTime } from "../chat-parts.tsx";
import { t, useT } from "../i18n.ts";
import { dayHead } from "../otto/conversation-model.ts";
import { RunRing } from "../running.tsx";
import { firstLine, type Report } from "./report.ts";
import { splitAttachments, type Turn } from "./turns.ts";

export interface StripItem {
  id: string;
  /** 시각(모르면 번호) */
  mark: string;
  /** 쪽지의 시각: 오늘이 아니면 날까지 */
  when: string;
  /** 걸린 시간(모르거나 도는 중이면 "") */
  took: string;
  text: string;
  word: string;
  look: StripLook;
}
/** 구슬의 꼴: 도는 고리 · 물음표(질문·승인) · 느낌표(안 고쳐진 실패) · 찬 점(끝남·이어짐) · 빈 점(멈춤·결론이나 답 없음) */
export type StripLook = "run" | "ask" | "fail" | "done" | "rest";

/** 띠의 낱말: 상태 하나. 끝난 차례에 안 고쳐진 실패가 있으면 그것이 먼저 */
export function stripWord(r: Pick<Report, "state" | "fails">): { word: string; look: StripLook } {
  switch (r.state) {
    case "running":
      return { word: t("session.stripRunning"), look: "run" };
    case "approval":
      return { word: t("session.stripApproval"), look: "ask" };
    case "question":
      return { word: t("session.stripQuestion"), look: "ask" };
  }
  if (r.fails.open) return { word: t("session.stripFailed", { count: r.fails.open }), look: "fail" };
  const word = { done: "session.stripDone", stopped: "session.stripStopped", carried: "session.stripCarried", open: "session.stripOpen", empty: "session.stripEmpty" } as const;
  return { word: t(word[r.state]), look: r.state === "done" || r.state === "carried" ? "done" : "rest" };
}

/** 지시의 첫 줄(보낸 쪽이 따로 있으면 그것부터). 앞쪽에서 잘린 차례는 그렇다고 적는다 */
export function stripText(turn: Turn): string {
  if (!turn.request) return t("session.stripCut");
  const view = promptView(turn.request.text);
  const src = promptSourceLabel(view);
  const text = firstLine(splitAttachments(view.text).text) || (turn.request.images.length ? t("session.stripPhoto") : view.text.trim().slice(0, 120));
  return src ? `${src} · ${text}` : text;
}

export const stripMark = (turn: Turn, index: number): string => bubbleTime(turn.at) || String(index + 1);
export const stripWhen = (turn: Turn, index: number, now: number): string => [dayHead(turn.at, now), stripMark(turn, index)].filter(Boolean).join(" ");

/** 띠를 얼마나 밀까(순수): 고른 조각이 양옆 24px 안에 다 들어오게. 이미 들어와 있으면 그대로 */
export function stripScroll(left: number, width: number, itemLeft: number, itemWidth: number, pad = 24): number {
  if (itemLeft - pad < left) return Math.max(0, itemLeft - pad);
  if (itemLeft + itemWidth + pad > left + width) return itemLeft + itemWidth + pad - width;
  return left;
}

/** 길게 누름: 이만큼 누르고 있으면 쪽지, 그 전에 이만큼 움직이면 밀기로 본다 */
const HOLD_MS = 400;
const HOLD_SLIP = 10;

/** 걸친 구슬 아래 쪽지의 왼쪽 자리(순수): 구슬 가운데에 맞추되 띠 밖으로 나가지 않게 */
export const tipLeft = (box: number, tip: number, center: number): number => Math.max(0, Math.min(box - tip, center - tip / 2));

/** 상태 표시: 모양으로 가른다(색은 보탤 뿐) */
function Bead({ look }: { look: StripLook }) {
  if (look === "run") return <RunRing size={14} />;
  return (
    <svg className="ccs-strip__bead" data-look={look} width={14} height={14} viewBox="0 0 16 16" aria-hidden="true">
      {look === "done" && <circle className="ccs-strip__dot" cx="8" cy="8" r="4.5" />}
      {look === "rest" && <circle className="ccs-strip__hole" cx="8" cy="8" r="4.5" />}
      {(look === "ask" || look === "fail") && <circle className="ccs-strip__full" cx="8" cy="8" r="8" />}
      {look === "ask" && <path className="ccs-strip__cut" d="M5.9 6.2a2.1 2.1 0 1 1 3 1.9c-.7.4-.9.7-.9 1.4M8 12v.01" />}
      {look === "fail" && <path className="ccs-strip__cut" d="M8 4v4.6M8 11.8v.01" />}
    </svg>
  );
}

export const TurnStrip = memo(function TurnStrip({ items, current, onGo, up = null }: { items: StripItem[]; current: string | null; onGo: (id: string) => void; up?: { seeking: boolean; go: () => void } | null }) {
  const tr = useT();
  const nav = useRef<HTMLElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const tip = useRef<HTMLDivElement>(null);
  /** 쪽지를 띄운 차례(마우스를 올렸거나 키보드로 들어왔거나 길게 눌렀음) */
  const [over, setOver] = useState<string | null>(null);
  /** 손가락으로 누르는 중. shown: 쪽지를 띄웠다 — 손을 떼도 그 차례로 가지 않는다 */
  const hold = useRef<{ timer: number; x: number; y: number; shown: boolean } | null>(null);
  const letGo = () => {
    if (hold.current) clearTimeout(hold.current.timer);
  };
  const press = (e: PointerEvent, id: string) => {
    letGo();
    setOver(null);
    hold.current = null;
    if (e.pointerType === "mouse") return;
    const h = { timer: 0, x: e.clientX, y: e.clientY, shown: false };
    h.timer = window.setTimeout(() => {
      h.shown = true;
      setOver(id);
    }, HOLD_MS);
    hold.current = h;
  };
  const slip = (e: PointerEvent) => {
    const h = hold.current;
    if (h && !h.shown && Math.hypot(e.clientX - h.x, e.clientY - h.y) > HOLD_SLIP) letGo();
  };
  useEffect(() => letGo, []);
  // 손가락으로 띄운 쪽지는 손을 떼도 남는다. 띠 밖을 누르면 닫는다
  useEffect(() => {
    if (over === null) return;
    const close = (e: Event) => {
      if (!nav.current?.contains(e.target as Node)) setOver(null);
    };
    document.addEventListener("pointerdown", close, true);
    return () => document.removeEventListener("pointerdown", close, true);
  }, [over]);
  const at = Math.max(0, items.findIndex((x) => x.id === current));
  const shown = over === null ? undefined : items.find((x) => x.id === over);
  useLayoutEffect(() => {
    const el = box.current;
    const b = el?.children[at] as HTMLElement | undefined;
    if (el && b) el.scrollLeft = stripScroll(el.scrollLeft, el.clientWidth, b.offsetLeft, b.offsetWidth);
  }, [at, items.length]);
  useLayoutEffect(() => {
    const n = nav.current;
    const c = tip.current;
    const b = shown && box.current?.children[items.indexOf(shown)];
    if (!n || !c || !b) return;
    const r = b.getBoundingClientRect();
    c.style.left = `${tipLeft(n.clientWidth, c.offsetWidth, r.left - n.getBoundingClientRect().left + r.width / 2)}px`;
  }, [shown, items, at]);
  const onKey = (e: KeyboardEvent) => {
    if (e.key === "Escape" && over !== null) {
      e.stopPropagation();
      setOver(null);
      return;
    }
    const step = { ArrowRight: 1, ArrowLeft: -1, Home: -items.length, End: items.length }[e.key];
    if (step === undefined || e.metaKey || e.ctrlKey || e.altKey) return;
    e.preventDefault();
    const kids = [...(box.current?.children ?? [])] as HTMLElement[];
    const from = kids.indexOf(document.activeElement as HTMLElement);
    const to = Math.max(0, Math.min(kids.length - 1, (from < 0 ? at : from) + step));
    kids[to]?.focus({ preventScroll: true });
    onGo(items[to]!.id);
  };
  return (
    <nav className="ccs-strip" aria-label={tr("session.stripAria")} ref={nav} onPointerLeave={(e) => e.pointerType === "mouse" && setOver(null)}>
      <div className="ccs-strip__row" ref={box} onKeyDown={onKey} onScroll={() => (letGo(), setOver(null))} onBlur={() => setOver(null)}>
        {items.map((x, i) => (
          <button
            key={x.id}
            type="button"
            className="ccs-strip__item"
            aria-current={i === at ? "true" : undefined}
            aria-label={[x.when, x.text, x.word].filter(Boolean).join(" · ")}
            tabIndex={i === at ? 0 : -1}
            onPointerEnter={(e) => e.pointerType === "mouse" && setOver(x.id)}
            onFocus={(e) => e.currentTarget.matches(":focus-visible") && setOver(x.id)}
            onPointerDown={(e) => press(e, x.id)}
            onPointerMove={slip}
            onPointerUp={letGo}
            onPointerCancel={letGo}
            onContextMenu={(e) => hold.current && e.preventDefault()}
            onClick={() => {
              const held = hold.current?.shown;
              hold.current = null;
              if (!held) onGo(x.id);
            }}
          >
            <Bead look={x.look} />
            {i === at && <span className="ccs-strip__mark">{x.mark}</span>}
          </button>
        ))}
      </div>
      {up && (
        <button type="button" className="ccs-strip__up" aria-label={tr(up.seeking ? "session.stripUpStop" : "session.stripUpAria")} onClick={up.go}>
          {up.seeking && <RunRing size={14} />}
          {tr(up.seeking ? "session.stripUpSeeking" : "session.stripUp")}
          {!up.seeking && <span aria-hidden="true">↑</span>}
        </button>
      )}
      {shown && (
        <div className="ccs-strip__tip" ref={tip} aria-hidden="true">
          <span>{[shown.when, shown.took, shown.word].filter(Boolean).join(" · ")}</span>
          <b>{shown.text}</b>
        </div>
      )}
    </nav>
  );
});
