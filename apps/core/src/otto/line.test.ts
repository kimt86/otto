import { existsSync, mkdtempSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { Options, Query, SDKMessage, SDKUserMessage } from "@anthropic-ai/claude-agent-sdk";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { AgentRuntime } from "../agent/runtime.ts";
import type { Turn, TurnEvent } from "../agent/session.ts";
import { loadConfig } from "../config.ts";
import { openDb } from "../db/db.ts";
import { Repo } from "../db/repo.ts";
import { EventBus } from "../events/bus.ts";
import { MemoryStore } from "../memory/store.ts";
import { buildSeed, OttoLine, recentTail, SHIFT_TOKENS, stamp, type Working } from "./line.ts";

const T = (min: number) => new Date(Date.UTC(2026, 9, 20, 1, min)).toISOString();

function setup(o: { ask?: (s: string, p: string) => Promise<string>; hash?: string; now?: () => number; repo?: Repo; dir?: string } = {}) {
  const dir = o.dir ?? mkdtempSync(path.join(tmpdir(), "otto-line-"));
  const repo = o.repo ?? new Repo(openDb(path.join(dir, "otto.db")));
  const bus = new EventBus(repo);
  const line = new OttoLine({ repo, bus, ask: o.ask ?? null, promptHash: o.hash ?? "h1", backupDir: path.join(dir, "backups"), ...(o.now ? { now: o.now } : {}) });
  return { dir, repo, bus, line };
}

describe("소식 줄 하나", () => {
  it("처음: 백업 뒤 대화창들을 하나로 합친다(시간순, 승인도), 다른 대화창은 보관함으로. 두 번째부터는 그대로", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "otto-line-"));
    const repo = new Repo(openDb(path.join(dir, "otto.db")));
    const a = repo.createThread("가");
    const b = repo.createThread("나");
    repo.addMessage({ threadId: a.id, role: "user", content: "첫째", status: "complete", model: null, meta: null });
    repo.addMessage({ threadId: b.id, role: "user", content: "둘째", status: "complete", model: null, meta: null });
    repo.addMessage({ threadId: a.id, role: "assistant", content: "셋째", status: "complete", model: null, meta: null });
    const { line } = setup({ repo, dir });
    expect(readdirSync(path.join(dir, "backups")).some((f) => f.startsWith("otto-before-one-line-"))).toBe(true);
    expect(repo.listMessages(line.threadId).map((m) => m.content)).toEqual(["첫째", "둘째", "셋째"]);
    expect(repo.listThreads().map((t) => t.id)).toEqual([line.threadId]);
    // 첫 교대의 씨앗에 원문이 있다
    expect(line.seed()).toContain("사용자: 첫째");
    expect(line.seed()).toContain("OTTO: 셋째");
    // 다시 켜도 같은 대화
    const again = setup({ repo, dir });
    expect(again.line.threadId).toBe(line.threadId);
    expect(repo.listShifts(line.threadId)).toHaveLength(1);
  });

  it("최근 원문은 끝에서부터 개수·글자 상한까지, 시각은 한국 시각", () => {
    const ms = Array.from({ length: 50 }, (_, i) => ({ id: String(i), threadId: "t", role: "user" as const, content: `말 ${i}`, status: "complete" as const, model: null, meta: null, createdAt: T(i) }));
    const tail = recentTail(ms, 40, 100_000);
    expect(tail).toHaveLength(40);
    expect(tail[0]!.content).toBe("말 10");
    expect(recentTail(ms, 40, 200).length).toBeLessThan(10);
    expect(stamp(T(5))).toBe("10월 20일(화) 10:05");
    const w: Working = { text: "## 진행 중인 일\n- G2 시험", at: T(0), through: null };
    expect(buildSeed(w, tail.slice(-1))).toMatch(/<working_memory updated="10월 20일\(화\) 10:00">\n## 진행 중인 일/);
  });

  it("교대: 작업 기억을 지난 것 + 그 뒤 대화로 다시 쓰고, 새 세션·새 씨앗. 답하는 중이면 기다린다", async () => {
    const prompts: string[] = [];
    const { repo, line } = setup({ ask: async (_s, p) => (prompts.push(p), "## 진행 중인 일\n- 화요일까지 G2 시험") });
    const id = line.threadId;
    repo.addMessage({ threadId: id, role: "user", content: "화요일까지 G2 시험해야 해", status: "complete", model: null, meta: null });
    let busy = true;
    let closed = 0;
    line.attach({ isBusy: () => busy, close: () => void closed++ });
    const before = repo.getThread(id)!.sdkSessionId;
    const rotating = line.rotate("manual");
    await new Promise((r) => setTimeout(r, 50));
    expect(repo.listShifts(id)).toHaveLength(1); // 아직 답하는 중
    busy = false;
    const sh = await rotating;
    expect(sh.startReason).toBe("manual");
    expect(repo.getThread(id)!.sdkSessionId).not.toBe(before);
    expect(repo.getThread(id)!.sdkSessionStarted).toBe(false);
    expect(closed).toBe(1);
    expect(line.working()?.text).toContain("화요일까지 G2 시험");
    expect(sh.seed).toContain("<working_memory updated=");
    expect(sh.seed).toContain("화요일까지 G2 시험해야 해");
    expect(prompts[0]).toContain("화요일까지 G2 시험해야 해");
    // 새 대화가 없으면 작업 기억은 그대로(모델을 부르지 않음)
    await line.rotate("manual");
    expect(prompts).toHaveLength(1);
    expect(repo.listShifts(id).map((s) => s.endReason)).toEqual([null, "manual", "manual"]);
  });

  it("작업 기억 쓰기가 실패해도 교대는 하고 지난 작업 기억을 쓴다", async () => {
    const { repo, line } = setup({ ask: async () => Promise.reject(new Error("모델 오류")) });
    repo.addMessage({ threadId: line.threadId, role: "user", content: "안녕", status: "complete", model: null, meta: null });
    const sh = await line.rotate("tokens");
    expect(sh.seed).toContain("(아직 없음)");
    expect(sh.seed).toContain("사용자: 안녕");
  });

  it("교대 조건: 컨텍스트가 넘으면 / 압축 신호 / 배포(지시가 바뀜) / 새벽 4시 쉬고 있을 때", async () => {
    // 교대 시작 시각은 DB 에 Date 로 찍힌다 — 실제 날짜와 상관없이 시험 시계(10-20 10:00)에 고정
    vi.useFakeTimers({ now: Date.parse("2026-10-20T10:00:00+09:00"), toFake: ["Date"] });
    onTestFinished(() => void vi.useRealTimers());
    let now = Date.parse("2026-10-20T10:00:00+09:00");
    const s = setup({ now: () => now });
    const { repo, line } = s;
    line.attach({ isBusy: () => false, close: () => {} });
    line.afterTurn(1000);
    expect(repo.currentShift(line.threadId)!.lastTokens).toBe(1000);
    expect(repo.listShifts(line.threadId)).toHaveLength(1);
    line.afterTurn(SHIFT_TOKENS + 1);
    await new Promise((r) => setTimeout(r, 20));
    expect(repo.currentShift(line.threadId)!.startReason).toBe("tokens");
    line.flagCompact();
    line.afterTurn(10);
    await new Promise((r) => setTimeout(r, 20));
    expect(repo.currentShift(line.threadId)!.startReason).toBe("compact");
    // 새벽: 다음 날 03:59 는 아직, 04:10 이면 교대
    now = Date.parse("2026-10-21T03:59:00+09:00");
    line.tick();
    await new Promise((r) => setTimeout(r, 20));
    expect(repo.currentShift(line.threadId)!.startReason).toBe("compact");
    now = Date.parse("2026-10-21T04:10:00+09:00");
    line.tick();
    await new Promise((r) => setTimeout(r, 20));
    expect(repo.currentShift(line.threadId)!.startReason).toBe("daily");
    // 같은 날 또는 안 함
    line.tick();
    await new Promise((r) => setTimeout(r, 20));
    expect(repo.listShifts(line.threadId).filter((x) => x.startReason === "daily")).toHaveLength(1);
    // 배포: 지시 해시가 바뀐 채 다시 켜면 다음 tick 에 교대
    const d = setup({ repo, dir: s.dir, hash: "h2", now: () => now });
    d.line.attach({ isBusy: () => false, close: () => {} });
    d.line.tick();
    await new Promise((r) => setTimeout(r, 20));
    expect(repo.currentShift(line.threadId)!.startReason).toBe("deploy");
    expect(existsSync(path.join(s.dir, "backups"))).toBe(false); // 합칠 대화창이 없었으면 백업도 없다
  });
});

