// Google 연결 API. 모모 api/google.ts 에서 복사하되 콜백만 machine 리스너로 옮겼다(OTTO 리디렉트 주소는 publicMachineUrl 에서 만든다).
//   설정 화면 → GET /api/google/connect (web·Access 뒤, 302 → Google 동의)
//   → Google 이 https://otto-api.akadia.app/google/callback 로 돌려보냄(machine 리스너, Access 없음 — state 가 10분짜리 일회용 열쇠)
//   → 302 → 웹앱 /#/settings
import { Hono } from "hono";
import { z } from "zod";
import type { Repo } from "../db/repo.ts";
import type { GoogleConnector } from "../google/connector.ts";
import { describeGoogleError } from "../google/connector.ts";

const ClientBody = z.object({ clientId: z.string().trim().min(1), clientSecret: z.string().trim().min(1) });

/** OAuth 콜백 경로(machine 리스너 기준) */
export const GOOGLE_CALLBACK_PATH = "/google/callback";

/** OAuth 리디렉트 주소: machine 공개 주소 + 콜백 경로 */
export const googleRedirectUri = (publicMachineUrl: string) => `${publicMachineUrl.replace(/\/$/, "")}${GOOGLE_CALLBACK_PATH}`;

/** 연결 결과를 웹앱 설정 화면으로 돌려보낼 주소(machine 에서 web 으로 가므로 절대 주소) */
const backTo = (webUrl: string, result: string, message = "") =>
  `${webUrl.replace(/\/$/, "")}/#/settings?google=${encodeURIComponent(result)}${message ? `&message=${encodeURIComponent(message)}` : ""}`;

/** web 리스너(/api 아래, Access 뒤) */
export function googleRoutes(repo: Repo, google: GoogleConnector, webUrl: string): Hono {
  const app = new Hono();

  app.get("/google/status", async (c) => c.json(await google.auth.status()));

  /** OAuth 클라이언트 ID·보안 비밀 저장 (Keychain). 응답·로그에 값을 싣지 않는다. */
  app.post("/google/client", async (c) => {
    const parsed = ClientBody.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "bad_request" }, 400);
    try {
      await google.auth.setClient(parsed.data.clientId, parsed.data.clientSecret);
    } catch (e) {
      return c.json({ error: "invalid", message: e instanceof Error ? e.message : String(e) }, 400);
    }
    repo.audit("me", "google.client_set", "google", { clientId: parsed.data.clientId });
    return c.json(await google.auth.status());
  });

  app.get("/google/connect", async (c) => {
    try {
      return c.redirect(await google.auth.authUrl(google.newState()), 302);
    } catch (e) {
      return c.redirect(backTo(webUrl, "error", describeGoogleError(e)), 302);
    }
  });

  app.post("/google/disconnect", async (c) => {
    await google.auth.disconnect();
    repo.audit("me", "google.disconnected", "google", {});
    return c.json(await google.auth.status());
  });

  return app;
}

/** machine 리스너(Access 없음): OAuth 콜백만. state 를 한 번만 받는다 */
export function googleCallbackRoutes(repo: Repo, google: GoogleConnector, webUrl: string): Hono {
  const app = new Hono();
  app.get(GOOGLE_CALLBACK_PATH, async (c) => {
    const { code, state, error } = c.req.query();
    if (!state || !google.consumeState(state)) return c.redirect(backTo(webUrl, "error", "연결 요청이 만료됐거나 올바르지 않습니다. 다시 시도하세요."), 302);
    if (error) return c.redirect(backTo(webUrl, "error", error === "access_denied" ? "동의를 취소했습니다." : error), 302);
    if (!code) return c.redirect(backTo(webUrl, "error", "인가 코드가 없습니다."), 302);
    try {
      const r = await google.auth.exchange(code);
      repo.audit("me", "google.connected", "google", { email: r.email, scopes: r.scopes });
      return c.redirect(backTo(webUrl, "connected"), 302);
    } catch (e) {
      repo.audit("me", "google.connect_failed", "google", { error: describeGoogleError(e) });
      return c.redirect(backTo(webUrl, "error", describeGoogleError(e)), 302);
    }
  });
  return app;
}
