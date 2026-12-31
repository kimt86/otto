// 시험용 가짜 relay — 지킴이 터미널을 연 만큼 목록에 싣는다. 바꾸고 싶은 칸은 terms 를 고치고 list() 를 부른다.
import { CAP_TERM, type CoreToRelay, type RelayToCore, type TermInfo } from "@otto/shared";

export async function fakeTermRelay(port: number, host: string, token: string, hello: Record<string, unknown> = {}) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/relay`);
  const got: CoreToRelay[] = [];
  const terms: TermInfo[] = [];
  const send = (m: RelayToCore) => ws.send(JSON.stringify(m));
  const list = () => send({ t: "term.sessions", at: new Date().toISOString(), available: true, sessions: terms });
  let n = 0;
  const ready = new Promise<void>((resolve) =>
    ws.addEventListener("message", (e) => {
      const m = JSON.parse(String(e.data)) as CoreToRelay;
      got.push(m);
      if (m.t === "welcome") {
        list();
        resolve();
      } else if (m.t === "term.open") {
        const pane = `wkaaaa${String(++n).padStart(2, "0")}:p1`;
        terms.push({ pane, kind: m.command ? "command" : "shell", agent: null, sessionId: null, label: m.label ?? null, title: "", cwd: "/", ...(m.machine ? { machine: m.machine } : {}), ...(m.task ? { task: m.task } : {}), startedAt: new Date(Date.UTC(2026, 11, 31) + n * 1000).toISOString(), cols: m.cols, rows: m.rows, busy: false, lastOutputAt: null, exited: null, restored: false, locked: false });
        send({ t: "term.open.result", cmdId: m.cmdId, ok: true, pane });
        list();
      } else if (m.t === "term.label") {
        terms.find((x) => x.pane === m.pane)!.label = m.label;
        send({ t: "prompt.result", cmdId: m.cmdId, ok: true });
        list();
      }
    }),
  );
  await new Promise((r) => ws.addEventListener("open", r));
  send({ t: "hello", protocol: 1, host, token, version: "0.1.0", epoch: "epoch-aaaa", caps: [CAP_TERM], ...hello } as RelayToCore);
  await ready;
  return { ws, got, terms, list, opens: () => got.flatMap((m) => (m.t === "term.open" ? [m] : [])) };
}
