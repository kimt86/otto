// 주제 쪽(세컨드 브레인 2단계, O-72) 모듈 — 자료(sources)·기억 사실·기록을 근거로 OTTO 가 쓰고 고치는 쪽.
//   - 비서 도구 묶음 pages(pages_search·page_read·records_stats·pages_recent·page_move_source·page_note·page_proposal_decide·page_bind_records, O-74 page_merge_undo·pages_health),
//     MCP 읽기 도구(pages_search·page_read·records_stats — mcp 모듈이 이 서비스를 찾아 붙임), 웹 /api/pages*.
//   - background: 켠 뒤 45초, 그다음 PAGES_EVERY_MS 마다 한 차례(service.ts tick — 씨앗·사실·붙이기·밤 다시 쓰기·내보내기·아침 한 줄,
//     O-74: 사실 근거 잇기·밤 점검·안 붙은 자료 묶기·지표 사본). 합치기 되돌리기 API·도구(page_merge_undo), 아침 브리핑 재료(brief).
//     공유 자료가 색인되면 바로 붙이고 하나의 대화에 한 줄(attachNow).
//   - 모델은 구독 계정 길(askOnce — Agent SDK · OAuth, 다른 뒤 작업과 같음): 붙이기 light(effort low), 다시 쓰기 chat.
//     sources 모듈의 문(QuietGate)을 같이 쓴다 — 조용한 시각(OTTO_SOURCES_CONTEXT_HOURS, 기본 1-6시)에만, 대화가 답하는 중이면 멈춤, 한도면 쉼, 한 번에 하나.
//   - 환경: OTTO_PAGES=off 면 모듈 끔. OTTO_PAGES_MODEL=off 면 규칙 붙이기만(다시 쓰기 없음). OTTO_PAGES_REWRITE_MAX(밤마다 다시 쓰는 쪽 수, 기본 12).
//     OTTO_PAGES_EXPORT_DIR(마크다운 내보내기 폴더, 기본 ~/Documents/OTTO 위키, off 면 안 함).
//   sources(자료·문)·agent(도구·대화) 뒤, mcp 앞.
import { Hono } from "hono";
import os from "node:os";
import path from "node:path";
import type { OttoModule } from "../core.ts";
import { pagesRoutes } from "../api/pages.ts";
import { askOnce } from "../agent/ask.ts";
import { modelFor } from "../agent/models.ts";
import { agentDirs, childEnv } from "../agent/runtime.ts";
import { hasBrain } from "../brain/router.ts";
import { t as tr } from "../i18n.ts";
import { PagesService, MAX_REWRITES_PER_NIGHT, type Ask } from "../pages/service.ts";
import { PageStore } from "../pages/store.ts";
import { PAGES_GROUP, PAGES_GUIDE, pageTools } from "../pages/tools.ts";

export const PAGES_FIRST_MS = 45_000;
export const PAGES_EVERY_MS = 10 * 60_000;

declare module "../core.ts" {
  interface ServiceMap {
    pages: PagesService;
  }
}

export function createPagesModule(env: NodeJS.ProcessEnv = process.env): OttoModule {
  if (env.OTTO_PAGES === "off") return { name: "pages" };
  return {
    name: "pages",
    setup(ctx) {
      const sources = ctx.services.get("sources");
      if (!sources) return; // 자료가 없으면 쪽도 없다
      const { cfg } = ctx;
      const modelOn = env.OTTO_PAGES_MODEL !== "off" && !cfg.testMode && hasBrain(cfg, "light");
      const ask = (task: "pageAttach" | "pageRewrite", effort: "low" | "medium", timeoutMs: number): Ask => {
        const dirs = agentDirs(cfg);
        return (system, prompt) => askOnce({ model: modelFor(cfg, task), cwd: dirs.workDir, env: childEnv(cfg, dirs.configDir), timeoutMs, effort }, system, prompt);
      };
      const exportDir = env.OTTO_PAGES_EXPORT_DIR === "off" ? null : (env.OTTO_PAGES_EXPORT_DIR ?? path.join(os.homedir(), "Documents", "OTTO 위키"));
      const svc = new PagesService({
        pages: new PageStore(ctx.repo.db),
        sources: sources.store,
        gate: sources.gate,
        askAttach: modelOn ? ask("pageAttach", "low", 120_000) : null,
        askRewrite: modelOn ? ask("pageRewrite", "medium", 300_000) : null,
        embedder: () => sources.embedder,
        exportDir: cfg.testMode && !env.OTTO_PAGES_EXPORT_DIR ? null : exportDir,
        maxRewrites: Number(env.OTTO_PAGES_REWRITE_MAX ?? MAX_REWRITES_PER_NIGHT) || MAX_REWRITES_PER_NIGHT,
        // 물어볼 제안은 아침 브리핑이 한 줄로(O-74) — 브리핑 모듈이 있을 때
        askInBriefing: !!ctx.services.get("briefings"),
        post: (text, meta) => {
          const agent = ctx.services.get("agent");
          if (!agent?.ready) return;
          const threadId = agent.core().line.threadId;
          const msg = ctx.repo.addMessage({ threadId, role: "assistant", content: text, status: "complete", model: null, meta: { ...meta } });
          ctx.bus.publish("chat.turn_completed", { threadId, messageId: msg.id, status: msg.status, kind: "note" });
        },
        words: {
          attached: (titles) => tr("coreAgent.pageAttached", { titles }),
          inbox: () => tr("coreAgent.pageInbox"),
          propose: (title) => tr("coreAgent.pagePropose", { title }),
          night: (count, titles) => tr("coreAgent.pageNight", { count, titles }),
          nightAsk: (titles) => tr("coreAgent.pageNightAsk", { titles }),
        },
        log: (m) => ctx.log(m),
      });
      ctx.services.provide("pages", svc);
      ctx.services.get("agent")?.tools.registerTools(PAGES_GROUP, pageTools(svc), { guide: PAGES_GUIDE });
    },
    routes: {
      web(ctx) {
        const svc = ctx.services.get("pages");
        if (!svc) return new Hono(); // 자료 모듈이 꺼져 쪽 서비스가 없을 때 — 빈 길
        return pagesRoutes(svc);
      },
    },
    background(ctx) {
      const svc = ctx.services.get("pages");
      const sources = ctx.services.get("sources");
      if (!svc || !sources) return;
      // 공유는 바로(대화가 쉬기를 기다려 한 줄)
      sources.ingest.onIndexed((fresh) => {
        const shares = fresh.filter((x) => x.kind === "share").map((x) => x.id);
        if (shares.length) void svc.attachNow(shares).catch((e: unknown) => ctx.log(`[pages] 공유 붙이기 실패: ${e instanceof Error ? e.message : String(e)}`));
      });
      const tick = () => void svc.tick().catch((e: unknown) => ctx.log(`[pages] 한 차례 실패: ${e instanceof Error ? e.message : String(e)}`));
      const first = setTimeout(tick, PAGES_FIRST_MS);
      const every = setInterval(tick, PAGES_EVERY_MS);
      first.unref();
      every.unref();
      return () => {
        clearTimeout(first);
        clearInterval(every);
      };
    },
  };
}

export const pagesModule: OttoModule = createPagesModule();
