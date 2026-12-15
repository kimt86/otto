// Omi 웨어러블 다리(O-56). Omi iPhone 앱의 Custom STT(「Settings → Developer Settings → Transcription → Custom」)가
// 이 주소로 WebSocket 을 열고 날것 PCM16(리틀 엔디언·모노)을 보낸다. 다리는 그 소리를 기존 마이크 길(G2Service — hello·v1 소리 프레임)로
// 넘기고, OTTO 가 받아쓴 확정 자막을 Omi 가 읽는 꼴 { segments: [{ text, speaker, start, end }] } 으로 돌려준다.
// 그래서 Omi 는 OTTO 에서 마이크 하나(OMI_MIC_ID)로 보이고, 받아쓰기·대화·정리·들은 것은 안경과 같다(O-25).
//
// 규약(Omi 앱 소스 app/lib/services/sockets/pure_streaming_stt.dart 와 docs.omi.me custom-stt, 2026-12-15 읽음):
//   - 주소: 사용자가 넣은 URL + ?language=<말>(앱이 붙임). sample_rate 는 붙지 않는다 → 기본 16000, 사용자가 params 에 sample_rate 를 넣으면 따른다.
//   - 인증: 앱이 따로 넣지 않는다. 2026-12-15 앱 화면에는 머리(headers) 칸이 없다(고급 › 요청 구성 JSON 에만) — 그래서 토큰을 경로에 넣는다:
//     wss://…/omi/stt/<토큰>(기본). 앱이 주소의 쿼리를 language 로 바꿔 쓸 수 있어(Uri.replace) ?token= 은 기댈 수 없다. 머리 Authorization·?token= 도 받는다.
//   - 앱 → 서버: 바이너리 = 소리, 글 = {"type":"CloseStream"}(끝).
//   - 서버 → 앱: 글 프레임만(바이너리는 버림). start·end 는 연결 처음부터 초. 중간 자막은 보내지 않는다(앱이 고침 없이 그대로 받음).
// 시험: g2/omi.test.ts. 문서: docs/plan-omi-notify.md.
import { EventEmitter } from "node:events";
import type { IncomingMessage } from "node:http";
import type { Duplex } from "node:stream";
import { WebSocketServer, type RawData, type WebSocket } from "ws";
import type { Caption } from "./captions.ts";
import { OMI_MIC_ID, OMI_MIC_NAME } from "./service.ts";
import { BYTES_PER_MS, GAP_MS, SAMPLE_RATE } from "./stream.ts";

export const OMI_PATH = "/omi/stt";
/** 받는 표본율: Omi 소비자판·DevKit2 는 16000, DevKit1 옛 펌웨어는 8000(문서) */
const RATES = new Set([8_000, 16_000]);
/** 한 프레임 상한(1MB — 16kHz 로 30초 남짓). 넘으면 닫는다 */
const MAX_FRAME_BYTES = 1 << 20;

/** 다리가 쓰는 G2Service 부분 */
export interface OmiTarget {
  tokenOk(deviceId: string, token: string): boolean;
  acceptVirtual(ws: WebSocket): void;
}

/** 내 경로인가: /omi/stt 또는 /omi/stt/<토큰> */
export function isOmiPath(pathname: string): boolean {
  return pathname === OMI_PATH || /^\/omi\/stt\/[A-Za-z0-9_-]{1,200}$/.test(pathname);
}

/** 요청에서 토큰: Authorization: Bearer <토큰> → 경로 /omi/stt/<토큰> → ?token= */
export function omiToken(req: Pick<IncomingMessage, "headers" | "url">): string | null {
  const h = req.headers.authorization;
  const m = typeof h === "string" ? /^Bearer\s+(\S+)\s*$/i.exec(h) : null;
  if (m) return m[1]!;
  const u = new URL(req.url ?? "/", "http://x");
  const pm = /^\/omi\/stt\/([A-Za-z0-9_-]{1,200})$/.exec(u.pathname);
  if (pm) return pm[1]!;
  const q = u.searchParams.get("token");
  return q && q.length <= 200 ? q : null;
}

