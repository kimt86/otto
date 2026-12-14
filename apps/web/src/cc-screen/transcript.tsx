// 대화 기록(설계서 §5.4 대화 창): 맨 위 「이전 기록 더 보기」, 차례마다 내 말풍선 / Claude 의 답, 맨 아래 작업 중 표시.
// 맨 아래를 보고 있으면 새 내용이 붙을 때 따라 내려가고, 위로 올리면 멈춘다. 상태: 로딩 skeleton · 못 읽음 · 기록 0 · 없는 세션.
// 세션이 묻는 카드(ask)는 기록 맨 끝 한 항목이다(2026-12-11). 바닥을 보던 중에 새 카드가 오면 카드가 보이게 굴리고(길면 카드 머리까지),
// 위로 올려 둔 동안에는 굴림을 건드리지 않고 칸 아래에 작은 「질문 1 ↓」만 둔다.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { TranscriptPage } from "../api.ts";
import { WordLink } from "../design/index.ts";
import { RequestBubble, ReplyBlock } from "./turn.tsx";
import { CardsJump } from "./approval-rise.tsx";
import { toTurns } from "./turns.ts";
import { useT } from "../i18n.ts";

export function Transcript({
  page,
  problem,
  missing,
  loadingOlder,
  stickSignal,
  onOlder,
  askCard = false,
  onRetry,
  ask = null,
  children,
}: {
  page: TranscriptPage | null;
  problem: string | null;
  /** 세션을 못 찾음(목록 받은 뒤) */
  missing: boolean;
  loadingOlder: boolean;
  /** 바뀌면 맨 아래로 따라가기를 다시 켠다(요청을 보낸 뒤) */
  stickSignal: number;
  /** 이전 쪽 불러오기. 앞에 붙이기 직전에 keep() 을 부르면 보던 자리를 지킨다 */
  onOlder: (keep: () => void) => void;
  /** 이 세션에 기다리는 질문 카드가 있는지(없으면 답 없는 질문에 터미널을 가리킨다) */
  askCard?: boolean;
  /** 못 읽었을 때 「다시」 */
  onRetry?: () => void;
  /** 기록 아래에 붙는 것(작업 중 · 알림 한 줄) */
  children?: ReactNode;
  /** 기록 맨 끝의 카드: key 는 맨 앞 카드 id(바뀌면 새 카드), label 은 카드가 칸 밖일 때 낱말(「질문 1」) */
  ask?: { node: ReactNode; key: string; label: string } | null;
}) {
  const tr = useT();
  const [photo, setPhoto] = useState<string | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const column = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const keepFromBottom = useRef<number | null>(null);
  const lastTop = useRef(0);
  const askRef = useRef<HTMLDivElement>(null);
  const [askHidden, setAskHidden] = useState(false);
  const turns = useMemo(() => toTurns(page?.items ?? []), [page]);

  useEffect(() => {
    stick.current = true;
  }, [stickSignal]);

  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    if (keepFromBottom.current !== null) {
      el.scrollTop = el.scrollHeight - keepFromBottom.current;
      keepFromBottom.current = null;
    } else if (stick.current) el.scrollTop = el.scrollHeight;
  }, [page]);

  // 사진이 늦게 그려지거나 도구 줄을 펼쳐 높이가 바뀌어도, 맨 아래를 보던 중이면 따라 내려간다
  useEffect(() => {
    const el = scroller.current;
    const col = column.current;
    if (!el || !col || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => {
      if (stick.current && keepFromBottom.current === null) el.scrollTop = el.scrollHeight;
    });
    ro.observe(col);
    // 대화 칸 자체가 줄어도(줄 위로 승인 지면이 오르거나 높이가 바뀜) 바닥 근처였으면 다시 바닥에 붙인다 — 무엇을 허락하는지 맥락이 보이게
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  /** 카드를 보인다: 칸에 들면 바닥까지(따라가기 유지), 칸보다 길면 카드 머리를 칸 위에 맞추고 따라가기를 끈다(바닥으로 끌려가지 않게) */
  const showAsk = () => {
    const el = scroller.current;
    const card = askRef.current;
    if (!el || !card) return;
    const bottom = el.scrollHeight - el.clientHeight;
    const top = askTop(el, card) - 16;
    if (top < bottom) {
      el.scrollTop = top;
      stick.current = false;
    } else {
      el.scrollTop = bottom;
      stick.current = true;
    }
    lastTop.current = el.scrollTop;
    setAskHidden(false);
  };

  /** 카드가 칸 밖인지 다시 잰다(굴림·기록·카드가 바뀔 때) */
  const measureAsk = () => {
    const el = scroller.current;
    const card = askRef.current;
    setAskHidden(!!el && !!card && askOutOfView(el.scrollTop, el.clientHeight, askTop(el, card)));
  };

  // 새 카드가 왔을 때(또는 기록을 처음 그렸을 때): 바닥을 보던 중이면 카드가 보이게. 위로 올려 둔 동안은 그대로
  const askKey = ask?.key ?? null;
  const ready = !!page;
  useLayoutEffect(() => {
    if (askKey && ready && stick.current) showAsk();
    else measureAsk();
  }, [askKey, ready]);
  useLayoutEffect(measureAsk, [page]);

  const onScroll = () => {
    const el = scroller.current;
    if (!el) return;
    if (el.scrollHeight - el.scrollTop - el.clientHeight < 60) stick.current = true;
    else if (el.scrollTop < lastTop.current - 2) stick.current = false;
    lastTop.current = el.scrollTop;
    if (askKey) measureAsk();
  };

  const older = () =>
    onOlder(() => {
      const el = scroller.current;
      keepFromBottom.current = el ? el.scrollHeight - el.scrollTop : null;
    });

  return (
    <div className="ccs-logwrap">
      <div className="ccs-log" ref={scroller} onScroll={onScroll} role="log" aria-label={tr("session.transcriptAria")}>
        <div className="ccs-log__column" ref={column}>
          {missing ? null : problem ? (
            <div className="ccs-log__fail">
              <p className="t-lead ccs-log__fail-line">{tr("session.transcriptFail")}</p>
              <p className="t-caption ccs-log__fail-why">
                {problem}
                {onRetry && (
                  <>
                    <span aria-hidden="true"> · </span>
                    <WordLink label={tr("session.transcriptRetry")} onClick={onRetry} />
                  </>
                )}
              </p>
            </div>
          ) : !page ? (
            <div className="ccs-log__loading" aria-busy="true" aria-label={tr("session.transcriptLoading")} />
          ) : turns.length === 0 ? (
            <div className="ccs-log__fail">
              <p className="t-lead ccs-log__fail-line">{tr("session.transcriptEmpty")}</p>
              <p className="t-caption ccs-log__fail-why">{tr("session.transcriptEmptyHint")}</p>
            </div>
          ) : (
            <>
              {page.start > 0 ? (
                <p className="ccs-older">
                  <WordLink label={loadingOlder ? tr("session.transcriptOlderLoading") : tr("session.transcriptOlder")} onClick={older} disabled={loadingOlder} />
                </p>
              ) : (
                <p className="ccs-log__start t-label">{tr("session.transcriptStart")}</p>
              )}
              {turns.map((t) => (
                <div key={t.id} className="ccs-turn">
                  {t.request && <RequestBubble request={t.request} at={t.at} onPhoto={setPhoto} />}
                  <ReplyBlock turn={t} askCard={askCard} />
                </div>
              ))}
            </>
          )}
          {children}
          {ask && (
            <div className="ccs-log__ask" ref={askRef}>
              {ask.node}
            </div>
          )}
        </div>
        {photo && (
          <div className="lightbox" role="dialog" aria-label={tr("session.transcriptPhoto")} onClick={() => setPhoto(null)}>
            <img src={photo} alt="" />
          </div>
        )}
      </div>
      {/* 카드가 칸 밖일 때만: 칸 아래 가운데 작은 낱말 하나(고정 지면 아님) */}
      {ask && askHidden && <CardsJump label={ask.label} onJump={showAsk} />}
    </div>
  );
}

/** 카드 머리의 기록 안 위치(px, scrollTop 과 같은 자) */
function askTop(el: HTMLElement, card: HTMLElement): number {
  return card.getBoundingClientRect().top - el.getBoundingClientRect().top + el.scrollTop;
}

/** 카드가 칸 밖인가(순수): 카드 머리가 칸 아래 끝에서 48px 안쪽까지 오지 않았으면 밖. 카드는 늘 기록 맨 끝이라 위로 넘어가는 일은 없다 */
export function askOutOfView(scrollTop: number, clientHeight: number, cardTop: number): boolean {
  return cardTop > scrollTop + clientHeight - 48;
}
