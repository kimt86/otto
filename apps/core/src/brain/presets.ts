// 두뇌 프리셋(O-51 ①): openai-compatible 주소·열쇠 이름, cli 명령 모양. 화면·API 가 이 표 하나를 보여 준다.
// CLI 깃발은 이 맥에 설치된 CLI 의 실제 --help 로 확인한 것만 적었다(2026-12-14: claude 2.1.346, opencode 2.2.5).
// codex·gemini 는 설치되어 있지 않아 깃발을 확인하지 못해 넣지 않았다(docs/open-items.md O-51 ①).
import { KEYCHAIN_NAMES } from "../config.ts";
import type { ProviderId } from "./types.ts";
import { t as tr } from "../i18n.ts";

/** 제공자마다 되는 것(GET /api/brain 이 그대로 보여 줌) */
export interface ProviderInfo {
  id: ProviderId;
  label: string;
  supports: { ask: boolean; json: boolean; tools: string; streaming: string };
}

export const PROVIDERS: ProviderInfo[] = [
  {
    id: "claude-sdk",
    get label() {
      return tr("coreApi.providerClaudeSdk");
    },
    supports: {
      ask: true,
      json: true,
      get tools() {
        return tr("coreApi.providerClaudeSdkTools");
      },
      get streaming() {
        return tr("coreApi.providerClaudeSdkStreaming");
      },
    },
  },
  {
    id: "openai-compatible",
    get label() {
      return tr("coreApi.providerOpenAi");
    },
    supports: {
      ask: true,
      json: true,
      get tools() {
        return tr("coreApi.providerOpenAiTools");
      },
      get streaming() {
        return tr("coreApi.providerOpenAiStreaming");
      },
    },
  },
  {
    id: "cli",
    get label() {
      return tr("coreApi.providerCli");
    },
    supports: {
      ask: true,
      json: true,
      get tools() {
        return tr("coreApi.providerCliTools");
      },
      get streaming() {
        return tr("coreApi.providerCliStreaming");
      },
    },
  },
];

export interface OpenAiPreset {
  id: "xai" | "openai" | "openrouter" | "custom";
  label: string;
  /** custom 은 빈 글(고름의 baseUrl 을 씀) */
  baseUrl: string;
  /** Keychain 이름 */
  keyName: string;
  /** 모델 이름 예시(확인 안 한 예시 — 실제 이름은 그 회사 문서에서) */
  modelExample: string;
}

export const OPENAI_PRESETS: OpenAiPreset[] = [
  { id: "xai", label: "xAI Grok", baseUrl: "https://api.x.ai/v1", keyName: KEYCHAIN_NAMES.xaiApiKey, modelExample: "grok-4" },
  { id: "openai", label: "OpenAI", baseUrl: "https://api.openai.com/v1", keyName: KEYCHAIN_NAMES.openaiApiKey, modelExample: "gpt-5" },
  { id: "openrouter", label: "OpenRouter", baseUrl: "https://openrouter.ai/api/v1", keyName: KEYCHAIN_NAMES.openrouter, modelExample: "x-ai/grok-4" },
  { id: "custom", label: "직접 주소", baseUrl: "", keyName: KEYCHAIN_NAMES.llmApiKey, modelExample: "" }, // i18n-ignore: 화면 글은 brain/service.ts 가 coreApi 열쇠로 낸다
];

export const openAiPreset = (id: string | undefined): OpenAiPreset | undefined => OPENAI_PRESETS.find((p) => p.id === id);

/** CLI 한 번 부를 때 넘기는 것 */
export interface CliCall {
  system: string;
  prompt: string;
  model?: string;
  /** JSON 답이 필요할 때 */
  schema?: Record<string, unknown>;
  /** MCP 설정 파일 경로(그 CLI 가 MCP 를 받고 OTTO MCP 토큰이 있을 때만) */
  mcpConfigFile?: string;
}

/** 실행 파일 · 인자 · 표준입력 */
export interface CliInvocation {
  bin: string;
  args: string[];
  stdin: string;
}

export interface CliPreset {
  id: "claude" | "opencode" | "custom";
  label: string;
  /** 설치 확인할 실행 파일 이름(custom 은 고름의 command[0]) */
  bin: string;
  /** OTTO MCP 를 붙일 수 있나 */
  mcp: boolean;
  /** 화면에 보일 말(도구가 왜 없는지 등) */
  note: string;
  /** 부를 모양. custom 은 command 를 받는다 */
  build(c: CliCall, command?: string[]): CliInvocation;
  /** 표준출력 → { text, json? } */
  parse(stdout: string): { text: string; json?: unknown; isError?: boolean };
}

/** 묻는 글 앞에 지시를 붙인다(시스템 지시 깃발이 없는 CLI) */
export const withSystem = (system: string, prompt: string) => (system.trim() ? `<system>\n${system}\n</system>\n\n${prompt}` : prompt);

/** 시스템 지시 깃발이 없는 길에 JSON 모양을 글로 알린다 */
export const schemaHint = (schema: Record<string, unknown>) =>
  // i18n-ignore — 모델 지시문
  `\n\n답은 다음 JSON Schema 에 맞는 JSON 객체 하나로만 낸다(설명·울타리 없이):\n${JSON.stringify(schema)}`;