/** 가짜 SDK(runtime.test.ts 와 같은 모양): echo */
function fakeQuery(calls: Options[], answer: (body: string) => string = (b) => `echo:${b}`) {
  return ({ prompt, options }: { prompt: AsyncIterable<SDKUserMessage>; options: Options }): Query => {
    calls.push(options);
    let closed = false;
    async function* gen(): AsyncGenerator<SDKMessage, void> {
      yield { type: "system", subtype: "init", model: "fake-model" } as unknown as SDKMessage;
      for await (const m of prompt) {
        if (closed) return;
        const body = String(m.message.content).split("\n\n").at(-1)!;
        yield { type: "result", subtype: "success", result: answer(body), total_cost_usd: 0 } as unknown as SDKMessage;
      }
    }
    const g = gen() as Query;
    g.close = () => {
      closed = true;
    };
    g.interrupt = async () => {};
    return g;
  };
}
const finish = (turn: Turn) =>
  new Promise<TurnEvent>((resolve) =>
    turn.subscribe((e) => {
      if (e.type === "done" || e.type === "error") resolve(e);
    }),
  );

describe("런타임과 교대", () => {
  it("소식 줄의 세션은 씨앗을 받고, 교대하면 다음 메시지에 새 세션(새 씨앗)으로 연다. 다른 대화엔 씨앗이 없다", async () => {
    const { dir, repo, bus, line } = setup({ ask: async () => "## 진행 중인 일\n- 이어받을 일" });
    const calls: Options[] = [];
    const runtime = new AgentRuntime({ cfg: loadConfig({ OTTO_DATA_DIR: dir }), repo, bus, memory: new MemoryStore(path.join(dir, "memory")), queryFn: fakeQuery(calls), line });
    try {
      const main = repo.getThread(line.threadId)!;
      // 사용자 메시지 저장은 채팅 API 가 한다
      repo.addMessage({ threadId: main.id, role: "user", content: "안녕", status: "complete", model: null, meta: null });
      await finish(runtime.send(main, "안녕"));
      expect(String(calls[0]!.systemPrompt)).toContain("# 소식 줄");
      expect(calls[0]!.hooks?.PreCompact).toHaveLength(1);
      await finish(runtime.send(main, "두 번째"));
      expect(calls).toHaveLength(1); // 같은 세션
      await line.rotate("manual");
      await finish(runtime.send(repo.getThread(line.threadId)!, "교대 뒤"));
      expect(calls).toHaveLength(2);
      expect(calls[1]!.sessionId).toBe(repo.getThread(line.threadId)!.sdkSessionId);
      expect(String(calls[1]!.systemPrompt)).toContain("이어받을 일");
      expect(String(calls[1]!.systemPrompt)).toContain("사용자: 안녕");
      const other = repo.createThread("다른");
      await finish(runtime.send(other, "x"));
      expect(String(calls[2]!.systemPrompt)).not.toContain("# 소식 줄");
      // 대화(2026-10-27 여러 대화): 모든 대화에서 정리한 작업 기억을 받고, 교대(압축 신호)는 없음
      expect(String(calls[2]!.systemPrompt)).toContain("# 대화");
      expect(String(calls[2]!.systemPrompt)).not.toContain("<report");
      expect(String(calls[2]!.systemPrompt)).toContain("이어받을 일");
      expect(String(calls[2]!.systemPrompt)).not.toContain("사용자: 안녕");
      expect(calls[2]!.hooks?.PreCompact).toBeUndefined();
    } finally {
      runtime.shutdown();
    }
  });
});

