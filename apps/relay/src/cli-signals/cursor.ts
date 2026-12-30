// Cursor CLI(cursor-agent, Grok Build 2.0 으로 합쳐지기 전 판) hook → 공통 신호.
// 출처: CLI 가 세션 시작·끝, 글 보냄, 멈춤 hook 을 부른다 — https://cursor.com/changelog/cli-jan-16-2026.
//   본문 모양 — https://cursor.com/docs/hooks.md(2026-12-30, docs.grok.com/build/agents-window/hooks 로 넘어감. 데스크톱 앱 문서다).
//   공통 칸 conversation_id·generation_id·hook_event_name. stop 의 status 는 completed·aborted·error.
//   이 맥에 없어 실제로 띄워 보지 못했다. 판에 따라 beforeSubmitPrompt·stop 이 안 온다는 사용자 보고가 있다(forum.cursor.com/t/148316).
//   허락 창을 알리는 hook 은 없다. 본문에 user_email 이 있다 — 읽지도 넘기지도 않는다.
// 자리: ~/.cursor/hooks.json(version 1). 데스크톱 앱과 Grok Build TUI 도 이 파일을 읽는다 → Grok 본문(hookEventName 이 함께 있음)은 버린다.
import path from "node:path";
import { hookCommand, isHookCommand, isObj, signal } from "./common.ts";
import type { SignalAdapter, ToSignal } from "./types.ts";

const EVENTS = { sessionStart: "{}", beforeSubmitPrompt: '{"continue":true}', stop: "{}", sessionEnd: "{}" } as const;

export const cursorSignal: ToSignal = (b, ctx) => {
  if ("hookEventName" in b) return null;
  const id = b.conversation_id ?? b.session_id;
  const turn = b.generation_id;
  switch (b.hook_event_name) {
    case "sessionStart":
      return b.is_background_agent === true ? null : signal("cursor", ctx, "session", "idle", { id });
    case "beforeSubmitPrompt":
      return signal("cursor", ctx, "start", "working", { id, turn });
    case "stop":
      return signal("cursor", ctx, "stop", b.status === "error" ? "error" : b.status === "aborted" ? "idle" : "done", { id, turn });
    case "sessionEnd":
      return b.is_background_agent === true ? null : signal("cursor", ctx, "end", "idle", { id });
    default:
      return null;
  }
};

export const cursor: SignalAdapter = {
  cli: "cursor",
  toSignal: cursorSignal,
  files: (e) => [
    {
      kind: "json",
      file: path.join(e.home, ".cursor/hooks.json"),
      seed: { version: 1 },
      entries: Object.entries(EVENTS).map(([ev, answer]) => ({ path: ["hooks", ev], as: "item", value: { command: hookCommand(e.port, "cursor", ev, answer), timeout: 5 } })),
      ours: (v) => isObj(v) && Object.entries(EVENTS).some(([ev, answer]) => isHookCommand(v.command, "cursor", ev, answer)),
    },
  ],
};
