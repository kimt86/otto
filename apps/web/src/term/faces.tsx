// 세션과 터미널을 한 줄 꼴로 — 세션 목록(projects/sessions-page.tsx)과 터미널 옆 목록(rail.tsx)이 같이 쓴다.
import { serviceShort } from "@otto/shared/agents";
import type { AgentPaneView } from "../api.ts";
import { t as tt } from "../i18n.ts";
import type { LineFace } from "../projects/room.tsx";
import { termHash, termState, termSub, termTitle, type TermRef } from "./model.ts";

export function termFace(r: TermRef, panes: readonly AgentPaneView[], showHost: boolean): LineFace {
  const x = r.term;
  const state = termState(x, panes.find((p) => p.host === r.host && p.pane === x.pane));
  return {
    id: `term:${r.host}/${x.pane}`,
    title: termTitle(x, tt("terminal.terminal")),
    href: termHash(r.host, x.pane),
    state,
    last: termSub(r, showHost, tt("terminal.reopened")),
    ask: state === "ask",
    ...(x.agent ? { svc: serviceShort(x.agent) } : x.kind === "claude" ? { svc: "Claude" } : {}),
  };
}
