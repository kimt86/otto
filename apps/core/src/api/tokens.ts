// Claude Code 토큰 사용량 API(2026-10-31 — research/2026-10-31-토큰-추적/기준.md): GET /api/cc/tokens?range=cycle|today|7d|30d(기본 7d — 옛 화면).
// cycle(11-18): 지금 계정의 7일 창 시작 시각부터 — 시작은 구독 사용량 표본(SubUsageStore.cycleStart)에서, 없으면 최근 7일(fallback).
import { Hono } from "hono";
import { TOKEN_RANGES, type TokenRange } from "@otto/shared";
import type { TokenStore } from "../cc/tokens.ts";
import type { SubUsageStore } from "../cc/sub-usage.ts";
import { t } from "../i18n.ts";

export function tokenRoutes(store: Pick<TokenStore, "summary">, sub?: Pick<SubUsageStore, "summary" | "cycleStart">): Hono {
  const app = new Hono();
  app.get("/cc/tokens", (c) => {
    const range = (c.req.query("range") ?? "7d") as TokenRange;
    if (!TOKEN_RANGES.includes(range)) return c.json({ error: "bad_request", message: t("coreApi.fieldIsNeun", { field: "range", values: "cycle·today·7d·30d" }) }, 400);
    return c.json(store.summary(range, range === "cycle" ? (sub?.cycleStart() ?? null) : null));
  });
  // 구독 사용량(11-18, cc/sub-usage.ts): GET /api/cc/sub-usage?range= — 날·프로젝트·세션별 「7일 한도의 %」(추정)
  if (sub)
    app.get("/cc/sub-usage", (c) => {
      const range = (c.req.query("range") ?? "7d") as TokenRange;
      if (!TOKEN_RANGES.includes(range)) return c.json({ error: "bad_request", message: t("coreApi.fieldIsNeun", { field: "range", values: "cycle·today·7d·30d" }) }, 400);
      return c.json(sub.summary(range));
    });
  return app;
}