/** 8kHz → 16kHz: 표본을 두 번씩(받아쓰기에는 충분 — 걸러 내기 없이) */
export function upsample2(pcm: Buffer): Buffer {
  const out = Buffer.alloc(pcm.length * 2);
  for (let i = 0; i + 1 < pcm.length; i += 2) {
    const v = pcm.readInt16LE(i);
    out.writeInt16LE(v, i * 2);
    out.writeInt16LE(v, i * 2 + 2);
  }
  return out;
}

/** Soniox 화자 번호("1"·"2" …) → Omi 화자 이름(SPEAKER_00 …). 없으면 SPEAKER_00 */
export function omiSpeaker(s: string | undefined): string {
  const n = s && /^\d+$/.test(s) ? Math.max(0, Number(s) - 1) : 0;
  return `SPEAKER_${String(n).padStart(2, "0")}`;
}

/**
 * 녹음 시각 매기기: 소리는 시각 없이 온다. 이어지는 조각은 앞 조각 끝에 붙이고,
 * 실제 시각보다 GAP_MS 넘게 뒤처지면(앱이 멈췄다 다시 보냄) 지금 - 조각 길이로 다시 맞춘다 — 대화 나누기가 그 틈을 조용한 때로 본다.
 */
export class OmiClock {
  private end: number | null = null;
  first: number | null = null;
  next(now: number, ms: number): number {
    const at = this.end === null || now - (this.end + ms) > GAP_MS ? now - ms : this.end;
    this.end = at + ms;
    if (this.first === null) this.first = at;
    return at;
  }
}

/** 확정 자막 → Omi 답 한 줄. 연결 처음(first) 기준 초 */
export function omiSegments(c: Pick<Caption, "text" | "at" | "endAt" | "speaker">, first: number): string | null {
  const text = c.text.trim();
  if (!text) return null;
  const start = Math.max(0, (Date.parse(c.at) - first) / 1000);
  const end = Math.max(start, (Date.parse(c.endAt ?? c.at) - first) / 1000);
  const r = (x: number) => Math.round(x * 100) / 100;
  return JSON.stringify({ segments: [{ text, speaker: omiSpeaker(c.speaker), start: r(start), end: r(end) }] });
}

/**
 * G2Service 쪽에서 본 연결(WebSocket 꼴). service 가 send 한 JSON 을 onServer 로, close 를 onClose 로 넘긴다.
 * service 는 ws.on("message")·once("otto:ready")·send·close·readyState·OPEN 만 쓴다.
 */
class VirtualSocket extends EventEmitter {
  readonly OPEN = 1;
  readyState = 1;
  private readonly onServer: (m: Record<string, unknown>) => void;
  private readonly onClose: (code?: number, reason?: string) => void;
  constructor(onServer: (m: Record<string, unknown>) => void, onClose: (code?: number, reason?: string) => void) {
    super();
    this.onServer = onServer;
    this.onClose = onClose;
  }
  send(data: string): void {
    try {
      const m = JSON.parse(data) as unknown;
      if (m && typeof m === "object") this.onServer(m as Record<string, unknown>);
    } catch {
      /* 바이너리·이상한 것은 버림 */
    }
  }
  close(code?: number, reason?: string): void {
    if (this.readyState !== 1) return;
    this.readyState = 3;
    this.onClose(code, reason);
    this.emit("close", code, reason);
  }
  /** 앱 쪽이 닫힘 */
  gone(): void {
    if (this.readyState !== 1) return;
    this.readyState = 3;
    this.emit("close");
  }
  feed(data: Buffer | string, binary: boolean): void {
    if (this.readyState === 1) this.emit("message", typeof data === "string" ? Buffer.from(data) : data, binary);
  }
}

export interface OmiBridgeOptions {
  now?: () => number;
  log?: (m: string) => void;
}

