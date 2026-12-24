// 셸 화면 연결(2026-12-10 ttyd 식): Access 뒤 POST 로 한 번 쓰는 표를 받고, 웹 리스너 WebSocket 하나로 출력·입력·크기·흐름 제어를 주고받는다.
// 전에는 출력이 SSE(JSON 글), 키 입력이 키마다 POST(한 번에 하나씩 기다림)였다 — 망 왕복이 키마다 붙고 몰아 친 글은 줄을 섰다.
// 프레임 꼴은 packages/shared/src/shell-wire.ts, core 쪽은 apps/core/src/cc/shell-ws.ts.
import { decodeServer, encodeInput, encodePause, encodeResize, encodeResume, type ShellHello, type ShellWireEvent } from "@otto/shared/shell-wire";
import { call } from "./api.ts";
import { t as tr } from "./i18n.ts";

export interface ShellSocketHandlers {
  onReady(shellId: string, created: boolean): void;
  /** 바이트 그대로(xterm.write 가 UTF-8 을 푼다). replay 면 화면을 지우고 다시 그린다 */
  onOutput(data: Uint8Array, replay: boolean): void;
  /** core 가 알린 끝(셸 끝남·다른 창에서 열림 등) */
  onEnd(kind: "exit" | "closed", reason: string): void;
  /** 소켓이 까닭 없이 끊김(망·core 재시작) */
  onDrop(reason: string): void;
}

/** 붙여넣기 한 프레임 한도(core 는 MAX_SHELL_INPUT 글자로 다시 나눈다) */
export const INPUT_CHUNK = 30_000;

export function shellTicket(host: string, shellId: string, fromSession?: string | null): Promise<{ token: string; path: string }> {
  const q = shellId === "new" && fromSession ? `?session=${encodeURIComponent(fromSession)}` : "";
  return call(`/api/cc/shells/${encodeURIComponent(host)}/${encodeURIComponent(shellId)}/ticket${q}`, { method: "POST", body: "{}" });
}

/** 표를 받는 길. 원격 접속(O-115)은 다른 주소에서 받는다 */
export type TicketSource = (shellId: string) => Promise<{ token: string; path: string }>;

export function wsUrl(path: string, loc: Pick<Location, "protocol" | "host"> = location): string {
  return `${loc.protocol === "https:" ? "wss:" : "ws:"}//${loc.host}${path}`;
}

/** 붙은 셸 하나. send 는 이어지지 않았으면 버린다(다시 이었을 때 쌓인 입력이 한꺼번에 들어가 뜻하지 않은 명령이 돌지 않게) */
export class ShellSocket {
  private ws: WebSocket | null = null;
  private ended = false;
  private readonly h: ShellSocketHandlers;

  constructor(h: ShellSocketHandlers) {
    this.h = h;
  }

  get open(): boolean {
    return this.ws?.readyState === WebSocket.OPEN && !this.ended;
  }

  /** 표를 받아 붙는다. 표 받기에서 난 오류(로그인 필요 등)는 그대로 던진다 */
  async connect(host: string, shellId: string, size: { cols: number; rows: number }, fromSession?: string | null, WS: typeof WebSocket = WebSocket, ticket?: TicketSource): Promise<void> {
    const t = await (ticket ? ticket(shellId) : shellTicket(host, shellId, fromSession));
    if (this.ended) return;
    const ws = new WS(wsUrl(t.path));
    ws.binaryType = "arraybuffer";
    this.ws = ws;
    ws.onopen = () => ws.send(JSON.stringify({ token: t.token, ...size } satisfies ShellHello));
    ws.onmessage = (e) => {
      if (!(e.data instanceof ArrayBuffer)) return;
      const f = decodeServer(new Uint8Array(e.data));
      if (!f) return;
      if (f.t === "event") this.event(f.event);
      else this.h.onOutput(f.data, f.t === "replay");
    };
    ws.onclose = (e) => {
      if (this.ws !== ws || this.ended) return;
      this.ended = true;
      this.h.onDrop(e.code === 4001 ? tr("session.shellSocketBadTicket") : tr("session.shellSocketDropped"));
    };
  }

  private event(e: ShellWireEvent): void {
    if (e.t === "ready") {
      this.h.onReady(e.shellId, e.created);
      return;
    }
    this.ended = true;
    this.h.onEnd(e.t, e.reason);
  }

  input(data: string): void {
    if (!this.open || !data) return;
    let i = 0;
    while (i < data.length) {
      let end = Math.min(data.length, i + INPUT_CHUNK);
      const c = data.charCodeAt(end - 1);
      if (end < data.length && c >= 0xd800 && c <= 0xdbff) end--; // 짝 글자는 가르지 않는다
      this.ws!.send(encodeInput(data.slice(i, end)));
      i = end;
    }
  }

  resize(cols: number, rows: number): void {
    if (this.open) this.ws!.send(encodeResize(cols, rows));
  }

  flow(cmd: "pause" | "resume"): void {
    if (this.open) this.ws!.send(cmd === "pause" ? encodePause() : encodeResume());
  }

  close(): void {
    this.ended = true;
    const ws = this.ws;
    this.ws = null;
    if (ws && ws.readyState <= WebSocket.OPEN) ws.close(1000);
  }
}
