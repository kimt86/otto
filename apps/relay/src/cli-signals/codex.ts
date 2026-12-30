// Codex CLI hook → 공통 신호.
// 출처: https://learn.chatgpt.com/docs/hooks.md (2026-12-30 에 읽음, 그때 Codex 0.181 알파). 이 맥에 없어 실제로 띄워 보지 못했다 — 시험은 문서의 본문 모양.
//   공통 칸 session_id·transcript_path·cwd·hook_event_name·model, 차례 hook 은 turn_id. 출력 없이 0 으로 끝나면 「결정 없음」.
//   async 는 순서가 뒤바뀔 수 있다고 적혀 있어 쓰지 않는다. SessionEnd·Interrupt 의 timeout 은 3초까지.
//   새로 넣거나 바뀐 hook 은 사용자가 Codex 의 `/hooks` 에서 허락하기 전에는 돌지 않는다.
// 자리: $CODEX_HOME/hooks.json 또는 config.toml 의 [hooks]. 한 폴더에 둘 다 있으면 Codex 가 경고하므로 이미 쓰는 쪽에 넣는다.
//   config.toml 의 [hooks.state] 는 허락 기록이다(codex-rs/config/src/hook_config.rs HooksToml) — hook 정의로 치지 않는다.
import { createHash } from "node:crypto";
import path from "node:path";
import { parse } from "smol-toml";
import { hookCommand, isHookCommand, isObj, signal, str } from "./common.ts";
import type { Body, SignalAdapter, SignalEnv, ToSignal } from "./types.ts";

const EVENTS: Record<string, number> = { SessionStart: 5, UserPromptSubmit: 5, PermissionRequest: 5, PostToolUse: 5, Stop: 5, Interrupt: 3, SessionEnd: 3 };

/** PermissionRequest 에는 도구 호출 ID 가 없다 → 도구 이름과 입력으로 짝을 짓는다. description 은 허락을 물을 때만 붙을 수 있어 뺀다 */
function askKey(b: Body): string {
  const input = isObj(b.tool_input) ? b.tool_input : {};
  const { description: _d, ...rest } = input;
  return createHash("sha256").update(`${String(b.tool_name)}\n${typeof input.command === "string" ? input.command : JSON.stringify(rest)}`).digest("hex").slice(0, 16);
}

export const codexSignal: ToSignal = (b, ctx) => {
  const base = { id: b.session_id, turn: b.turn_id };
  switch (b.hook_event_name) {
    case "SessionStart":
      // compact 는 차례 가운데에도 온다 — 세션이 새로 열린 것이 아니다
      return b.source === "compact" ? null : signal("codex", ctx, "session", "idle", { id: b.session_id });
    case "UserPromptSubmit":
      return signal("codex", ctx, "start", "working", base);
    case "PermissionRequest": {
      const input = isObj(b.tool_input) ? b.tool_input : {};
      return signal("codex", ctx, "ask", "waiting", { ...base, ask: askKey(b), message: str(input.description) ?? str(b.tool_name) });
    }
    case "PostToolUse":
      return signal("codex", ctx, "answer", "working", { ...base, ask: askKey(b) });
    case "Stop":
      return signal("codex", ctx, "stop", "done", { ...base, message: b.last_assistant_message });
    case "Interrupt":
      return signal("codex", ctx, "stop", "idle", base);
    case "SessionEnd":
      return signal("codex", ctx, "end", "idle", { id: b.session_id });
    default:
      return null;
  }
};

export const codexHome = (e: SignalEnv) => e.env.CODEX_HOME || path.join(e.home, ".codex");

function hasInlineHooks(toml: string | null): boolean {
  if (toml === null) return false;
  try {
    const hooks = parse(toml).hooks;
    return isObj(hooks) && Object.keys(hooks).some((k) => k !== "state");
  } catch {
    return false; // 깨진 config.toml — hooks.json 쪽을 쓴다(그 파일은 건드리지 않는다)
  }
}

export const codex: SignalAdapter = {
  cli: "codex",
  toSignal: codexSignal,
  files(e, read) {
    const dir = codexHome(e);
    const json = path.join(dir, "hooks.json");
    const toml = path.join(dir, "config.toml");
    const inToml = read(json) === null && hasInlineHooks(read(toml));
    return [
      {
        kind: inToml ? "toml" : "json",
        file: inToml ? toml : json,
        strict: true,
        entries: Object.entries(EVENTS).map(([ev, timeout]) => ({
          path: ["hooks", ev],
          as: "item",
          value: { hooks: [{ type: "command", command: hookCommand(e.port, "codex", ev), timeout }] },
        })),
        ours: (v) =>
          isObj(v) && Array.isArray(v.hooks) && v.hooks.length === 1 && Object.keys(EVENTS).some((ev) => isObj((v.hooks as unknown[])[0]) && isHookCommand(((v.hooks as Body[])[0] as Body).command, "codex", ev)),
      },
    ];
  },
};
