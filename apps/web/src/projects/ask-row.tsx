// 승인 기다림 한 줄(O-47) — 작업실 목록·오늘 작업실 장의 프로젝트 줄 아래 「승인 기다림 · 기록 화면 시안 →」.
// 누르면 그 세션이 바로 열린다(승인까지 2탭, 스크롤 없음). 누름 칸 높이 44 이상, 인주 글.
// 기다리는 세션이 여럿이면 첫 세션 이름 + 「외 N」(줄은 하나 — 프로젝트 줄보다 커지지 않게).
import { useContext } from "react";
import { sessionHash } from "../nav.ts";
import { SessionsContext } from "../sessions.tsx";
import { sessionOwnTitle } from "../cc-screen/session-header.tsx";
import { useT } from "../i18n.ts";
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
}

/** 세션 이름: 「otto-ui · 기록 화면 시안」의 저장소 앞머리를 뗀다(방 띠와 같은 규칙) */
const ownName = (name: string) => name.replace(/^[^·]+ · /, "").trim() || name;

/** 승인을 기다리는 세션 → 한 줄의 얼굴(없으면 null). titleOf 는 세션 목록이 아는 이름(있으면 그것) */
export function askRowFace(sessions: AskSession[], titleOf?: (s: AskSession) => string | undefined): AskRowFace | null {
  const asks = sessions.filter((s) => s.state === "needs_attention");
  const first = asks[0];
  if (!first) return null;
  return { title: titleOf?.(first) || ownName(first.name), href: sessionHash(first.host, first.sessionId), more: asks.length - 1 };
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
    <a className="ws-ask-row" href={face.href} aria-label={t("workshop.askRowAria", { title: face.title, more: face.more ? t("workshop.askRowMoreAria", { n: face.more }) : "" })}>
      <span className="ws-ask-row__dot" aria-hidden="true" />
      <span className="ws-ask-row__word t-label">{t("workshop.askRowWord")}</span>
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
