// 코드 세션 모듈(U09): relay 연결(RelayHub)·세션 서비스(CcService)·셸·요약·opencode 로 이어 하기·토큰 기록과 그 API.
// 모모 main.ts 의 「ccPolicy … opencode」 부분과 apps.ts 의 cc 경로를 모듈로 옮긴 것.
//
// - setup: 서비스를 만들고(바깥을 건드리지 않음), 승인 행동(CcService·OpencodeService 생성자)을 등록하고,
//   cc 도구 묶음을 비서 레지스트리에 넣고(agent 모듈 뒤에 와야 함), ctx.services 에 cc·cc.send·cc.policy 등을 낸다.
// - attach: U03 이 연 relay 리스너(127.0.0.1 전용)에 /relay WebSocket upgrade 를 붙인다(hello 토큰 = DB 해시 비교).
// - background(OTTO_BACKGROUND 가 켜졌을 때만): opencode serve 살피기(1.5초)·OTTO 에이전트 토큰 기록 읽기·토큰 기록 지우기.
//   끔이면 opencode serve 를 부르지 않는다(사용자가 앱에서 opencode 모드로 직접 보낼 때만 부른다 — 그때도 암호가 없으면 부르기 전에 멈춤).
// 세션이 멈춘 글(onStopFailure — 로그인 복구·한도 알림)은 accounts 모듈(U10)이 ctx.services 의 "accounts" 로 받는다.
import { execFileSync } from "node:child_process";
import path from "node:path";
import { Hono } from "hono";
import { CcPolicyFile } from "@otto/connector-claude-code";
import { askOnce } from "../agent/ask.ts";
import { modelFor } from "../agent/models.ts";
import { agentDirs, childEnv } from "../agent/runtime.ts";
import { ccRoutes } from "../api/cc.ts";
import { ccNoteRoutes } from "../api/cc-notes.ts";
import { ccOpencodeRoutes } from "../api/cc-opencode.ts";
import { DECIDE_LLM_SYSTEM, decideLlmPrompt, parseLlmDecisions } from "../cc/decisions.ts";
import { DEMO_CAPS, demoAnswer, demoPermRequest, readDemoFixture } from "../cc/demo-relay.ts";
import { RelayHub } from "../cc/hub.ts";
import { OpencodeService } from "../cc/opencode.ts";
import { CcService } from "../cc/service.ts";
import { ShellService } from "../cc/shell.ts";
import { CcSummarizer } from "../cc/summary.ts";
import { AgentTokenReader, TOKEN_KEEP_DAYS, TokenStore } from "../cc/tokens.ts";
import { CC_GROUP, CC_GUIDE, ccTools } from "../cc/tools.ts";
import { KEYCHAIN_NAMES } from "../config.ts";
import type { CoreCtx, OttoModule } from "../core.ts";

declare module "../core.ts" {
  interface ServiceMap {
    /** 코드 세션 서비스(세션 목록·보내기·카드) */
    cc: CcService;
    /** relay 연결(상태 문서·폴더 읽기 등 relay 에 묻기) */
    "cc.hub": RelayHub;
    /** Claude Code 토큰 기록(U10 사용량 API 가 읽는다) */
    "cc.tokens": TokenStore;
    /** 세션 요약·상황 줄 모델(U20·U42a 프로젝트에 시키기가 쓴다) */
    "cc.summarizer": CcSummarizer;
    /** opencode 로 이어 하기 */
    "cc.opencode": OpencodeService;
  }
}

/** 토큰 기록 지우기 주기(모모 main 6시간), 에이전트 토큰 읽기 간격(모모 1분, 더 남았으면 2초) */
export const TOKEN_SWEEP_MS = 6 * 3600_000;
export const AGENT_TOKENS_MS = 60_000;
export const AGENT_TOKENS_MORE_MS = 2_000;

export interface CcModuleOptions {
  /** opencode serve 부르기(시험이 가짜를 넣어 부른 횟수를 센다). 기본은 전역 fetch */
  opencodeFetch?: (url: string, init: RequestInit) => Promise<Response>;
  /** opencode 살피기 간격(시험용). 기본 OpencodeService 값 */
  opencodePollMs?: number;
}

