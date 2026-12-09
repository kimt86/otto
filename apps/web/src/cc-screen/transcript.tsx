// 대화 기록(설계서 §5.4 대화 창): 맨 위 「이전 기록 더 보기」, 차례마다 내 말풍선 / Claude 의 답, 맨 아래 작업 중 표시.
// 맨 아래를 보고 있으면 새 내용이 붙을 때 따라 내려가고, 위로 올리면 멈춘다. 상태: 로딩 skeleton · 못 읽음 · 기록 0 · 없는 세션.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { TranscriptPage } from "../api.ts";
import { WordLink } from "../design/index.ts";
import { RequestBubble, ReplyBlock } from "./turn.tsx";
import { toTurns } from "./turns.ts";

export function Transcript({
  page,
  problem,
  missing,
  loadingOlder,
  stickSignal,
  onOlder,
  askCard = false,
  onRetry,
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
}) {
  const [photo, setPhoto] = useState<string | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const column = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const keepFromBottom = useRef<number | null>(null);
  const lastTop = useRef(0);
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

  const onScroll = () => {
    const el = scroller.current;
    if (!el) return;
    if (el.scrollHeight - el.scrollTop - el.clientHeight < 60) stick.current = true;
    else if (el.scrollTop < lastTop.current - 2) stick.current = false;
    lastTop.current = el.scrollTop;
  };

  const older = () =>
    onOlder(() => {
      const el = scroller.current;
      keepFromBottom.current = el ? el.scrollHeight - el.scrollTop : null;
    });

  return (
    <div className="ccs-log" ref={scroller} onScroll={onScroll} role="log" aria-label="대화 기록">
      <div className="ccs-log__column" ref={column}>
        {missing ? null : problem ? (
          <div className="ccs-log__fail">
            <p className="t-lead ccs-log__fail-line">대화 기록을 아직 못 읽었어요.</p>
            <p className="t-caption ccs-log__fail-why">
              {problem}
              {onRetry && (
                <>
                  <span aria-hidden="true"> · </span>
                  <WordLink label="다시" onClick={onRetry} />
                </>
              )}
            </p>
          </div>
        ) : !page ? (
          <div className="ccs-log__loading" aria-busy="true" aria-label="대화 기록을 읽는 중" />
        ) : turns.length === 0 ? (
          <div className="ccs-log__fail">
            <p className="t-lead ccs-log__fail-line">아직 대화가 없어요.</p>
            <p className="t-caption ccs-log__fail-why">아래 줄로 첫 지시를 보내 보세요.</p>
          </div>
        ) : (
          <>
            {page.start > 0 ? (
              <p className="ccs-older">
                <WordLink label={loadingOlder ? "이전 기록 읽는 중" : "이전 기록 더 보기"} onClick={older} disabled={loadingOlder} />
              </p>
            ) : (
              <p className="ccs-log__start t-label">세션의 처음</p>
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
      </div>
      {photo && (
        <div className="lightbox" role="dialog" aria-label="사진 크게 보기" onClick={() => setPhoto(null)}>
          <img src={photo} alt="" />
        </div>
      )}
    </div>
  );
}
