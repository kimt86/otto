// S2a 서버 계약(2026-10-21)의 relay 쪽: 브랜치(1), 서브 에이전트 hook(2), 상태 문서(4), 아무 파일 첨부(6), 새로고침(8),
// 그리고 옛 core 와 섞여 돌 때 서브 에이전트 이벤트를 보내지 않는 것.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { HookEvent } from "@otto/shared";
import { EventBuffer } from "./buffer.ts";
import { CoreLink, coreAccepts } from "./core-link.ts";
import { BranchCache, branchFromHead, readBranch } from "./git-branch.ts";
import { toHookEvent } from "./hooks.ts";
import { ATTACH_LABEL, PromptSender, safeFileName, type PaneInput } from "./prompt.ts";
import { addRelayHooks, hookUrl } from "./settings-hooks.ts";
import { readStatusDoc } from "./status-doc.ts";

const dirs: string[] = [];
const tmp = () => {
  const d = mkdtempSync(path.join(os.tmpdir(), "otto-s2a-"));
  dirs.push(d);
  return d;
};
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe("계약 1 브랜치", () => {
  it("HEAD 가 ref: refs/heads/<브랜치> 면 그 이름, 아니면 없음", () => {
    expect(branchFromHead("ref: refs/heads/main\n")).toBe("main");
    expect(branchFromHead("ref: refs/heads/feat/s2a-서버\n")).toBe("feat/s2a-서버");
    expect(branchFromHead("3f2a9c0d1e2b3c4d5e6f708192a3b4c5d6e7f809\n")).toBeUndefined();
  });

  it("하위 폴더에서도 위로 올라가 찾고, worktree(.git 파일)도 따라간다. 저장소가 아니면 없음", () => {
    const repo = tmp();
    mkdirSync(path.join(repo, ".git"));
    writeFileSync(path.join(repo, ".git/HEAD"), "ref: refs/heads/main\n");
    mkdirSync(path.join(repo, "apps/core"), { recursive: true });
    expect(readBranch(path.join(repo, "apps/core"))).toBe("main");
    const wtGit = path.join(repo, ".git/worktrees/wt1");
    mkdirSync(wtGit, { recursive: true });
    writeFileSync(path.join(wtGit, "HEAD"), "ref: refs/heads/worktree-agent-x\n");
    const wt = tmp();
    writeFileSync(path.join(wt, ".git"), `gitdir: ${wtGit}\n`);
    expect(readBranch(wt)).toBe("worktree-agent-x");
    expect(readBranch(tmp())).toBeUndefined();
    expect(readBranch("상대경로")).toBeUndefined();
  });

  it("폴더별로 잠깐 기억한다", () => {
    let reads = 0;
    const c = new BranchCache(() => (reads++, "main"), 1000);
    expect(c.get("/a", 0)).toBe("main");
    expect(c.get("/a", 500)).toBe("main");
    expect(reads).toBe(1);
    c.get("/a", 1500);
    expect(reads).toBe(2);
    expect(c.get(null)).toBeUndefined();
  });
});

