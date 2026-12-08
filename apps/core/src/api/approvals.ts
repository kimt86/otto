// 승인·설정·감사 로그 API (web 리스너 /api/*, Access 뒤). 모모 api/approvals.ts 에서 복사(U03).
// 모모는 GoogleConnector 클래스를 import 했지만 OTTO 는 U05 를 기다리지 않게 좁은 인터페이스(GoogleApprovalPort)를 주입받는다.
import { Hono } from "hono";
import { z } from "zod";
import { ApprovalError, type ApprovalService } from "../approvals/service.ts";
import type { ActionKind } from "../policy/policy.ts";
import type { ExecOutcome, Repo } from "../db/repo.ts";

const StatusQuery = z.enum(["pending", "approved", "denied", "expired", "auto_approved", "withdrawn"]).optional();

/**
 * 승인된 Google 쓰기 행동을 실행하는 좁은 입구. U05 의 GoogleConnector 가 채운다.
 * execute 는 행동 ID(예: google.gmail_send)와 승인된 payload 로 실제 Google API 를 부른다.
 */
export interface GoogleApprovalPort {
  execute: (action: string, payload: unknown) => Promise<ExecOutcome>;
  /** 설정 화면에 보일 연결 상태(없으면 null 로 보인다) */
  status?: () => Promise<unknown>;
}

/** Google 행동 선언(승인 서비스에 등록할 것). 쓰기는 port.execute 로 실행된다 */
export interface GoogleActionDecl {
  id: string;
  kind: ActionKind;
  label: string;
  /** policy.yaml auto_approve 에 있어도 늘 묻기(Drive 쓰기) */
  alwaysAsk?: boolean;
}

/** Google 행동들을 승인 서비스에 등록한다. 실행은 승인 뒤 승인 서비스가 port.execute 를 부를 때만 일어난다 */
export function registerGoogleActions(approvals: ApprovalService, port: GoogleApprovalPort, decls: GoogleActionDecl[]): void {
  for (const d of decls) {
    approvals.register({
      id: d.id,
      kind: d.kind,
      label: d.label,
      ...(d.kind === "write" ? { execute: (p: unknown) => port.execute(d.id, p), ...(d.alwaysAsk ? { alwaysAsk: true } : {}) } : {}),
    });
  }
}

/** Claude Code 정책 파일 중 설정 화면이 읽는 부분(U06 CcPolicyFile 이 맞춘다) */
export interface CcPolicyStatus {
  current(): unknown;
  error: string | null;
}

export function approvalRoutes(repo: Repo, approvals: ApprovalService, google: GoogleApprovalPort | undefined, ccPolicy?: CcPolicyStatus): Hono {
  const app = new Hono();

  app.get("/approvals", (c) => {
    const status = StatusQuery.safeParse(c.req.query("status") || undefined);
    if (!status.success) return c.json({ error: "bad_request" }, 400);
    const limit = Math.min(Number(c.req.query("limit") ?? 50) || 50, 200);
    return c.json(repo.listApprovals({ ...(status.data ? { status: status.data } : {}), limit }));
  });

  const decideRoute = (fn: (id: string) => unknown) => async (c: { req: { param(k: string): string }; json: (b: unknown, s?: number) => Response }) => {
    const id = c.req.param("id");
    try {
      return c.json(await fn(id));
    } catch (e) {
      if (e instanceof ApprovalError) {
        const code = e.code === "not_found" ? 404 : e.code === "bad_input" ? 400 : 409;
        return c.json({ error: e.code, message: e.message, approval: repo.getApproval(id) ?? null }, code);
      }
      throw e;
    }
  };
  // 본문은 없어도 된다. Claude 질문 카드는 { answers } 를 함께 보낸다(형식 검사는 그 행동의 checkInput 이 한다).
  app.post("/approvals/:id/approve", async (c) => {
    const body: unknown = await c.req.json().catch(() => undefined);
    return decideRoute((id) => approvals.approve(id, body))(c);
  });
  app.post("/approvals/:id/deny", decideRoute((id) => approvals.deny(id)));

  app.get("/settings", async (c) =>
    c.json({
      google: google?.status ? await google.status() : null,
      actions: approvals.listActions(),
      policy: approvals.policyStatus(),
      ccPolicy: ccPolicy ? { error: (ccPolicy.current(), ccPolicy.error) } : null,
      pendingApprovals: repo.countPending(),
    }),
  );

  app.get("/audit", (c) => {
    const limit = Math.min(Number(c.req.query("limit") ?? 100) || 100, 500);
    return c.json(repo.listAudit(limit));
  });

  return app;
}
