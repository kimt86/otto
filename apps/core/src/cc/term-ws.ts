// 지킴이 터미널 화면 WebSocket(웹 리스너 TERM_WS_PATH, O-120). 붙는 법·프레임은 docs/ref/own-terminal.md §3 「웹이 부를 것」.
// Access 뒤 POST 로 한 번 쓰는 표를 받고, 첫 메시지로 낸다. 표가 틀리거나 늦으면 4001.
// 못 보낸 바이트가 SEND_HIGH 를 넘으면 relay 에 멈추라고 한다. 프로그램은 멈추지 않는다 — 밀린 것은 지킴이가 버리고 스냅숏을 새로 준다.
import type { IncomingMessage } from "node:http";
import type { Duplex } from "node:stream";
import { MAX_TERM_INPUT } from "@otto/shared";
import { decodeTermClient, encodeOutput, encodeSnapshot, encodeTermEvent, TERM_WS_PATH } from "@otto/shared/shell-wire";
import { WebSocketServer, type RawData, type WebSocket } from "ws";
import { t } from "../i18n.ts";
import { rawBytes } from "./hub.ts";
import type { TermEvent, TermService, TermSize, TermTarget } from "./term.ts";

const HELLO_MS = 5_000;
/** 소켓에 쌓인 못 보낸 바이트가 이보다 많으면 relay 를 멈추고, LOW 아래로 내려오면 푼다 */
const SEND_HIGH = 1024 * 1024;
const SEND_LOW = 256 * 1024;
const clamp = (n: unknown, lo: number, hi: number, d: number) => (typeof n === "number" && Number.isFinite(n) ? Math.max(lo, Math.min(hi, Math.round(n))) : d);
const sizeOf = (m: { cols?: unknown; rows?: unknown }) => ({ cols: clamp(m.cols, 10, 500, 80), rows: clamp(m.rows, 4, 200, 24) });

/** 긴 입력을 relay 한도(MAX_TERM_INPUT 글자) 안으로 나눈다. 짝 글자(서로게이트)는 가르지 않는다 */
export function splitInput(s: string, max = MAX_TERM_INPUT): string[] {
  const out: string[] = [];
  let i = 0;
  while (i < s.length) {
    let end = Math.min(s.length, i + max);
    const c = s.charCodeAt(end - 1);
    if (end < s.length && c >= 0xd800 && c <= 0xdbff) end--;
    out.push(s.slice(i, end));
    i = end;
  }
  return out;
}

export class TermSocketServer {
  private readonly wss = new WebSocketServer({ noServer: true, maxPayload: 4 * MAX_TERM_INPUT, perMessageDeflate: false });
  private readonly terms: TermService;

  constructor(terms: TermService) {
    this.terms = terms;
  }

  /** TERM_WS_PATH 만 받는다. 내 경로가 아니면 false */
  upgrade(req: IncomingMessage, socket: Duplex, head: Buffer): boolean {
    if (req.url?.split("?")[0] !== TERM_WS_PATH) return false;
    this.wss.handleUpgrade(req, socket, head, (ws) => this.accept(ws));
    return true;
  }

  private accept(ws: WebSocket): void {
    const helloTimer = setTimeout(() => ws.close(4001, "hello 없음") /* i18n-ignore — 소켓 닫기 까닭(운영) */, HELLO_MS);
    ws.once("message", (data: RawData, isBinary: boolean) => {
      clearTimeout(helloTimer);
      let m: { token?: unknown; cols?: unknown; rows?: unknown; view?: unknown; scrollback?: unknown } = {};
      try {
        const v: unknown = isBinary ? null : JSON.parse(String(data));
        if (v && typeof v === "object") m = v;
      } catch {
        // 표가 없으니 아래에서 닫는다
      }
      const target = this.terms.takeTicket(m.token);
      if (!target) return ws.close(4001, "표가 맞지 않음"); // i18n-ignore — 소켓 닫기 까닭(운영)
      this.run(ws, target, { ...sizeOf(m), view: m.view !== false, scrollback: clamp(m.scrollback, 0, 5000, 1000) });
    });
    ws.on("close", () => clearTimeout(helloTimer));
    ws.on("error", () => {
      // close 가 뒤따라 온다
    });
  }

  private run(ws: WebSocket, target: TermTarget, size: TermSize): void {
    const { host } = target;
    let viewId: string | null = null;
    let open = true;
    let view = size.view;
    let clientPaused = false;
    let netPaused = false;
    let sentPaused = false;
    // 한 글자(UTF-8)가 두 프레임에 걸쳐 올 수 있다
    const utf8 = new TextDecoder();
    const setFlow = () => {
      const want = clientPaused || netPaused;
      if (want === sentPaused || !viewId) return;
      sentPaused = want;
      this.terms.flow(host, viewId, want);
    };
    const drained = () => {
      if (!netPaused || ws.bufferedAmount >= SEND_LOW) return;
      netPaused = false;
      setFlow();
    };
    const listener = (e: TermEvent) => {
      if (!open || ws.readyState !== ws.OPEN) return;
      switch (e.kind) {
        case "output":
        case "snapshot":
          ws.send(e.kind === "output" ? encodeOutput(e.data) : encodeSnapshot(e.cols, e.rows, e.data), drained);
          if (!netPaused && ws.bufferedAmount > SEND_HIGH) {
            netPaused = true;
            setFlow();
          }
          return;
        case "state":
          return ws.send(encodeTermEvent({ t: "state", view: e.view, cols: e.cols, rows: e.rows, locked: e.locked }));
        case "exit":
        case "closed":
          open = false;
          ws.send(encodeTermEvent(e.kind === "exit" ? { t: "exit", code: e.code, signal: e.signal, ...(e.closed ? { closed: true } : {}) } : { t: "closed", reason: e.reason, retry: e.retry }));
          ws.close(1000, e.kind);
      }
    };
    const lost = () => listener({ kind: "closed", reason: t("coreWork.ccTermLost"), retry: true });
    viewId = this.terms.attach(target, size, listener);
    if (!viewId) return lost();
    const id = viewId;
    ws.send(encodeTermEvent({ t: "ready", pane: target.pane, view }));
    ws.on("message", (data: RawData, isBinary: boolean) => {
      const f = isBinary && open ? decodeTermClient(rawBytes(data)) : null;
      if (!f) return;
      switch (f.t) {
        case "input": {
          const s = utf8.decode(f.data, { stream: true });
          for (const part of splitInput(s)) if (!this.terms.input(host, id, part)) return lost();
          return;
        }
        case "resize": {
          const s = sizeOf(f);
          if (!view) this.terms.resize(host, id, s.cols, s.rows);
          return;
        }
        case "mode":
          view = f.view;
          // 새 연결은 멈추지 않은 채로 시작한다
          sentPaused = false;
          if (!this.terms.mode(host, id, { ...sizeOf(f), view })) return lost();
          return setFlow();
        case "pause":
        case "resume":
          clientPaused = f.t === "pause";
          return setFlow();
      }
    });
    ws.on("close", () => {
      open = false;
      this.terms.leave(host, id);
    });
  }

  close(): void {
    for (const c of this.wss.clients) c.terminate();
    this.wss.close();
  }
}