describe("계약 2 서브 에이전트 hook", () => {
  it("SubagentStart·SubagentStop 에서 agent_id·agent_type 을 꺼낸다. agent_id 가 없으면 버린다", () => {
    expect(toHookEvent({ hook_event_name: "SubagentStart", session_id: "s1", cwd: "/p", agent_id: "a6813a794fdb6fbf3", agent_type: "Explore" }, "w1:p1")).toEqual({
      hook: "SubagentStart",
      sessionId: "s1",
      pane: "w1:p1",
      cwd: "/p",
      agentId: "a6813a794fdb6fbf3",
      agentType: "Explore",
    });
    expect(toHookEvent({ hook_event_name: "SubagentStop", session_id: "s1", cwd: "/p", agent_id: "x1", agent_type: "", last_assistant_message: "끝" }, null)).toEqual({
      hook: "SubagentStop",
      sessionId: "s1",
      pane: null,
      cwd: "/p",
      agentId: "x1",
    });
    expect(toHookEvent({ hook_event_name: "SubagentStart", session_id: "s1" }, null)).toBeNull();
  });

  it("settings.json 에 SubagentStart·SubagentStop http hook 을 넣는다(SessionStart 만 command)", () => {
    const s = addRelayHooks({}, hookUrl(8790), 1800);
    for (const e of ["SubagentStart", "SubagentStop"]) expect(s.hooks![e]![0]!.hooks![0]).toMatchObject({ type: "http", url: hookUrl(8790), timeout: 5 });
  });

  const sub = (hook: HookEvent["hook"]): HookEvent => ({ hook, sessionId: "s1", pane: null, cwd: "/p", agentId: "a1" });
  it("옛 core(welcome caps 없음)에는 서브 에이전트 이벤트를 보내지 않는다", () => {
    expect(coreAccepts(sub("SubagentStart"), new Set())).toBe(false);
    expect(coreAccepts(sub("SubagentStop"), new Set(["other"]))).toBe(false);
    expect(coreAccepts(sub("SubagentStart"), new Set(["hooks.subagent"]))).toBe(true);
    expect(coreAccepts({ ...sub("Stop") }, new Set())).toBe(true);
  });

  class FakeWS extends EventTarget {
    static last: FakeWS;
    readyState = 1;
    sent: unknown[] = [];
    constructor(_url: string) {
      super();
      FakeWS.last = this;
      queueMicrotask(() => this.dispatchEvent(new Event("open")));
    }
    send(s: string) {
      this.sent.push(JSON.parse(s));
    }
    close() {}
    receive(m: unknown) {
      this.dispatchEvent(new MessageEvent("message", { data: JSON.stringify(m) }));
    }
  }
  const handlers = (o: { doc?: (c: string, cwd: string) => void; refresh?: (c: string) => void } = {}) => ({
    onReady: () => {},
    onDown: () => {},
    onDecision: () => {},
    onPrompt: () => {},
    onInterrupt: () => {},
    onWorktreeRemove: () => {},
    onSessionExit: () => {},
    onTranscript: () => {},
    onShell: () => {},
    onSession: () => {},
    onTrust: () => {},
    onStatusDoc: o.doc ?? (() => {}),
    onRefresh: o.refresh ?? (() => {}),
    onLive: () => {},
    onCommands: () => {},
    onDocs: () => {},
  });

  for (const [label, caps, want] of [
    ["옛 core", undefined, [1, 3]],
    ["새 core", ["hooks.subagent"], [1, 2, 3]],
  ] as const) {
    it(`밀린 이벤트 다시 보내기: ${label} 면 ${want.join(",")}번만`, async () => {
      const buffer = new EventBuffer(tmp());
      buffer.append("2026-10-21T00:00:01.000Z", { hook: "UserPromptSubmit", sessionId: "s1", pane: null, cwd: "/p", prompt: "x" });
      buffer.append("2026-10-21T00:00:02.000Z", sub("SubagentStart"));
      buffer.append("2026-10-21T00:00:03.000Z", { hook: "Stop", sessionId: "s1", pane: null, cwd: "/p" });
      const link = new CoreLink({ url: "ws://x", host: "mbp", token: "t".repeat(40), version: "0", buffer, WebSocketImpl: FakeWS as unknown as typeof WebSocket, handlers: handlers() });
      link.start();
      await new Promise((r) => setTimeout(r, 0));
      const ws = FakeWS.last;
      ws.receive({ t: "welcome", lastSeq: 0, ...(caps ? { caps } : {}) });
      expect(ws.sent.slice(1).map((m) => (m as { seq: number }).seq)).toEqual(want);
      expect(link.accepts(sub("SubagentStop"))).toBe(caps !== undefined);
      // 건너뛴 이벤트는 뒤 이벤트의 ack 로 함께 지워진다
      ws.receive({ t: "ack", seq: 3 });
      expect(buffer.size).toBe(0);
      link.stop();
    });
  }

  it("status.doc·refresh 명령을 넘긴다", async () => {
    const got: unknown[] = [];
    const link = new CoreLink({
      url: "ws://x",
      host: "mbp",
      token: "t".repeat(40),
      version: "0",
      buffer: new EventBuffer(tmp()),
      WebSocketImpl: FakeWS as unknown as typeof WebSocket,
      handlers: handlers({ doc: (c, cwd) => got.push(["doc", c, cwd]), refresh: (c) => got.push(["refresh", c]) }),
    });
    link.start();
    await new Promise((r) => setTimeout(r, 0));
    FakeWS.last.receive({ t: "welcome", lastSeq: 0 });
    FakeWS.last.receive({ t: "status.doc", cmdId: "c1", cwd: "/Users/x/p" });
    FakeWS.last.receive({ t: "refresh", cmdId: "c2" });
    FakeWS.last.receive({ t: "status.doc", cmdId: "c3", cwd: "상대" }); // 형식 오류 → 버림
    expect(got).toEqual([
      ["doc", "c1", "/Users/x/p"],
      ["refresh", "c2"],
    ]);
    link.stop();
  });
});

