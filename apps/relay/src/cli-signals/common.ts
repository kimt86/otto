// 어댑터들이 함께 쓰는 것: 본문에서 꺼내기, hook 명령 한 줄.
import { CLI_MESSAGE_MAX, isCliSessionId, type CliCue, type CliSignal, type CliState } from "@otto/shared";
import type { Body, SignalCli, SignalCtx } from "./types.ts";

export const SIGNAL_PATH = "/cli-hooks/";
export const signalUrl = (port: number, cli: SignalCli) => `http://127.0.0.1:${port}${SIGNAL_PATH}${cli}`;

export const str = (v: unknown): string | undefined => (typeof v === "string" && v ? v : undefined);

const clip = (s: string) => (s.length > CLI_MESSAGE_MAX ? `${s.slice(0, CLI_MESSAGE_MAX)}…` : s);

export function signal(
  cli: SignalCli,
  ctx: SignalCtx,
  cue: CliCue,
  state: CliState,
  o: { id?: unknown; message?: unknown; turn?: unknown; ask?: string | undefined; switched?: boolean } = {},
): CliSignal {
  const message = str(o.message)?.trim();
  const turn = str(o.turn);
  return {
    pane: ctx.pane,
    agent: cli,
    ...(isCliSessionId(o.id) ? { sessionId: o.id } : {}),
    state,
    ...(message ? { message: clip(message) } : {}),
    at: ctx.now.toISOString(),
    cue,
    ...(turn && turn.length <= 200 ? { turn } : {}),
    ...(o.ask !== undefined ? { ask: o.ask } : {}),
    ...(o.switched ? { switched: true as const } : {}),
  };
}

/**
 * hook 이 부르는 명령 한 줄(sh). OTTO 의 칸이 아니면 보내지 않는다. relay 가 꺼져 있어도, 느려도 CLI 를 막지 않는다(2초, 늘 0 으로 끝남).
 *  -q 사용자의 ~/.curlrc 를 읽지 않음 · --noproxy 로컬 요청이 프록시로 나가지 않게
 *  표준입력은 안 보낼 때도 다 읽는다(닫힌 파이프에 쓰다 CLI 가 오류를 내지 않게)
 *  answer 는 CLI 가 표준출력으로 기다리는 「아무 결정도 안 함」
 */
export function hookCommand(port: number, cli: SignalCli, event: string, answer = ""): string {
  const send = `curl -q -s -m 2 --noproxy '*' -o /dev/null -X POST -H 'Content-Type: application/json' -H "X-Otto-Pane: $OTTO_PANE_ID" -H 'X-Otto-Event: ${event}' --data-binary @- '${signalUrl(port, cli)}'`;
  return `if [ -n "\${OTTO_PANE_ID:-}" ]; then ${send}; else cat >/dev/null; fi; ${answer ? `printf '%s' '${answer}'` : "true"}`;
}

/** 우리가 만든 명령인가 — 포트만 다른 것도 우리 것이다. 사용자가 고친 것은 우리 것이 아니다 */
export function isHookCommand(v: unknown, cli: SignalCli, event: string, answer = ""): boolean {
  if (typeof v !== "string") return false;
  const port = new RegExp(`'http://127\\.0\\.0\\.1:(\\d{1,5})${SIGNAL_PATH}${cli}'`).exec(v)?.[1];
  return port !== undefined && v === hookCommand(Number(port), cli, event, answer);
}

export const isObj = (v: unknown): v is Body => typeof v === "object" && v !== null && !Array.isArray(v);
