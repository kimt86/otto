// 자료(세컨드 브레인 1단계, O-71) 모듈 — 들어온 자료를 sources 로 모아 조각·낱말 색인·벡터를 만들고, 찾기 도구를 낸다.
//   - 비서 도구 묶음 sources(sources_search), MCP 읽기 도구 sources_search(mcp 모듈이 이 서비스를 찾아 붙임),
//     웹 찾기(GET /api/otto/search 의 sources — agent 모듈 routes 가 이 서비스를 넘김).
//   - 폰 공유(share 서비스)에 받은 본문 넣는 곳을 단다(sources/share-body.ts).
//   - background: 켠 뒤 30초, 그다음 SOURCES_EVERY_MS 마다 한 차례(모으기 → 색인 → [맥락 줄] → 벡터). OTTO_BACKGROUND=off·시험에서는 안 돈다.
//   - 환경: OTTO_SOURCES=off 면 모듈 끔. OTTO_EMBED=off 면 벡터 없이(낱말 찾기만). OTTO_EMBED_MODEL(data/models 아래 폴더 이름, 기본 bge-m3 — O-71 잰 결과),
//     OTTO_EMBED_PYTHON(기본 apps/embed/.venv/bin/python), OTTO_EMBED_PORT(기본 8809).
//     맥락 줄은 구독 계정 길(Agent SDK · OAuth — 다른 뒤 작업과 같음, light 등급 모델)로 조용한 시각(OTTO_SOURCES_CONTEXT_HOURS, 기본 1-6시)에만,
//     하나의 OTTO 대화가 답하는 중이면 멈추고 한도면 풀릴 때까지 쉰다. OTTO_SOURCES_CONTEXT=off 면 규칙 맥락 줄만. Claude API 열쇠는 쓰지 않는다.
//     OTTO_VIDEO_BLOG_DIR(영상 글 폴더, 기본 ~/video-blog).
//   agent(도구)·share(본문 넣는 곳)·videos 뒤, mcp(도구 붙임) 앞에 둔다.
import os from "node:os";
import path from "node:path";
import type { OttoModule } from "../core.ts";
import { askOnce } from "../agent/ask.ts";
import { modelFor } from "../agent/models.ts";
import { agentDirs, childEnv } from "../agent/runtime.ts";
import { hasBrain } from "../brain/router.ts";
import { SubscriptionContextWriter, type ContextWriter } from "../sources/context.ts";
import { EmbedSidecar, type Embedder } from "../sources/embed.ts";
import { QuietGate } from "../sources/gate.ts";
import { Ingestor } from "../sources/ingest.ts";
import { SourceSearch } from "../sources/search.ts";
import { ShareBodySink } from "../sources/share-body.ts";
import { SourceStore } from "../sources/store.ts";
import { SOURCES_GROUP, SOURCES_GUIDE, sourceTools } from "../sources/tools.ts";

export const SOURCES_FIRST_MS = 30_000;
export const SOURCES_EVERY_MS = 10 * 60_000;
export const EMBED_PORT_DEFAULT = 8809;
export const EMBED_MODEL_DEFAULT = "bge-m3";

const repoRoot = path.resolve(import.meta.dirname, "../../../..");

export interface SourcesService {
  store: SourceStore;
  search: SourceSearch;
  ingest: Ingestor;
  /** 벡터를 만들 수 있나(임베딩 서버 환경·모델이 있음) */
  embedder: Embedder | null;
  /** 구독 길 뒤 작업의 문(조용한 시각·대화 답하는 중 멈춤·한도 쉼·한 번에 하나) — 주제 쪽(O-72)도 같이 쓴다 */
  gate: QuietGate;
}

declare module "../core.ts" {
  interface ServiceMap {
    sources: SourcesService;
  }
}

