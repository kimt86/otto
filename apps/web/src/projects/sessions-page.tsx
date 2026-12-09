// 모든 세션 — docs/design.md §5.4 의 말투로 새로 짠 #/workshop/sessions(D2-6 다듬기).
// 지면 한 장: display 「세션」 → 장 「내 차례 · 도는 중 · 쉬는 중 · 끝남」(빈 장은 그리지 않는다).
// 줄은 프로젝트 방 띠와 같은 부품(FaceLine): 세션 이름 + 상태 낱말 + 마지막 한 줄(caption mono 「otto-ui · 하는 일」).
// 한 세션은 한 번만 나온다(옛 「진행 중」 상자 + 저장소 묶음의 겹침을 없앰). 「답하기」 알약 대신 인주 낱말 「내 차례」.
// 맨 아래 낱말 링크: 새 세션 · 새로 고침 / 승인함 · 사용량 · 아티팩트 · 맡긴 일. 맥이 없으면 한 문장 + 「설정에서 잇기」.
import { useState } from "react";
import type { Approval, CcHost, CcSession } from "../api.ts";
import { Chapter, EmptyLine, WordLink, WordLinks, type WordLinkProps } from "../design/index.ts";
import { workspaceName } from "@otto/shared/workspace";
import { ccRows, type CcRow } from "../cc-screen/cc-home-model.ts";
import { sessionOwnTitle } from "../cc-screen/session-header.tsx";
import { HideSheet } from "../cc-screen/ended.tsx";
import { BroadcastSheet } from "../cc-screen/broadcast.tsx";
import { canSend, isLive } from "../cc-screen/list-model.ts";
import { sessionHash } from "../sessions.tsx";
import { FaceLine, type LineFace, type LineState } from "./room.tsx";
import { agoWord } from "./workshop-list.tsx";
import "./workshop.css";

/** 줄 하나의 얼굴(순수) */
export function sessionFace(r: CcRow, now: number): LineFace {
  const s = r.s;
  const state: LineState = r.group === "waiting" ? "mine" : r.group === "working" ? "running" : r.dot === "bad" ? "check" : s && !isLive(s) ? "done" : "wait";
  const ws = s ? workspaceName(s) : "";
  const when = s ? agoWord(Date.parse(s.updatedAt), now) : "";
  const text = (r.text ?? "").replace(/\s+/g, " ").trim();
  return {
    id: r.key,
    title: s ? sessionOwnTitle(s) : r.name,
    href: r.href,
    state,
    last: [ws, text, r.group === "working" ? "" : when].filter(Boolean).join(" · "),
    myTurn: r.group === "waiting",
  };
}

/** 끝난 세션 → 줄 */
function endedFace(s: CcSession, now: number): LineFace {
  const ws = workspaceName(s);
  return { id: `${s.host}/${s.sessionId}`, title: sessionOwnTitle(s), href: sessionHash(s), state: "done", last: [ws, agoWord(Date.parse(s.endedAt ?? s.updatedAt), now)].filter(Boolean).join(" · "), myTurn: false };
}

export interface SessionsPageProps {
  sessions: CcSession[];
  hosts: CcHost[];
  pending: Approval[];
  pendingBySession: Map<string, number>;
  loaded: boolean;
  now: number;
  onNewSession: () => void;
  onRefresh: () => Promise<void>;
  onReload: () => void;
  onError: (e: unknown) => void;
}

