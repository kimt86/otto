// Antigravity CLI(agy) hook → 공통 신호.
// 출처: https://antigravity.google/docs/hooks (2026-12-30) 와 이 맥 agy 1.6.6 의 `--help`·`changelog`. 대화를 실제로 돌리지는 않았다(구독 한도를 쓴다).
//   공통 칸 conversationId·rootConversationId·hookEventName·cwd. 서브 에이전트는 rootConversationId 가 다르다.
//   쓰는 것은 PreInvocation(모델을 부르기 전마다)과 Stop 둘뿐이다. 「답을 기다림」을 알리는 hook 은 없다 → waiting 은 내지 않는다.
//   PreToolUse 로 ask_question 을 볼 수도 있지만 쓰지 않는다: 허락을 정하는 hook 이고, 옛 판은 decision 없는 `{}` 를 거절로 읽었다(changelog).
//   Stop 은 decision 이 필수이고 "continue" 말고는 멈추게 둔다.
// 자리: ~/.gemini/config/hooks.json — 맨 위 칸 하나가 hook 묶음 하나라 우리 이름으로 한 칸만 더한다. 앱·IDE 도 이 파일을 읽지만 OTTO_PANE_ID 가 없어 보내지 않는다.
// `agy --server`(여러 터미널이 한 서버를 나눠 씀)면 hook 이 서버의 환경에서 돌아 칸이 틀릴 수 있다 — 기본은 꺼짐(changelog). OTTO 가 띄울 때 `--no-server` 를 붙이면 확실하다.
import path from "node:path";
import { hookCommand, isHookCommand, isObj, signal } from "./common.ts";
import type { SignalAdapter, ToSignal } from "./types.ts";

export const AGY_KEY = "otto-signals";
const EVENTS = { PreInvocation: "{}", Stop: '{"decision":"stop"}' } as const;

export const agySignal: ToSignal = (b, ctx) => {
  const id = b.conversationId;
  if (typeof b.rootConversationId === "string" && b.rootConversationId && b.rootConversationId !== id) return null;
  if (b.hookEventName === "PreInvocation") return signal("agy", ctx, "start", "working", { id });
  if (b.hookEventName !== "Stop") return null;
  if (b.terminationReason === "ERROR") return signal("agy", ctx, "stop", "error", { id, message: b.error });
  return signal("agy", ctx, "stop", b.terminationReason === "USER_CANCELED" ? "idle" : "done", { id });
};

export const agy: SignalAdapter = {
  cli: "agy",
  toSignal: agySignal,
  files: (e) => [
    {
      kind: "json",
      file: path.join(e.home, ".gemini/config/hooks.json"),
      entries: [
        {
          path: [AGY_KEY],
          as: "key",
          value: Object.fromEntries(Object.entries(EVENTS).map(([ev, answer]) => [ev, [{ type: "command", command: hookCommand(e.port, "agy", ev, answer), timeout: 5 }]])),
        },
      ],
      ours: (v) =>
        isObj(v) &&
        Object.keys(v).length === 2 &&
        Object.entries(EVENTS).every(([ev, answer]) => {
          const list = v[ev];
          return Array.isArray(list) && list.length === 1 && isObj(list[0]) && isHookCommand(list[0].command, "agy", ev, answer);
        }),
    },
  ],
};
