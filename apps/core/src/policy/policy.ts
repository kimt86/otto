// 승인 정책 엔진 (ARCHITECTURE §4.2). 판단은 순수 함수(decide), 정책 파일 읽기는 PolicyFile.
// OTTO 도구 호출·Claude Code 권한 요청(M3)·수집 후보(M4)가 같은 판단을 쓴다.
import { readFileSync, statSync } from "node:fs";
import { parse } from "yaml";
import { z } from "zod";

export type ActionKind = "read" | "write";

/** 커넥터가 선언한 행동. id 는 정책 파일에 쓰는 이름(예: google.gmail_send). */
export interface DeclaredAction {
  id: string;
  kind: ActionKind;
}

export type Decision =
  | { kind: "allow" } // 읽기: 바로 실행
  | { kind: "auto" } // 쓰기지만 화이트리스트: 승인 없이 실행(감사 로그는 남김)
  | { kind: "ask" } // 쓰기: 승인 요청
  | { kind: "deny"; reason: string };

export interface Policy {
  autoApprove: ReadonlySet<string>;
  approvalTtlMs: number;
}

export const DEFAULT_POLICY: Policy = { autoApprove: new Set(), approvalTtlMs: 24 * 3600_000 };

export function decide(action: DeclaredAction | undefined, policy: Policy): Decision {
  if (!action) return { kind: "deny", reason: "선언되지 않은 행동" }; // i18n-ignore — 정책 파일·개발자 글
  if (action.kind === "read") return { kind: "allow" };
  return policy.autoApprove.has(action.id) ? { kind: "auto" } : { kind: "ask" };
}

const PolicySchema = z
  .object({
    auto_approve: z
      .array(z.string().regex(/^[a-z0-9_-]+\.[a-z0-9_]+$/, "행동 ID 형식: <커넥터>.<행동> (예: google.tasks_create_task)")) // i18n-ignore — 정책 파일·개발자 글
      .nullish(),
    approval_ttl_hours: z.number().min(0.01).max(24 * 7).nullish(),
  })
  .strict();

export function parsePolicy(text: string): Policy {
  const raw = parse(text) ?? {};
  const p = PolicySchema.parse(raw);
  return {
    autoApprove: new Set(p.auto_approve ?? []),
    approvalTtlMs: (p.approval_ttl_hours ?? 24) * 3600_000,
  };
}

/** 정책 파일. 바뀌었으면(mtime) 다시 읽는다. 형식 오류면 직전의 올바른 정책을 유지하고 오류를 보여 준다. */
export class PolicyFile {
  private readonly file: string;
  private policy: Policy = DEFAULT_POLICY;
  private mtimeMs = -1;
  error: string | null = null;

  constructor(file: string) {
    this.file = file;
  }

  current(): Policy {
    let mtime: number;
    try {
      mtime = statSync(this.file).mtimeMs;
    } catch {
      // 파일이 없으면 가장 안전한 기본값(자동 실행 없음)
      this.error = null;
      this.mtimeMs = -1;
      this.policy = DEFAULT_POLICY;
      return this.policy;
    }
    if (mtime !== this.mtimeMs) {
      this.mtimeMs = mtime;
      try {
        this.policy = parsePolicy(readFileSync(this.file, "utf8"));
        this.error = null;
      } catch (e) {
        this.error = e instanceof z.ZodError ? z.prettifyError(e) : e instanceof Error ? e.message : String(e);
      }
    }
    return this.policy;
  }
}
