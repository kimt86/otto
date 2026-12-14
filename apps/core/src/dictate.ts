// 받아쓰기(2026-11-27 사용자 「마이크 입력 기능 넣어줘」 — 모든 입력창, Soniox): 웹 입력창의 마이크 단추가 말한 것을 글로 채운다.
//   1) POST /api/dictate(Access 뒤) → 한 번 쓰는 토큰(60초) + 소리 보낼 경로. 토큰은 해시로만 들고, 붙을 때 지운다.
//   2) 같은 출처 WebSocket DICTATE_PATH: 첫 메시지 { t: "hello", token } → Soniox 연결 → { t: "ready" }.
//      그 뒤 바이너리 = pcm_s16le 16kHz 모노(웹이 그대로 만든다 — Soniox 가 받는 모양). { t: "stop" } = 말 끝(남은 것을 확정하고 닫는다).
//   3) core → 웹: { t: "text", final, partial }(이 연결에서 지금까지 확정된 글 전부 + 아직 바뀔 수 있는 글), 끝에 { t: "done", final }.
//      말 한 마디가 끝나면(Soniox 말끝 <end>·<fin>, 또는 끝냄에 남은 확정 글) { t: "utterance", text } — 음성 조작 모드(O-37)가 한 마디씩 받는다.
// G2 상시 청취(g2/sonioxline.ts)와 따로 — 받아쓰기는 단추를 누른 동안만 연결을 연다(Soniox 는 스트림 길이로 과금 — 한 번에 DICTATE_MAX_MS 까지).
// 웹 리스너의 업그레이드는 Hono(Access 검사)를 거치지 않는다 — 그래서 Access 뒤의 POST 가 내준 토큰으로만 붙는다(다른 사이트는 토큰을 읽을 수 없다).
// 감사 로그에는 길이·글자 수만(말한 글은 남기지 않는다).
import { createHash, randomBytes } from "node:crypto";
import type { IncomingMessage } from "node:http";
import type { Duplex } from "node:stream";
import { WebSocketServer, type RawData, type WebSocket } from "ws";
import { isTranslationToken, type SonioxToken } from "./g2/soniox.ts";
import type { SttFactory, SttStream } from "./g2/sonioxline.ts";
import { t as tr } from "./i18n.ts";

export const DICTATE_PATH = "/api/dictate/stream";
/** 한 번 받아쓰기 최대 길이 — 넘으면 말 끝으로 보고 닫는다(단추를 켜 둔 채 잊어도 과금이 길어지지 않게) */
export const DICTATE_MAX_MS = 5 * 60_000;
/** 토큰 유효 시간 */
export const TOKEN_TTL_MS = 60_000;
/** hello 를 기다리는 시간 */
const HELLO_MS = 5_000;
/** { t: "stop" } 뒤 Soniox 가 finished 를 안 주면 이만큼 뒤 닫는다 */
const STOP_WAIT_MS = 8_000;
/** 동시에 열 수 있는 받아쓰기 */
export const MAX_ACTIVE = 3;
/** Soniox 가 열리기 전 모아 둘 소리(바이트) — 16kHz s16le 30초 */
const PRE_BYTES = 30 * 32_000;

const sha = (s: string) => createHash("sha256").update(s).digest("hex");

/** 이 연결에서 지금까지의 글: 확정은 쌓고, 비확정은 응답마다 새로 온 것으로 바꾼다. 말끝·finalize 표시와 번역 토큰은 뺀다 */
export class DictateText {
  final = "";
  partial = "";
  /** 한 마디로 내보낸 확정 글 길이 */
  private cut = 0;
  /** 이번 응답까지 끝난 말 마디들(말끝 표시 기준, 빈 것 빼고) */
  push(tokens: SonioxToken[]): string[] {
    let partial = "";
    const done: string[] = [];
    for (const t of tokens) {
      if (isTranslationToken(t)) continue;
      if (t.text === "<end>" || t.text === "<fin>") {
        const u = this.flush();
        if (u) done.push(u);
        continue;
      }
      if (t.is_final) this.final += t.text;
      else partial += t.text;
    }
    this.partial = partial;
    return done;
  }
  /** 아직 마디로 내보내지 않은 확정 글(끝냄 때 남은 것) */
  flush(): string | null {
    const u = this.final.slice(this.cut).trim();
    this.cut = this.final.length;
    return u || null;
  }
}

export interface DictateDeps {
  /** Soniox 연결 만들기(키가 없으면 null — POST 가 503) */
  stt: SttFactory | null;
  audit: (actor: string, action: string, target: string, detail: Record<string, unknown>) => void;
  log?: (m: string) => void;
  now?: () => number;
}

export class DictateService {
  private readonly tokens = new Map<string, number>();
  private readonly wss = new WebSocketServer({ noServer: true, maxPayload: 256 * 1024 });
  private active = 0;
  private readonly d: DictateDeps;
  private readonly now: () => number;

  constructor(d: DictateDeps) {
    this.d = d;
    this.now = d.now ?? Date.now;
  }

  get available(): boolean {
    return !!this.d.stt;
  }

  /** 새 토큰(한 번 쓰고, TOKEN_TTL_MS 안에) */
  issue(): { token: string; path: string } {
    const t = this.now();
    for (const [h, exp] of this.tokens) if (exp < t) this.tokens.delete(h);
    const token = randomBytes(32).toString("base64url");
    this.tokens.set(sha(token), t + TOKEN_TTL_MS);
    return { token, path: DICTATE_PATH };
  }

