// 앱 맨 아래 사용량 줄(GET /api/usage): 지금 계정의 5시간·7일·크레딧 + 다른 계정 요약(2026-11-01 계정 전환 — accounts.ts).
// 계정별 값은 cswap list 로 읽은 것 — 지금 계정을 이번에 못 읽었으면 「확인 안 됨」(null). 상태줄 값(cc.limits)은 어느 계정 것인지
// 모르므로 계정 목록이 없을 때(옛 모양)만 쓴다.
// 계정 API: GET /api/accounts(목록·준비 상태·바꿀지 묻기), POST /api/accounts/current {id}(전환), POST /api/accounts/recheck, POST /api/accounts/register(지금 로그인 등록), POST /api/accounts/ask {on}.
// 열쇠 값은 어디에도 내보내지 않는다. 보이기만 한다(10-28 사용량 가드 없앰).
import { Hono } from "hono";
import type { CcService } from "../cc/service.ts";
import { ACCOUNT_SWITCH_ASK_KEY, type AccountService, type AccountUsage, type UsageWindow } from "../accounts.ts";
import type { Repo } from "../db/repo.ts";

const win = (w: UsageWindow | null | undefined) => (w ? { percent: w.percent, ...(w.resetsAt ? { resetsAt: w.resetsAt } : {}) } : null);

export function accountSummary(u: AccountUsage | null) {
  // noFiveHour: 5시간 제한이 없는 계정(울트라) — 화면은 「5시간」을 아예 안 보인다(fiveHour null 은 「확인 안 됨」)
  return { fiveHour: win(u?.session), noFiveHour: !!u?.noFiveHour, sevenDay: win(u?.weekly), credits: u?.credits ?? null, at: u?.at ?? null };
}

export function usageRoutes(cc: Pick<CcService, "limits">, accounts?: { service: AccountService; switchTo: (id: string) => Promise<void>; repo?: Pick<Repo, "getKv" | "setKv" | "audit"> }): Hono {
  const app = new Hono();
  app.get("/usage", async (c) => {
    // ?cached=1: 늘 보이는 사용량 줄(O-40)이 1분마다 묻는다 — cswap 을 새로 부르지 않고 core 가 이미 읽어 둔 값(5분 표본·다른 화면이 부른 읽기)만
    if (c.req.query("cached") !== "1") await accounts?.service.refreshIfStale();
    const views = accounts?.service.views() ?? [];
    const cur = views.find((v) => v.current);
    const mine = cur ? accountSummary(cur.usage) : null;
    const l = mine ? null : cc.limits();
    return c.json({
      fiveHour: mine ? mine.fiveHour : (l?.fiveHour ?? null),
      // 상태줄 값만 있을 때: 7일만 오고 5시간이 없으면 5시간 제한이 없는 계정(cc/service.ts 가 옛 5시간을 지운다)
      noFiveHour: mine ? mine.noFiveHour : !!(l && !l.fiveHour && l.sevenDay),
      sevenDay: mine ? mine.sevenDay : (l?.sevenDay ?? null),
      /** 값이 들어온 시각(없으면 null — 못 읽음) */
      at: mine ? mine.at : (l?.at ?? null),
      credits: mine?.credits ?? null,
      accounts: views.map((v) => ({ id: v.id, email: v.email, current: v.current, ...accountSummary(v.usage) })),
    });
  });
  if (!accounts) return app;
  const list = () => ({
    accounts: accounts.service.views().map((v) => ({ id: v.id, email: v.email, current: v.current, keychain: v.keychain, hasKey: v.hasKey, registered: v.registered, problem: v.problem, swapReady: v.swapReady, ...accountSummary(v.usage) })),
    swapError: accounts.service.swapError(),
    trouble: accounts.service.loginTrouble(),
    switchFailed: accounts.service.switchFailure(),
    askOnFull: accounts.repo?.getKv(ACCOUNT_SWITCH_ASK_KEY) !== "off",
  });
  app.get("/accounts", (c) => c.json(list()));
  app.post("/accounts/current", async (c) => {
    const body = (await c.req.json().catch(() => null)) as { id?: unknown } | null;
    const id = typeof body?.id === "string" ? body.id : "";
    try {
      await accounts.switchTo(id);
    } catch (e) {
      return c.json({ error: "switch_failed", message: e instanceof Error ? e.message : String(e) }, 400);
    }
    return c.json(list());
  });
  app.post("/accounts/recheck", async (c) => {
    accounts.service.forgetTokens();
    await accounts.service.tick();
    return c.json(list());
  });
  app.post("/accounts/register", async (c) => {
    try {
      await accounts.service.registerCurrent();
    } catch (e) {
      return c.json({ error: "register_failed", message: e instanceof Error ? e.message : String(e) }, 400);
    }
    accounts.repo?.audit("me", "account.register", accounts.service.currentId() ?? "", {});
    return c.json(list());
  });
  app.post("/accounts/ask", async (c) => {
    const body = (await c.req.json().catch(() => null)) as { on?: unknown } | null;
    if (typeof body?.on !== "boolean") return c.json({ error: "bad_request" }, 400);
    accounts.repo?.setKv(ACCOUNT_SWITCH_ASK_KEY, body.on ? "on" : "off");
    return c.json(list());
  });
  return app;
}
