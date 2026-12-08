// 바탕 모듈(U03): 승인·설정·감사 로그·웹 푸시·전역 이벤트 SSE 경로와 승인 만료 처리.
// Google 실행 입구(google.approvals)와 Claude Code 정책 상태(cc.policy)는 뒤 단위(U05·U09)가 제 모듈 setup 에서 provide 한다 —
// routes 는 모든 setup 뒤에 만들어지므로 여기서 읽힌다.
import { Hono } from "hono";
import { approvalRoutes, type CcPolicyStatus, type GoogleApprovalPort } from "../api/approvals.ts";
import { eventRoutes } from "../api/events.ts";
import { pushRoutes } from "../api/push.ts";
import type { OttoModule } from "../core.ts";

declare module "../core.ts" {
  interface ServiceMap {
    /** 승인된 Google 쓰기 행동 실행 + 연결 상태(U05 GoogleConnector) */
    "google.approvals": GoogleApprovalPort;
    /** Claude Code 정책 파일 상태(U09 CcPolicyFile) */
    "cc.policy": CcPolicyStatus;
  }
}

/** 승인 만료 처리 주기(모모 main.ts 그대로 1분) */
export const APPROVAL_SWEEP_MS = 60_000;

export const baseModule: OttoModule = {
  name: "base",
  routes: {
    web(ctx) {
      const app = new Hono();
      app.route("/", approvalRoutes(ctx.repo, ctx.approvals, ctx.services.get("google.approvals"), ctx.services.get("cc.policy")));
      app.route("/", pushRoutes(ctx.repo, ctx.push));
      app.route("/", eventRoutes(ctx.bus));
      return app;
    },
  },
  background(ctx) {
    const t = setInterval(() => ctx.approvals.sweep(), APPROVAL_SWEEP_MS);
    t.unref();
    return () => clearInterval(t);
  },
};
