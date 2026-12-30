// 모든 세션 — docs/design.md §5.4 의 말투로 새로 짠 #/workshop/sessions(D2-6 다듬기).
// 지면 한 장: display 「세션」 → 장 「승인 기다림 · 도는 중 · 쉬는 중 · 끝남」(빈 장은 그리지 않는다).
// 줄은 프로젝트 방 띠와 같은 부품(FaceLine): 세션 이름 + 상태 낱말 + 마지막 한 줄(caption mono 「otto-ui · 하는 일」).
// 한 세션은 한 번만 나온다(옛 「진행 중」 상자 + 저장소 묶음의 겹침을 없앰). 「답하기」 알약 대신 인주 장 이름 「승인 기다림」(카드가 있거나 needs_attention — 사실만, O-30).
// 맨 위 코드 칸 낱말 줄과 승인함은 없앴다(O-106). 세션에 붙지 않은 승인 카드(새 폴더 신뢰 질문 등)는 여기 맨 위에서 바로 답한다(LooseCards).
// 눈썹 · 표제 · 장마다 수 한 줄 · 새 세션 · 새로 고침(J1-4).
// 맥이 없으면 한 문장 + 「설정에서 잇기」.
import { serviceShort } from "@otto/shared/agents";
import { useEffect, useRef, useState } from "react";
import { useKeyAction, useRovingList } from "../shell/key-layer.tsx";
import type { Approval, CcHost, CcSession } from "../api.ts";
import { Chapter, EmptyLine, WordLink, WordLinks, type WordLinkProps } from "../design/index.ts";
import { workspaceName } from "@otto/shared/workspace";
import { ccRows, type CcRow } from "../cc-screen/cc-home-model.ts";
import { sessionOwnTitle } from "../cc-screen/session-header.tsx";
import { HideSheet } from "../cc-screen/ended.tsx";
import { BroadcastSheet } from "../cc-screen/broadcast.tsx";
import { canSend, isLive } from "../cc-screen/list-model.ts";
import { sessionHash } from "../sessions.tsx";
import { ApprovalCard, collapsedLine } from "../approvals.tsx";
import { FaceLine, type LineFace, type LineState } from "./room.tsx";
import { askingOf, askKindOfCard, useAsking, type AskKinds } from "../asking.tsx";
import { agoWord } from "./workshop-list.tsx";
import { t as tt, useT } from "../i18n.ts";
import { shortPath } from "../sessions.tsx";
import type { AgentPaneView } from "../api.ts";
import { agentPaneHash, paneState, paneTitle, useAgentPanes } from "../workshop-agents.ts";
import { termFace } from "../term/faces.tsx";
import { isTermPane, looseTerms } from "../term/model.ts";
import { useTerms } from "../term/use-terms.ts";
import "./workshop.css";

/** 승인 기다림 줄의 둘째 줄: 무엇을 기다리나(사람 말) · 언제 — 명령은 줄을 눌러 들어가서 본다 */
export function waitLine(r: CcRow, cards: Approval[], now: number): string {
  const card = r.key.startsWith("a:") ? cards.find((a) => `a:${a.id}` === r.key) : cards.find((a) => {
    const p = (a.payload ?? {}) as { host?: string; sessionId?: string };
    return r.s && p.host === r.s.host && p.sessionId === r.s.sessionId;
  });
  const ws = r.s ? workspaceName(r.s) : "";
  if (!card) return [ws, tt("workshop.sessionsPageWaiting"), r.s ? agoWord(Date.parse(r.s.updatedAt), now) : ""].filter(Boolean).join(" · ");
  const more = cards.filter((a) => a !== card && r.s && (a.payload as { sessionId?: string } | undefined)?.sessionId === r.s.sessionId).length;
  return [ws, `${collapsedLine(card).title}${more ? tt("workshop.sessionsPageMore", { n: more }) : ""}`, agoWord(Date.parse(card.createdAt), now)].filter(Boolean).join(" · ");
}

/** 줄 하나의 얼굴(순수) */
export function sessionFace(r: CcRow, now: number, cards: Approval[] = [], kinds: AskKinds = new Map(), showHost = false): LineFace {
  const s = r.s;
  const state: LineState = r.group === "waiting" ? "ask" : r.group === "working" ? "running" : r.dot === "bad" ? "error" : s && !isLive(s) ? "done" : "idle";
  const at = s && showHost ? s.host : "";
  const ws = s ? workspaceName(s) : "";
  const when = s ? agoWord(Date.parse(s.updatedAt), now) : "";
  const text = (r.text ?? "").replace(/\s+/g, " ").trim();
  // 기다리는 카드 종류(O-68): 세션이면 판정 하나(askingOf), 세션 없는 카드 줄은 그 카드에서. 모르면 「승인」
  const card = r.key.startsWith("a:") ? cards.find((a) => `a:${a.id}` === r.key) : undefined;
  const asking = r.group === "waiting" ? ((s ? askingOf(s, kinds) : null) ?? (card ? askKindOfCard(card)?.kind : null) ?? "approval") : null;
  return {
    id: r.key,
    title: s ? sessionOwnTitle(s) : r.name,
    href: r.href,
    state,
    last: r.group === "waiting" ? [at, waitLine(r, cards, now)].filter(Boolean).join(" · ") : [at, ws, text, r.group === "working" ? "" : when].filter(Boolean).join(" · "),
    ask: r.group === "waiting",
    ...(asking ? { asking } : {}),
    ...(s ? { svc: serviceShort(s.agent) } : {}),
  };
}

