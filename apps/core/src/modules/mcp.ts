// MCP 서버 모듈(U45 · O-75): 바깥 에이전트(테오·Muse·claude.ai 커넥터·Claude Code …)가 OTTO 를 다루는 길.
// machine 리스너 /mcp(Access 없음 — Bearer 토큰 또는 OAuth 접근 토큰) + OAuth 찾기·등록·토큰·끊기(/.well-known/*, /oauth/*),
// web 리스너 /api/mcp/tokens·/api/mcp/grants(설정 화면, Access 뒤) + /api/oauth/authorize(허락 화면, Access 뒤).
// 토큰은 kv mcp.tokens 에 sha256 해시만 — 모모와 같은 열쇠·모양이라 이어받은 뒤에도 그대로 유효하다(칸 scope 가 없으면 읽기만).
// O-75: 읽기 도구에 더해 오늘·일정·프로젝트·세션·기다리는 카드 보고(read)와 OTTO 에게 말하기·세션에 보내기·프로젝트에 시키기·할 일 쓰기(write)를 붙인다.
// 다른 서비스(g2·todos·records·cc·projects·dispatch·today·google·agent)를 쓰므로 그 뒤에 온다. 실시간 버퍼는 live_* 도구를 부를 때만 구독하므로 setup 에 바깥 일이 없다.
import { Hono } from "hono";
import { mcpRoutes } from "../api/mcp.ts";
import type { OttoModule } from "../core.ts";
import { t } from "../i18n.ts";
import { assistantTools } from "../mcp/assistant-tools.ts";
import { McpOAuth, oauthMachineRoutes, oauthWebRoutes } from "../mcp/oauth.ts";
import { OttoSay } from "../mcp/otto-say.ts";
import { MCP_PATH, McpServer, type McpExtraTool } from "../mcp/server.ts";
import { recordsReadTool, todoListTool } from "../mcp/otto-tools.ts";
import { McpTokenStore } from "../mcp/tokens.ts";
import { sourcesMcpTool } from "../sources/tools.ts";
import { pagesMcpTools } from "../pages/tools.ts";

declare module "../core.ts" {
  interface ServiceMap {
    /** 원격 MCP 서버 */
    mcp: McpServer;
    "mcp.tokens": McpTokenStore;
    /** 바깥 에이전트 OAuth(O-75) */
    "mcp.oauth": McpOAuth;
  }
}

export function createMcpModule(): OttoModule {
  let server: McpServer | null = null;
  return {
    name: "mcp",
    setup(ctx) {
      const { services, repo, bus, cfg } = ctx;
      const g2 = services.get("g2");
      // i18n-ignore — 모듈 차례 불변식(로그)
      if (!g2) throw new Error("mcp 모듈은 g2 모듈 뒤에 와야 한다");
      const todos = services.get("todos");
      const records = services.get("records");
      const registry = services.get("records.registry");
      const extra: McpExtraTool[] = [];
      if (todos) extra.push(todoListTool(todos));
      if (records && registry) extra.push(recordsReadTool(records, registry));
      // 자료 찾기(O-71) — sources 모듈이 앞에 있을 때만
      const sources = services.get("sources");
      if (sources) extra.push(sourcesMcpTool(sources.search));
      // 주제 쪽·기록 셈(O-72) — pages 모듈이 앞에 있을 때만
      const pages = services.get("pages");
      if (pages) extra.push(...pagesMcpTools(pages));

      // 비서 앱 도구(O-75) — 있는 서비스만. agent 런타임·대화는 부를 때 만든다(agent.core())
      const agent = services.get("agent");
      const today = services.get("today");
      const google = services.get("google");
      const projects = services.get("projects");
      const cc = services.get("cc");
      const dispatch = services.get("projects.dispatch");
      const say = agent
        ? new OttoSay({ repo, runtime: () => agent.core().runtime, mainThreadId: () => agent.core().line.threadId, log: (m) => ctx.log(m) })
        : undefined;
      extra.push(
        ...assistantTools({
          ...(today ? { today: () => today.get() } : {}),
          ...(google ? { events: (a: string, b: string, max: number) => google.events(a, b, max) } : {}),
          ...(projects ? { projects } : {}),
          ...(cc
            ? {
                cc: {
                  session: (h: string, id: string) => cc.session(h, id),
                  transcript: (h: string, id: string, o: { before?: number; limit: number }) => cc.transcript(h, id, o),
                  sendPrompt: (h: string, id: string, text: string) => cc.sendPrompt(h, id, text, "me"),
                  displayName: (s) => cc.displayName(s),
                },
              }
            : {}),
          approvals: () => repo.listApprovals({ status: "pending", limit: 100 }),
          ...(say ? { say } : {}),
          ...(dispatch ? { dispatch } : {}),
          ...(todos ? { todos } : {}),
          ...(agent
            ? {
                // 대화의 「@ 세션에 바로 보내기」(api/otto.ts send-to-session)와 같은 줄 + 어느 앱이 보냈는지(meta.via)
                recordSent: (host: string, sessionId: string, name: string, text: string, client: string) => {
                  const threadId = agent.core().line.threadId;
                  bus.publish("cc.managed", { host, sessionId, why: "direct" });
                  const msg = repo.addMessage({ threadId, role: "user", content: text, status: "complete", model: null, meta: { ccSent: { host, sessionId, name }, via: { kind: "mcp", client } } });
                  bus.publish("chat.turn_completed", { threadId, messageId: msg.id, status: msg.status, kind: "cc_sent" });
                },
              }
            : {}),
          notice: (title, url) => {
            void ctx.notify.notify({ kind: "command", title, body: t("coreAgent.mcpNoticeBody"), tag: "otto-mcp", ...(url ? { url } : {}) }).catch((e: unknown) => ctx.log(`MCP 알림 실패: ${e instanceof Error ? e.message : String(e)}`));
          },
          audit: (a, b, c, d) => repo.audit(a, b, c, d),
          now: ctx.now,
        }),
      );

      const tokens = new McpTokenStore(repo);
      const oauth = new McpOAuth({ db: repo.db, audit: (a, b, c, d) => repo.audit(a, b, c, d), issuer: cfg.publicMachineUrl, webUrl: cfg.publicWebUrl, resource: `${cfg.publicMachineUrl}${MCP_PATH}`, now: ctx.now });
      server = new McpServer({ g2, tokens, oauth, audit: (a, b, c, d) => repo.audit(a, b, c, d), log: (m) => ctx.log(m), extra });
      services.provide("mcp.tokens", tokens);
      services.provide("mcp.oauth", oauth);
      services.provide("mcp", server);
    },
    routes: {
      web(ctx) {
        const app = new Hono();
        app.route("/", mcpRoutes({ tokens: ctx.services.get("mcp.tokens")!, oauth: ctx.services.get("mcp.oauth")!, server: ctx.services.get("mcp")!, url: `${ctx.cfg.publicMachineUrl}${MCP_PATH}` }));
        app.route("/", oauthWebRoutes(ctx.services.get("mcp.oauth")!));
        return app;
      },
      machine(ctx) {
        const app = new Hono();
        app.route("/", oauthMachineRoutes(ctx.services.get("mcp.oauth")!));
        ctx.services.get("mcp")!.mount(app);
        return app;
      },
    },
    close() {
      server?.close();
    },
  };
}

export const mcpModule = createMcpModule();
