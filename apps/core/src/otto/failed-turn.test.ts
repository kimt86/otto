// 모델 호출이 실패한 브리핑·보고 턴(모모 momo/failed-turn.test.ts — briefing·reporter 에 기대지 않는 부분은 U04, Reporter 분은 U30, Briefing 분은 U31)
//   - 실제 SDK 0.3.300 은 인증 실패(401)를 result subtype "success" + is_error true + result "Failed to authenticate. …" 로 준다(sdk.d.ts SDKResultSuccess 설명).
//     이것을 그대로 저장하면 status complete 보고 → 보고 배지·푸시로 간다(측정 C 판정.md 3번).
//   - 브리핑·보고·코치 턴이 실패하면: 메시지 저장 안 함(meta.report·briefing 없음), otto.report 없음, 감사 로그.
//   - 사용자가 직접 말한 보통 턴은 지금 그대로(저장, 대화에 보임).
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { Options, Query, SDKMessage, SDKUserMessage } from "@anthropic-ai/claude-agent-sdk";
import { describe, expect, it } from "vitest";
import { AgentRuntime } from "../agent/runtime.ts";
import type { Turn, TurnEvent } from "../agent/session.ts";
import { loadConfig } from "../config.ts";
import { openDb } from "../db/db.ts";
import { Repo, type StoredEvent } from "../db/repo.ts";
import { EventBus } from "../events/bus.ts";
import { MemoryStore } from "../memory/store.ts";
import { NotificationEngine } from "../notify/engine.ts";
import { Reporter } from "../notify/reporter.ts";
import { RhythmScheduler } from "../notify/scheduler.ts";
import { BriefingService } from "../rhythm/briefing.ts";
import { CoachTurnWriter } from "../rhythm/coach-writer.ts";
import { OttoLine } from "./line.ts";

const AUTH_FAIL = "Failed to authenticate. API Error: 401 OAuth access token is invalid.";

type Mode = "ok" | "auth" | "error_result" | "crash";

/** 가짜 SDK. mode() 가 "auth" 면 실제 401 모양(합성 assistant 메시지 + result success·is_error), "error_result" 면 result 오류 subtype, "crash" 면 프로세스가 죽음 */
function fakeQuery(mode: () => Mode) {
  return ({ prompt }: { prompt: AsyncIterable<SDKUserMessage>; options: Options }): Query => {
    async function* gen(): AsyncGenerator<SDKMessage, void> {
      yield { type: "system", subtype: "init", model: "fake-model" } as unknown as SDKMessage;
      for await (const _m of prompt) {
        const m = mode();
        if (m === "crash") throw new Error("boom");
        if (m === "auth") {
          yield { type: "assistant", message: { role: "assistant", content: [{ type: "text", text: AUTH_FAIL }] }, error: "authentication_failed", parent_tool_use_id: null, uuid: "a", session_id: "s" } as unknown as SDKMessage;
          yield { type: "result", subtype: "success", is_error: true, result: AUTH_FAIL, total_cost_usd: 0 } as unknown as SDKMessage;
          continue;
        }
        if (m === "error_result") {
          yield { type: "result", subtype: "error_during_execution", is_error: true, errors: ["중간에 멈춤"], total_cost_usd: 0 } as unknown as SDKMessage;
          continue;
        }
        yield { type: "stream_event", event: { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "**일정** 10:00 회의" } }, parent_tool_use_id: null, uuid: "u", session_id: "s" } as unknown as SDKMessage;
        yield { type: "result", subtype: "success", is_error: false, result: "**일정** 10:00 회의", total_cost_usd: 0 } as unknown as SDKMessage;
      }
    }
    const g = gen() as Query;
    g.close = () => {};
    g.interrupt = async () => {};
    return g;
  };
}

function setup(initial: Mode = "auth") {
  let mode: Mode = initial;
  const dir = mkdtempSync(path.join(tmpdir(), "otto-fail-"));
  const repo = new Repo(openDb(path.join(dir, "otto.db")));
  const bus = new EventBus(repo);
  const events: StoredEvent[] = [];
  bus.subscribe((e) => void events.push(e));
  const line = new OttoLine({ repo, bus, ask: null, promptHash: "h", backupDir: path.join(dir, "backups") });
  const runtime = new AgentRuntime({ cfg: loadConfig({ OTTO_DATA_DIR: dir }), repo, bus, memory: new MemoryStore(path.join(dir, "memory")), queryFn: fakeQuery(() => mode), line });
  const thread = repo.getThread(line.threadId)!;
  const assistants = () => repo.listMessages(thread.id).filter((m) => m.role === "assistant");
  return { repo, bus, events, line, runtime, thread, assistants, setMode: (m: Mode) => void (mode = m) };
}
const finish = (turn: Turn) => new Promise<TurnEvent>((r) => turn.subscribe((e) => (e.type === "done" || e.type === "error" ? r(e) : undefined)));
const tickAll = () => new Promise((r) => setTimeout(r, 0));

