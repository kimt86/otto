// 차례 띠(O-94): 대화 맨 위에 붙는 패인 홈 한 줄. 차례마다 한 조각 = 번호 · 지시 첫 줄 · 상태 낱말. 누르면 그 차례로 간다.
//   앞 기록이 남아 있으면(쪽이 처음부터가 아니면) 몇 번째인지 모르므로 번호 대신 지시한 시각을 쓴다.
//   수십 개면 가로로 밀고, 지금 보는 차례를 늘 띠 안에 둔다. 키보드는 한 칸(Tab)으로 들어와 ← → Home End 로 옮긴다.
import { memo, useLayoutEffect, useRef, type KeyboardEvent } from "react";
import { promptSourceLabel, promptView } from "@otto/shared/cc-prompt";
import { bubbleTime } from "../chat-parts.tsx";
import { t, useT } from "../i18n.ts";
import { firstLine, type Report } from "./report.ts";
import { splitAttachments, type Turn } from "./turns.ts";

export interface StripItem {
  id: string;
  /** 번호나 시각 */
  mark: string;
  text: string;
  word: string;
  /** 인주로 적나(도는 중·기다림·안 고쳐진 실패) */
  seal: boolean;
}

/** 띠의 낱말: 상태 하나. 끝난 차례에 안 고쳐진 실패가 있으면 그것이 먼저 */
export function stripWord(r: Pick<Report, "state" | "fails">): { word: string; seal: boolean } {
  switch (r.state) {
    case "running":
      return { word: t("session.stripRunning"), seal: true };
    case "approval":
      return { word: t("session.stripApproval"), seal: true };
    case "question":
      return { word: t("session.stripQuestion"), seal: true };
  }
  if (r.fails.open) return { word: t("session.stripFailed", { count: r.fails.open }), seal: true };
  const word = { done: "session.stripDone", stopped: "session.stripStopped", carried: "session.stripCarried", open: "session.stripOpen", empty: "session.stripEmpty" } as const;
  return { word: t(word[r.state]), seal: false };
}

/** 지시의 첫 줄(보낸 쪽이 따로 있으면 그것부터). 앞쪽에서 잘린 차례는 그렇다고 적는다 */
export function stripText(turn: Turn): string {
  if (!turn.request) return t("session.stripCut");
  const view = promptView(turn.request.text);
  const src = promptSourceLabel(view);
  const text = firstLine(splitAttachments(view.text).text) || (turn.request.images.length ? t("session.stripPhoto") : view.text.trim().slice(0, 120));
  return src ? `${src} · ${text}` : text;
}

export const stripMark = (turn: Turn, index: number, whole: boolean) => (whole ? String(index + 1) : bubbleTime(turn.at));

/** 띠를 얼마나 밀까(순수): 고른 조각이 양옆 24px 안에 다 들어오게. 이미 들어와 있으면 그대로 */
export function stripScroll(left: number, width: number, itemLeft: number, itemWidth: number, pad = 24): number {
  if (itemLeft - pad < left) return Math.max(0, itemLeft - pad);
  if (itemLeft + itemWidth + pad > left + width) return itemLeft + itemWidth + pad - width;
  return left;
}

export const TurnStrip = memo(function TurnStrip({ items, current, onGo }: { items: StripItem[]; current: string | null; onGo: (id: string) => void }) {
  const tr = useT();
  const box = useRef<HTMLDivElement>(null);
  const at = Math.max(0, items.findIndex((x) => x.id === current));
  useLayoutEffect(() => {
    const el = box.current;
    const b = el?.children[at] as HTMLElement | undefined;
    if (el && b) el.scrollLeft = stripScroll(el.scrollLeft, el.clientWidth, b.offsetLeft, b.offsetWidth);
  }, [at, items.length]);
  const onKey = (e: KeyboardEvent) => {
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
    <nav className="ccs-strip" aria-label={tr("session.stripAria")}>
      <div className="ccs-strip__row" ref={box} onKeyDown={onKey}>
        {items.map((x, i) => (
          <button key={x.id} type="button" className="ccs-strip__item" aria-current={i === at ? "true" : undefined} tabIndex={i === at ? 0 : -1} title={x.text} onClick={() => onGo(x.id)}>
            <span className="ccs-strip__mark">{x.mark}</span>
            <span className="ccs-strip__text">{x.text}</span>
            <span className={`ccs-strip__word${x.seal ? " ccs-strip__word--seal" : ""}`}>{x.word}</span>
          </button>
        ))}
      </div>
    </nav>
  );
});