/** opencode serve 암호: OTTO_OPENCODE_PASSWORD(시험) → Keychain otto-opencode-server(날 값). OTTO_SECRETS=memory 면 Keychain 을 읽지 않는다. 못 읽으면 1분 뒤 다시 */
function opencodePassword(ctx: CoreCtx): () => string | null {
  let pw: string | null = ctx.cfg.opencode.password ?? null;
  let triedAt = 0;
  return () => {
    if (pw || ctx.cfg.secrets === "memory" || Date.now() - triedAt < 60_000) return pw;
    triedAt = Date.now();
    try {
      const v = execFileSync("security", ["find-generic-password", "-s", KEYCHAIN_NAMES.opencodeServer, "-w"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 5_000 }).trim();
      if (v) pw = v;
    } catch {
      /* 아직 없음 — 설치 스크립트(scripts/opencode-serve.sh, U10)가 처음 뜰 때 만든다 */
    }
    return pw;
  };
}

interface Built {
  hub: RelayHub;
  cc: CcService;
  shells: ShellService;
  summarizer: CcSummarizer;
  opencode: OpencodeService;
  tokens: TokenStore;
}

export function createCcModule(o: CcModuleOptions = {}): OttoModule {
  let b: Built | null = null;
  return {
    name: "cc",
    setup(ctx) {
      const { cfg, repo, bus, approvals, push, services, log } = ctx;
      const agent = services.get("agent");
      if (!agent) throw new Error("cc 모듈은 agent 모듈 뒤에 와야 한다(도구 레지스트리)");
      const policy = new CcPolicyFile(cfg.ccPolicyFile);
      const hub = new RelayHub(repo, log);
      const tokens = new TokenStore(repo);
      hub.setTokenSink(tokens);
      // 서비스 이름표는 부를 때 찾는다 — accounts 모듈이 cc 뒤에 와도 된다(뒤 작업이 꺼져 있으면 accounts 쪽이 아무것도 안 함)
      const cc = new CcService({ repo, bus, hub, approvals, policy, ownerName: cfg.ownerName, onStopFailure: (error) => services.get("accounts")?.onStopFailure(error) });
      // 코드 세션 머리의 지금 모델: 마지막 답의 모델(cc_tokens) — 앱에서 바꾼 것이 더 늦으면 그것
      cc.setModelSource(() => tokens.lastModels(), () => tokens.recentModelIds());
      const shells = new ShellService({ repo, hub, bus });
      // 가벼운 모델(light) 한 번 묻기 — 열쇠가 없으면 붙이지 않는다(대신 글만)
      const dirs = agentDirs(cfg);
      const askLight = cfg.claudeOauthToken
        ? (system: string, prompt: string) => askOnce({ model: modelFor(cfg, "light"), cwd: dirs.workDir, env: childEnv(cfg, dirs.configDir) }, system, prompt)
        : null;
      const summarizer = new CcSummarizer({ repo, cc, ask: askLight, log });
      cc.setAssistant(summarizer);
      // 세션이 「정해 주실 것」 칸 없이 묻고 끝나도 결정 카드: 낌새가 있는 답만 light 로 가른다
      if (askLight) cc.setDecideAsk((m) => askLight(DECIDE_LLM_SYSTEM, decideLlmPrompt(m)).then(parseLlmDecisions));
      const opencode = new OpencodeService({
        repo,
        bus,
        approvals,
        cc,
        url: cfg.opencode.url,
        password: opencodePassword(ctx),
        model: cfg.opencode.model,
        projectsRoot: cfg.opencode.claudeProjects,
        ...(o.opencodeFetch ? { fetchImpl: o.opencodeFetch } : {}),
        ...(o.opencodePollMs !== undefined ? { pollMs: o.opencodePollMs } : {}),
      });
      // 웹 입력칸 말고 OTTO 가 보내는 길(@ 직접·카드)도 opencode 모드 세션이면 opencode 로
      cc.setPromptRoute({ enabled: (h, s) => opencode.enabled(h, s), send: (h, s, t, a, att) => opencode.sendPrompt(h, s, t, a, att) });
      push.setWorkspaceOf((h, id) => cc.workspaceOf(h, id));
      // 실행 도중 끊긴 카드 정리(DB 만 — 모모 main cc.recover())
      cc.recover();
      if (policy.current() && policy.error) log(`⚠ Claude Code 정책 파일 오류 — 모든 권한 요청을 카드로: ${policy.error}`);

      agent.tools.registerTools(CC_GROUP, ccTools(cc), { guide: CC_GUIDE });
      services.provide("cc", cc);
      services.provide("cc.send", cc);
      services.provide("cc.policy", policy);
      services.provide("cc.hub", hub);
      services.provide("cc.tokens", tokens);
      services.provide("cc.summarizer", summarizer);
      services.provide("cc.opencode", opencode);
      b = { hub, cc, shells, summarizer, opencode, tokens };
    },
    routes: {
      web(ctx) {
        const { hub, cc, shells, summarizer, opencode } = b!;
        const app = new Hono();
        app.route("/", ccRoutes({ repo: ctx.repo, bus: ctx.bus, cc, hub, shells, summarizer, opencode }));
        app.route("/", ccNoteRoutes({ repo: ctx.repo, bus: ctx.bus, cc }));
        app.route("/", ccOpencodeRoutes({ opencode }));
        return app;
      },
    },
    attach(servers, ctx) {
      b!.hub.attach(servers.relay);
      // 미리 보기 가짜 데이터 폴더면(demo-relay.json — scripts/preview/build.ts) 가짜 호스트를 연결됨으로 붙인다
      let demo = null;
      try {
        demo = readDemoFixture(ctx.cfg.dataDir);
      } catch (e) {
        ctx.log(`미리 보기 가짜 relay 파일을 읽지 못함: ${e instanceof Error ? e.message : String(e)}`);
      }
      if (demo) {
        b!.hub.attachLocal(demo.host, DEMO_CAPS, demoAnswer(demo));
        const now = Date.now();
        for (const p of demo.perms ?? []) if (!ctx.repo.findPendingCcByReq(p.reqId)) b!.cc.permRequest(demo.host, demoPermRequest(p, now));
        ctx.log(`미리 보기 가짜 relay: ${demo.host}`);
      }
    },
    background(ctx) {
      const { opencode, tokens } = b!;
      opencode.start();
      // OTTO 에이전트(Agent SDK) 토큰 기록 — data/claude-config/projects 를 이어 읽는다
      const reader = new AgentTokenReader({ root: path.join(agentDirs(ctx.cfg).configDir, "projects"), statePath: path.join(ctx.cfg.dataDir, "tokens-state.json"), store: tokens });
      let readT: ReturnType<typeof setTimeout> | undefined;
      const readTokens = () => {
        let more = false;
        try {
          more = reader.tick();
        } catch (e) {
          ctx.log(`OTTO 에이전트 토큰 기록 읽기 실패: ${e instanceof Error ? e.message : String(e)}`);
        }
        readT = setTimeout(readTokens, more ? AGENT_TOKENS_MORE_MS : AGENT_TOKENS_MS);
        readT.unref();
      };
      readT = setTimeout(readTokens, 10_000);
      readT.unref();
      const sweep = setInterval(() => {
        try {
          const n = tokens.sweep();
          if (n) ctx.log(`토큰 기록 ${n}줄 지움(${TOKEN_KEEP_DAYS}일 지남)`);
        } catch (e) {
          ctx.log(`토큰 기록 지우기 실패: ${e instanceof Error ? e.message : String(e)}`);
        }
      }, TOKEN_SWEEP_MS);
      sweep.unref();
      return () => {
        opencode.stop();
        if (readT) clearTimeout(readT);
        clearInterval(sweep);
      };
    },
    close() {
      if (!b) return;
      b.hub.close();
      b.cc.close();
      b.opencode.stop();
    },
  };
}

export const ccModule = createCcModule();
