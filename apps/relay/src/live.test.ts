// 화면 진행 상태 읽기(caps cc.live): 가짜 herdr 소켓 + 실제 HerdrClient 로 — agent 다시 확인, ANSI 로 읽기, 원문을 보내지 않음.
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { parseLive, RelayToCore } from "@otto/shared";
import { EventBuffer } from "./buffer.ts";
import { CoreLink } from "./core-link.ts";
import { HerdrClient } from "./herdr.ts";
import { readLive } from "./live.ts";

const FIXTURE = readFileSync(new URL("../../../packages/shared/src/fixtures/cc-live/working.ansi", import.meta.url), "utf8");
/** 대화 영역에 섞어 넣는 글 — 어떤 메시지에도 나오면 안 된다 */
const SECRET = "SCREEN-ONLY-글-7f3a";
const SCREEN = `⏺ ${SECRET}\n${FIXTURE}`;
/** 질문 창이 뜬 화면(2026-10-30 pendingReply) — 보이는 화면엔 창, 최근 줄엔 창 위 답 글까지 */
const ASK = readFileSync(new URL("../../../packages/shared/src/fixtures/cc-pending/ask-after-text.txt", import.meta.url), "utf8");
const ASK_VISIBLE = ASK.split("\n").slice(-16).join("\n");

interface Req {
  id: string;
  method: string;
  params: Record<string, unknown>;
}

/** 가짜 herdr: pane.get(그 pane 의 agent)·pane.read 만 답한다 */
class FakeHerdr {
  readonly dir = mkdtempSync(path.join(os.tmpdir(), "otto-live-"));
  readonly sock = path.join(this.dir, "h.sock");
  /** pane → agent(null 이면 셸만) */
  panes: Record<string, string | null> = { "w1:p1": "claude", "w1:p2": null, "w1:p3": "codex", "w1:p4": "claude" };
  readFails = false;
  recentFails = false;
  readonly calls: Req[] = [];
  private readonly server = net.createServer((c) => {
    let buf = "";
    c.on("data", (d) => {
      buf += d.toString("utf8");
      let i;
      while ((i = buf.indexOf("\n")) >= 0) {
        const req = JSON.parse(buf.slice(0, i)) as Req;
        buf = buf.slice(i + 1);
        this.calls.push(req);
        const reply = (result: unknown) => c.write(`${JSON.stringify({ id: req.id, result })}\n`);
        const error = (code: string, message: string) => c.write(`${JSON.stringify({ id: req.id, error: { code, message } })}\n`);
        const pane = String(req.params.pane_id ?? "");
        if (req.method === "pane.get") {
          if (!(pane in this.panes)) error("pane_not_found", pane);
          else reply({ pane: { pane_id: pane, agent: this.panes[pane], agent_status: "working", tab_id: "w1:t1", workspace_id: "w1" } });
        } else if (req.method === "pane.read") {
          if (this.readFails) error("internal", "boom");
          else if (req.params.source === "recent") {
            if (this.recentFails) error("internal", "boom");
            else reply({ read: { pane_id: pane, source: "recent", format: "text", text: ASK } });
          } else
            reply({ read: { pane_id: pane, source: "visible", format: req.params.format ?? "text", text: req.params.format === "ansi" ? (pane === "w1:p4" ? ASK_VISIBLE : SCREEN) : "평문" } });
        } else error("unknown_method", req.method);
      }
    });
    c.on("error", () => {});
  });
  listen() {
    return new Promise<void>((res) => this.server.listen(this.sock, res));
  }
  close() {
    this.server.close();
    rmSync(this.dir, { recursive: true, force: true });
  }
}

const fakes: FakeHerdr[] = [];
afterEach(() => {
  for (const f of fakes.splice(0)) f.close();
});
async function setup() {
  const f = new FakeHerdr();
  fakes.push(f);
  await f.listen();
  return { f, herdr: new HerdrClient(f.sock) };
}

