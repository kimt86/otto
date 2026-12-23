// 연결 상태 낱말 — docs/design.md §5.7. 끊겼을 때만 낱말로 보인다: PC 왼쪽 단·폰 「메뉴」 아래 묶음, 세션 화면 머리.
// 폰 오른쪽 위 상태 점과 「전체 메뉴」 시트는 걷었다(O-100 — 폰 「메뉴」가 PC 왼쪽 단과 같은 것이 됐다).
import { useSyncExternalStore } from "react";
import { connState, subscribeConn, type ConnState } from "../events.ts";
import { t, useT } from "../i18n.ts";

/** 연결 상태 낱말(색 점이 아니라 낱말 — §5.7) */
export const CONN_WORD: Record<ConnState, string> = { get open() { return t("shell.connOpen"); }, get connecting() { return t("shell.connConnecting"); }, get reconnecting() { return t("shell.connReconnecting"); } };

export function useConnState(): ConnState {
  return useSyncExternalStore(subscribeConn, connState, connState);
}

/** 좁은 머리 안(세션 화면)에 끊겼을 때만 보이는 연결 낱말 — 이어져 있으면 아무것도 그리지 않는다 */
export function ConnWord() {
  useT();
  const conn = useConnState();
  if (conn === "open") return null;
  return (
    <span className={`shell-connword t-caption${conn === "reconnecting" ? " t-seal" : ""}`} role="status">
      {CONN_WORD[conn]}
    </span>
  );
}