  /** 토큰이 맞으면 지우고 true */
  private take(token: unknown): boolean {
    if (typeof token !== "string" || !token) return false;
    const h = sha(token);
    const exp = this.tokens.get(h);
    this.tokens.delete(h);
    return exp !== undefined && exp >= this.now();
  }

  /** 웹 리스너 업그레이드 중 DICTATE_PATH 를 받는다. 내 경로가 아니면 false */
  upgrade(req: IncomingMessage, socket: Duplex, head: Buffer): boolean {
    if (req.url?.split("?")[0] !== DICTATE_PATH) return false;
    this.wss.handleUpgrade(req, socket, head, (ws) => this.accept(ws));
    return true;
  }

  accept(ws: WebSocket): void {
    const send = (m: object) => {
      if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(m));
    };
    const helloTimer = setTimeout(() => ws.close(4001, "hello 없음"), HELLO_MS); // i18n-ignore — WebSocket 닫는 까닭(웹에 보이지 않음)
    ws.once("message", (data: RawData, isBinary: boolean) => {
      clearTimeout(helloTimer);
      let m: { t?: string; token?: unknown } = {};
      if (!isBinary) {
        try {
          m = JSON.parse(String(data)) as typeof m;
        } catch {
          /* 아래에서 닫음 */
        }
      }
      if (m.t !== "hello" || !this.take(m.token)) return ws.close(4001, "토큰이 맞지 않음"); // i18n-ignore — WebSocket 닫는 까닭(웹에 보이지 않음)
      if (!this.d.stt) return ws.close(4003, "받아쓰기 없음"); // i18n-ignore — WebSocket 닫는 까닭(웹에 보이지 않음)
      if (this.active >= MAX_ACTIVE) {
        send({ t: "error", message: tr("coreWork.workDictateBusy") });
        return ws.close(4029, "너무 많음"); // i18n-ignore — WebSocket 닫는 까닭(웹에 보이지 않음)
      }
      this.run(ws, send, this.d.stt);
    });
    ws.on("close", () => clearTimeout(helloTimer));
  }

  private run(ws: WebSocket, send: (m: object) => void, factory: SttFactory): void {
    this.active++;
    const startedAt = this.now();
    const text = new DictateText();
    const pre: Buffer[] = [];
    let preBytes = 0;
    let open = false;
    let ended = false;
    let finished = false;
    let reason = "stop";
    let stopTimer: ReturnType<typeof setTimeout> | undefined;
    let stream: SttStream | null = null;

    const finish = (why: string) => {
      if (finished) return;
      finished = true;
      this.active--;
      clearTimeout(limitTimer);
      clearTimeout(stopTimer);
      const ms = this.now() - startedAt;
      const chars = text.final.trim().length;
      this.d.audit("me", "dictate.end", "soniox", { ms, chars, reason: why });
      this.d.log?.(`받아쓰기 끝(${why}): ${Math.round(ms / 1000)}초, ${chars}자`);
      const tail = text.flush();
      if (tail) send({ t: "utterance", text: tail });
      send({ t: "done", final: text.final });
      if (ws.readyState === ws.OPEN) ws.close(1000);
      stream?.close();
    };
    /** 말 끝: Soniox 가 남은 것을 확정하고 finished 로 닫게 한다 */
    const endStream = (why: string) => {
      if (ended) return;
      ended = true;
      reason = why;
      // 아직 안 열렸으면 열린 뒤 모아 둔 소리를 보내고 끝낸다(open 쪽)
      if (!open) return;
      stream?.end();
      stopTimer = setTimeout(() => finish(why), STOP_WAIT_MS);
    };
    const limitTimer = setTimeout(() => {
      send({ t: "limit", ms: DICTATE_MAX_MS });
      endStream("limit");
    }, DICTATE_MAX_MS);

    this.d.audit("me", "dictate.start", "soniox", {});
    stream = factory({
      onTokens: (ts) => {
        const said = text.push(ts);
        send({ t: "text", final: text.final, partial: text.partial });
        for (const u of said) send({ t: "utterance", text: u });
      },
      onError: (e) => {
        this.d.log?.(`받아쓰기 Soniox 오류: ${e.code ?? ""} ${e.message}`);
        send({ t: "error", message: tr("coreWork.workDictateServerError") });
      },
      onClose: () => finish(ended ? reason : "soniox_closed"),
    });
    stream.open().then(
      () => {
        if (finished) return stream?.close();
        open = true;
        for (const b of pre) stream!.send(b);
        pre.length = 0;
        send({ t: "ready" });
        if (ended) {
          stream!.end();
          stopTimer = setTimeout(() => finish(reason), STOP_WAIT_MS);
        }
      },
      () => {
        send({ t: "error", message: tr("coreWork.workDictateConnectFailed") });
        finish("open_failed");
      },
    );

    ws.on("message", (data: RawData, isBinary: boolean) => {
      if (isBinary) {
        if (ended) return;
        const b = Buffer.isBuffer(data) ? data : Buffer.concat(data as Buffer[]);
        if (open) stream!.send(b);
        else if (preBytes + b.length <= PRE_BYTES) {
          pre.push(b);
          preBytes += b.length;
        }
        return;
      }
      try {
        const m = JSON.parse(String(data)) as { t?: string };
        if (m.t === "stop") endStream("stop");
      } catch {
        /* 모르는 글은 버림 */
      }
    });
    // 웹이 먼저 끊음(화면을 떠남·취소): 남은 결과를 기다리지 않는다
    ws.on("close", () => finish(ended ? reason : "client_closed"));
  }

  close(): void {
    for (const c of this.wss.clients) c.close(1001, "core 종료"); // i18n-ignore — WebSocket 닫는 까닭(웹에 보이지 않음)
    this.wss.close();
  }
}