describe("readLive", () => {
  it("Claude Code pane: agent 를 먼저 확인하고 ANSI 째 읽어 푼 값만", async () => {
    const { f, herdr } = await setup();
    const r = await readLive(herdr, "w1:p1");
    expect(r).toEqual({ ok: true, live: parseLive(SCREEN) });
    expect(r.ok && r.live).toMatchObject({ busy: true, verb: "Billowing", elapsedSec: 701, tokens: "↓ 53.2k" });
    expect(f.calls.map((c) => c.method)).toEqual(["pane.get", "pane.read"]);
    expect(f.calls[1]!.params).toEqual({ pane_id: "w1:p1", source: "visible", format: "ansi", strip_ansi: false });
    expect(JSON.stringify(r)).not.toContain(SECRET);
  });

  it("질문 창이 보이면 최근 줄을 더 읽어 창 위 답 글만 pendingReply 로(2026-10-30), 창이 없으면 더 읽지 않는다", async () => {
    const { f, herdr } = await setup();
    const r = await readLive(herdr, "w1:p4");
    expect(r.ok && r.live.pendingReply).toMatch(/^새로 만든 모델은 서 있을 때는 .* 붙였습니다\.\n\n고칠 길은 세 가지입니다:/);
    expect(f.calls.map((c) => c.method)).toEqual(["pane.get", "pane.read", "pane.read"]);
    expect(f.calls[2]!.params).toEqual({ pane_id: "w1:p4", source: "recent", lines: 300 });
    // 창·쌓인 메시지·도구 줄 원문은 싣지 않는다
    expect(JSON.stringify(r)).not.toContain("Enter to select");
    expect(JSON.stringify(r)).not.toContain("Message from");
    expect(JSON.stringify(r)).not.toContain("Artifact(");
    // 최근 줄 읽기가 실패해도 진행 상태는 보낸다(답 글만 빠짐)
    f.recentFails = true;
    const r2 = await readLive(herdr, "w1:p4");
    expect(r2.ok).toBe(true);
    expect(r2.ok && r2.live.pendingReply).toBeUndefined();
  });

  it("셸만 남은 pane·다른 프로그램·없는 pane 은 읽지 않는다(pane.read 를 부르지 않음)", async () => {
    const { f, herdr } = await setup();
    expect(await readLive(herdr, "w1:p2")).toEqual({ ok: false, error: "그 pane 은 Claude Code 화면이 아닙니다" });
    expect(await readLive(herdr, "w1:p3")).toEqual({ ok: false, error: "그 pane 은 Claude Code 화면이 아닙니다" });
    expect(await readLive(herdr, "w9:p9")).toEqual({ ok: false, error: "그 pane 이 없습니다" });
    expect(f.calls.filter((c) => c.method === "pane.read")).toHaveLength(0);
  });

  it("herdr 읽기 실패는 짧은 까닭만(herdr 오류 글·화면을 싣지 않음)", async () => {
    const { f, herdr } = await setup();
    f.readFails = true;
    expect(await readLive(herdr, "w1:p1")).toEqual({ ok: false, error: "herdr 에서 화면을 읽지 못했습니다" });
  });

  it("기존 글 읽기(readVisible)는 그대로 text 로 — format 을 보내지 않는다", async () => {
    const { f, herdr } = await setup();
    expect(await herdr.readVisible("w1:p1")).toBe("평문");
    expect(f.calls[0]!.params).toEqual({ pane_id: "w1:p1", source: "visible" });
  });
});

describe("CoreLink: live 명령 → onLive, live.result 에 화면 원문 없음", () => {
  class FakeWS extends EventTarget {
    static last: FakeWS;
    readyState = 1;
    sent: string[] = [];
    constructor(_url: string) {
      super();
      FakeWS.last = this;
      queueMicrotask(() => this.dispatchEvent(new Event("open")));
    }
    send(s: string) {
      this.sent.push(s);
    }
    close() {}
    receive(m: unknown) {
      this.dispatchEvent(new MessageEvent("message", { data: JSON.stringify(m) }));
    }
  }
  const noop = () => {};

  it("hello caps 에 cc.live, live 를 받으면 읽어서 live.result 를 보낸다", async () => {
    const { herdr } = await setup();
    const dir = mkdtempSync(path.join(os.tmpdir(), "otto-live-buf-"));
    let link!: CoreLink;
    const pending: Promise<void>[] = [];
    link = new CoreLink({
      url: "ws://x",
      host: "mbp",
      token: "t".repeat(40),
      version: "0",
      buffer: new EventBuffer(dir),
      WebSocketImpl: FakeWS as unknown as typeof WebSocket,
      handlers: {
        onReady: noop,
        onDown: noop,
        onDecision: noop,
        onPrompt: noop,
        onInterrupt: noop,
        onWorktreeRemove: noop,
        onSessionExit: noop,
        onTranscript: noop,
        onShell: noop,
        onSession: noop,
        onTrust: noop,
        onStatusDoc: noop,
        onRefresh: noop,
        onCommands: noop,
        onDocs: noop,
        // main.ts 와 같은 모양으로 보낸다
        onLive: (cmdId, pane) =>
          void pending.push(
            readLive(herdr, pane).then((r) => {
              link.send(r.ok ? { t: "live.result", cmdId, ok: true, live: r.live } : { t: "live.result", cmdId, ok: false, error: r.error });
            }),
          ),
      },
    });
    link.start();
    await new Promise((r) => setTimeout(r, 0));
    expect(JSON.parse(FakeWS.last.sent[0]!)).toMatchObject({ t: "hello", caps: expect.arrayContaining(["cc.live"]) });
    FakeWS.last.receive({ t: "welcome", lastSeq: 0 });
    FakeWS.last.receive({ t: "live", cmdId: "c1", pane: "w1:p1" });
    FakeWS.last.receive({ t: "live", cmdId: "c2", pane: "w1:p2" });
    FakeWS.last.receive({ t: "live", cmdId: "c3" }); // 형식 오류 → 버림
    await new Promise((r) => setTimeout(r, 0));
    await Promise.all(pending);
    expect(pending).toHaveLength(2);
    // 두 읽기는 어느 쪽이 먼저 끝날지 모른다 → cmdId 순으로
    const out = FakeWS.last.sent.slice(1).sort((a, b) => (JSON.parse(a) as { cmdId: string }).cmdId.localeCompare((JSON.parse(b) as { cmdId: string }).cmdId));
    expect(out).toHaveLength(2);
    for (const raw of out) {
      expect(raw).not.toContain(SECRET);
      expect(raw).not.toContain("\u001b");
      expect(RelayToCore.safeParse(JSON.parse(raw)).success).toBe(true);
    }
    expect(JSON.parse(out[0]!)).toMatchObject({ t: "live.result", cmdId: "c1", ok: true, live: { busy: true, verb: "Billowing" } });
    expect(JSON.parse(out[1]!)).toEqual({ t: "live.result", cmdId: "c2", ok: false, error: "그 pane 은 Claude Code 화면이 아닙니다" });
    link.stop();
    rmSync(dir, { recursive: true, force: true });
  });
});
