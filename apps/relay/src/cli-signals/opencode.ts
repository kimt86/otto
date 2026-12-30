// OpenCode 플러그인 → 공통 신호.
// 출처: https://opencode.ai/docs/build/plugins/cli.md (2026-12-30, v2). 이 맥 opencode 2.2.5 를 임시 HOME 과 가짜 모델 서버로 띄워
//   이벤트 이름과 본문을 실측했다: session.execution.{started,succeeded,failed,interrupted} · permission.{asked,replied} · form.{created,replied,cancelled}.
//   v1(session.idle 등)의 이벤트는 다르다 — 1.x 는 다루지 않는다.
// 서버 플러그인이 아니라 **TUI 플러그인**이어야 한다: 서버는 여러 터미널이 나눠 써서 그 환경의 OTTO_PANE_ID 는 서버를 처음 띄운 칸의 것이다.
//   TUI 는 서버의 모든 세션 소식을 받으므로 지금 보이는 세션(과 그 서브 에이전트의 물음)만 보낸다.
// 플러그인은 요청 글이나 답을 보내지 않는다(세션 ID·이벤트 이름·물음의 종류·오류 글만).
// 자리: ~/.config/opencode/plugins/<이름>/tui.ts — 설정 파일(opencode.jsonc·cli.json)을 고치지 않는다.
import path from "node:path";
import { signal, signalUrl, str } from "./common.ts";
import type { SignalAdapter, ToSignal } from "./types.ts";

export const opencodeSignal: ToSignal = (b, ctx) => {
  const base = { id: b.sessionID, switched: true };
  const ask = str(b.ask);
  switch (b.type) {
    case "otto.session":
      // 화면이 다른 세션으로 옮겨 감. 돌고 있는 세션이면 working
      return signal("opencode", ctx, b.status === "running" ? "start" : "session", b.status === "running" ? "working" : "idle", base);
    case "session.execution.started":
      return signal("opencode", ctx, "start", "working", base);
    case "session.execution.succeeded":
      return signal("opencode", ctx, "stop", "done", base);
    case "session.execution.failed":
      return signal("opencode", ctx, "stop", "error", { ...base, message: b.message });
    case "session.execution.interrupted":
      return signal("opencode", ctx, "stop", "idle", base);
    case "permission.asked":
    case "form.created":
      return signal("opencode", ctx, "ask", "waiting", { ...base, ask, message: b.message });
    case "permission.replied":
    case "form.replied":
    case "form.cancelled":
      return signal("opencode", ctx, "answer", "working", { ...base, ask });
    default:
      return null;
  }
};

export function pluginText(port: number): string {
  return `// OTTO signals: tells the OTTO relay on this machine whether this terminal is working, waiting or done.
// Installed by OTTO. Remove it from OTTO, or delete this folder.
const pane = process.env.OTTO_PANE_ID
const url = "${signalUrl(port, "opencode")}"
const kinds = new Set([
  "session.execution.started",
  "session.execution.succeeded",
  "session.execution.failed",
  "session.execution.interrupted",
  "permission.asked",
  "permission.replied",
  "form.created",
  "form.replied",
  "form.cancelled",
])

export default {
  id: "otto.signals",
  setup(context: any) {
    if (!pane) return
    // one at a time, so signals arrive in order
    let queue: Promise<unknown> = Promise.resolve()
    const send = (body: Record<string, unknown>) => {
      queue = queue.then(() =>
        fetch(url, {
          method: "POST",
          headers: { "content-type": "application/json", "x-otto-pane": pane },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(2000),
        }).catch(() => {}),
      )
    }
    const shown = (): string | undefined => {
      const route = context.ui.router.current()
      return route?.type === "session" ? route.sessionID : undefined
    }
    let last: string | undefined
    const follow = () => {
      const id = shown()
      if (!id || id === last) return
      last = id
      send({ type: "otto.session", sessionID: id, status: context.data.session.status(id) })
      // questions that were already open before we looked
      for (const p of context.data.session.permission.list(id) ?? []) send({ type: "permission.asked", sessionID: id, ask: p.id, message: p.action })
      for (const f of context.data.session.form.list(id, context.location) ?? []) send({ type: "form.created", sessionID: id, ask: f.id, message: f.title })
    }
    const stop = context.data.listen((input: any) => {
      const event = input.details
      if (!kinds.has(event?.type)) return
      follow()
      const id = shown()
      const data = event.data ?? {}
      const from = data.sessionID ?? data.form?.sessionID
      if (!id || !from) return
      const asks = !event.type.startsWith("session.")
      if (from !== id && !(asks && context.data.session.root(from) === id)) return
      send({
        type: event.type,
        sessionID: id,
        ask: asks ? (data.requestID ?? data.form?.id ?? data.id) : undefined,
        message: event.type === "permission.asked" ? data.action : event.type === "form.created" ? data.form?.title : data.error?.message,
      })
    })
    const timer = setInterval(follow, 500)
    return () => {
      clearInterval(timer)
      stop()
    }
  },
}
`;
}

export const opencode: SignalAdapter = {
  cli: "opencode",
  toSignal: opencodeSignal,
  files: (e) => [
    { kind: "own", file: path.join(e.env.XDG_CONFIG_HOME || path.join(e.home, ".config"), "opencode/plugins/otto-signals/tui.ts"), text: pluginText(e.port) },
  ],
};
