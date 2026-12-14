// Claude Code 권한 요청(PermissionRequest) 판단. 정책 파일은 config/cc-policy.yaml (사용자가 고친다).
// 판단은 순수 함수(decidePermission). 결과는 둘뿐이다: 자동 허용(allow) 또는 사람에게 묻기(ask).
// 자동 거절은 하지 않는다 — 거절도 사용자가 한다(카드 또는 터미널).
import { readFileSync, statSync } from "node:fs";
import { parse } from "yaml";
import { z } from "zod";
import { t } from "./i18n.ts";

export interface CcPolicy {
  /** 입력에 민감 경로가 없으면 자동 허용하는 도구 */
  autoAllowTools: ReadonlySet<string>;
  /** 자동 허용하는 Bash 명령의 앞부분(단어 단위). ["git", "status"] 는 `git status -s` 도 허용 */
  autoAllowBash: readonly (readonly string[])[];
  /** 자동 허용 목록에 맞아도 사람에게 묻는 위험 패턴(명령 전체에 대해 검사) */
  dangerPatterns: readonly RegExp[];
  /** 건드리면 사람에게 묻는 경로 패턴(도구 입력·명령 전체에 대해 검사) */
  sensitivePaths: readonly RegExp[];
}

export interface PermissionInput {
  toolName: string;
  toolInput: Record<string, unknown>;
}

export type PermissionDecision =
  | { kind: "allow"; reason: string }
  /** danger: 위험 패턴·민감 경로에 걸림(카드에 "주의" 표시) */
  | { kind: "ask"; danger: boolean; reason: string };

/**
 * 셸 메타문자: 명령을 잇거나(; & |), 출력을 파일로 보내거나(> <), 다른 명령을 실행하는(` $( ) 것.
 * 따옴표 안에 있어도 거른다($( 와 ` 는 큰따옴표 안에서도 실행되고, 따옴표 해석을 직접 하다 틀리느니 보수적으로 묻는다).
 */
const SHELL_META = /[;&|<>`\n\r]|\$\(/;

export function hasShellMeta(command: string): boolean {
  return SHELL_META.test(command);
}

/** 도구 입력에서 경로로 쓰이는 값들 */
function pathsOf(input: Record<string, unknown>): string[] {
  return ["file_path", "path", "notebook_path", "pattern", "glob"]
    .map((k) => input[k])
    .filter((v): v is string => typeof v === "string");
}

export function decidePermission(req: PermissionInput, p: CcPolicy): PermissionDecision {
  if (req.toolName === "Bash") {
    const command = typeof req.toolInput.command === "string" ? req.toolInput.command.trim() : "";
    if (!command) return { kind: "ask", danger: false, reason: t("connectors.ccEmptyCommand") };
    const danger = p.dangerPatterns.find((re) => re.test(command));
    if (danger) return { kind: "ask", danger: true, reason: t("connectors.ccDangerPattern", { pattern: danger.source }) };
    const sensitive = p.sensitivePaths.find((re) => re.test(command));
    if (sensitive) return { kind: "ask", danger: true, reason: t("connectors.ccSensitivePath", { pattern: sensitive.source }) };
    if (hasShellMeta(command)) return { kind: "ask", danger: false, reason: t("connectors.ccShellMeta") };
    const words = command.split(/\s+/);
    const hit = p.autoAllowBash.find((prefix) => prefix.length > 0 && prefix.every((w, i) => words[i] === w));
    if (hit) return { kind: "allow", reason: t("connectors.ccAutoAllowCommand", { command: hit.join(" ") }) };
    return { kind: "ask", danger: false, reason: t("connectors.ccNotAllowedCommand") };
  }

  const paths = pathsOf(req.toolInput);
  const sensitive = p.sensitivePaths.find((re) => paths.some((x) => re.test(x)));
  if (sensitive) return { kind: "ask", danger: true, reason: t("connectors.ccSensitivePath", { pattern: sensitive.source }) };
  if (p.autoAllowTools.has(req.toolName)) return { kind: "allow", reason: t("connectors.ccReadOnlyTool", { tool: req.toolName }) };
  return { kind: "ask", danger: false, reason: t("connectors.ccNotAllowedTool") };
}

// ── 정책 파일 ─────────────────────────────

const Schema = z
  .object({
    auto_allow: z
      .object({
        tools: z.array(z.string().min(1)).nullish(),
        bash: z.array(z.string().trim().min(1)).nullish(),
      })
      .strict()
      .nullish(),
    always_ask: z
      .object({
        bash_patterns: z.array(z.string().min(1)).nullish(),
        paths: z.array(z.string().min(1)).nullish(),
      })
      .strict()
      .nullish(),
  })
  .strict();

function regex(src: string, where: string): RegExp {
  try {
    return new RegExp(src);
  } catch (e) {
    // i18n-ignore — 정책 파일(config/cc-policy.yaml) 검사 오류: 개발자·설정 글
    throw new Error(`${where} 의 정규식이 잘못됨: ${src} (${e instanceof Error ? e.message : String(e)})`);
  }
}

export function parseCcPolicy(text: string): CcPolicy {
  const raw = Schema.parse(parse(text) ?? {});
  const bash = (raw.auto_allow?.bash ?? []).map((s) => s.split(/\s+/));
  for (const words of bash) {
    // i18n-ignore — 정책 파일 검사 오류: 개발자·설정 글
    if (words.some((w) => hasShellMeta(w))) throw new Error(`auto_allow.bash 에 셸 메타문자가 있음: ${words.join(" ")}`);
  }
  return {
    autoAllowTools: new Set(raw.auto_allow?.tools ?? []),
    autoAllowBash: bash,
    dangerPatterns: (raw.always_ask?.bash_patterns ?? []).map((s) => regex(s, "always_ask.bash_patterns")),
    sensitivePaths: (raw.always_ask?.paths ?? []).map((s) => regex(s, "always_ask.paths")),
  };
}

/** 파일이 없거나 처음부터 틀렸을 때: 아무것도 자동 허용하지 않는다(모두 카드). */
export const SAFE_CC_POLICY: CcPolicy = {
  autoAllowTools: new Set(),
  autoAllowBash: [],
  dangerPatterns: [],
  sensitivePaths: [],
};

/** 정책 파일. 바뀌었으면(mtime) 다시 읽고, 틀렸으면 직전의 올바른 정책을 유지하고 오류를 보여 준다. */
export class CcPolicyFile {
  private readonly file: string;
  private policy: CcPolicy = SAFE_CC_POLICY;
  private mtimeMs = -1;
  error: string | null = null;

  constructor(file: string) {
    this.file = file;
  }

  current(): CcPolicy {
    let mtime: number;
    try {
      mtime = statSync(this.file).mtimeMs;
    } catch {
      this.error = null;
      this.mtimeMs = -1;
      this.policy = SAFE_CC_POLICY;
      return this.policy;
    }
    if (mtime !== this.mtimeMs) {
      this.mtimeMs = mtime;
      try {
        this.policy = parseCcPolicy(readFileSync(this.file, "utf8"));
        this.error = null;
      } catch (e) {
        this.error = e instanceof z.ZodError ? z.prettifyError(e) : e instanceof Error ? e.message : String(e);
      }
    }
    return this.policy;
  }
}
