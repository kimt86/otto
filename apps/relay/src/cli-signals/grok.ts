// Grok Build CLI hook → 공통 신호.
// 출처: https://docs.grok.com/build/features/hooks.md 와 공식 저장소 https://github.com/xai-org/grok-build 의
//   crates/codegen/xai-grok-pager/docs/user-guide/10-hooks.md · xai-grok-hooks/src/event.rs (2026-12-30, main). 이 맥에 없어 실제로 띄워 보지 못했다.
//   본문은 camelCase(hookEventName 은 snake_case 값), promptId 가 차례 ID. 서브 에이전트는 subagentType 이 있다.
//   Stop·StopFailure·StopCancelled 가운데 하나가 차례의 끝이다. 늦게 올 수 있어 promptId 로 가린다. Stop 은 세션이 닫힐 때도 온다(reason 이 end_turn 이 아님).
//   idle_prompt 는 끝난 뒤 1분쯤에 오는 뒷받침이다. 표준출력은 쓰지 않아도 된다.
// 자리: $GROK_HOME(기본 ~/.grok)/hooks/*.json — 우리 파일 하나를 둔다. 개인 hook 은 따로 허락하지 않아도 돈다.
import path from "node:path";
import { hookCommand, signal, str } from "./common.ts";
import type { SignalAdapter, ToSignal } from "./types.ts";

const EVENTS: Record<string, number> = { SessionStart: 5, UserPromptSubmit: 5, PostToolUse: 5, PostToolUseFailure: 5, Notification: 5, Stop: 5, StopFailure: 5, StopCancelled: 5, SessionEnd: 3 };

export const grokSignal: ToSignal = (b, ctx) => {
  const base = { id: b.sessionId, turn: b.promptId };
  const sub = !!str(b.subagentType);
  switch (b.hookEventName) {
    case "session_start":
      return sub || b.source === "compact" ? null : signal("grok", ctx, "session", "idle", { id: b.sessionId });
    case "user_prompt_submit":
      return sub ? null : signal("grok", ctx, "start", "working", base);
    case "post_tool_use":
    case "post_tool_use_failure":
      return signal("grok", ctx, "answer", "working", base);
    case "notification":
      if (b.notificationType === "permission_prompt") return signal("grok", ctx, "ask", "waiting", { ...base, message: b.message });
      return !sub && b.notificationType === "idle_prompt" ? signal("grok", ctx, "settle", "idle", { id: b.sessionId }) : null;
    case "stop":
      if (sub) return null;
      if (str(b.reason) && b.reason !== "end_turn") return signal("grok", ctx, "end", "idle", { id: b.sessionId });
      return signal("grok", ctx, "stop", "done", { ...base, message: b.lastAssistantMessage });
    case "stop_failure":
      return sub ? null : signal("grok", ctx, "stop", "error", { ...base, message: str(b.errorDetails) ?? str(b.lastAssistantMessage) ?? b.error });
    case "stop_cancelled":
      return sub ? null : signal("grok", ctx, "stop", "idle", base);
    case "session_end":
      return sub ? null : signal("grok", ctx, "end", "idle", { id: b.sessionId });
    default:
      return null;
  }
};

export const grok: SignalAdapter = {
  cli: "grok",
  toSignal: grokSignal,
  files: (e) => [
    {
      kind: "own",
      file: path.join(e.env.GROK_HOME || path.join(e.home, ".grok"), "hooks/otto-signals.json"),
      text: `${JSON.stringify({ hooks: Object.fromEntries(Object.entries(EVENTS).map(([ev, timeout]) => [ev, [{ hooks: [{ type: "command", command: hookCommand(e.port, "grok", ev), timeout }] }]])) }, null, 2)}\n`,
    },
  ],
};