export function createSourcesModule(env: NodeJS.ProcessEnv = process.env): OttoModule {
  if (env.OTTO_SOURCES === "off") return { name: "sources" };
  let sidecar: EmbedSidecar | null = null;
  return {
    name: "sources",
    setup(ctx) {
      const store = new SourceStore(ctx.repo.db);
      const side = {
        python: env.OTTO_EMBED_PYTHON ?? path.join(repoRoot, "apps/embed/.venv/bin/python"),
        script: path.join(repoRoot, "apps/embed/embed_server.py"),
        modelDir: path.join(ctx.cfg.dataDir, "models", env.OTTO_EMBED_MODEL ?? EMBED_MODEL_DEFAULT),
      };
      // 시험(testMode)에서는 자식 프로세스를 띄우지 않는다
      if (env.OTTO_EMBED !== "off" && !ctx.cfg.testMode && EmbedSidecar.available(side))
        sidecar = new EmbedSidecar({ ...side, port: Number(env.OTTO_EMBED_PORT ?? EMBED_PORT_DEFAULT), log: (m) => ctx.log(m) });
      else if (env.OTTO_EMBED !== "off" && !ctx.cfg.testMode) ctx.log(`[sources] 임베딩 서버 환경·모델 없음(${side.python} · ${side.modelDir}) — 낱말 찾기만`);
      const embedder: Embedder | null = sidecar;
      // 맥락 줄: 구독 계정 길(askOnce — 두뇌 light 역할을 다른 제공자로 골랐으면 그쪽). 시험·끔·두뇌 없음이면 규칙 줄만
      const { cfg } = ctx;
      const hours = /^(\d{1,2})-(\d{1,2})$/.exec(env.OTTO_SOURCES_CONTEXT_HOURS ?? "");
      const gate = new QuietGate({
        busy: () => {
          const core = ctx.services.get("agent")?.core();
          return core ? core.runtime.isBusy(core.line.threadId) : false;
        },
        ...(hours ? { hours: [Number(hours[1]), Number(hours[2])] as [number, number] } : {}),
        log: (m) => ctx.log(m),
      });
      let context: ContextWriter | null = null;
      if (env.OTTO_SOURCES_CONTEXT !== "off" && !cfg.testMode && hasBrain(cfg, "light")) {
        const dirs = agentDirs(cfg);
        context = new SubscriptionContextWriter({
          ask: (system, prompt) => askOnce({ model: modelFor(cfg, "light"), cwd: dirs.workDir, env: childEnv(cfg, dirs.configDir), timeoutMs: 120_000, effort: "low" }, system, prompt),
          busy: () => {
            const core = ctx.services.get("agent")?.core();
            return core ? core.runtime.isBusy(core.line.threadId) : false;
          },
          ...(hours ? { hours: [Number(hours[1]), Number(hours[2])] as [number, number] } : {}),
          gate,
          log: (m) => ctx.log(m),
        });
      }
      const search = new SourceSearch(store, () => embedder);
      const ingest = new Ingestor({
        store,
        embedder: () => embedder,
        context: () => context,
        collect: { videoDir: env.OTTO_VIDEO_BLOG_DIR ?? path.join(os.homedir(), "video-blog") },
        log: (m) => ctx.log(m),
      });
      ctx.services.provide("sources", { store, search, ingest, embedder, gate });
      ctx.services.get("agent")?.tools.registerTools(SOURCES_GROUP, sourceTools(search), { guide: SOURCES_GUIDE });
      // 폰 공유: 받은 본문(가져온 글)을 자료로 — 넣고 바로 한 차례 돌린다(뒤 작업이 꺼져 있으면 넣기만)
      const share = ctx.services.get("share");
      if (share) share.setSink(new ShareBodySink(store, ctx.cfg.background ? () => void ingest.run({ maxEmbed: 64 }) : () => {}, (m) => ctx.log(m)));
    },
    background(ctx) {
      const svc = ctx.services.get("sources");
      if (!svc) return;
      const tick = () => void svc.ingest.run().catch((e: unknown) => ctx.log(`[sources] 한 차례 실패: ${e instanceof Error ? e.message : String(e)}`));
      const first = setTimeout(tick, SOURCES_FIRST_MS);
      const every = setInterval(tick, SOURCES_EVERY_MS);
      first.unref();
      every.unref();
      return () => {
        clearTimeout(first);
        clearInterval(every);
      };
    },
    close() {
      sidecar?.stop();
    },
  };
}

export const sourcesModule: OttoModule = createSourcesModule();
