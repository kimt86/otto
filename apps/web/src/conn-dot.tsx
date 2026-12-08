// 머리줄 오른쪽 연결 상태 점(설계서 §5.0.4): 실시간(SSE) 연결됨 초록 · 연결 중/다시 연결 중 호박(깜빡임).
// PC 는 끊겼을 때만 글도 같이("다시 연결 중…"), 폰은 점만(이름은 화면 읽기·툴팁). 상태는 events.ts.
// inline: 머리줄이 없는 폰 세션 화면의 제목 줄 안(작은 점, 끊기면 폰에서도 글 — S3 고침 5).
import { useSyncExternalStore } from "react";
import { CONN_LABEL, CONN_SHORT, connState, subscribeConn, type ConnState } from "./events.ts";

export function ConnDotView({ state, inline = false }: { state: ConnState; inline?: boolean }) {
  return (
    <span className={`ui-conn ui-conn--${state}${inline ? " ui-conn--inline" : ""}`} role="status" title={CONN_LABEL[state]} aria-label={CONN_LABEL[state]}>
      <span className="ui-conn__dot" aria-hidden="true" />
      <span className="ui-conn__text" aria-hidden="true">
        {inline ? CONN_SHORT[state] : CONN_LABEL[state]}
      </span>
    </span>
  );
}

export function ConnDot({ inline = false }: { inline?: boolean }) {
  const state = useSyncExternalStore(subscribeConn, connState, connState);
  return <ConnDotView state={state} inline={inline} />;
}
