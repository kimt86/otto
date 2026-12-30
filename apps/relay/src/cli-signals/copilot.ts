// GitHub Copilot CLI hook → 공통 신호.
// 출처: https://docs.github.com/en/copilot/reference/hooks-reference (2026-12-30). 1.0.22 를 임시 HOME 과 가짜 모델 서버(COPILOT_OFFLINE)로 띄워 확인했다.
//   camelCase 이벤트는 본문에 이벤트 이름이 없다(notification 만 있음) → 명령이 머리말로 함께 보낸다. timeoutSec 은 초.
//   서브 에이전트 안에서 온 것은 agentId 가 있다. permissionRequest 는 규칙을 보기 **전에** 불려 창이 안 떠도 온다 → notification 의 permission_prompt 를 쓴다.
//   agent_idle 은 뒤에서 도는 에이전트가 쉰다는 뜻이라 본 차례와 상관없다. 멈춤(Esc)을 알리는 hook 은 문서에도 없고 실제로도 오지 않았다.
//   실측: 첫 물음의 userPromptSubmitted 가 sessionStart 보다 **먼저** 온다(sessionStart 는 initialPrompt 를 싣는다).
//   실측: 모델 호출이 끝내 실패하면 errorOccurred(errorContext model_call, recoverable true)만 오고 agentStop 은 없다. 500 을 두 번 받고 되살아난 차례에는 errorOccurred 가 오지 않았다.
// 자리: $COPILOT_HOME(기본 ~/.copilot)/hooks/*.json — 파일마다 따로 읽으므로 우리 파일 하나를 둔다.
import path from "node:path";
import { hookCommand, isObj, signal } from "./common.ts";
import type { SignalAdapter, ToSignal } from "./types.ts";

const EVENTS = ["sessionStart", "userPromptSubmitted", "notification", "postToolUse", "postToolUseFailure", "agentStop", "errorOccurred", "sessionEnd"] as const;
const ASKS = new Set(["permission_prompt", "elicitation_dialog"]);

export const copilotSignal: ToSignal = (b, ctx) => {
  const id = b.sessionId;
  const sub = typeof b.agentId === "string" && b.agentId !== "";
  switch (ctx.event) {
    case "sessionStart":
      if (sub) return null;
      return b.initialPrompt ? signal("copilot", ctx, "start", "working", { id }) : signal("copilot", ctx, "session", "idle", { id });
    case "userPromptSubmitted":
      return sub ? null : signal("copilot", ctx, "start", "working", { id });
    case "notification":
      return ASKS.has(String(b.notification_type)) ? signal("copilot", ctx, "ask", "waiting", { id, message: b.message }) : null;
    case "postToolUse":
    case "postToolUseFailure":
      return signal("copilot", ctx, "answer", "working", { id });
    case "agentStop":
      return sub ? null : signal("copilot", ctx, "stop", "done", { id });
    case "errorOccurred":
      // 도구 오류 따위는 차례가 이어진다. 모델 호출의 실패는 recoverable 이어도 그 차례의 끝이다
      return sub || (b.recoverable !== false && b.errorContext !== "model_call") ? null : signal("copilot", ctx, "stop", "error", { id, message: isObj(b.error) ? b.error.message : undefined });
    case "sessionEnd":
      return sub ? null : signal("copilot", ctx, "end", "idle", { id });
    default:
      return null;
  }
};

export const copilot: SignalAdapter = {
  cli: "copilot",
  toSignal: copilotSignal,
  files: (e) => [
    {
      kind: "own",
      file: path.join(e.env.COPILOT_HOME || path.join(e.home, ".copilot"), "hooks/otto-signals.json"),
      text: `${JSON.stringify({ version: 1, hooks: Object.fromEntries(EVENTS.map((ev) => [ev, [{ type: "command", bash: hookCommand(e.port, "copilot", ev), timeoutSec: 5 }]])) }, null, 2)}\n`,
    },
  ],
};