describe("여러 대화(모모 2026-10-27)", () => {
  it("작업 기억 다시 쓰기: 소식 줄뿐 아니라 지우지 않은 모든 대화의 그 사이 글을 대화별로 넣는다(옮겨 온 보고 사본·지운 대화는 뺌)", async () => {
    const prompts: string[] = [];
    const { repo, line } = setup({ ask: async (_s, p) => (prompts.push(p), "## 진행 중인 일\n- 새 기억") });
    const add = (threadId: string, role: "user" | "assistant", content: string, meta: Record<string, unknown> | null = null) => repo.addMessage({ threadId, role, content, status: "complete", model: null, meta });
    add(line.threadId, "assistant", "momo 세션이 끝났어요.", { report: true });
    const a = repo.createThread("가계부 정리");
    add(a.id, "assistant", "옮겨 온 보고 사본", { fromReport: { threadId: line.threadId, messageId: "x" } });
    add(a.id, "user", "10월 카드값 넣어 줘");
    const gone = repo.createThread("지운 대화");
    add(gone.id, "user", "지운 대화의 말");
    repo.archiveThread(gone.id);
    await line.updateWorking();
    const p = prompts[0]!;
    expect(p).toContain("### 소식(OTTO 의 보고·브리핑)");
    expect(p).toContain("OTTO: momo 세션이 끝났어요.");
    expect(p).toContain("### 대화: 가계부 정리");
    expect(p).toContain("사용자: 10월 카드값 넣어 줘");
    expect(p).not.toContain("옮겨 온 보고 사본");
    expect(p).not.toContain("지운 대화의 말");
    expect(line.working()?.text).toContain("새 기억");
    // 그 뒤로 새 글이 없으면 다시 묻지 않는다
    await line.updateWorking();
    expect(prompts).toHaveLength(1);
  });

  it("작업 기억 다시 쓰기: 답이 한도 글이면 지난 작업 기억 그대로(11-02 한도 글이 작업 기억·교대 씨앗에 들어갔음)", async () => {
    let reply = "## 진행 중인 일\n- 첫 기억";
    let asks = 0;
    const { repo, line } = setup({ ask: async () => (asks++, reply) });
    const add = (content: string) => repo.addMessage({ threadId: line.threadId, role: "assistant", content, status: "complete", model: null, meta: { report: true } });
    add("첫 보고");
    await line.updateWorking();
    expect(line.working()?.text).toContain("첫 기억");
    await new Promise((r) => setTimeout(r, 5)); // 글 시각이 달라야 「그 사이 글」로 잡힌다
    add("둘째 보고");
    reply = "You've hit your session limit · resets 8:30am (Asia/Seoul)";
    await line.updateWorking();
    expect(asks).toBe(2);
    expect(line.working()?.text).toContain("첫 기억");
    expect(line.seed()).not.toContain("hit your");
  });

  it("「이걸로 대화」로 연 대화의 세션은 시스템 지시에 그 보고를 받는다", async () => {
    const { dir, repo, bus, line } = setup();
    const calls: Options[] = [];
    const runtime = new AgentRuntime({ cfg: loadConfig({ OTTO_DATA_DIR: dir }), repo, bus, memory: new MemoryStore(path.join(dir, "memory")), queryFn: fakeQuery(calls), line });
    try {
      const t = repo.createThread("soom 보고");
      repo.addMessage({ threadId: t.id, role: "assistant", content: "soom 세션이 질문 2개를 남겼어요.", status: "complete", model: null, meta: { fromReport: { threadId: line.threadId, messageId: "m1" } } });
      await finish(runtime.send(t, "추천대로 답해 줘"));
      const sp = String(calls[0]!.systemPrompt);
      expect(sp).toContain("「소식」의 아래 보고에서 이어 말하려고");
      expect(sp).toMatch(/<report at="[^"]+">\nsoom 세션이 질문 2개를 남겼어요\.\n<\/report>/);
    } finally {
      runtime.shutdown();
    }
  });
});