/** 다른 회사 에이전트 칸 → 줄(O-55): 이름 「Antigravity CLI · 폴더」, 마지막 줄에 회사 · 맥 · 폴더 */
export function agentFace(p: AgentPaneView, showHost: boolean): LineFace {
  const state = paneState(p.status);
  return {
    id: `agent:${p.host}/${p.pane}`,
    title: paneTitle(p),
    href: agentPaneHash(p.host, p.pane),
    state,
    last: [p.vendor, showHost ? p.host : "", p.cwd ? shortPath(p.cwd) : ""].filter(Boolean).join(" · "),
    ask: state === "ask",
    svc: serviceShort(p.agent),
  };
}

/** 끝난 세션 → 줄 */
function endedFace(s: CcSession, now: number, showHost: boolean): LineFace {
  const ws = workspaceName(s);
  return { id: `${s.host}/${s.sessionId}`, title: sessionOwnTitle(s), href: sessionHash(s), state: "done", last: [showHost ? s.host : "", ws, agoWord(Date.parse(s.endedAt ?? s.updatedAt), now)].filter(Boolean).join(" · "), ask: false, svc: serviceShort(s.agent) };
}

export interface SessionsPageProps {
  /** 다른 회사 에이전트 칸(시험·미리 보기용 — 없으면 스스로 읽는다) */
  agentPanes?: AgentPaneView[];
  sessions: CcSession[];
  hosts: CcHost[];
  pending: Approval[];
  pendingBySession: Map<string, number>;
  loaded: boolean;
  now: number;
  onNewSession: () => void;
  onRefresh: () => Promise<void>;
  onReload: () => void;
  /** 여기서 승인 카드에 답했을 때(기다리는 승인 다시 읽기) */
  onApprovalChange?: () => void;
  onError: (e: unknown) => void;
}

/** 주소 #/workshop/sessions?card=<id> 의 id(없으면 null) */
export function focusCardOf(hash: string): string | null {
  const i = hash.indexOf("?");
  return i < 0 ? null : new URLSearchParams(hash.slice(i + 1)).get("card") || null;
}

/** 세션에 붙지 않은 승인 카드들. 답한 것은 이 화면을 떠날 때까지 그 자리에 영수증으로 남는다. 위험 표시가 붙은 것은 두 번 눌러야 한다 */
function LooseCards({ cards, onChange }: { cards: Approval[]; onChange: (a: Approval) => void }) {
  const focus = typeof location === "undefined" ? null : focusCardOf(location.hash);
  const box = useRef<HTMLUListElement>(null);
  const shown = focus !== null && cards.some((a) => a.id === focus);
  useEffect(() => {
    if (shown) box.current?.querySelector(`[data-approval-id="${CSS.escape(focus!)}"]`)?.scrollIntoView({ block: "center" });
  }, [focus, shown]);
  return (
    <ul className="ws-sessions__cards" ref={box}>
      {cards.map((a) => (
        <li key={a.id}>
          <ApprovalCard approval={a} onChange={onChange} confirmDanger focused={a.id === focus} />
        </li>
      ))}
    </ul>
  );
}