describe("계약 4 상태 문서", () => {
  it("CURRENT.md 가 먼저, 없으면 HANDOFF.md, 둘 다 없으면 notFound", async () => {
    const d = tmp();
    expect(await readStatusDoc(d)).toEqual({ ok: false, notFound: true });
    writeFileSync(path.join(d, "HANDOFF.md"), "# 인수인계\n");
    const h = await readStatusDoc(d);
    expect(h.ok && h.doc.path).toBe(path.join(d, "HANDOFF.md"));
    expect(h.ok && h.doc.text).toBe("# 인수인계\n");
    writeFileSync(path.join(d, "CURRENT.md"), "# 지금\n진행 중");
    const c = await readStatusDoc(d);
    expect(c).toMatchObject({ ok: true, doc: { path: path.join(d, "CURRENT.md"), text: "# 지금\n진행 중" } });
    expect(c.ok && !Number.isNaN(Date.parse(c.doc.mtime))).toBe(true);
    expect(c.ok && c.doc.truncated).toBeUndefined();
  });

  it("폴더 밖을 가리키는 symlink 는 거절, 폴더 안을 가리키는 것은 읽는다", async () => {
    const outside = tmp();
    writeFileSync(path.join(outside, "secret.md"), "비밀");
    const d = tmp();
    symlinkSync(path.join(outside, "secret.md"), path.join(d, "CURRENT.md"));
    const r = await readStatusDoc(d);
    expect(r.ok).toBe(false);
    expect(!r.ok && "error" in r && r.error).toMatch(/폴더 밖/);
    const d2 = tmp();
    mkdirSync(path.join(d2, "docs"));
    writeFileSync(path.join(d2, "docs/now.md"), "안쪽");
    symlinkSync(path.join(d2, "docs/now.md"), path.join(d2, "CURRENT.md"));
    expect(await readStatusDoc(d2)).toMatchObject({ ok: true, doc: { text: "안쪽" } });
    // 폴더 자체가 symlink 여도 그 안의 파일은 읽는다
    const link = path.join(tmp(), "link");
    symlinkSync(d2, link);
    expect(await readStatusDoc(link)).toMatchObject({ ok: true, doc: { text: "안쪽", path: path.join(link, "CURRENT.md") } });
  });

  it("폴더·파일이 아니면 오류, 200KB 넘으면 앞부분만(글자 중간에서 자르지 않음)", async () => {
    expect(await readStatusDoc(path.join(tmp(), "없음"))).toEqual({ ok: false, error: "세션 폴더를 찾지 못했습니다" });
    expect((await readStatusDoc("상대")).ok).toBe(false);
    const d = tmp();
    mkdirSync(path.join(d, "CURRENT.md"));
    expect(await readStatusDoc(d)).toMatchObject({ ok: false, error: expect.stringMatching(/보통 파일/) });
    const d2 = tmp();
    writeFileSync(path.join(d2, "CURRENT.md"), "가".repeat(100)); // 300바이트
    const r = await readStatusDoc(d2, 100);
    expect(r).toMatchObject({ ok: true, doc: { truncated: true } });
    expect(r.ok && r.doc.text).toBe("가".repeat(33));
  });
});

describe("계약 6 아무 파일 첨부", () => {
  it("안전한 이름에 원래 확장자를 살린다", () => {
    expect(safeFileName("메모.md")).toBe("메모.md");
    expect(safeFileName("사진.PNG")).toBe("사진.PNG");
    expect(safeFileName("../../묶음.tar.gz")).toBe("묶음.tar.gz");
    expect(safeFileName("a/b\\c.zip")).toBe("abc.zip");
    expect(safeFileName("README")).toBe("README");
    expect(safeFileName(".env")).toBe("env");
    expect(safeFileName("  ")).toBe("file");
    expect(safeFileName("x.확장자")).toBe("x.확장자");
    expect(safeFileName("abc‮gpj.exe")).toBe("abcgpj.exe");
    expect(safeFileName("a".repeat(300) + ".json")).toBe("a".repeat(95) + ".json");
    expect(safeFileName("보고서.docx", true)).toBe("보고서.docx.pdf");
  });

  function sender() {
    const dir = tmp();
    const calls: string[] = [];
    const input: PaneInput = {
      prompt: async (_p, t) => void calls.push(t),
      sendText: async () => {},
      sendKeys: async () => {},
      readVisible: async () => "",
    };
    return { dir, calls, s: new PromptSender(input, dir) };
  }
  const b64 = (s: string) => Buffer.from(s).toString("base64");

  it("아무 확장자나 files/<uuid>/ 에 저장하고 `첨부 파일: <절대 경로>` 줄을 붙인다", async () => {
    const { dir, calls, s } = sender();
    await s.send("w1:p1", "봐 줘", [], [
      { mime: "text/markdown", name: "메모.md", data: b64("# 메모") },
      { mime: "", name: "data.zip", data: b64("PK\u0003\u0004") },
      { mime: "application/pdf", name: "설계서.pdf", data: b64("%PDF-1.7 x") },
    ]);
    const lines = calls[0]!.split("\n").filter((l) => l.startsWith(ATTACH_LABEL));
    expect(ATTACH_LABEL).toBe("첨부 파일:");
    const paths = lines.map((l) => l.slice(ATTACH_LABEL.length + 1));
    expect(paths.map((p) => path.basename(p))).toEqual(["메모.md", "data.zip", "설계서.pdf"]);
    for (const p of paths) expect(path.dirname(path.dirname(p))).toBe(path.join(dir, "files"));
    expect(readFileSync(paths[0]!, "utf8")).toBe("# 메모");
  });

  it("PDF 라는데 %PDF- 로 시작하지 않으면 아무것도 저장·전송하지 않고 거절", async () => {
    const { dir, calls, s } = sender();
    await expect(s.send("w1:p1", "x", [], [{ mime: "text/plain", name: "가짜.pdf", data: b64("hello") }])).rejects.toThrow(/PDF 파일이 아닙니다/);
    await expect(s.send("w1:p1", "x", [], [{ mime: "application/pdf", name: "가짜", data: b64("hello") }])).rejects.toThrow(/PDF 파일이 아닙니다/);
    expect(calls).toEqual([]);
    expect(() => readFileSync(path.join(dir, "files"))).toThrow();
  });
});
