// 외부 도구(MCP) 토큰 관리(2026-12-07 — mcp/tokens.ts·mcp/server.ts). 웹 리스너 /api/*(Access 뒤) — 사용자만 만들고 지운다.
// 토큰 값은 POST 응답에만 실린다(DB 에는 해시). MCP 요청 자체는 machine 리스너 /mcp 로 받는다.
import { Hono } from "hono";
import type { McpServer } from "../mcp/server.ts";
import type { McpTokenStore } from "../mcp/tokens.ts";
import { t } from "../i18n.ts";

export interface McpRouteDeps {
  tokens: McpTokenStore;
  server: McpServer;
  /** 테오에 넣을 주소(https://otto-api.akadia.app/mcp) */
  url: string;
}

export function mcpRoutes(d: McpRouteDeps): Hono {
  const app = new Hono();
  app.get("/mcp/tokens", (c) => {
    const at = d.server.buffer.lastUseAt;
    return c.json({ url: d.url, tokens: d.tokens.list(), live: { subscribed: d.server.buffer.subscribed, lastCallAt: at ? new Date(at).toISOString() : null } });
  });
  app.post("/mcp/tokens", async (c) => {
    const b = (await c.req.json().catch(() => null)) as { name?: unknown } | null;
    if (typeof b?.name !== "string") return c.json({ error: "bad_request", message: t("coreApi.nameRequired") }, 400);
    try {
      return c.json({ ...d.tokens.create(b.name, "me"), url: d.url });
    } catch (e) {
      return c.json({ error: "bad_request", message: e instanceof Error ? e.message : String(e) }, 400);
    }
  });
  app.delete("/mcp/tokens/:id", (c) => (d.tokens.remove(c.req.param("id"), "me") ? c.json({ ok: true }) : c.json({ message: t("coreApi.tokenNotFound") }, 404)));
  return app;
}