/**
 * claude -p: Agent SDK 가 CLI 에 넘기는 깃발과 같은 것만(SDK 0.3.300 sdk.mjs 에서 확인 — --tools "" · --setting-sources "" · --json-schema · --mcp-config).
 * --output-format json 은 결과 하나(result·is_error·structured_output). 묻는 글은 표준입력(인자에 싣지 않음 — ps 에 안 보이게).
 * 로그인은 그 CLI 자신의 것(사용자 ~/.claude) — 구독 그대로.
 */
const claudePreset: CliPreset = {
  id: "claude",
  label: "Claude Code(claude -p)",
  bin: "claude",
  mcp: true,
  note: "도구는 OTTO MCP 읽기 도구(자막·대화·할 일·기록 읽기)만. 로그인은 claude 자신의 것.", // i18n-ignore: 화면 글은 brain/service.ts 가 coreApi 열쇠로 낸다
  build(c) {
    const args = ["-p", "--output-format", "json", "--system-prompt", c.system, "--tools", "", "--setting-sources", "", "--strict-mcp-config", "--no-session-persistence"];
    if (c.model) args.push("--model", c.model);
    if (c.schema) args.push("--json-schema", JSON.stringify(c.schema));
    if (c.mcpConfigFile) args.push("--mcp-config", c.mcpConfigFile, "--allowedTools", "mcp__otto");
    return { bin: "claude", args, stdin: c.prompt };
  },
  parse(stdout) {
    const j = lastJsonObject(stdout);
    if (!j) return { text: stdout.trim(), isError: true };
    const text = typeof j.result === "string" ? j.result : "";
    return { text, ...(j.structured_output !== undefined ? { json: j.structured_output } : {}), ...(j.is_error === true ? { isError: true } : {}) };
  },
};

/**
 * opencode run: --help(2.2.5)에 시스템 지시·MCP 설정 깃발이 없다 → 지시는 묻는 글 앞에, 도구 없음.
 * 메시지는 인자로만 받는다(표준입력 받음은 --help 에 없음). --format default 의 출력이 답 글만인지는 실측 안 함(가설 — open-items).
 */
const opencodePreset: CliPreset = {
  id: "opencode",
  label: "opencode(opencode run)",
  bin: "opencode",
  mcp: false,
  note: "도구 없음(opencode run 에 MCP 설정 깃발이 없음). 묻는 글이 명령 인자로 넘어간다.", // i18n-ignore: 화면 글은 brain/service.ts 가 coreApi 열쇠로 낸다
  build(c) {
    const args = ["run", "--format", "default"];
    if (c.model) args.push("--model", c.model);
    args.push(withSystem(c.system, c.prompt + (c.schema ? schemaHint(c.schema) : "")));
    return { bin: "opencode", args, stdin: "" };
  },
  parse: (stdout) => ({ text: stdout.trim() }),
};

/** 직접 명령: command[0] 실행, 나머지 인자, 지시+묻는 글은 표준입력, 표준출력이 답 */
const customPreset: CliPreset = {
  id: "custom",
  label: "직접 명령", // i18n-ignore: 화면 글은 brain/service.ts 가 coreApi 열쇠로 낸다
  bin: "",
  mcp: false,
  note: "도구 없음. 지시와 묻는 글을 표준입력으로 넘기고 표준출력을 답으로 쓴다.", // i18n-ignore: 화면 글은 brain/service.ts 가 coreApi 열쇠로 낸다
  build(c, command) {
    const [bin, ...rest] = command ?? [];
    if (!bin) throw new Error(tr("coreApi.brainCommandEmpty"));
    return { bin, args: rest, stdin: withSystem(c.system, c.prompt + (c.schema ? schemaHint(c.schema) : "")) };
  },
  parse: (stdout) => ({ text: stdout.trim() }),
};

export const CLI_PRESETS: CliPreset[] = [claudePreset, opencodePreset, customPreset];

export const cliPreset = (id: string | undefined): CliPreset | undefined => CLI_PRESETS.find((p) => p.id === id);

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** 출력에서 마지막 JSON 객체 줄(또는 전체) */
function lastJsonObject(out: string): Record<string, unknown> | null {
  const t = out.trim();
  try {
    const v: unknown = JSON.parse(t);
    if (isObj(v)) return v;
  } catch {
    // 여러 줄이면 아래에서 줄마다
  }
  for (const line of t.split("\n").reverse()) {
    const s = line.trim();
    if (!s.startsWith("{")) continue;
    try {
      const v: unknown = JSON.parse(s);
      if (isObj(v)) return v;
    } catch {
      // 다음 줄
    }
  }
  return null;
}

/** 답 글에서 JSON 객체 꺼내기(울타리·앞뒤 말 허용). 못 읽으면 null */
export function jsonObjectFrom(t: string): Record<string, unknown> | null {
  const s = t.indexOf("{");
  const e = t.lastIndexOf("}");
  if (s < 0 || e <= s) return null;
  try {
    const v: unknown = JSON.parse(t.slice(s, e + 1));
    return isObj(v) ? v : null;
  } catch {
    return null;
  }
}
