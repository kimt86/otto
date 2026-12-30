// 코드 세션 모듈(U09): relay 연결(RelayHub)·세션 서비스(CcService)·셸·요약·토큰 기록과 그 API.
// 모모 main.ts 의 「ccPolicy …」 부분과 apps.ts 의 cc 경로를 모듈로 옮긴 것(opencode 로 이어 하기는 2026-12-10 사용자 요청으로 뺐다).
//
// - setup: 서비스를 만들고(바깥을 건드리지 않음), 승인 행동(CcService 생성자)을 등록하고,
//   cc 도구 묶음을 비서 레지스트리에 넣고(agent 모듈 뒤에 와야 함), ctx.services 에 cc·cc.send·cc.policy 등을 낸다.
// - attach: U03 이 연 relay 리스너(127.0.0.1 전용)에 /relay WebSocket upgrade 를 붙인다(hello 토큰 = DB 해시 비교).
//   웹 리스너에는 셸 화면 WebSocket(SHELL_WS_PATH — 한 번 쓰는 표로 확인, cc/shell-ws.ts)을 붙인다.
// - background(OTTO_BACKGROUND 가 켜졌을 때만): OTTO 에이전트 토큰 기록 읽기·토큰 기록 지우기.
// 세션이 멈춘 글(onStopFailure — 로그인 복구·한도 알림)은 accounts 모듈(U10)이 ctx.services 의 "accounts" 로 받는다.
import { CAP_ACP } from "@otto/shared";
import { AcpService } from "../cc/acp.ts";
import path from "node:path";
import { Hono } from "hono";
import { CcPolicyFile } from "@otto/connector-claude-code";
import { askOnce } from "../agent/ask.ts";
import { modelFor } from "../agent/models.ts";
import { agentDirs, childEnv } from "../agent/runtime.ts";
import { ccRoutes } from "../api/cc.ts";
import { ccNoteRoutes } from "../api/cc-notes.ts";
import { DECIDE_LLM_SYSTEM, decideLlmPrompt, parseLlmDecisions } from "../cc/decisions.ts";
import { DEMO_CAPS, demoAnswer, demoPermRequest, readDemoFixture } from "../cc/demo-relay.ts";
import { RelayHub } from "../cc/hub.ts";
import { CcService } from "../cc/service.ts";
import { AgentService } from "../cc/agents.ts";
import { FilesService } from "../cc/files.ts";
import { filesRoutes, keyViewRoutes } from "../api/files.ts";
import { ShellService } from "../cc/shell.ts";
import { ShellSocketServer } from "../cc/shell-ws.ts";
import { TermService } from "../cc/term.ts";
import { TermSocketServer } from "../cc/term-ws.ts";
import { CcSummarizer } from "../cc/summary.ts";
import { AgentTokenReader, TOKEN_KEEP_DAYS, TokenStore } from "../cc/tokens.ts";
import { CC_GROUP, CC_GUIDE, ccTools } from "../cc/tools.ts";
import type { OttoModule } from "../core.ts";
import { hasBrain } from "../brain/router.ts";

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
  }
}

/** 토큰 기록 지우기 주기(모모 main 6시간), 에이전트 토큰 읽기 간격(모모 1분, 더 남았으면 2초) */
export const TOKEN_SWEEP_MS = 6 * 3600_000;
export const AGENT_TOKENS_MS = 60_000;
export const AGENT_TOKENS_MORE_MS = 2_000;

interface Built {
  hub: RelayHub;
  cc: CcService;
  shells: ShellService;
  terms: TermService;
  summarizer: CcSummarizer;
  tokens: TokenStore;
  files: FilesService;
  agents: AgentService;
  acp: AcpService;
}

