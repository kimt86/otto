// 질문·승인 카드를 기다리는 세션 강조 — 한 규칙(decisions O-68).
// Claude Code 세션이 AskUserQuestion 질문 카드나 권한 승인 카드를 띄우고 답을 기다리면, 그 세션이 보이는 모든 자리에서 같은 모양으로 강조한다:
//   줄(또는 프로젝트 줄)에 `ask-hl`(인주 물 바탕 + 왼쪽 인주 괘 3px) + 낱말 표 <AskMark>(인주 점 + 「질문」 또는 「승인」, 같은 무게).
// 판정(순수)은 asking-model.ts 의 askingOf 하나. 여기는 문맥(AskingContext — App 이 넣음)·훅·낱말 표.
import { createContext, useContext, useMemo } from "react";
import type { AskKind, AskKinds, AskTarget } from "./asking-model.ts";
import { askingOf, askingOfMany } from "./asking-model.ts";
import { SessionsContext } from "./sessions.tsx";
import { useT } from "./i18n.ts";
import "./asking.css";

export * from "./asking-model.ts";

/** App 이 넣는다: 기다리는 카드의 세션별 종류 */
export const AskingContext = createContext<AskKinds>(new Map());

/**
 * 화면 부품이 쓰는 판정: 카드 종류(AskingContext) + 세션 목록(SessionsContext)의 새 상태.
 * 프로젝트 보고판처럼 늦게 읽은 줄도 App 이 아는 지금 상태로 본다(목록에 없으면 줄의 상태 그대로).
 */
export function useAsking(): { of: (s: AskTarget) => AskKind | null; many: (ss: readonly AskTarget[]) => AskKind | null; kinds: AskKinds } {
  const kinds = useContext(AskingContext);
  const live = useContext(SessionsContext);
  return useMemo(() => {
    const fresh = (s: AskTarget): AskTarget => {
      const cc = live.find((x) => x.host === s.host && x.sessionId === s.sessionId);
      return cc ? { host: s.host, sessionId: s.sessionId, state: cc.state } : s;
    };
    return { of: (s) => askingOf(fresh(s), kinds), many: (ss) => askingOfMany(ss.map(fresh), kinds), kinds };
  }, [kinds, live]);
}

/** 낱말 표: 인주 점 + 「질문」/「승인」(label, 인주). 같은 무게 — 낱말만 다르다 */
export function AskMark({ kind, n = 0, className }: { kind: AskKind | null | undefined; n?: number; className?: string }) {
  const t = useT();
  if (!kind) return null;
  return (
    <span className={`ask-mark t-label${className ? ` ${className}` : ""}`} data-ask-kind={kind} aria-label={`${kind === "question" ? t("common.askQuestionAria") : t("common.askApprovalAria")}${n > 1 ? ` ${n}` : ""}`} role="img">
      <span className="ask-mark__dot" aria-hidden="true" />
      <span aria-hidden="true">{kind === "question" ? t("common.askQuestion") : t("common.askApproval")}{n > 1 ? ` ${n}` : ""}</span>
    </span>
  );
}

/** 줄 강조 클래스(없으면 빈 글) */
export const askHl = (kind: AskKind | null | undefined): string => (kind ? " ask-hl" : "");
