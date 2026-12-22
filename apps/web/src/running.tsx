// 지금 도는 세션 표시 — 한 규칙(decisions O-78). 질문·승인 강조(asking.tsx)의 짝.
//   줄에 `run-hl`(소나무 물 바탕 + 왼쪽 소나무 괘 3px) + 낱말 표 <RunMark>(도는 고리 + 「도는 중」 + 얼마나). 좁은 자리는 고리만 <RunRing>.
// 판정은 isRunning 하나: 일하는 중이거나, 메인 턴은 끝났지만 백그라운드 에이전트가 아직 도는 것. 질문·승인 카드를 기다리면 그쪽이 먼저다(부르는 쪽이 가른다).
import { useContext, useMemo } from "react";
import type { CcSession } from "./api.ts";
import { SessionsContext } from "./sessions.tsx";
import { t as tt, useT } from "./i18n.ts";
import "./running.css";

export interface RunTarget {
  host: string;
  sessionId: string;
  state: string;
}

export const isRunning = (s: { state: string; background?: number | undefined }): boolean => s.state === "working" || (s.state !== "ended" && (s.background ?? 0) > 0);

/** 도는 시간 짧게: 「방금」 · 「12분」 · 「2시간」. 시각을 모르면 빈 글 */
export function runFor(stateAt: string | null | undefined, now: number): string {
  const at = stateAt ? Date.parse(stateAt) : NaN;
  if (!Number.isFinite(at)) return "";
  const m = Math.floor(Math.max(0, now - at) / 60_000);
  if (m < 1) return tt("common.runJust");
  return m < 60 ? tt("common.runMin", { n: m }) : tt("common.runHour", { n: Math.floor(m / 60) });
}

/** 늦게 읽은 줄(프로젝트 보고판)도 App 이 아는 지금 상태로 본다 — 목록에 없으면 줄의 상태 그대로 */
export function useRunning(): { of: (s: RunTarget) => boolean; count: (ss: readonly RunTarget[]) => number } {
  const live = useContext(SessionsContext);
  return useMemo(() => {
    const by = new Map<string, CcSession>(live.map((s) => [`${s.host}/${s.sessionId}`, s]));
    const of = (s: RunTarget) => isRunning(by.get(`${s.host}/${s.sessionId}`) ?? s);
    return { of, count: (ss) => ss.filter(of).length };
  }, [live]);
}

/** 도는 고리. label 이 있으면 화면 읽기에 그 이름(없으면 꾸밈) */
export function RunRing({ size = 14, label, className }: { size?: number; label?: string; className?: string }) {
  return (
    <svg className={`run-ring${className ? ` ${className}` : ""}`} width={size} height={size} viewBox="0 0 16 16" {...(label ? { role: "img", "aria-label": label } : { "aria-hidden": true })}>
      <circle className="run-ring__track" cx="8" cy="8" r="6.5" />
      <circle className="run-ring__arc" cx="8" cy="8" r="6.5" pathLength="100" />
    </svg>
  );
}

/** 낱말 표: 도는 고리 + 「도는 중」(n 이 둘 이상이면 수, time 이 있으면 얼마나) */
export function RunMark({ n = 1, time, className }: { n?: number; time?: string; className?: string }) {
  const t = useT();
  if (n < 1) return null;
  return (
    <span className={`run-mark t-label${className ? ` ${className}` : ""}`} data-running={n}>
      <RunRing />
      <span>
        {n > 1 ? t("common.runningN", { n }) : t("common.running")}
        {time ? ` ${time}` : ""}
      </span>
    </span>
  );
}

/** 줄 강조 클래스(없으면 빈 글) */
export const runHl = (on: boolean): string => (on ? " run-hl" : "");