export function createCcModule(): OttoModule {
  let b: Built | null = null;
  return {
    name: "cc",
    setup(ctx) {
      const { cfg, repo, bus, approvals, push, services, log } = ctx;
      const agent = services.get("agent");
      // i18n-ignore — 모듈 차례 불변식(로그)
      if (!agent) throw new Error("cc 모듈은 agent 모듈 뒤에 와야 한다(도구 레지스트리)");
      const policy = new CcPolicyFile(cfg.ccPolicyFile);
      const hub = new RelayHub(repo, log);
      const tokens = new TokenStore(repo);
      hub.setTokenSink(tokens);
      // 서비스 이름표는 부를 때 찾는다 — accounts 모듈이 cc 뒤에 와도 된다(뒤 작업이 꺼져 있으면 accounts 쪽이 아무것도 안 함)
      const cc = new CcService({ repo, bus, hub, approvals, policy, ownerName: cfg.ownerName, onStopFailure: (error) => services.get("accounts")?.onStopFailure(error), otherMachine: (h) => (services.get("machines")?.machineIdOf(h) ?? null) !== null });
      // 코드 세션 머리의 지금 모델: 마지막 답의 모델(cc_tokens) — 앱에서 바꾼 것이 더 늦으면 그것
      cc.setModelSource(() => tokens.lastModels(), () => tokens.recentModelIds());
      // ACP 세션(O-58 — Antigravity 등): 같은 세션 표·승인 카드에, 보내기·멈추기·모델·모드는 cc 가 agent 칸을 보고 넘긴다
      const acp = new AcpService({ repo, bus, hub, approvals });
      cc.setAcp(acp);
      const shells = new ShellService({ repo, hub, bus });
      const terms = new TermService({ repo, hub, bus });
      // 가벼운 모델(light) 한 번 묻기 — 열쇠가 없으면 붙이지 않는다(대신 글만)
      const dirs = agentDirs(cfg);
      const askLight = hasBrain(cfg, "light")
        ? (system: string, prompt: string) => askOnce({ model: modelFor(cfg, "light"), cwd: dirs.workDir, env: childEnv(cfg, dirs.configDir) }, system, prompt)
        : null;
      const summarizer = new CcSummarizer({ repo, cc, ask: askLight, log });
      cc.setAssistant(summarizer);
      // 세션이 「정해 주실 것」 칸 없이 묻고 끝나도 결정 카드: 낌새가 있는 답만 light 로 가른다
      if (askLight) cc.setDecideAsk((m) => askLight(DECIDE_LLM_SYSTEM, decideLlmPrompt(m)).then(parseLlmDecisions));
      push.setWorkspaceOf((h, id) => cc.workspaceOf(h, id));
      // 실행 도중 끊긴 카드 정리(DB 만 — 모모 main cc.recover())
      cc.recover();
      if (policy.current() && policy.error) log(`⚠ Claude Code 정책 파일 오류 — 모든 권한 요청을 카드로: ${policy.error}`);

      agent.tools.registerTools(CC_GROUP, ccTools(cc), { guide: CC_GUIDE });
      services.provide("cc", cc);
      services.provide("cc.send", cc);
      services.provide("cc.policy", policy);
      services.provide("cc.hub", hub);
      services.provide("cc.shells", shells);
      services.provide("cc.tokens", tokens);
      services.provide("cc.summarizer", summarizer);
      // 세션 화면 파일 탭(O-24): relay files 명령 + 보기 열쇠(메모리)
      const files = new FilesService({ cc, hub, repo });
      // 다른 회사 에이전트(O-55): 살핀 값·Claude 가 아닌 칸 — Claude 세션(cc)과 따로
      const agents = new AgentService({ repo, bus, hub });
      b = { hub, cc, shells, terms, summarizer, tokens, files, agents, acp };
    },
    routes: {
      web(ctx) {
        const { hub, cc, shells, summarizer } = b!;
        const app = new Hono();
        app.route("/", ccRoutes({ repo: ctx.repo, bus: ctx.bus, cc, hub, shells, terms: b!.terms, summarizer, agents: b!.agents }));
        app.route("/", ccNoteRoutes({ repo: ctx.repo, bus: ctx.bus, cc }));
        app.route("/", filesRoutes({ files: b!.files, cfg: ctx.cfg, identify: ctx.identify, log: ctx.log }));
        return app;
      },
      // 열쇠 보기 /v/<열쇠>/<경로>(O-24) — machine 리스너(otto-api, Access 없음). 열쇠만이 자격
      machine(ctx) {
        return keyViewRoutes({ files: b!.files, cfg: ctx.cfg, identify: ctx.identify, log: ctx.log });
      },
    },
    attach(servers, ctx) {
      b!.hub.attach(servers.relay);
      // 셸 화면 WebSocket(ttyd 식 이진 프레임 — cc/shell-ws.ts)은 웹 리스너(Access 뒤)의 SHELL_WS_PATH 하나만. 다른 경로는 g2 모듈이 끊는다
      const shellWs = new ShellSocketServer(b!.shells);
      // 지킴이 터미널(O-120, TERM_WS_PATH)도 같은 길 — 한 번 쓰는 표로 확인한다
      const termWs = new TermSocketServer(b!.terms);
      servers.web.on("upgrade", (req, socket, head) => {
        if (shellWs.upgrade(req, socket, head) || termWs.upgrade(req, socket, head)) return;
        // 받을 이가 나뿐이면 끊는다(g2·받아쓰기 모듈이 없는 구성)
        if (servers.web.listenerCount("upgrade") <= 1) socket.destroy();
      });
      // 미리 보기 가짜 데이터 폴더면(demo-relay.json — scripts/preview/build.ts) 가짜 호스트를 연결됨으로 붙인다
      let demo = null;
      try {
        demo = readDemoFixture(ctx.cfg.dataDir);
      } catch (e) {
        ctx.log(`미리 보기 가짜 relay 파일을 읽지 못함: ${e instanceof Error ? e.message : String(e)}`);
      }
      if (demo) {
        b!.hub.attachLocal(demo.host, demo.acp ? [...DEMO_CAPS, CAP_ACP] : DEMO_CAPS, demoAnswer(demo));
        // ACP 세션(O-58) 미리 보기: relay 가 다시 붙어 세션·칸·승인을 보낸 것처럼
        if (demo.acp) {
          const at = new Date().toISOString();
          b!.acp.sessions(demo.host, { t: "acp.sessions", at, sessions: demo.acp.sessions, perms: demo.acp.perms });
          for (const s of demo.acp.sessions) {
            const items = demo.acp.items[s.sessionId] ?? [];
            b!.acp.items(demo.host, { t: "acp.items", sessionId: s.sessionId, epoch: s.epoch, reset: true, rev: items.length, items: items.map((item, i) => ({ ord: i, rev: i + 1, item })) });
          }
        }
        const now = Date.now();
        for (const p of demo.perms ?? []) if (!ctx.repo.findPendingCcByReq(p.reqId)) b!.cc.permRequest(demo.host, demoPermRequest(p, now));
        ctx.log(`미리 보기 가짜 relay: ${demo.host}`);
      }
    },
    background(ctx) {
      const { tokens } = b!;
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
        if (readT) clearTimeout(readT);
        clearInterval(sweep);
      };
    },
    close() {
      if (!b) return;
      b.hub.close();
      b.cc.close();
    },
  };
}

export const ccModule = createCcModule();
