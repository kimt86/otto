import { mkdtempSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { decide, DEFAULT_POLICY, parsePolicy, PolicyFile } from "./policy.ts";

describe("decide", () => {
  const policy = parsePolicy("auto_approve: [google.tasks_create_task]");

  it("읽기는 바로 허용", () => {
    expect(decide({ id: "google.gmail_search", kind: "read" }, policy)).toEqual({ kind: "allow" });
  });

  it("쓰기는 기본이 승인 요청, 화이트리스트만 자동", () => {
    expect(decide({ id: "google.gmail_send", kind: "write" }, policy)).toEqual({ kind: "ask" });
    expect(decide({ id: "google.tasks_create_task", kind: "write" }, policy)).toEqual({ kind: "auto" });
  });

  it("선언되지 않은 행동은 거부", () => {
    expect(decide(undefined, policy)).toMatchObject({ kind: "deny" });
  });

  it("기본 정책: 자동 실행 없음, 24시간 만료", () => {
    expect(decide({ id: "google.tasks_create_task", kind: "write" }, DEFAULT_POLICY)).toEqual({ kind: "ask" });
    expect(DEFAULT_POLICY.approvalTtlMs).toBe(24 * 3600_000);
  });
});

describe("parsePolicy", () => {
  it("저장소의 config/policy.yaml 은 올바르고 화이트리스트가 비어 있다(결정 C)", async () => {
    const { readFileSync } = await import("node:fs");
    const p = parsePolicy(readFileSync(path.resolve(import.meta.dirname, "../../../../config/policy.yaml"), "utf8"));
    expect(p.autoApprove.size).toBe(0);
    expect(p.approvalTtlMs).toBe(24 * 3600_000);
  });

  it("빈 파일·null 은 기본값", () => {
    expect(parsePolicy("").autoApprove.size).toBe(0);
    expect(parsePolicy("auto_approve:\n").autoApprove.size).toBe(0);
  });

  it("모르는 키·잘못된 ID·범위 밖 만료는 오류", () => {
    expect(() => parsePolicy("auto_aprove: []")).toThrow();
    expect(() => parsePolicy("auto_approve: [send_mail]")).toThrow();
    expect(() => parsePolicy("approval_ttl_hours: 1000")).toThrow();
  });
});

describe("PolicyFile", () => {
  it("파일을 고치면 재시작 없이 반영, 형식이 틀리면 직전 정책 유지 + 오류 표시", () => {
    const file = path.join(mkdtempSync(path.join(tmpdir(), "otto-policy-")), "policy.yaml");
    const pf = new PolicyFile(file);
    expect(pf.current()).toBe(DEFAULT_POLICY); // 파일 없음 → 안전한 기본값

    const write = (text: string, t: number) => {
      writeFileSync(file, text);
      utimesSync(file, t, t);
    };
    write("auto_approve: [google.tasks_create_task]\n", 1000);
    expect(pf.current().autoApprove.has("google.tasks_create_task")).toBe(true);

    write("auto_approve: [이상한 값\n", 2000);
    expect(pf.current().autoApprove.has("google.tasks_create_task")).toBe(true);
    expect(pf.error).toBeTruthy();

    write("auto_approve: []\n", 3000);
    expect(pf.current().autoApprove.size).toBe(0);
    expect(pf.error).toBeNull();
  });
});