describe("실패한 브리핑·보고 턴은 보고로 저장하지 않는다", () => {
  for (const kind of ["briefing", "review", "midweek", "report"] as const)
    for (const mode of ["auth", "error_result", "crash"] as const)
      it(`${kind} 턴 · ${mode}: 메시지 없음, otto.report 없음, 감사 로그 otto.${kind}.failed, chat.turn_completed status failed`, async () => {
        const s = setup(mode);
        await finish(s.runtime.send(s.thread, "재료", { kind }));
        await tickAll();
        expect(s.assistants()).toHaveLength(0);
        expect(s.repo.listMessages(s.thread.id).some((m) => m.meta?.report || m.meta?.briefing)).toBe(false);
        expect(s.events.filter((e) => e.type === "otto.report")).toHaveLength(0);
        expect(s.events.find((e) => e.type === "chat.turn_completed")?.data).toMatchObject({ threadId: s.thread.id, messageId: null, status: "failed", kind });
        const a = s.repo.listAudit(20).find((x) => x.action === `otto.${kind}.failed`);
        expect(a).toBeTruthy();
        expect(a!.actor).toBe("core");
        expect(JSON.stringify(a!.detail)).toContain(mode === "auth" ? "401" : mode === "error_result" ? "중간에 멈춤" : "boom");
        s.runtime.shutdown();
      });

  it("성공한 브리핑 턴은 그대로 저장·otto.report(회귀), meta.coach 가 붙는다", async () => {
    const s = setup("ok");
    await finish(s.runtime.send(s.thread, "재료", { kind: "briefing" }));
    expect(s.assistants()).toHaveLength(1);
    expect(s.assistants()[0]!.meta).toMatchObject({ report: true, briefing: true, coach: "briefing" });
    expect(s.events.filter((e) => e.type === "otto.report")).toHaveLength(1);
    expect(s.repo.listAudit(20).some((x) => x.action.endsWith(".failed"))).toBe(false);
    s.runtime.shutdown();
  });

  it("사용자가 직접 말한 보통 턴은 지금 그대로: 401 글은 저장된다(complete), 오류 결과는 status error 로", async () => {
    const s = setup("auth");
    const e = await finish(s.runtime.send(s.thread, "안녕"));
    expect(e).toMatchObject({ type: "done", content: AUTH_FAIL });
    expect(s.assistants().at(-1)).toMatchObject({ content: AUTH_FAIL, status: "complete" });
    s.setMode("error_result");
    await finish(s.runtime.send(s.thread, "또"));
    expect(s.assistants().at(-1)).toMatchObject({ status: "error" });
    expect(s.assistants()).toHaveLength(2);
    expect(s.events.filter((x) => x.type === "otto.report")).toHaveLength(0);
    expect(s.repo.listAudit(20).some((x) => x.action.endsWith(".failed"))).toBe(false);
    s.runtime.shutdown();
  });
});

