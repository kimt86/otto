// 터미널 왼쪽 목록(O-120): 모든 기기의 세션과 터미널이 한 줄로 선다. 터미널을 보면서 옆 것으로 바로 옮긴다.
// 차례는 답을 기다리는 것이 맨 위, 나머지는 연 차례(새것 먼저)다. 상태가 바뀔 때마다 줄이 자리를 옮기면 누르려던 줄을 놓친다.
import { useContext, useEffect, useRef } from "react";
import { serviceShort } from "@otto/shared/agents";
import { sessionOwnName, workspaceName } from "@otto/shared/workspace";
import type { AgentPaneView, CcSession } from "../api.ts";
import { AskMark, askHl, askingOf, useAsking, type AskKinds } from "../asking.tsx";
import { sessionOwnTitle } from "../cc-screen/session-header.tsx";
import { WordLink } from "../design/index.ts";
import { useT } from "../i18n.ts";
import { StateWord, type LineFace, type LineState } from "../projects/room.tsx";
import { isRunning, RunMark, runHl } from "../running.tsx";
import { sessionHash, sessionKey, SessionsContext } from "../sessions.tsx";
import { agentPaneHash, paneState, paneTitle, useAgentPanes } from "../workshop-agents.ts";
import type { TermHost } from "./api.ts";
import { termFace } from "./faces.tsx";
import { isTermPane, looseTerms, rememberView, viewOf } from "./model.ts";
import { useTerms } from "./use-terms.ts";

interface RailRow {
  f: LineFace;
  at: string;
  /** 누르면 터미널로 열 세션 */
  session?: CcSession;
}

const stateOf = (s: CcSession): LineState => (isRunning(s) ? "running" : s.state === "error" ? "error" : s.state === "done" ? "done" : "idle");

export function railRows(sessions: readonly CcSession[], hosts: readonly TermHost[], panes: readonly AgentPaneView[], kinds: AskKinds, many: boolean, current: string): RailRow[] {
  const live = sessions.filter((s) => s.state !== "ended" || sessionKey(s) === current);
  const rows: RailRow[] = [
    ...live.map((s): RailRow => {
      const asking = s.state === "ended" ? null : askingOf(s, kinds);
      const ws = workspaceName(s);
      return {
        at: s.startedAt,
        session: s,
        f: {
          id: sessionKey(s),
          title: sessionOwnTitle(s),
          href: sessionHash(s),
          state: s.state === "ended" ? "exited" : asking ? "ask" : stateOf(s),
          last: [many ? s.host : "", s.agent ? serviceShort(s.agent) : "", sessionOwnName(s) === ws ? "" : ws].filter(Boolean).join(" · "),
          ask: !!asking,
          ...(asking ? { asking } : {}),
        },
      };
    }),
    ...looseTerms(hosts, sessions).map((r): RailRow => ({ at: r.term.startedAt, f: termFace(r, panes, many) })),
    // 지킴이로 옮기기 전의 herdr 칸
    ...panes
      .filter((p) => !isTermPane(p.pane))
      .map((p): RailRow => {
        const state = paneState(p.status);
        return { at: "", f: { id: `agent:${p.host}/${p.pane}`, title: paneTitle(p), href: agentPaneHash(p.host, p.pane), state, last: many ? p.host : "", ask: state === "ask" } };
      }),
  ];
  const by = (a: RailRow, b: RailRow) => (a.at === b.at ? (a.f.id < b.f.id ? -1 : 1) : a.at < b.at ? 1 : -1);
  return [...rows.filter((r) => r.f.ask).sort(by), ...rows.filter((r) => !r.f.ask).sort(by)];
}

export function TermRail({ current, onNew }: { current: string; onNew?: (() => void) | undefined }) {
  const t = useT();
  const sessions = useContext(SessionsContext);
  const { hosts } = useTerms();
  const panes = useAgentPanes();
  const { kinds } = useAsking();
  const many = new Set([...hosts.map((h) => h.host), ...sessions.map((s) => s.host)]).size > 1;
  const rows = railRows(sessions, hosts, panes, kinds, many, current);
  const box = useRef<HTMLUListElement>(null);
  // 열린 줄이 목록 밖이면 보이게 한 번
  useEffect(() => {
    box.current?.querySelector('[aria-current="page"]')?.scrollIntoView({ block: "nearest" });
  }, [current]);
  return (
    <nav className="tr" aria-label={t("terminal.list")}>
      {onNew && (
        <p className="tr__head">
          <WordLink label={t("terminal.newOne")} onClick={onNew} />
        </p>
      )}
      <ul className="tr__list" ref={box}>
        {rows.map(({ f, session }) => (
          <li key={f.id} className={`tr__li${askHl(f.asking ?? (f.ask ? "approval" : null))}${runHl(!f.ask && f.state === "running")}`}>
            <a
              className="tr__row"
              href={f.href}
              aria-current={f.id === current ? "page" : undefined}
              onClick={() => {
                // 터미널을 보다가 누른 것이라, 보기를 고른 적이 없는 세션은 터미널로 연다
                if (session && isTermPane(session.pane) && !viewOf(f.id)) rememberView(f.id, "term");
              }}
            >
              <span className="tr__title">{f.title}</span>
              {f.asking ? <AskMark kind={f.asking} /> : f.state === "running" ? <RunMark /> : <StateWord state={f.state} />}
              {(f.last || f.svc) && <span className="tr__sub">{[f.svc, f.last].filter(Boolean).join(" · ")}</span>}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
