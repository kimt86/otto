// 들은 것 대화 정리 모듈(U14): listen 읽기 도구를 비서 레지스트리에 넣고, 대화 정리(TalkSummarizer·InsightsService)와 /api/insights 를 붙인다.
// 저절로 정리(TalkAutoSummary)는 모델을 부르므로 background(OTTO_BACKGROUND=off 면 안 돎). Claude 토큰이 없으면 요약기는 모델 없음(보기만).
// 대화 상세의 할 일·약속은 Google 로 보내지 않는다 — 후보함 모듈(U27 candidates)이 후보로 넣고 넣기·버리기로만 OTTO 할 일이 된다(F1-4).
// 안경 둘레 글(소리·머문 곳·노래)은 안경 서비스(U14b)가 setSurroundings 로 달아 준다. talk-cards 는 옮기지 않았다 — 정리가 저장되면(g2.talk_summarized) 후보함 모듈(U27 modules/candidates.ts)이 할 일·약속·기록 후보를 넣는다.
// O-59: /api/heard/ask(묻기 — 정리와 같은 ask)·/api/heard/week(주간 막대)·PUT /api/heard/talks/:id/speakers(화자 이름)도 여기서 붙인다.
// 요약 보관 기한 지우기(모모 glance.sweep)는 glance 를 다시 짜는 U35a 에서 붙인다.
import { Hono } from "hono";
import { askOnce } from "../agent/ask.ts";
import { LISTEN_GROUP, LISTEN_GUIDE, ListenReader, listenTools } from "../agent/listen-tools.ts";
import { modelFor } from "../agent/models.ts";
import { agentDirs, childEnv } from "../agent/runtime.ts";
import { heardRoutes } from "../api/heard.ts";
import { insightsRoutes } from "../api/insights.ts";
import type { CoreCtx, OttoModule } from "../core.ts";
import { HeardAsk } from "../heard/ask.ts";
import { TalkSummarizer } from "../heard/day-view.ts";
import { InsightsService } from "../insights.ts";
import { TalkAutoSummary } from "../talk-auto.ts";
import { hasBrain } from "../brain/router.ts";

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
  /** 대화 정리와 같은 한 번 묻기(모델 없으면 null) — 들은 것 묻기(heard/ask.ts)도 쓴다 */
  readonly ask: ((system: string, prompt: string) => Promise<string>) | null;
  readonly heardAsk: HeardAsk;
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
      ownerName: cfg.ownerName,
      ownerProfile: cfg.ownerProfile,
    });
    this.insights = new InsightsService({
      repo,
      summarizer: this.summarizer,
      transcriptDays: cfg.retention.transcriptDays,
      // g2 모듈이 뒤에 붙는다 — 부를 때 찾는다
      voices: () => ctx.services.get("g2")?.voiceBook ?? null,
    });
    this.ask = ask;
    this.heardAsk = new HeardAsk({ repo, insights: this.insights, ask, now: ctx.now, log: ctx.log });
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
    // i18n-ignore — 모듈 차례 불변식(로그)
    if (!agent) throw new Error("talks 모듈은 agent 모듈 뒤에 와야 한다(도구 레지스트리)");
    const { cfg } = ctx;
    const dirs = agentDirs(cfg);
    // 정리 모델은 chat 등급(모모 측정: haiku 는 전화 묶음을 못 나눔) — OTTO_TALK_MODEL 로 바꿀 수 있다
    const model = process.env.OTTO_TALK_MODEL || modelFor(cfg, "chat");
    const ask = hasBrain(cfg, "light")
      ? (system: string, prompt: string) => askOnce({ model, cwd: dirs.workDir, env: childEnv(cfg, dirs.configDir) }, system, prompt)
      : null;
    const talks = new TalksService(ctx, ask, model);
    ctx.services.provide("talks", talks);
    agent.tools.registerTools(LISTEN_GROUP, listenTools(talks.reader), { guide: LISTEN_GUIDE });
  },
  routes: {
    web(ctx) {
      const app = new Hono();
      const talks = ctx.services.get("talks")!;
      app.route("/", insightsRoutes(talks.insights));
      // 들은 것 재개편(O-59): 묻기·주간 막대·화자 이름
      app.route("/", heardRoutes({ insights: talks.insights, ask: talks.heardAsk }));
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