// 모모의 「Briefing·Reporter 와 함께」 두 시험 중 Reporter 것은 아래(U30), Briefing 것은 여기(U31).
// 모모와 다른 점: 모모는 브리핑 턴이 실패하면 그날 아무것도 안 냈다. OTTO 는 코치 턴이 실패하면 규칙 글(모델 없음)로 브리핑을 확정하고
// 리듬 알림 하나는 낸다(오늘 띠가 비지 않게 — docs/open-items/U31.md). 대화 저장·otto.report 가 없는 것과 그날 다시 안 부르는 것은 같다.
describe("Briefing 과 함께(실제 런타임 + 가짜 SDK, U31)", () => {
  it("자동 브리핑 코치 턴이 401 로 실패하면 대화 저장·otto.report 없이 규칙 글로 확정·알림 하나, 30초 뒤 다시 안 부름. 바로 한 번으로 다시 쓸 수 있다", async () => {
    const s = setup("auth");
    let now = Date.parse("2026-10-23T07:30:00+09:00");
    const logs: string[] = [];
    const pushes: string[] = [];
    const engine = new NotificationEngine({ repo: s.repo, push: { notify: async (m) => (pushes.push(m.title), { sent: 1, failed: 0 }), messageFor: () => null }, now: () => now });
    const off = engine.attach(s.bus);
    const svc = new BriefingService({
      repo: s.repo,
      now: () => now,
      todos: () => undefined,
      goals: () => undefined,
      candidates: () => undefined,
      writer: new CoachTurnWriter({ repo: s.repo, line: () => ({ runtime: s.runtime, threadId: s.thread.id }) }),
      log: (m) => logs.push(m),
    });
    const scheduler = new RhythmScheduler({ repo: s.repo, engine, provider: svc, todos: () => undefined, log: (m) => logs.push(m) });
    const turns = () => s.events.filter((e) => e.type === "chat.turn_started").length;
    await scheduler.tick();
    await tickAll();
    expect(turns()).toBe(1);
    expect(s.assistants()).toHaveLength(0);
    expect(s.events.filter((e) => e.type === "otto.report")).toHaveLength(0);
    expect(s.repo.listAudit(20).some((x) => x.action === "otto.briefing.failed")).toBe(true);
    expect(logs.some((m) => m.includes("실패") && m.includes("401"))).toBe(true);
    expect(svc.find("morning", "2026-10-23")).toMatchObject({ by: "rules", final: true });
    expect(engine.byRef("rhythm:briefing:2026-10-23")).toMatchObject({ kind: "briefing", status: "sent" });
    expect(pushes).toEqual(["아침 브리핑"]);
    now += 15_000;
    await scheduler.tick();
    now += 15_000;
    await scheduler.tick();
    expect(turns()).toBe(1);
    // 바로 한 번(「브리핑」 칩) — 이번엔 모델이 되면 코치 글로 다시 쓰고 대화에 남는다. 푸시는 더 없음(otto.report push:false)
    s.setMode("ok");
    svc.request("morning");
    for (let i = 0; i < 40 && svc.find("morning", "2026-10-23")?.by !== "model"; i++) await tickAll();
    await tickAll();
    expect(turns()).toBe(2);
    expect(s.assistants()).toHaveLength(1);
    expect(s.assistants()[0]!.meta).toMatchObject({ report: true, briefing: true, coach: "briefing" });
    expect(s.events.filter((e) => e.type === "otto.report").map((e) => (e.data as { push?: boolean }).push)).toEqual([false]);
    expect(svc.find("morning", "2026-10-23")).toMatchObject({ by: "model", body: "**일정** 10:00 회의" });
    expect(engine.listDay("2026-10-23")).toHaveLength(1);
    expect(pushes).toEqual(["아침 브리핑"]);
    off();
    s.runtime.shutdown();
  });
});

describe("Reporter 와 함께(실제 런타임 + 가짜 SDK, U30)", () => {
  it("소식 턴이 401 로 실패하면 저장·알림 없고, core 로그에 실패. 다음 소식은 다시 보고할 수 있다", async () => {
    const s = setup("auth");
    let now = Date.parse("2026-10-23T14:00:00+09:00");
    const logs: string[] = [];
    const r = new Reporter({ repo: s.repo, bus: s.bus, runtime: s.runtime, threadId: s.thread.id, now: () => now, log: (m) => logs.push(m) });
    r.add({ key: "k1", urgent: true, at: now, text: "(Claude Code · otto) 오류로 멈춤" });
    now += 11_000;
    r.tick();
    for (let i = 0; i < 20 && s.runtime.isBusy(s.thread.id); i++) await tickAll();
    await tickAll();
    expect(s.assistants()).toHaveLength(0);
    expect(s.events.filter((e) => e.type === "otto.report")).toHaveLength(0);
    expect(s.repo.listAudit(20).some((x) => x.action === "otto.report.failed")).toBe(true);
    expect(logs.some((m) => m.includes("실패") && m.includes("401"))).toBe(true);
    s.setMode("ok");
    r.add({ key: "k2", urgent: true, at: now, text: "(Claude Code · otto) 응답 기다림" });
    now += 11_000;
    r.tick();
    for (let i = 0; i < 20 && s.runtime.isBusy(s.thread.id); i++) await tickAll();
    await tickAll();
    expect(s.assistants()).toHaveLength(1);
    expect(s.events.filter((e) => e.type === "otto.report")).toHaveLength(1);
    s.runtime.shutdown();
  });
});
