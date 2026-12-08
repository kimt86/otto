// 폰 세션 화면의 「다른 세션」 칩 줄(설계서 §5.4·그림 08): 실행 중 세션마다 알약 칩(상태 점 · 워크스페이스 + 이름 · 승인 수).
// 지금 세션은 accent 로, 그 칩이 가운데 오게 가로 스크롤한다.
import { useEffect, useRef } from "react";
import type { CcSession } from "../api.ts";
import { sessionDisplayName } from "@otto/shared/workspace";
import { SessionLabel, sessionHash, sessionKey } from "../sessions.tsx";
import { SDot, stateLabel } from "../ui/index.ts";
import { displayState, isLive } from "./list-model.ts";

export function SessionStrip({ sessions, current, pendingBySession, now }: { sessions: CcSession[]; current: string; pendingBySession: Map<string, number>; now: number }) {
  const ref = useRef<HTMLElement>(null);
  const live = sessions.filter((s) => isLive(s) || sessionKey(s) === current);
  useEffect(() => {
    const box = ref.current;
    const on = box?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!box || !on) return;
    box.scrollLeft = on.offsetLeft - (box.clientWidth - on.offsetWidth) / 2;
  }, [current, live.length]);
  if (live.length < 2) return null;
  return (
    <nav className="ccs-strip" aria-label="다른 세션" ref={ref}>
      {live.map((s) => {
        const k = sessionKey(s);
        const d = displayState(s, now);
        const n = pendingBySession.get(k) ?? 0;
        return (
          <a key={k} className="ccs-strip__chip" href={sessionHash(s)} aria-current={k === current ? "page" : undefined} title={`${sessionDisplayName(s)}, ${stateLabel(d)}`}>
            <SDot state={d} pulse={d === "working"} />
            <SessionLabel s={s} className="ccs-strip__name" />
            {/* 숫자 대신 상태 점이 이미 승인 대기를 말한다(12-04 — 숫자는 아래 탭 한 곳) */}
            {n > 0 && <span className="visually-hidden">승인 대기 {n}건</span>}
          </a>
        );
      })}
    </nav>
  );
}
