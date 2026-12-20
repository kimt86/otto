// 외부 도구(MCP) 토큰·연결 관리(2026-12-07 — mcp/tokens.ts·mcp/server.ts, O-75 — 범위 read|write · OAuth 허가). 웹 리스너 /api/*(Access 뒤) — 사용자만 만들고 지운다.
// 토큰 값은 POST 응답에만 실린다(DB 에는 해시). MCP 요청 자체는 machine 리스너 /mcp 로 받는다.
import { Hono } from "hono";
import type { McpOAuth } from "../mcp/oauth.ts";
import type { McpServer } from "../mcp/server.ts";
import type { McpTokenStore } from "../mcp/tokens.ts";
import { t } from "../i18n.ts";

export interface McpRouteDeps {
  tokens: McpTokenStore;
  /** OAuth 로 연결된 앱(O-75). 없으면 grants 가 빈 목록 */
  oauth?: McpOAuth;
  server: McpServer;
  /** 바깥 앱에 넣을 주소(https://otto-api.akadia.app/mcp) */
  url: string;
}

export function mcpRoutes(d: McpRouteDeps): Hono {
  const app = new Hono();
  app.get("/mcp/tokens", (c) => {
    const at = d.server.buffer.lastUseAt;
    return c.json({ url: d.url, tokens: d.tokens.list(), grants: d.oauth?.grants() ?? [], live: { subscribed: d.server.buffer.subscribed, lastCallAt: at ? new Date(at).toISOString() : null } });
  });
  app.post("/mcp/tokens", async (c) => {
    const b = (await c.req.json().catch(() => null)) as { name?: unknown; write?: unknown } | null;
    if (typeof b?.name !== "string") return c.json({ error: "bad_request", message: t("coreApi.nameRequired") }, 400);
    try {
      return c.json({ ...d.tokens.create(b.name, "me", b.write === true ? "write" : "read"), url: d.url });
    } catch (e) {
      return c.json({ error: "bad_request", message: e instanceof Error ? e.message : String(e) }, 400);
    }
  });
  app.delete("/mcp/tokens/:id", (c) => (d.tokens.remove(c.req.param("id"), "me") ? c.json({ ok: true }) : c.json({ message: t("coreApi.tokenNotFound") }, 404)));
  /** OAuth 허가 끊기(O-75) — 다음 요청부터 그 앱의 접근·갱신 토큰이 막힌다 */
  app.delete("/mcp/grants/:id", (c) => (d.oauth?.revoke(c.req.param("id"), "user", "me") ? c.json({ ok: true }) : c.json({ message: t("coreAgent.mcpGrantNotFound") }, 404)));
  return app;
}
