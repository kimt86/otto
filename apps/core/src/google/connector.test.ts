import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { GoogleApiError, type SecretStore } from "@otto/connector-google";
import { ApprovalService } from "../approvals/service.ts";
import { openDb } from "../db/db.ts";
import { Repo } from "../db/repo.ts";
import { EventBus } from "../events/bus.ts";
import { PolicyFile } from "../policy/policy.ts";
import { describeGoogleError, GoogleConnector } from "./connector.ts";

const secrets: SecretStore = { get: async () => undefined, set: async () => {}, delete: async () => {} };

describe("GoogleConnector 등록", () => {
  it("Drive 쓰기(만들기·고치기)는 정책 파일 auto_approve 에 적어도 늘 승인 카드 — 실행 안 함", async () => {
    const policyPath = path.join(mkdtempSync(path.join(tmpdir(), "otto-gconn-")), "policy.yaml");
    writeFileSync(policyPath, "auto_approve: [google.drive_create_file, google.drive_update_file, google.tasks_create_task]\n");
    const repo = new Repo(openDb(":memory:"));
    const bus = new EventBus(repo);
    const approvals = new ApprovalService({ repo, bus, policy: new PolicyFile(policyPath) });
    new GoogleConnector({ secrets, redirectUri: "https://otto-api.test/google/callback", ownerEmail: "me@gmail.com", approvals, bus });

    const mode = (id: string) => approvals.listActions().find((a) => a.id === id)?.mode;
    expect(mode("google.drive_create_file")).toBe("ask");
    expect(mode("google.drive_update_file")).toBe("ask");
    expect(mode("google.tasks_create_task")).toBe("auto");
    expect(approvals.policyStatus().ignoredAutoApprove).toEqual(["google.drive_create_file", "google.drive_update_file"]);

    // Google 연결이 없어도 propose 는 실행까지 가지 않는다(자동이면 실행 실패가 남았을 것)
    const a = await approvals.propose({ source: "agent", threadId: null, action: "google.drive_update_file", summary: "Drive 파일 고치기: 계획서", detail: "", payload: { fileId: "f1", content: "x" } });
    expect(a).toMatchObject({ status: "pending", execStatus: null });
  });

  it("Sheets 쓰기(줄 더하기·칸 고치기)도 auto_approve 에 적어도 늘 승인 카드, 읽기는 바로", async () => {
    const policyPath = path.join(mkdtempSync(path.join(tmpdir(), "otto-gconn-")), "policy.yaml");
    writeFileSync(policyPath, "auto_approve: [google.sheets_append_rows, google.sheets_update_range]\n");
    const repo = new Repo(openDb(":memory:"));
    const bus = new EventBus(repo);
    const approvals = new ApprovalService({ repo, bus, policy: new PolicyFile(policyPath) });
    new GoogleConnector({ secrets, redirectUri: "https://otto-api.test/google/callback", ownerEmail: "me@gmail.com", approvals, bus });

    const byId = (id: string) => approvals.listActions().find((a) => a.id === id);
    expect(byId("google.sheets_append_rows")).toMatchObject({ mode: "ask", label: "시트 줄 더하기" });
    expect(byId("google.sheets_update_range")).toMatchObject({ mode: "ask", label: "시트 칸 고치기" });
    expect(byId("google.sheets_read_range")).toMatchObject({ kind: "read", label: "시트 범위 읽기" });
    expect(approvals.policyStatus().ignoredAutoApprove).toEqual(["google.sheets_append_rows", "google.sheets_update_range"]);
    const a = await approvals.propose({ source: "agent", threadId: null, action: "google.sheets_update_range", summary: "시트 칸 고치기", detail: "", payload: {} });
    expect(a).toMatchObject({ status: "pending", execStatus: null });
  });
});

describe("describeGoogleError", () => {
  it("GCP 에서 API 를 켜지 않은 403 은 사용 설정 안내, 다른 403 은 권한 없음", () => {
    const off = new GoogleApiError(403, "Google API 403: Google Sheets API has not been used in project 123 before or it is disabled. Enable it by visiting …");
    expect(describeGoogleError(off)).toMatch(/^Google Cloud 프로젝트에서 이 API 가 꺼져 있음 — GCP 콘솔 API 라이브러리에서 사용 설정 필요/);
    expect(describeGoogleError(new GoogleApiError(403, "Google API 403: The caller does not have permission"))).toMatch(/^권한 없음\(403\)/);
  });
});