describe("보고 턴", () => {
  it("OTTO 가 알릴 게 없다(SILENT)고 하면 저장하지 않고, 보고면 '보고'로 저장하고 알림 이벤트를 낸다", async () => {
    const { dir, repo, bus, line } = setup();
    const events: string[] = [];
    bus.subscribe((e) => void events.push(e.type));
    const runtime = new AgentRuntime({
      cfg: loadConfig({ OTTO_DATA_DIR: dir }),
      repo,
      bus,
      memory: new MemoryStore(path.join(dir, "memory")),
      queryFn: fakeQuery([], (b) => (b.includes("조용히") ? "(조용)" : "momo 세션이 끝났어요.")),
      line,
    });
    try {
      const main = repo.getThread(line.threadId)!;
      await finish(runtime.send(main, "<notices>조용히</notices>", { kind: "report" }));
      expect(repo.listMessages(main.id)).toHaveLength(0);
      await finish(runtime.send(main, "<notices>끝남</notices>", { kind: "report" }));
      const ms = repo.listMessages(main.id);
      expect(ms).toHaveLength(1);
      expect(ms[0]).toMatchObject({ role: "assistant", content: "momo 세션이 끝났어요.", meta: expect.objectContaining({ report: true }) });
      expect(events).toContain("otto.report");
    } finally {
      runtime.shutdown();
    }
  });
});
