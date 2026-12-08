import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { openDb } from "../db/db.ts";
import { Repo } from "../db/repo.ts";
import { EventBus } from "../events/bus.ts";
import { PolicyFile } from "../policy/policy.ts";
import { ApprovalError, ApprovalService } from "./service.ts";

let repo: Repo;
let svc: ApprovalService;
let policyPath: string;
let executed: unknown[];
let execImpl: (p: unknown) => Promise<{ text: string }>;

function setPolicy(text: string) {
  writeFileSync(policyPath, text);
}

beforeEach(() => {
  policyPath = path.join(mkdtempSync(path.join(tmpdir(), "otto-appr-")), "policy.yaml");
  setPolicy("auto_approve: []\napproval_ttl_hours: 24\n");
  repo = new Repo(openDb(":memory:"));
  executed = [];
  execImpl = async (p) => {
    executed.push(p);
    return { text: "완료" };
  };
  svc = new ApprovalService({ repo, bus: new EventBus(repo), policy: new PolicyFile(policyPath) });
  svc.register({ id: "google.gmail_send", kind: "write", label: "메일 보내기", execute: (p) => execImpl(p) });
  svc.register({ id: "google.tasks_create_task", kind: "write", label: "할 일 추가", execute: (p) => execImpl(p) });
  svc.register({ id: "google.gmail_search", kind: "read", label: "메일 검색" });
});

const propose = (action = "google.gmail_send", threadId: string | null = null) =>
  svc.propose({ source: "agent", threadId, action, summary: "메일 보내기: 테스트", detail: "본문", payload: { raw: "x" } });

const actions = () => repo.listAudit().map((e) => e.action).reverse();

