// Google 연결 API. 모모 api/google.ts 에서 복사하되 콜백만 machine 리스너로 옮겼다(OTTO 리디렉트 주소는 publicMachineUrl 에서 만든다).
//   설정 화면 → GET /api/google/connect (web·Access 뒤, 302 → Google 동의)
//   → Google 이 https://otto-api.akadia.app/google/callback 로 돌려보냄(machine 리스너, Access 없음 — state 가 10분짜리 일회용 열쇠)
//   → 302 → 웹앱 /#/settings
// 일정 읽기(G1-2): GET /api/calendar/events?from&to — 기록 캘린더 화면이 얹는 Google 일정(기본 캘린더, 읽기만, 승인 없음 — 오늘 탭 일정과 같은 읽기 길).
//   늘 200 {connected, events, truncated, error?}: 연결 안 됐으면 connected:false·빈 목록(화면은 기록만 + 한 줄 안내), Google 오류는 error 글.
import { Hono } from "hono";
import { z } from "zod";
import type { Repo } from "../db/repo.ts";
import type { GoogleConnector } from "../google/connector.ts";
import { describeGoogleError } from "../google/connector.ts";
import { RANGE_FETCH_MAX, rangeEvents, rangeOf } from "../google/calendar-range.ts";
import { t } from "../i18n.ts";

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

  app.get("/calendar/events", async (c) => {
    const range = rangeOf(c.req.query("from"), c.req.query("to"));
    if (typeof range === "string") return c.json({ error: "invalid", message: range }, 400);
    const st = await google.auth.status();
    if (!st.connected) return c.json({ connected: false, events: [], truncated: false });
    try {
      const items = await google.events(range.timeMin, range.timeMax, RANGE_FETCH_MAX);
      return c.json({ connected: true, events: rangeEvents(items), truncated: items.length >= RANGE_FETCH_MAX });
    } catch (e) {
      return c.json({ connected: true, events: [], truncated: false, error: describeGoogleError(e) });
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
    if (!state || !google.consumeState(state)) return c.redirect(backTo(webUrl, "error", t("coreApi.googleStateExpired")), 302);
    if (error) return c.redirect(backTo(webUrl, "error", error === "access_denied" ? t("coreApi.googleDenied") : error), 302);
    if (!code) return c.redirect(backTo(webUrl, "error", t("coreApi.googleNoCode")), 302);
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
