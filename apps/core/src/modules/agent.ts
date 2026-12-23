// OTTO 비서 모듈(U04): 에이전트 런타임·소식 줄·기억·쉴 때 정리와 대화·기억·소식 API.
// 모모 main.ts 의 「모모 대화 하나 … 쉴 때 정리」 부분을 모듈로 옮긴 것.
//
// 도구 레지스트리는 setup 에서 만들어 ctx.services "agent" 로 내준다. 뒤 단위(U05 google·U09 cc·U14 listen·U20 projects·U21 todo …)는
// 제 모듈 setup 에서 ctx.services.get("agent")!.tools.registerTools(이름, 도구들, {guide}) 를 부른다.
// 그래서 이 모듈은 목록에서 바탕(base) 바로 뒤에 둔다. 런타임·소식 줄은 모든 setup 이 끝난 뒤(routes·background) 처음 쓸 때 만든다 —
// 시스템 지시(도구 안내)와 교대 해시가 모든 등록을 본 뒤에 정해지게.
import path from "node:path";
import { query } from "@anthropic-ai/claude-agent-sdk";
import { Hono } from "hono";
import { askOnce } from "../agent/ask.ts";
import { memoryTools, MEMORY_GROUP } from "../agent/memory-tools.ts";
import { modelFor } from "../agent/models.ts";
import { ToolRegistry, type WakeWriter } from "../agent/registry.ts";
import { agentDirs, AgentRuntime, childEnv, promptHash } from "../agent/runtime.ts";
import { PreviewLook, previewAnswersOn, previewQuery, previewReply } from "../agent/preview-answers.ts";
import type { QueryFn } from "../agent/session.ts";
import { chatRoutes } from "../api/chat.ts";
import { memoryRoutes } from "../api/memory.ts";
import { ottoRoutes, type BriefingPort, type CcSendPort } from "../api/otto.ts";
import type { CoreCtx, OttoModule } from "../core.ts";
import { FactMemory } from "../memory/facts.ts";
import { MemoryStore } from "../memory/store.ts";
import { Consolidator } from "../otto/consolidate.ts";
import { OttoLine } from "../otto/line.ts";
import { hasBrain } from "../brain/router.ts";
import { t } from "../i18n.ts";

/** 대화 첨부 폴더 이름 — 모모 data/ 를 이어받으므로 모모 이름 그대로(docs/open-items.md U04) */
export const UPLOADS_DIR = "momo-uploads";
/** 유휴 세션 닫기·소식 줄 교대 판단 주기(모모 runtime 30초), 쉴 때 정리 주기(모모 main 1분) */
export const RUNTIME_TICK_MS = 30_000;
export const CONSOLIDATE_TICK_MS = 60_000;

export interface AgentCore {
  runtime: AgentRuntime;
  line: OttoLine;
  consolidator: Consolidator;
}

/** 다른 모듈이 쓰는 비서 서비스 */
export class AgentService {
  readonly tools = new ToolRegistry();
  readonly memory: MemoryStore;
  readonly facts: FactMemory;
  private built: AgentCore | null = null;
  private readonly ctx: CoreCtx;
  private readonly queryFn: QueryFn;

  constructor(ctx: CoreCtx, queryFn: QueryFn) {
    this.ctx = ctx;
    this.queryFn = queryFn;
    this.memory = new MemoryStore(path.join(ctx.cfg.dataDir, "memory"));
    this.facts = new FactMemory(ctx.repo, ctx.bus);
    this.tools.registerTools(MEMORY_GROUP, memoryTools(this.memory, ctx.repo, ctx.bus, this.facts));
  }

  /** 런타임·소식 줄·정리. 처음 부를 때 만든다 — 다른 모듈 setup 에서는 부르지 않는다(도구 등록이 다 끝난 뒤에) */
  core(): AgentCore {
    if (this.built) return this.built;
    const { cfg, repo, bus, approvals, log } = this.ctx;
    const dirs = agentDirs(cfg);
    // 작업 기억·쉴 때 정리는 한 번씩 묻는다(도구 없음). 열쇠가 없으면 묻지 않는다(지난 작업 기억 그대로)
    const ask = hasBrain(cfg, "light")
      ? (system: string, prompt: string) => askOnce({ model: modelFor(cfg, "working"), cwd: dirs.workDir, env: childEnv(cfg, dirs.configDir), timeoutMs: 180_000 }, system, prompt)
      : null;
    const line = new OttoLine({ repo, bus, ask, promptHash: promptHash(cfg, this.tools), backupDir: path.join(cfg.dataDir, "backups"), log });
    // 「오토야」 턴의 쓰기(U29): 말 명령 서비스(commands 모듈 — agent 뒤에 붙음)를 부를 때 찾는다. 없으면 보통 승인 카드
    const wakeWrite: WakeWriter = async (action, p, c) => (await this.ctx.services.get("commands")?.wakeWrite(action, p, c)) ?? null;
    // 두뇌 chat 역할(O-51 ①): brain 모듈이 있으면 대화를 열 때마다 물어 claude-sdk 밖 제공자면 그 길로. 고름이 바뀌면 쉬는 세션을 닫는다
    const brain = this.ctx.services.get("brain");
    const runtime = new AgentRuntime({ cfg, repo, bus, memory: this.memory, queryFn: this.queryFn, tools: this.tools, approvals, line, facts: this.facts, wakeWrite, ...(brain ? { chatBrain: brain } : {}) });
    brain?.onChange(() => runtime.recycleIdle());
    const consolidator = new Consolidator({ repo, bus, facts: this.facts, line, ask, threadId: line.threadId, isBusy: () => runtime.isBusy(line.threadId), log });
    this.built = { runtime, line, consolidator };
    return this.built;
  }

