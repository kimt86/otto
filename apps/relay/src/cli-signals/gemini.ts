// Gemini CLI hook → 공통 신호.
// 출처: https://github.com/google-gemini/gemini-cli/blob/main/docs/hooks/reference.md · index.md (2026-12-30, v0.74.1). 이 맥에 없어 실제로 띄워 보지 못했다.
//   공통 칸 session_id·cwd·hook_event_name·timestamp. timeout 은 밀리초. 표준출력은 JSON 만(그래서 `{}` 를 낸다).
//   Notification 은 ToolPermission 하나. 멈춤(Esc)을 알리는 hook 은 없다 → 멈춘 뒤 다음 글을 보낼 때까지 working 으로 남는다.
// 자리: ~/.gemini/settings.json (주석 있는 JSON). $GEMINI_CLI_HOME 이 있으면 그 아래 .gemini (docs/cli/enterprise.md).
import path from "node:path";
import { hookCommand, isHookCommand, isObj, signal } from "./common.ts";
import type { Body, SignalAdapter, ToSignal } from "./types.ts";

const EVENTS = ["SessionStart", "BeforeAgent", "Notification", "AfterTool", "AfterAgent", "SessionEnd"] as const;
const NOTHING = "{}";

export const geminiSignal: ToSignal = (b, ctx) => {
  const id = b.session_id;
  switch (b.hook_event_name) {
    case "SessionStart":
      return signal("gemini", ctx, "session", "idle", { id });
    case "BeforeAgent":
      return signal("gemini", ctx, "start", "working", { id });
    case "Notification":
      return b.notification_type === "ToolPermission" ? signal("gemini", ctx, "ask", "waiting", { id, message: b.message }) : null;
    case "AfterTool":
      return signal("gemini", ctx, "answer", "working", { id });
    case "AfterAgent":
      return signal("gemini", ctx, "stop", "done", { id, message: b.prompt_response });
    case "SessionEnd":
      return signal("gemini", ctx, "end", "idle", { id });
    default:
      return null;
  }
};

export const gemini: SignalAdapter = {
  cli: "gemini",
  toSignal: geminiSignal,
  files: (e) => [
    {
      kind: "json",
      file: path.join(e.env.GEMINI_CLI_HOME || e.home, ".gemini/settings.json"),
      entries: EVENTS.map((ev) => ({
        path: ["hooks", ev],
        as: "item",
        value: { hooks: [{ name: "otto-signals", type: "command", command: hookCommand(e.port, "gemini", ev, NOTHING), timeout: 5000 }] },
      })),
      ours: (v) => {
        const h = isObj(v) && Array.isArray(v.hooks) && v.hooks.length === 1 ? (v.hooks[0] as unknown) : null;
        return isObj(h) && EVENTS.some((ev) => isHookCommand((h as Body).command, "gemini", ev, NOTHING));
      },
    },
  ],
};
