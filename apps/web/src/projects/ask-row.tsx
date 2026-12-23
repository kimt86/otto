// 기다림 한 줄(O-47) — 작업실 목록·오늘 작업실 장의 프로젝트 줄 아래 「● 질문 · 기록 화면 시안 →」(낱말 표는 asking.tsx AskMark — O-68).
// 누르면 그 세션이 바로 열린다(승인까지 2탭, 스크롤 없음). 누름 칸 높이 44 이상, 인주 글.
// 기다리는 세션이 여럿이면 첫 세션 이름 + 「외 N」(줄은 하나 — 프로젝트 줄보다 커지지 않게).
import { useContext } from "react";
import { sessionHash } from "../nav.ts";
import { SessionsContext } from "../sessions.tsx";
import { sessionOwnTitle } from "../cc-screen/session-header.tsx";
import { useT } from "../i18n.ts";
import { AskMark, type AskKind } from "../asking.tsx";
import "./workshop.css";

export interface AskSession {
  host: string;
  sessionId: string;
  name: string;
  state: string;
}

export interface AskRowFace {
  title: string;
  href: string;
  more: number;
  /** 첫 세션이 기다리는 카드 종류 — 없으면 「승인」 */
  kind?: AskKind;
}

/** 세션 이름: 「otto-ui · 기록 화면 시안」의 저장소 앞머리를 뗀다(방 띠와 같은 규칙) */
export const ownName = (name: string) => name.replace(/^[^·]+ · /, "").trim() || name;

/**
 * 질문·승인 카드를 기다리는 세션 → 한 줄의 얼굴(없으면 null). titleOf 는 세션 목록이 아는 이름(있으면 그것).
 * askOf 는 판정(asking.tsx useAsking().of) — 없으면 상태 needs_attention 만 「승인」으로. 질문을 기다리는 세션이 먼저 선다
 */
export function askRowFace(sessions: AskSession[], titleOf?: (s: AskSession) => string | undefined, askOf?: (s: AskSession) => AskKind | null): AskRowFace | null {
  const kindOf = askOf ?? ((s: AskSession) => (s.state === "needs_attention" ? ("approval" as const) : null));
  const asks = sessions.map((s) => ({ s, kind: kindOf(s) })).filter((x): x is { s: AskSession; kind: AskKind } => !!x.kind);
  const first = asks.find((x) => x.kind === "question") ?? asks[0];
  if (!first) return null;
  return { title: titleOf?.(first.s) || ownName(first.s.name), href: sessionHash(first.s.host, first.s.sessionId), more: asks.length - 1, kind: first.kind };
}

/** 세션 목록(App)이 아는 세션 이름(사용자가 바꾼 이름 포함) — 없으면 undefined */
export function useSessionTitle(): (s: AskSession) => string | undefined {
  const live = useContext(SessionsContext);
  return (s) => {
    const cc = live.find((x) => x.host === s.host && x.sessionId === s.sessionId);
    return cc ? sessionOwnTitle(cc) : undefined;
  };
}

export function AskRow({ face }: { face: AskRowFace | null }) {
  const t = useT();
  if (!face) return null;
  return (
    <a className="ws-ask-row" href={face.href} aria-label={t(face.kind === "question" ? "workshop.askRowAriaQuestion" : "workshop.askRowAria", { title: face.title, more: face.more ? t("workshop.askRowMoreAria", { n: face.more }) : "" })}>
      <AskMark kind={face.kind ?? "approval"} />
      <span className="ws-ask-row__title t-ui">
        {face.title}
        {face.more > 0 && <span className="ws-ask-row__more">{t("workshop.askRowMore", { n: face.more })}</span>}
      </span>
      <span className="ws-ask-row__go" aria-hidden="true">
        →
      </span>
    </a>
  );
}