/** 모든 세션(그리기 — 자료는 App 이 읽어 둔 것) */
export function SessionsPage({ sessions, hosts, pending, pendingBySession, loaded, now, onNewSession, onRefresh, onReload, onError }: SessionsPageProps) {
  const [hide, setHide] = useState<CcSession[] | null>(null);
  const [sending, setSending] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const ccPending = pending.filter((a) => a.source === "cc" && a.status === "pending");
  const rows = ccRows(sessions, ccPending, pendingBySession, now, hosts.length > 1);
  const connected = hosts.some((h) => h.connected);
  const chapters: { key: string; title: string; faces: LineFace[]; link?: WordLinkProps }[] = [
    { key: "mine", title: `내 차례`, faces: rows.waiting.map((r) => sessionFace(r, now)) },
    { key: "running", title: "도는 중", faces: rows.working.map((r) => sessionFace(r, now)) },
    { key: "rest", title: "쉬는 중", faces: rows.idle.map((r) => sessionFace(r, now)) },
    {
      key: "done",
      title: "끝남",
      faces: rows.ended.slice(0, 12).map((s) => endedFace(s, now)),
      ...(rows.ended.length ? { link: { label: "목록에서 정리", onClick: () => setHide(rows.ended) } } : {}),
    },
  ].filter((c) => c.faces.length > 0);
  const sendable = sessions.filter(isLive).filter(canSend);
  const refresh = async () => {
    setRefreshing(true);
    try {
      await onRefresh();
    } finally {
      setRefreshing(false);
    }
  };
  return (
    <article className="ws-sessions" aria-label="모든 세션">
      <header className="ws-sessions__head">
        <h1 className="t-display ws-sessions__title">세션</h1>
        <WordLinks
          className="ws-sessions__tools"
          items={[
            { label: "새 세션", onClick: onNewSession, disabled: !connected },
            { label: refreshing ? "새로 받는 중" : "새로 고침", onClick: () => void refresh(), disabled: refreshing || !connected },
            ...(sendable.length > 1 ? [{ label: "여러 세션에 보내기", onClick: () => setSending(true) }] : []),
          ]}
        />
      </header>
      {!loaded ? (
        <div className="ws-sessions__wait" aria-busy="true" aria-label="세션 목록을 읽는 중" />
      ) : !hosts.length ? (
        <EmptyLine sentence="연결된 맥이 아직 없어요." sub="맥에 relay 를 깔고 이으면 그 맥의 세션이 여기 모여요." action={<WordLink label="설정에서 잇기" href="#/settings/connect" />} />
      ) : !chapters.length ? (
        <EmptyLine sentence="지금 도는 세션이 없어요." sub="새 세션을 띄우거나 맥의 herdr 에서 claude 를 실행하면 생겨요." action={connected ? <WordLink label="새 세션" onClick={onNewSession} /> : undefined} />
      ) : (
        <div className="ws-sessions__chapters">
          {chapters.map((c) => (
            <Chapter key={c.key} id={`ws-sessions-${c.key}`} title={c.key === "mine" ? <span className="t-seal">{c.title}</span> : c.title} {...(c.link ? { link: c.link } : {})} className={`ws-sessions__ch ws-sessions__ch--${c.key}`}>
              <ul className="ws-band__lines">
                {/* 장 이름이 이미 「내 차례」「도는 중」이면 줄 끝 낱말은 빼고 줄만(같은 말 반복 없음) */}
                {c.faces.map((f) => (
                  <FaceLine key={f.id} f={c.key === "mine" || c.key === "running" ? { ...f, state: null } : f} />
                ))}
              </ul>
            </Chapter>
          ))}
        </div>
      )}
      <footer className="ws-sessions__foot">
        <WordLinks
          items={[
            { label: `승인함${ccPending.length ? ` ${ccPending.length}` : ""}`, href: "#/workshop/approvals", ...(ccPending.length ? { seal: true } : {}) },
            { label: "사용량", href: "#/workshop/usage" },
            { label: "아티팩트", href: "#/workshop/drafts" },
            { label: "맡긴 일", href: "#/workshop/aside" },
          ]}
        />
      </footer>
      <HideSheet targets={hide} onClose={() => setHide(null)} onDone={onReload} />
      <BroadcastSheet open={sending} choices={sendable} targets={[]} showHost={hosts.length > 1} onClose={() => setSending(false)} onSent={() => {}} onError={onError} />
    </article>
  );
}