export class OmiBridge {
  private readonly wss = new WebSocketServer({ noServer: true, maxPayload: MAX_FRAME_BYTES });
  private readonly now: () => number;
  private readonly log: (m: string) => void;
  private readonly target: OmiTarget;

  constructor(target: OmiTarget, o: OmiBridgeOptions = {}) {
    this.target = target;
    this.now = o.now ?? Date.now;
    this.log = o.log ?? (() => {});
  }

  /** machine 리스너 업그레이드 중 OMI_PATH 만 받는다. 내 경로가 아니면 false. 토큰이 틀리면 401 로 끊는다(까닭 같게) */
  upgrade(req: IncomingMessage, socket: Duplex, head: Buffer): boolean {
    const url = new URL(req.url ?? "/", "http://x");
    if (!isOmiPath(url.pathname)) return false;
    const token = omiToken(req);
    if (!token || !this.target.tokenOk(OMI_MIC_ID, token)) {
      socket.end("HTTP/1.1 401 Unauthorized\r\nConnection: close\r\nContent-Length: 0\r\n\r\n");
      return true;
    }
    const rate = Number(url.searchParams.get("sample_rate") ?? SAMPLE_RATE);
    if (!RATES.has(rate)) {
      socket.end("HTTP/1.1 400 Bad Request\r\nConnection: close\r\nContent-Length: 0\r\n\r\n");
      return true;
    }
    this.wss.handleUpgrade(req, socket, head, (ws) => this.connect(ws, token, rate));
    return true;
  }

  private connect(app: WebSocket, token: string, rate: number): void {
    const clock = new OmiClock();
    /** 홀수 바이트로 끊겨 온 나머지(표본 하나는 2바이트) */
    let carry: Buffer = Buffer.alloc(0);
    let sent = 0;
    const v = new VirtualSocket(
      (m) => {
        if (m.t !== "caption" || m.final !== true || typeof m.text !== "string" || typeof m.at !== "string" || clock.first === null) return;
        const line = omiSegments(m as unknown as Caption, clock.first);
        if (line && app.readyState === app.OPEN) {
          app.send(line);
          sent++;
        }
      },
      (code, reason) => {
        if (app.readyState === app.OPEN || app.readyState === app.CONNECTING) app.close(code && code >= 4000 ? code : 1000, reason?.slice(0, 100));
      },
    );
    this.target.acceptVirtual(v as unknown as WebSocket);
    v.feed(JSON.stringify({ t: "hello", deviceId: OMI_MIC_ID, token, kind: "external", name: OMI_MIC_NAME }), false);
    this.log(`[otto-core] Omi 연결(표본율 ${rate})`);

    app.on("message", (data: RawData, isBinary: boolean) => {
      if (!isBinary) {
        let m: { type?: unknown } | null = null;
        try {
          m = JSON.parse(String(data)) as { type?: unknown };
        } catch {
          return;
        }
        // 끝: 일부러 멈춘 것 — 「녹음 끊김」 알림을 걸지 않는다
        if (m?.type === "CloseStream") v.feed(JSON.stringify({ t: "bye" }), false);
        return;
      }
      const raw = Buffer.isBuffer(data) ? data : Array.isArray(data) ? Buffer.concat(data) : Buffer.from(data as ArrayBuffer);
      let pcm = carry.length ? Buffer.concat([carry, raw]) : raw;
      const even = pcm.length - (pcm.length % 2);
      carry = pcm.subarray(even);
      pcm = pcm.subarray(0, even);
      if (!pcm.length) return;
      if (rate === 8_000) pcm = upsample2(pcm);
      const at = clock.next(this.now(), pcm.length / BYTES_PER_MS);
      const head = Buffer.alloc(8);
      head.writeDoubleLE(at, 0);
      v.feed(Buffer.concat([head, pcm]), true);
    });
    app.on("close", () => {
      this.log(`[otto-core] Omi 끊김(보낸 자막 ${sent})`);
      v.gone();
    });
    app.on("error", () => {});
  }

  close(): void {
    for (const c of this.wss.clients) c.terminate();
    this.wss.close();
  }
}
