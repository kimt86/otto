// Google 모듈(U05): 커넥터를 만들고, 쓰기 행동을 승인 서비스에 등록하고, 도구를 비서 레지스트리에 넣고, 연결 API 를 붙인다.
// 승인된 쓰기 행동은 U03 승인 서비스가 등록된 execute(= 이 커넥터)를 불러 실행한다. google.approvals 서비스는 설정 화면(상태)과 같은 입구.
// OAuth 리디렉트 주소는 publicMachineUrl(otto-api) 에서 만든다 — 콜백은 machine 리스너(Access 없음)에 있고 state 가 열쇠.
import { Hono } from "hono";
import { googleCallbackRoutes, googleRedirectUri, googleRoutes } from "../api/google.ts";
import type { OttoModule } from "../core.ts";
import { GoogleConnector, GOOGLE_GUIDE } from "../google/connector.ts";

declare module "../core.ts" {
  interface ServiceMap {
    /** Google 커넥터(캘린더·할 일 읽기, 들은 것 카드 보내기, 상태) */
    google: GoogleConnector;
  }
}

export const GOOGLE_GROUP = "google";

/** fetch: 시험이 가짜 Google 을 넣는다(기본은 전역 fetch) */
export function createGoogleModule(o: { fetch?: typeof fetch } = {}): OttoModule {
  return {
    name: "google",
    setup(ctx) {
      const google = new GoogleConnector({
        secrets: ctx.secrets,
        redirectUri: googleRedirectUri(ctx.cfg.publicMachineUrl),
        ownerEmail: ctx.cfg.access.ownerEmail,
        approvals: ctx.approvals,
        bus: ctx.bus,
        ...(o.fetch ? { fetch: o.fetch } : {}),
      });
      ctx.services.provide("google", google);
      ctx.services.provide("google.approvals", google);
      const agent = ctx.services.get("agent");
      // i18n-ignore — 모듈 차례 불변식(로그)
      if (!agent) throw new Error("google 모듈은 agent 모듈 뒤에 와야 한다(도구 레지스트리)");
      agent.tools.registerTools(GOOGLE_GROUP, google.tools(), { guide: GOOGLE_GUIDE });
    },
    routes: {
      web(ctx) {
        const app = new Hono();
        app.route("/", googleRoutes(ctx.repo, ctx.services.get("google")!, ctx.cfg.publicWebUrl));
        return app;
      },
      machine(ctx) {
        return googleCallbackRoutes(ctx.repo, ctx.services.get("google")!, ctx.cfg.publicWebUrl);
      },
    },
  };
}

export const googleModule = createGoogleModule();
