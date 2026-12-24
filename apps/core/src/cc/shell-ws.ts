// 셸 화면 WebSocket(웹 리스너 SHELL_WS_PATH) — ttyd 1.7.7 처럼 이진 프레임 첫 바이트가 명령(packages/shared/src/shell-wire.ts).
// 2026-12-10 「터미널 기능을 ssh.akadia.app 에서 구현된 기술로」: 전에는 출력이 SSE(JSON 글)로, 키 입력이 키마다 POST 로 갔다.
//
// - 붙기: 웹이 Access 뒤 POST …/ticket 으로 한 번 쓰는 표를 받고, 첫 메시지(글 JSON {token, cols, rows})로 낸다. 표가 틀리면 4001 로 닫는다.
//   Access 는 Cloudflare 가 이 주소의 업그레이드 요청에도 건다. core 는 표로 한 번 더 확인한다(받아쓰기 dictate.ts 와 같은 길).
// - 출력: relay 가 보낸 바이트를 그대로 OUTPUT/REPLAY 프레임으로(JSON·base64 없음). 끝·닫힘은 EVENT 프레임 뒤 1000 으로 닫는다.
// - 흐름 제어: 웹이 PAUSE/RESUME 을 보내거나(화면이 못 따라감), 이 소켓에 못 보낸 바이트가 SEND_HIGH 를 넘으면(망이 못 따라감) relay 에 shell.flow.
//   ttyd 는 libwebsockets 쓰기 가능 신호로 같은 일을 한다.
// - 감사 로그는 ShellService 가 남긴다(시작·끝·입력 횟수·바이트 — 키 내용은 안 남김).
import type { IncomingMessage } from "node:http";
import type { Duplex } from "node:stream";
import { WebSocketServer, type RawData, type WebSocket } from "ws";
import { MAX_SHELL_INPUT } from "@otto/shared";
import { decodeClient, encodeEvent, encodeOutput, SHELL_WS_PATH, type ShellHello } from "@otto/shared/shell-wire";
import { t } from "../i18n.ts";
import { rawBytes } from "./hub.ts";
import type { ShellEvent, ShellService, ShellTicket } from "./shell.ts";

const HELLO_MS = 5_000;
/** 소켓에 쌓인 못 보낸 바이트가 이보다 많으면 relay 를 멈추고, LOW 아래로 내려오면 푼다 */
export const SEND_HIGH = 1024 * 1024;
export const SEND_LOW = 256 * 1024;
/** 한 프레임 한도(웹은 붙여넣기를 INPUT_CHUNK 로 잘라 보낸다) */
const MAX_FRAME = 4 * MAX_SHELL_INPUT;

const clamp = (n: unknown, lo: number, hi: number, d: number) => (typeof n === "number" && Number.isFinite(n) ? Math.max(lo, Math.min(hi, Math.round(n))) : d);
const utf8 = new TextDecoder();

/** 긴 입력을 relay 한도(MAX_SHELL_INPUT 글자) 안으로 나눈다. 짝 글자(서로게이트)는 가르지 않는다 */
export function splitInput(s: string, max = MAX_SHELL_INPUT): string[] {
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

export class ShellSocketServer {
  private readonly wss = new WebSocketServer({ noServer: true, maxPayload: MAX_FRAME, perMessageDeflate: false });
  private readonly shells: ShellService;

  constructor(shells: ShellService) {
    this.shells = shells;
  }

  /** 웹 리스너 업그레이드 중 SHELL_WS_PATH 만 받는다. 내 경로가 아니면 false */
  upgrade(req: IncomingMessage, socket: Duplex, head: Buffer): boolean {
    if (req.url?.split("?")[0] !== SHELL_WS_PATH) return false;
    this.wss.handleUpgrade(req, socket, head, (ws) => this.accept(ws));
    return true;
  }

  accept(ws: WebSocket): void {
    const helloTimer = setTimeout(() => ws.close(4001, "hello 없음") /* i18n-ignore — 소켓 닫기 까닭(운영) */, HELLO_MS);
    ws.once("message", (data: RawData, isBinary: boolean) => {
      clearTimeout(helloTimer);
      let m: Partial<ShellHello> = {};
      if (!isBinary) {
        try {
          m = JSON.parse(String(data)) as Partial<ShellHello>;
        } catch {
          /* 아래에서 닫음 */
        }
      }
      const ticket = this.shells.takeTicket(m.token);
      if (!ticket) return ws.close(4001, "표가 맞지 않음"); // i18n-ignore — 소켓 닫기 까닭(운영)
      this.run(ws, ticket, { cols: clamp(m.cols, 10, 500, 80), rows: clamp(m.rows, 4, 200, 24) });
    });
    ws.on("close", () => clearTimeout(helloTimer));
    ws.on("error", () => {
      // close 가 뒤따라 온다
    });
  }

  private run(ws: WebSocket, ticket: ShellTicket, size: { cols: number; rows: number }): void {
    const { host } = ticket;
    let shellId = "";
    let clientPaused = false;
    let netPaused = false;
    let sentPaused = false;
    let open = true;
    const setFlow = () => {
      const want = clientPaused || netPaused;
      if (want === sentPaused || !shellId) return;
      sentPaused = want;
      this.shells.flow(host, shellId, listener, want);
    };
    const drained = () => {
      if (netPaused && ws.bufferedAmount < SEND_LOW) {
        netPaused = false;
        setFlow();
      }
    };
    const listener = (e: ShellEvent) => {
      if (!open || ws.readyState !== ws.OPEN) return;
      if (e.kind === "out") {
        ws.send(encodeOutput(e.data, e.replay), drained);
        if (!netPaused && ws.bufferedAmount > SEND_HIGH) {
          netPaused = true;
          setFlow();
        }
        return;
      }
      open = false;
      ws.send(encodeEvent({ t: e.kind, reason: e.reason }));
      ws.close(1000, e.kind);
    };
    const r = this.shells.open(host, ticket.shellId, size, "me", listener, ticket.cwd);
    if (!r.ok) {
      open = false;
      ws.send(encodeEvent({ t: "closed", reason: r.error }));
      ws.close(1000, "closed");
      return;
    }
    shellId = r.shellId;
    ws.send(encodeEvent({ t: "ready", shellId, created: r.created }));
    if (r.created && ticket.run) this.shells.input(host, shellId, `${ticket.run}\r`);
    ws.on("message", (data: RawData, isBinary: boolean) => {
      if (!isBinary || !open) return;
      const f = decodeClient(rawBytes(data));
      if (!f) return;
      switch (f.t) {
        case "input":
          for (const part of splitInput(utf8.decode(f.data))) {
            if (!this.shells.input(host, shellId, part)) {
              listener({ kind: "closed", reason: t("coreWork.ccShellClosed") });
              return;
            }
          }
          return;
        case "resize":
          this.shells.resize(host, shellId, { cols: clamp(f.cols, 10, 500, size.cols), rows: clamp(f.rows, 4, 200, size.rows) });
          return;
        case "pause":
          clientPaused = true;
          setFlow();
          return;
        case "resume":
          clientPaused = false;
          setFlow();
          return;
      }
    });
    ws.on("close", () => {
      open = false;
      this.shells.leave(host, shellId, listener);
    });
  }

  close(): void {
    for (const c of this.wss.clients) c.terminate();
    this.wss.close();
  }
}
