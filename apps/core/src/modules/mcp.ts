// MCP 서버 모듈(U45): 바깥 에이전트(테오 등)가 실시간 자막·회의록·지난 대화와 OTTO 할 일·기록을 읽기만 하는 길.
// machine 리스너 /mcp(Access 없음 — Bearer 토큰), web 리스너 /api/mcp/tokens(설정 화면의 토큰 만들기·지우기, Access 뒤).
// 토큰은 kv mcp.tokens 에 sha256 해시만 — 모모와 같은 열쇠·모양이라 이어받은 뒤에도 그대로 유효하다.
// 안경 서비스(g2)·할 일(todos)·기록(records) 서비스를 쓰므로 그 뒤에 온다. 실시간 버퍼는 live_* 도구를 부를 때만 구독하므로 setup 에 바깥 일이 없다.
import { Hono } from "hono";
import { mcpRoutes } from "../api/mcp.ts";
import type { OttoModule } from "../core.ts";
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
  }
}

export function createMcpModule(): OttoModule {
  let server: McpServer | null = null;
  return {
  name: "mcp",
  setup(ctx) {
    const g2 = ctx.services.get("g2");
    // i18n-ignore — 모듈 차례 불변식(로그)
    if (!g2) throw new Error("mcp 모듈은 g2 모듈 뒤에 와야 한다");
    const todos = ctx.services.get("todos");
    const records = ctx.services.get("records");
    const registry = ctx.services.get("records.registry");
    const extra: McpExtraTool[] = [];
    if (todos) extra.push(todoListTool(todos));
    if (records && registry) extra.push(recordsReadTool(records, registry));
    // 자료 찾기(O-71) — sources 모듈이 앞에 있을 때만
    const sources = ctx.services.get("sources");
    if (sources) extra.push(sourcesMcpTool(sources.search));
    // 주제 쪽·기록 셈(O-72) — pages 모듈이 앞에 있을 때만
    const pages = ctx.services.get("pages");
    if (pages) extra.push(...pagesMcpTools(pages));
    const tokens = new McpTokenStore(ctx.repo);
    server = new McpServer({ g2, tokens, audit: (a, b, c, d) => ctx.repo.audit(a, b, c, d), log: (m) => ctx.log(m), extra });
    ctx.services.provide("mcp.tokens", tokens);
    ctx.services.provide("mcp", server);
  },
  routes: {
    web(ctx) {
      return mcpRoutes({ tokens: ctx.services.get("mcp.tokens")!, server: ctx.services.get("mcp")!, url: `${ctx.cfg.publicMachineUrl}${MCP_PATH}` });
    },
    machine(ctx) {
      const app = new Hono();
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