/** 모든 세션(그리기 — 자료는 App 이 읽어 둔 것) */
export function SessionsPage({ agentPanes: givenPanes, sessions, hosts, pending, pendingBySession, loaded, now, onNewSession, onRefresh, onReload, onApprovalChange, onError }: SessionsPageProps) {
  const t = useT();
  const readPanes = useAgentPanes();
  const agentPanes = givenPanes ?? readPanes;
  const { hosts: termHosts } = useTerms();
  const many = new Set([...hosts.map((h) => h.name), ...termHosts.map((h) => h.host)]).size > 1;
  // 모든 기기의 세션·다른 CLI·그냥 터미널이 한 목록에 선다(O-120). 상태를 아는 CLI 는 Claude 세션과 같은 장에, 셸과 모르는 CLI 는 「터미널」 장에
  const others: LineFace[] = [
    ...looseTerms(termHosts, sessions).map((r) => termFace(r, agentPanes, many)),
    ...agentPanes.filter((p) => !isTermPane(p.pane)).map((p) => agentFace(p, many)),
  ];
  const of = (...states: LineState[]) => others.filter((f) => states.includes(f.state));
  const [hide, setHide] = useState<CcSession[] | null>(null);
  const [sending, setSending] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  // J/K 줄 옮기기 · N 새 세션(O-38)
  useRovingList(".ws-sessions", { items: "a.ws-line__in" });
  useKeyAction("new", onNewSession);
  const ccPending = pending.filter((a) => a.source === "cc" && a.status === "pending");
  const rows = ccRows(sessions, ccPending, pendingBySession, now, many);
  const { kinds } = useAsking();
  const [answered, setAnswered] = useState<Approval[]>([]);
  const looseIds = new Set(rows.waiting.filter((r) => !r.s).map((r) => r.key));
  const waitingLoose = ccPending.filter((a) => looseIds.has(`a:${a.id}`) && !answered.some((d) => d.id === a.id));
  const loose = [...waitingLoose, ...answered];
  const onAnswer = (a: Approval) => {
    if (a.status !== "pending") setAnswered((d) => [...d.filter((x) => x.id !== a.id), a]);
    onApprovalChange?.();
  };
  const connected = hosts.some((h) => h.connected);
  const chapters: { key: string; title: string; faces: LineFace[]; link?: WordLinkProps }[] = [
    { key: "ask", title: t("workshop.sessionsPageAsk"), faces: rows.waiting.filter((r) => r.s).map((r) => sessionFace(r, now, ccPending, kinds, many)).concat(of("ask")) },
    { key: "running", title: t("workshop.sessionsPageRunning"), faces: rows.working.map((r) => sessionFace(r, now, [], undefined, many)).concat(of("running")) },
    { key: "rest", title: t("workshop.sessionsPageIdle"), faces: rows.idle.map((r) => sessionFace(r, now, [], undefined, many)).concat(of("idle", "done")) },
    { key: "terms", title: t("terminal.groupTerms"), faces: of("busy", "quiet", "unknown") },
    {
      key: "done",
      title: t("workshop.sessionsPageEnded"),
      faces: [...of("exited"), ...rows.ended.slice(0, 12).map((s) => endedFace(s, now, many))],
      ...(rows.ended.length ? { link: { label: t("workshop.sessionsPageClear"), onClick: () => setHide(rows.ended) } } : {}),
    },
  ].filter((c) => c.faces.length > 0 || (c.key === "ask" && loose.length > 0));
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
    <article className="ws-sessions" aria-label={t("workshop.sessionsPageAria")}>
      <header className="ws-sessions__head">
        <p className="t-label ws-sessions__eyebrow">{t("session.acpSessionsEyebrow")}</p>
        <h1 className="t-display ws-sessions__title">{t("workshop.sessionsPageTitle")}</h1>
        {chapters.length > 0 && <p className="t-caption ws-sessions__sum">{chapters.map((c) => `${c.title} ${c.faces.length + (c.key === "ask" ? waitingLoose.length : 0)}`).join(" · ")}</p>}
        <WordLinks
          className="ws-sessions__tools"
          items={[
            { label: t("terminal.newOne"), onClick: onNewSession, disabled: !connected },
            { label: refreshing ? t("workshop.sessionsPageRefreshing") : t("workshop.sessionsPageRefresh"), onClick: () => void refresh(), disabled: refreshing || !connected },
            ...(sendable.length > 1 ? [{ label: t("workshop.sessionsPageBroadcast"), onClick: () => setSending(true) }] : []),
          ]}
        />
      </header>
      {!loaded ? (
        <div className="ws-sessions__wait" aria-busy="true" aria-label={t("workshop.sessionsPageLoading")} />
      ) : !hosts.length && !loose.length ? (
        <EmptyLine sentence={t("workshop.sessionsPageNoMac")} sub={t("workshop.sessionsPageNoMacSub")} action={<WordLink label={t("workshop.sessionsPageConnect")} href="#/settings/connect" />} />
      ) : !chapters.length ? (
        <EmptyLine sentence={t("workshop.sessionsPageNone")} sub={t("workshop.sessionsPageNoneSub")} action={connected ? <WordLink label={t("terminal.newOne")} onClick={onNewSession} /> : undefined} />
      ) : (
        <div className="ws-sessions__chapters">
          {chapters.map((c) => (
            <Chapter key={c.key} id={`ws-sessions-${c.key}`} title={c.key === "ask" ? <span className="t-seal">{c.title}</span> : c.title} {...(c.link ? { link: c.link } : {})} className={`ws-sessions__ch ws-sessions__ch--${c.key}`}>
              {c.key === "ask" && loose.length > 0 && <LooseCards cards={loose} onChange={onAnswer} />}
              <ul className="ws-band__lines">
                {/* 장 이름이 이미 「승인 기다림」「도는 중」이면 줄 끝 낱말은 빼고 줄만(같은 말 반복 없음) */}
                {c.faces.map((f) => (
                  <FaceLine key={f.id} f={c.key === "ask" ? { ...f, state: null } : f} />
                ))}
              </ul>
            </Chapter>
          ))}
        </div>
      )}
      <HideSheet targets={hide} onClose={() => setHide(null)} onDone={onReload} />
      <BroadcastSheet open={sending} choices={sendable} targets={[]} showHost={many} onClose={() => setSending(false)} onSent={() => {}} onError={onError} />
    </article>
  );
}
