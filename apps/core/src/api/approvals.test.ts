// 승인 API 시험(U03): Google 커넥터(U05) 없이 가짜 Google 실행기를 주입해 생성 → 승인 → 실행 → 감사 로그, 거절, 타임아웃을 HTTP 로 돈다.
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ExecOutcome } from "../db/repo.ts";
import { buildCore, type Core, type OttoModule } from "../core.ts";
import { MODULES } from "../modules/index.ts";
import { registerGoogleActions, type GoogleApprovalPort } from "./approvals.ts";

let core: Core;
let calls: { action: string; payload: unknown }[];
let fail: Error | null;
let policyFile: string;

/** 가짜 Google 실행기 — 실제 Google API 를 부르지 않고 부름만 기록 */
const port: GoogleApprovalPort = {
  execute: async (action, payload): Promise<ExecOutcome> => {
    calls.push({ action, payload });
    if (fail) throw fail;
    return { text: `${action} 완료` };
  },
  status: async () => ({ connected: true, fake: true }),
};

const fakeGoogle: OttoModule = {
  name: "google-fake",
  setup(ctx) {
    registerGoogleActions(ctx.approvals, port, [
      { id: "google.gmail_send", kind: "write", label: "메일 보내기" },
      { id: "google.gmail_search", kind: "read", label: "메일 검색" },
      { id: "google.drive_update_file", kind: "write", label: "Drive 파일 고치기", alwaysAsk: true },
    ]);
    ctx.services.provide("google.approvals", port);
  },
};

beforeEach(async () => {
  calls = [];
  fail = null;
  const dir = mkdtempSync(path.join(tmpdir(), "otto-api-appr-"));
  policyFile = path.join(dir, "policy.yaml");
  writeFileSync(policyFile, "auto_approve: []\napproval_ttl_hours: 24\n");
  core = await buildCore({
    env: { OTTO_DATA_DIR: dir, OTTO_POLICY_FILE: policyFile, OTTO_SECRETS: "memory", OTTO_TEST_MODE: "1", OTTO_ACCESS: "off", OTTO_BACKGROUND: "off" },
    modules: [...MODULES.filter((m) => m.name !== "google"), fakeGoogle],
    log: () => {},
  });
});
afterEach(() => core.ctx.repo.db.close());

const propose = (action = "google.gmail_send") =>
  core.ctx.approvals.propose({ source: "agent", threadId: null, action, summary: "메일 보내기: 시험", detail: "본문", payload: { to: "someone@example.com" } });
const post = (p: string, body?: unknown) =>
  core.web.request(`/api${p}`, { method: "POST", ...(body === undefined ? {} : { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }) });
// 승인 관련 감사 줄만(비서 모듈이 처음 뜰 때 남기는 otto.line.created 같은 줄은 뺀다)
const audit = () => core.ctx.repo.listAudit().map((e) => e.action).filter((a) => !a.startsWith("otto.")).reverse();

describe("승인 API + 가짜 Google 실행기", () => {
  it("생성 → 대기 목록 → 승인 → 가짜 실행기 한 번 → 감사 로그", async () => {
    const a = await propose();
    expect(calls).toEqual([]);
    const pending = (await (await core.web.request("/api/approvals?status=pending")).json()) as { id: string }[];
    expect(pending.map((x) => x.id)).toEqual([a.id]);
    const r = await post(`/approvals/${a.id}/approve`);
    expect(r.status).toBe(200);
    expect(await r.json()).toMatchObject({ status: "approved", execStatus: "succeeded", execResult: { text: "google.gmail_send 완료" } });
    expect(calls).toEqual([{ action: "google.gmail_send", payload: { to: "someone@example.com" } }]);
    expect(audit()).toEqual(["approval.proposed", "approval.approved", "action.executed"]);
    const log = (await (await core.web.request("/api/audit")).json()) as { action: string }[];
    expect(log.map((e) => e.action)).toContain("action.executed");
    // 두 번째 승인은 409, 실행은 그대로 한 번
    expect((await post(`/approvals/${a.id}/approve`)).status).toBe(409);
    expect(calls).toHaveLength(1);
  });

  it("거절하면 실행기가 불리지 않는다", async () => {
    const a = await propose();
    expect(await (await post(`/approvals/${a.id}/deny`)).json()).toMatchObject({ status: "denied" });
    expect((await post(`/approvals/${a.id}/approve`)).status).toBe(409);
    expect(calls).toEqual([]);
    expect(audit()).toEqual(["approval.proposed", "approval.denied"]);
  });

  it("타임아웃: 만료 시간이 지나면 승인이 거절(409 expired)되고 실행기는 불리지 않는다", async () => {
    writeFileSync(policyFile, "approval_ttl_hours: 0.01\n"); // 36초
    const { utimesSync } = await import("node:fs");
    utimesSync(policyFile, new Date(Date.now() + 5000), new Date(Date.now() + 5000));
    const a = await propose();
    vi.useFakeTimers({ now: Date.now() + 37_000, toFake: ["Date"] });
    try {
      const r = await post(`/approvals/${a.id}/approve`);
      expect(r.status).toBe(409);
      expect(await r.json()).toMatchObject({ error: "expired", approval: { status: "expired", decidedBy: "timeout" } });
    } finally {
      vi.useRealTimers();
    }
    expect(calls).toEqual([]);
    expect(audit()).toContain("approval.expired");
  });

  it("실행기가 실패하면 failed 로 남고 감사 로그에 action.failed", async () => {
    fail = new Error("Google API 403");
    const a = await propose();
    expect(await (await post(`/approvals/${a.id}/approve`)).json()).toMatchObject({ execStatus: "failed", execResult: { text: "Google API 403" } });
    expect(audit()).toContain("action.failed");
  });

  it("없는 요청은 404, 잘못된 status 질의는 400", async () => {
    expect((await post("/approvals/nope/approve")).status).toBe(404);
    expect((await core.web.request("/api/approvals?status=weird")).status).toBe(400);
  });

  it("설정 화면: 가짜 Google 상태·행동 목록(Drive 쓰기는 늘 묻기)·정책 상태", async () => {
    const s = (await (await core.web.request("/api/settings")).json()) as { google: unknown; actions: { id: string; mode: string }[]; policy: { error: unknown } };
    expect(s.google).toEqual({ connected: true, fake: true });
    expect(s.actions).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: "google.gmail_send", mode: "ask" }),
        expect.objectContaining({ id: "google.gmail_search", mode: "read" }),
        expect.objectContaining({ id: "google.drive_update_file", mode: "ask" }),
      ]),
    );
    expect(s.policy.error).toBeNull();
  });
});
