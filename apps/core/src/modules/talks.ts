// 들은 것 대화 정리 모듈(U14): listen 읽기 도구를 비서 레지스트리에 넣고, 대화 정리(TalkSummarizer·InsightsService)와 /api/insights 를 붙인다.
// 저절로 정리(TalkAutoSummary)는 모델을 부르므로 background(OTTO_BACKGROUND=off 면 안 돎). Claude 토큰이 없으면 요약기는 모델 없음(보기만).
// 「할 일로 올리기」는 google 서비스의 proposeTask(승인 카드 — 늘 pending)를 쓴다 → agent·google 모듈 뒤.
// 안경 둘레 글(소리·머문 곳·노래)은 안경 서비스(U14b)가 setSurroundings 로 달아 준다. talk-cards 는 옮기지 않았다 — 정리가 저장되면(g2.talk_summarized) 후보함 모듈(U27 modules/candidates.ts)이 할 일·약속·기록 후보를 넣는다.
// 요약 보관 기한 지우기(모모 glance.sweep)는 glance 를 다시 짜는 U35a 에서 붙인다.
import { Hono } from "hono";
import { askOnce } from "../agent/ask.ts";
import { LISTEN_GROUP, LISTEN_GUIDE, ListenReader, listenTools } from "../agent/listen-tools.ts";
import { modelFor } from "../agent/models.ts";
import { agentDirs, childEnv } from "../agent/runtime.ts";
import { insightsRoutes } from "../api/insights.ts";
import type { CoreCtx, OttoModule } from "../core.ts";
import { TalkSummarizer } from "../heard/day-view.ts";
import { InsightsService } from "../insights.ts";
import { TalkAutoSummary } from "../talk-auto.ts";

declare module "../core.ts" {
  interface ServiceMap {
    /** 대화 정리(요약기·정리 서비스·안경 둘레 글 연결) */
    talks: TalksService;
  }
}

export class TalksService {
  readonly reader: ListenReader;
  readonly summarizer: TalkSummarizer;
  readonly insights: InsightsService;
  private surroundings: ((from: string, to: string) => string | null) | null = null;

  constructor(ctx: CoreCtx, ask: ((system: string, prompt: string) => Promise<string>) | null, model: string) {
    const { cfg, repo, bus } = ctx;
    this.reader = new ListenReader({ repo });
    this.summarizer = new TalkSummarizer({
      repo,
      model,
      ask,
      log: ctx.log,
      onSaved: (groupId) => bus.publish("g2.talk_summarized", { groupId }),
      surroundings: (from, to) => this.surroundings?.(from, to) ?? null,
    });
    this.insights = new InsightsService({
      repo,
      summarizer: this.summarizer,
      transcriptDays: cfg.retention.transcriptDays,
      proposeTask: (t) => {
        const google = ctx.services.get("google");
        if (!google) throw new Error("Google 연결이 없어 할 일로 올릴 수 없어요");
        return google.proposeTask(t);
      },
    });
  }

  /** 안경 서비스(U14b)가 「어디서·어떤 상황」 둘레 글 만드는 함수를 단다 */
  setSurroundings(fn: ((from: string, to: string) => string | null) | null): void {
    this.surroundings = fn;
  }
}

export const talksModule: OttoModule = {
  name: "talks",
  setup(ctx) {
    const agent = ctx.services.get("agent");
    if (!agent) throw new Error("talks 모듈은 agent 모듈 뒤에 와야 한다(도구 레지스트리)");
    const { cfg } = ctx;
    const dirs = agentDirs(cfg);
    // 정리 모델은 chat 등급(모모 측정: haiku 는 전화 묶음을 못 나눔) — OTTO_TALK_MODEL 로 바꿀 수 있다
    const model = process.env.OTTO_TALK_MODEL || modelFor(cfg, "chat");
    const ask = cfg.claudeOauthToken
      ? (system: string, prompt: string) => askOnce({ model, cwd: dirs.workDir, env: childEnv(cfg, dirs.configDir) }, system, prompt)
      : null;
    const talks = new TalksService(ctx, ask, model);
    ctx.services.provide("talks", talks);
    agent.tools.registerTools(LISTEN_GROUP, listenTools(talks.reader), { guide: LISTEN_GUIDE });
  },
  routes: {
    web(ctx) {
      const app = new Hono();
      app.route("/", insightsRoutes(ctx.services.get("talks")!.insights));
      return app;
    },
  },
  background(ctx) {
    const talks = ctx.services.get("talks")!;
    const auto = new TalkAutoSummary({ repo: ctx.repo, summarizer: talks.summarizer, bus: ctx.bus, log: ctx.log });
    auto.start();
    return () => auto.stop();
  },
};