describe("승인 흐름", () => {
  it("쓰기 행동은 pending 으로 만들어질 뿐 실행되지 않는다", async () => {
    const a = await propose();
    expect(a.status).toBe("pending");
    expect(a.execStatus).toBeNull();
    expect(executed).toHaveLength(0);
    expect(repo.countPending()).toBe(1);
  });

  it("승인하면 한 번 실행되고 결과가 저장·감사 로그에 남는다", async () => {
    const a = await propose();
    const done = await svc.approve(a.id);
    expect(done).toMatchObject({ status: "approved", decidedBy: "me", execStatus: "succeeded", execResult: { text: "완료" } });
    expect(executed).toEqual([{ raw: "x" }]);
    expect(actions()).toEqual(["approval.proposed", "approval.approved", "action.executed"]);
  });

  it("동시에 두 번 승인해도 실행은 한 번", async () => {
    const a = await propose();
    const results = await Promise.allSettled([svc.approve(a.id), svc.approve(a.id)]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect((results.find((r) => r.status === "rejected") as PromiseRejectedResult).reason).toMatchObject({ code: "already_decided" });
    expect(executed).toHaveLength(1);
  });

  it("거절하면 실행되지 않고, 거절 뒤 승인도 안 된다", async () => {
    const a = await propose();
    expect(svc.deny(a.id).status).toBe("denied");
    await expect(svc.approve(a.id)).rejects.toMatchObject({ code: "already_decided" });
    expect(executed).toHaveLength(0);
    expect(actions()).toEqual(["approval.proposed", "approval.denied"]);
  });

  it("만료되면 실행되지 않고, 만료 뒤 승인은 거부된다", async () => {
    setPolicy("approval_ttl_hours: 0.01\n"); // 36초
    const a = await propose();
    vi.useFakeTimers({ now: Date.now() + 37_000, toFake: ["Date"] });
    try {
      await expect(svc.approve(a.id)).rejects.toMatchObject({ code: "expired" });
      expect(repo.getApproval(a.id)).toMatchObject({ status: "expired", decidedBy: "timeout" });
    } finally {
      vi.useRealTimers();
    }
    expect(executed).toHaveLength(0);
    expect(actions()).toContain("approval.expired");
  });

  it("sweep 은 만료된 것만 바꾼다", async () => {
    const keep = await propose();
    setPolicy("approval_ttl_hours: 0.01\n");
    const old = await propose();
    vi.useFakeTimers({ now: Date.now() + 37_000, toFake: ["Date"] });
    try {
      svc.sweep();
    } finally {
      vi.useRealTimers();
    }
    expect(repo.getApproval(old.id)!.status).toBe("expired");
    expect(repo.getApproval(keep.id)!.status).toBe("pending");
  });

  it("화이트리스트 행동은 승인 없이 바로 실행(결정자 policy), 감사 로그에 남는다", async () => {
    setPolicy("auto_approve: [google.tasks_create_task]\n");
    const a = await propose("google.tasks_create_task");
    expect(a).toMatchObject({ status: "auto_approved", decidedBy: "policy", execStatus: "succeeded" });
    expect(executed).toHaveLength(1);
    expect(actions()).toEqual(["approval.proposed", "approval.auto_approved", "action.executed"]);
    // 화이트리스트에 없는 행동은 여전히 승인 요청
    expect((await propose("google.gmail_send")).status).toBe("pending");
  });

  it("neverAuto(대화 정리 할 일로 올리기)면 화이트리스트여도 pending — 승인해야 실행", async () => {
    setPolicy("auto_approve: [google.tasks_create_task]\n");
    const a = await svc.propose({ source: "agent", threadId: null, action: "google.tasks_create_task", summary: "할 일 추가: 시안", detail: "", payload: {} }, { neverAuto: true });
    expect(a.status).toBe("pending");
    expect(executed).toHaveLength(0);
    expect((await svc.approve(a.id)).execStatus).toBe("succeeded");
    expect(executed).toHaveLength(1);
  });

  it("alwaysAsk 행동(Drive 쓰기)은 정책 파일 auto_approve 에 있어도 pending, 설정 화면에도 승인 필요·무시 목록", async () => {
    svc.register({ id: "google.drive_update_file", kind: "write", label: "Drive 파일 고치기", execute: (p) => execImpl(p), alwaysAsk: true });
    setPolicy("auto_approve: [google.drive_update_file, google.tasks_create_task]\n");
    const a = await propose("google.drive_update_file");
    expect(a.status).toBe("pending");
    expect(executed).toHaveLength(0);
    expect(actions()).not.toContain("approval.auto_approved");
    expect(svc.listActions().find((x) => x.id === "google.drive_update_file")!.mode).toBe("ask");
    expect(svc.policyStatus()).toMatchObject({ unknownAutoApprove: [], ignoredAutoApprove: ["google.drive_update_file"] });
    // 같은 정책의 다른 행동은 그대로 자동
    expect((await propose("google.tasks_create_task")).status).toBe("auto_approved");
    expect((await svc.approve(a.id)).execStatus).toBe("succeeded");
  });

  it("정책 파일에서 빼면 다음 제안부터 다시 승인 요청", async () => {
    setPolicy("auto_approve: [google.tasks_create_task]\n");
    expect((await propose("google.tasks_create_task")).status).toBe("auto_approved");
    writeFileSync(policyPath, "auto_approve: []\n");
    // mtime 해상도 때문에 같은 시각일 수 있으니 강제로 다르게
    const { utimesSync } = await import("node:fs");
    utimesSync(policyPath, new Date(Date.now() + 5000), new Date(Date.now() + 5000));
    expect((await propose("google.tasks_create_task")).status).toBe("pending");
  });

  it("실행이 실패하면 failed 로 남고 다시 실행되지 않는다", async () => {
    execImpl = async () => {
      throw new Error("Google API 403: insufficient");
    };
    const a = await propose();
    const r = await svc.approve(a.id);
    expect(r).toMatchObject({ execStatus: "failed", execResult: { text: "Google API 403: insufficient" } });
    expect(actions()).toContain("action.failed");
  });

  it("실행 도중 재시작된 것은 다시 실행하지 않고 실패로 기록", async () => {
    const a = await propose();
    repo.decideApproval(a.id, "approved");
    repo.startExecution(a.id); // 실행 중에 프로세스가 죽은 상태
    svc.recover();
    expect(repo.getApproval(a.id)).toMatchObject({ execStatus: "failed" });
    expect(repo.startExecution(a.id)).toBe(false);
    expect(executed).toHaveLength(0);
  });

  it("선언되지 않은 행동·읽기 행동은 제안할 수 없다", async () => {
    await expect(propose("google.unknown")).rejects.toBeInstanceOf(ApprovalError);
    await expect(propose("google.gmail_search")).rejects.toMatchObject({ code: "denied_by_policy" });
  });

  it("thread 의 결과는 OTTO 에게 한 번만 알린다", async () => {
    const t = repo.createThread();
    const a = await propose("google.gmail_send", t.id);
    const b = await propose("google.gmail_send", t.id);
    expect(svc.takeUnnotified(t.id)).toEqual([]); // 아직 결정 전
    await svc.approve(a.id);
    svc.deny(b.id);
    expect(svc.takeUnnotified(t.id).map((x) => x.id)).toEqual([a.id, b.id]);
    expect(svc.takeUnnotified(t.id)).toEqual([]);
  });

  it("설정 화면: 행동 목록과 정책 상태(모르는 ID 경고)", () => {
    setPolicy("auto_approve: [google.tasks_create_task, google.gmail_search, google.nope]\n");
    expect(svc.listActions().find((a) => a.id === "google.tasks_create_task")!.mode).toBe("auto");
    expect(svc.listActions().find((a) => a.id === "google.gmail_send")!.mode).toBe("ask");
    expect(svc.policyStatus().unknownAutoApprove).toEqual(["google.gmail_search", "google.nope"]);
  });
});