  get ready(): boolean {
    return this.built !== null;
  }
}

declare module "../core.ts" {
  interface ServiceMap {
    /** 비서(도구 레지스트리·기억·런타임) */
    agent: AgentService;
    /** 대화에서 세션에 바로 보내기(U09 CcService) */
    "cc.send": CcSendPort;
    /** 브리핑 바로 한 번(U31 Briefing) */
    "otto.briefing": BriefingPort;
  }
}

/**
 * 미리 보기 답(J1-6): 시험 모드·preview 폴더이고 Claude 열쇠가 없으면 제안 문장에 지어낸 답(가짜 DB 에서 센 숫자)을 흘린다.
 * 쓰기가 붙은 답의 할 일은 말 명령 서비스로 진짜 넣는다(그 대화의 영수증 줄 · 되돌리기). agent/preview-answers.ts
 */
function previewQueryFor(ctx: CoreCtx): QueryFn {
  const look = new PreviewLook(ctx.repo.db);
  return previewQuery({
    reply: (q) => previewReply(q, look),
    write: async (question, todo) => {
      const row = ctx.repo.db.prepare("SELECT thread_id AS id FROM messages WHERE role = 'user' AND content = ? ORDER BY created_at DESC LIMIT 1").get(question) as { id: string } | undefined;
      const cmds = ctx.services.get("commands");
      if (!row || !cmds) return;
      const { when, ...payload } = todo;
      await cmds.runWrite({
        utterance: question,
        via: "input",
        wake: true,
        action: "todos.add",
        proposal: { summary: t("coreApi.agentTodoSummary", { title: todo.title, when }), detail: t("coreApi.agentTodoDetail", { when }), payload },
        notice: t("coreApi.agentTodoNotice", { title: todo.title }),
        threadId: row.id,
      });
    },
  });
}

/** queryFn: 시험이 가짜 SDK 를 넣는다(기본은 Agent SDK query, 미리 보기 답이 켜진 때는 previewQueryFor) */
export function createAgentModule(o: { queryFn?: QueryFn } = {}): OttoModule {
  let svc: AgentService | null = null;
  return {
    name: "agent",
    setup(ctx) {
      svc = new AgentService(ctx, o.queryFn ?? (previewAnswersOn(ctx.cfg) ? previewQueryFor(ctx) : (query as QueryFn)));
      ctx.services.provide("agent", svc);
    },
    routes: {
      web(ctx) {
        const { runtime, line, consolidator } = svc!.core();
        const app = new Hono();
        app.route("/", chatRoutes(ctx.repo, ctx.bus, runtime, line.threadId, path.join(ctx.cfg.dataDir, UPLOADS_DIR)));
        app.route("/", memoryRoutes(ctx.repo, ctx.bus, svc!.facts, svc!.memory, consolidator));
        const cc = ctx.services.get("cc.send");
        const briefing = ctx.services.get("otto.briefing");
        // 자료 찾기(O-71): sources 모듈은 이 뒤에 붙지만 routes 는 모든 setup 뒤라 서비스가 이미 있다
        const sources = ctx.services.get("sources");
        app.route("/", ottoRoutes(ctx.repo, runtime, line, { bus: ctx.bus, ...(cc ? { cc } : {}), ...(briefing ? { briefing } : {}), ...(sources ? { sources: sources.search } : {}), faces: (ms) => ctx.services.get("faces")?.of(ms) ?? {} }));
        return app;
      },
    },
    background() {
      const { runtime, consolidator } = svc!.core();
      const a = setInterval(() => runtime.tick(), RUNTIME_TICK_MS);
      const b = setInterval(() => consolidator.tick(), CONSOLIDATE_TICK_MS);
      a.unref();
      b.unref();
      return () => {
        clearInterval(a);
        clearInterval(b);
      };
    },
    close() {
      if (svc?.ready) svc.core().runtime.shutdown();
    },
  };
}

export const agentModule = createAgentModule();
