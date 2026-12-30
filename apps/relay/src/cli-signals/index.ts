// CLI 신호(O-120 §5): 어댑터 모음과 받는 곳. 켜는 법은 receiver 의 주석.
import { foldCliSignal, isPaneName, type AgentId, type CliPaneState, type CliSignal } from "@otto/shared";
import type { IncomingMessage, ServerResponse } from "node:http";
import { agy } from "./agy.ts";
import { codex } from "./codex.ts";
import { isObj, SIGNAL_PATH } from "./common.ts";
import { copilot } from "./copilot.ts";
import { cursor } from "./cursor.ts";
import { gemini } from "./gemini.ts";
import { grok } from "./grok.ts";
import { opencode } from "./opencode.ts";
import type { SignalAdapter, SignalCli } from "./types.ts";

export * from "./settings.ts";
export type { SignalAdapter, SignalCli } from "./types.ts";

export const SIGNAL_ADAPTERS: Readonly<Record<SignalCli, SignalAdapter>> = { agy, gemini, codex, opencode, grok, cursor, copilot };

export const signalAdapter = (id: AgentId | string): SignalAdapter | null => (Object.hasOwn(SIGNAL_ADAPTERS, id) ? SIGNAL_ADAPTERS[id as SignalCli] : null);

/** 도구 결과가 통째로 실려 온다(PostToolUse). 넘으면 413 — 그 신호 하나를 잃을 뿐 CLI 는 그대로 간다 */
export const SIGNAL_BODY_MAX = 4_000_000;
/** 이만큼 안에 본문이 다 와야 한다 */
const BODY_MS = 5_000;

const header = (req: IncomingMessage, name: string): string | undefined => {
  const v = req.headers[name];
  return Array.isArray(v) ? v[0] : v;
};

const isLoopback = (a: string | undefined) => a === "::1" || !!a && /^(::ffff:)?127\./.test(a);
/** Host 가 이 기기인가 — 웹 페이지가 제 도메인을 127.0.0.1 로 돌려 부르는 것을 막는다 */
const isLocalHost = (h: string | undefined) => !!h && /^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/.test(h);

/**
 * `/cli-hooks/<cli>` 를 받는 곳. 제 주소가 아니면 false 를 돌려주고 손대지 않는다. 켜려면 hooks.ts 의 handle 첫 줄에:
 *   if (this.cliSignals?.handle(req, res)) return;
 * onChange 는 그 칸의 접힌 상태가 바뀔 때만 불린다. 답은 늘 본문 없는 204 라 CLI 의 결정에 끼어들지 않는다.
 */
export class CliSignals {
  private readonly panes = new Map<string, CliPaneState>();
  private readonly onChange: (s: CliSignal) => void;
  private readonly now: () => Date;

  constructor(onChange: (s: CliSignal) => void, now: () => Date = () => new Date()) {
    this.onChange = onChange;
    this.now = now;
  }

  handle = (req: IncomingMessage, res: ServerResponse): boolean => {
    if (!req.url?.startsWith(SIGNAL_PATH)) return false;
    void this.receive(req, res);
    return true;
  };

  get(pane: string): CliSignal | null {
    return this.panes.get(pane)?.signal ?? null;
  }

  /** 칸의 프로그램이 끝났다(지킴이가 안다). 다음에 띄운 것이 앞 상태를 물려받지 않게 */
  forget(pane: string): void {
    this.panes.delete(pane);
  }

  add(sig: CliSignal): void {
    const prev = this.panes.get(sig.pane) ?? null;
    const next = foldCliSignal(prev, sig);
    if (!next || next === prev) return;
    this.panes.set(sig.pane, next);
    const a = prev?.signal;
    const b = next.signal;
    if (a && a.state === b.state && a.sessionId === b.sessionId && a.agent === b.agent && a.message === b.message) return;
    this.onChange(b);
  }

  private async receive(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const end = (code: number) => {
      if (!res.headersSent) res.writeHead(code, code >= 400 ? { connection: "close" } : {}).end();
    };
    const adapter = signalAdapter(req.url!.slice(SIGNAL_PATH.length));
    if (
      !adapter ||
      req.method !== "POST" ||
      req.headers.origin !== undefined ||
      !isLoopback(req.socket.remoteAddress) ||
      !isLocalHost(req.headers.host) ||
      !String(req.headers["content-type"] ?? "").startsWith("application/json")
    ) {
      end(404);
      return;
    }
    const pane = header(req, "x-otto-pane");
    if (!isPaneName(pane)) {
      end(400);
      return;
    }
    const got = await readLimited(req);
    if (typeof got === "number") {
      end(got);
      return;
    }
    let body: unknown;
    try {
      body = JSON.parse(got);
    } catch {
      end(400);
      return;
    }
    if (!isObj(body)) {
      end(400);
      return;
    }
    // 순서대로 접은 뒤에 답한다 — CLI 는 답을 받고 다음 일을 하므로 다음 신호가 앞지르지 않는다
    try {
      const sig = adapter.toSignal(body, { pane, now: this.now(), event: header(req, "x-otto-event") ?? null });
      if (sig) this.add(sig);
    } finally {
      end(204);
    }
  }
}

/** 본문. 너무 크면 413, 느리거나 끊기면 408 */
function readLimited(req: IncomingMessage): Promise<string | number> {
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    let size = 0;
    const done = (v: string | number) => {
      clearTimeout(timer);
      req.removeAllListeners("data");
      if (typeof v === "number") req.resume();
      resolve(v);
    };
    const timer = setTimeout(() => done(408), BODY_MS);
    if (Number(req.headers["content-length"] ?? 0) > SIGNAL_BODY_MAX) return done(413);
    req.on("data", (c: Buffer) => {
      size += c.length;
      if (size > SIGNAL_BODY_MAX) done(413);
      else chunks.push(c);
    });
    req.on("end", () => done(Buffer.concat(chunks).toString("utf8")));
    req.on("error", () => done(408));
    req.on("close", () => done(408));
  });
}
