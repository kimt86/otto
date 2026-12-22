// OTTO 줄이 가는 길 — docs/design.md §4.2 (O-84, 2026-12-23 사용자 「항상 otto에게 대화하는걸로 해」).
//   1. 아는 프로젝트의 `#이름 …` 이면 시키기(POST /api/projects/:id/dispatch — 고르기만 하고 확신이면 5초 셈, dispatch-model.ts DispatchFlow).
//   2. 나머지는 모두 OTTO 와의 대화(CHAT_SHEET_EVENT → otto/conversation.tsx), 지금 화면이 맥락.
// 줄은 글의 뜻을 추측하지 않는다: 말 명령 규칙(POST /api/commands)·기록 한 줄·할 일을 여기서 부르지 않는다.
// 기록하고 할 일을 만드는 것은 OTTO 가 말을 알아듣고 제 도구로 한다.
import { isDispatchText, projectIdOf, splitDispatch } from "../projects/dispatch-model.ts";
import type { Route } from "../nav.ts";
import { askContext, openChatSheet, type ChatSheetOpen } from "./line-events.ts";

type Named = { id: string; name: string; archivedAt: string | null };

/** 한 번 보낸 결과 */
export type LineOutcome =
  /** 시키기: 프로젝트 id·이름·시킬 글(고르기·셈은 DispatchFlow) */
  | { kind: "dispatch"; key: string; name: string; body: string }
  /** 대화로 넘김 */
  | { kind: "chat"; open: ChatSheetOpen };

/** 「#이름 …」 → 프로젝트 id·이름·시킬 글. 시키기 꼴이 아니거나 모르는 이름이면 null(대화로 간다) */
export function dispatchTarget(text: string, projects: Named[]): { key: string; name: string; body: string } | null {
  if (!isDispatchText(text)) return null;
  const sp = splitDispatch(
    text,
    projects.map((p) => p.name),
  );
  const key = sp && projectIdOf(sp.name, projects);
  return sp && key ? { key, ...sp } : null;
}

/** 줄 하나 보내기. 빈 글이면 null */
export function routeLine(text: string, o: { route: Route; projects: Named[] }, chat: (d: ChatSheetOpen) => void = (d) => void openChatSheet(d)): LineOutcome | null {
  const t = text.trim();
  if (!t) return null;
  const d = dispatchTarget(t, o.projects);
  if (d) return { kind: "dispatch", ...d };
  // routed: 「오토야 …」로 시작해도 대화 쪽이 말 명령 규칙을 부르지 않는다
  const open: ChatSheetOpen = { text: t, context: askContext(o.route), routed: true };
  chat(open);
  return { kind: "chat", open };
}
