// 에이전트 도구 호출 게이트(canUseTool). 레지스트리에 등록된 도구(mcp__<묶음>__<도구>)와 내장 웹 읽기 둘(WebSearch·WebFetch)만 허용한다.
// 모모는 묶음 이름 목록(memory·google·claude_code·nanalog·listen)을 여기에 박았다 — OTTO 는 등록된 것만 본다(U04 레지스트리).
// 쓰기 도구의 승인 판단은 여기가 아니라 레지스트리가 승인 서비스(정책 decide)로 한다 — 게이트는 「이 도구가 OTTO 것인가」만 본다.
// toolPolicy 는 설정·시험용: 그 도구를 부르면 정책상 어떻게 처리되는지(allow·ask·auto·deny).
import type { PermissionResult } from "@anthropic-ai/claude-agent-sdk";
import { decide, type Decision, type PolicyFile } from "../policy/policy.ts";
import type { ToolRegistry } from "./registry.ts";

/**
 * 내장 도구 중 웹 읽기 둘만(모모 11-10 「검색하는 건 승인받을 필요 없어」 — 읽기 도구처럼 승인 카드 없이 바로).
 * 로그인·폼 제출·웹에 쓰는 도구는 없다. 그 밖의 내장 도구(Bash·Read·Write 등)는 막는다.
 */
export const WEB_TOOLS = ["WebSearch", "WebFetch"] as const;

export function decideTool(toolName: string, registry: ToolRegistry): PermissionResult {
  if (registry.find(toolName)) return { behavior: "allow" };
  if ((WEB_TOOLS as readonly string[]).includes(toolName)) return { behavior: "allow" };
  return { behavior: "deny", message: `OTTO 에 등록되지 않은 도구: ${toolName}` }; // i18n-ignore — SDK 가 모델에 주는 거절 글
}

/** 그 도구를 부르면 정책상 어떻게 되나: read·direct → allow, write → 정책 파일(ask 기본·auto_approve 면 auto), 등록 안 됨 → deny */
export function toolPolicy(toolName: string, registry: ToolRegistry, policy: Pick<PolicyFile, "current">): Decision {
  if ((WEB_TOOLS as readonly string[]).includes(toolName)) return { kind: "allow" };
  const found = registry.find(toolName);
  if (!found) return { kind: "deny", reason: "등록되지 않은 도구" }; // i18n-ignore — 거절 까닭(로그)
  const t = found.tool;
  if (t.kind !== "write") return { kind: "allow" };
  return decide({ id: t.action, kind: "write" }, policy.current());
}
