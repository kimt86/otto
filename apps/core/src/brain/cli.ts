// CLI 제공자(O-51 ①): 설치된 CLI 에이전트를 headless 로 한 번씩 부른다(claude -p · opencode run · 직접 명령 — presets.ts).
// API 열쇠 없이 그 CLI 의 로그인(구독) 그대로 쓴다. 도구는 MCP 를 받는 CLI 에만 OTTO MCP(/mcp, 읽기 도구)를 붙인다.
// 하위 프로세스 환경: 사용자 환경을 넘기되 OTTO 의 Claude 토큰(CLAUDE_CODE_OAUTH_TOKEN)·CLAUDE_CONFIG_DIR 은 빼서 CLI 자신의 로그인을 쓰게 한다.
// 시험은 spawn 을 갈아 끼운다 — 진짜 CLI 를 띄우지 않는다.
import { spawn as nodeSpawn } from "node:child_process";
import { accessSync, constants } from "node:fs";
import path from "node:path";
import { isLimitText, ModelError } from "../agent/ask.ts";
import { jsonObjectFrom, type CliCall, type CliPreset } from "./presets.ts";
import type { AskJsonRequest, AskRequest, ModelProvider } from "./types.ts";
import { t } from "../i18n.ts";

export interface SpawnResult {
  code: number | null;
  stdout: string;
  stderr: string;
}

export type SpawnFn = (bin: string, args: string[], o: { stdin: string; timeoutMs: number; env: Record<string, string | undefined>; cwd: string; signal?: AbortSignal }) => Promise<SpawnResult>;

const OUT_MAX = 4 * 1024 * 1024;

/** 기본 spawn: 표준입력을 넣고 끝날 때까지 모은다. 시간이 넘거나 중단되면 SIGTERM */
export const defaultSpawn: SpawnFn = (bin, args, o) =>
  new Promise((resolve, reject) => {
    const p = nodeSpawn(bin, args, { cwd: o.cwd, env: o.env as NodeJS.ProcessEnv, stdio: ["pipe", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    let killed: string | null = null;
    const kill = (why: string) => {
      killed = why;
      p.kill("SIGTERM");
    };
    const timer = setTimeout(() => kill(t("coreApi.timedOut")), o.timeoutMs);
    const onAbort = () => kill(t("coreApi.aborted"));
    o.signal?.addEventListener("abort", onAbort);
    p.stdout.on("data", (d: Buffer) => {
      if (stdout.length < OUT_MAX) stdout += d.toString("utf8");
    });
    p.stderr.on("data", (d: Buffer) => {
      if (stderr.length < 64 * 1024) stderr += d.toString("utf8");
    });
    p.on("error", (e) => {
      clearTimeout(timer);
      o.signal?.removeEventListener("abort", onAbort);
      reject(e);
    });
    p.on("close", (code) => {
      clearTimeout(timer);
      o.signal?.removeEventListener("abort", onAbort);
      if (killed) reject(new Error(killed));
      else resolve({ code, stdout, stderr });
    });
    p.stdin.on("error", () => {
      /* 일찍 끝난 프로세스 — close 에서 다룬다 */
    });
    p.stdin.end(o.stdin);
  });

/** PATH 에서 실행 파일 찾기(프로세스를 띄우지 않음). 절대 경로면 그 파일만 */
export function findOnPath(bin: string, pathEnv: string | undefined = process.env.PATH, canExec: (p: string) => boolean = isExecutable): string | null {
  if (!bin) return null;
  if (bin.includes("/")) return canExec(bin) ? bin : null;
  for (const dir of (pathEnv ?? "").split(path.delimiter)) {
    if (!dir) continue;
    const p = path.join(dir, bin);
    if (canExec(p)) return p;
  }
  return null;
}

function isExecutable(p: string): boolean {
  try {
    accessSync(p, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

/** CLI 에 넘길 환경: OTTO 의 Claude 열쇠·설정 폴더는 뺀다(그 CLI 자신의 로그인) */
export function cliEnv(base: NodeJS.ProcessEnv = process.env): Record<string, string | undefined> {
  const { CLAUDE_CODE_OAUTH_TOKEN: _t, CLAUDE_CONFIG_DIR: _c, ANTHROPIC_API_KEY: _a, ...rest } = base;
  return { ...rest };
}

export interface CliOptions {
  preset: CliPreset;
  model?: string;
  /** custom 명령 */
  command?: string[];
  cwd: string;
  /** MCP 설정 파일(있으면 그 경로) — 부를 때마다(토큰이 없으면 null) */
  mcpConfig?: () => Promise<string | null>;
  spawn?: SpawnFn;
  env?: () => Record<string, string | undefined>;
  timeoutMs?: number;
}

const DEFAULT_TIMEOUT_MS = 120_000;

export class CliProvider implements ModelProvider {
  readonly id = "cli" as const;
  readonly label: string;
  private readonly o: CliOptions;

  constructor(o: CliOptions) {
    this.o = o;
    this.label = `${o.preset.label}${o.model ? ` · ${o.model}` : ""}`;
  }

  /** 도구(OTTO MCP)를 붙일 수 있나 */
  get tools(): boolean {
    return this.o.preset.mcp && !!this.o.mcpConfig;
  }

  async ask(req: AskRequest): Promise<string> {
    return (await this.run({ system: req.system, prompt: req.prompt }, req.timeoutMs)).text;
  }

  async askJson(req: AskJsonRequest): Promise<unknown> {
    const r = await this.run({ system: req.system, prompt: req.prompt, schema: req.schema }, req.timeoutMs);
    const isObj = typeof r.json === "object" && r.json !== null && !Array.isArray(r.json);
    return isObj ? r.json : jsonObjectFrom(r.text);
  }

  /** 한 번 부르기. withTools 면 MCP 설정을 붙인다(대화 길) */
  async run(c: Omit<CliCall, "model" | "mcpConfigFile">, timeoutMs?: number, o: { withTools?: boolean; signal?: AbortSignal } = {}): Promise<{ text: string; json?: unknown }> {
    const mcpConfigFile = o.withTools && this.tools ? ((await this.o.mcpConfig!()) ?? undefined) : undefined;
    const inv = this.o.preset.build({ ...c, ...(this.o.model ? { model: this.o.model } : {}), ...(mcpConfigFile ? { mcpConfigFile } : {}) }, this.o.command);
    const sp = this.o.spawn ?? defaultSpawn;
    const r = await sp(inv.bin, inv.args, {
      stdin: inv.stdin,
      timeoutMs: timeoutMs ?? this.o.timeoutMs ?? DEFAULT_TIMEOUT_MS,
      env: this.o.env ? this.o.env() : cliEnv(),
      cwd: this.o.cwd,
      ...(o.signal ? { signal: o.signal } : {}),
    });
    const parsed = this.o.preset.parse(r.stdout);
    if (r.code !== 0 || parsed.isError) {
      const msg = (parsed.isError && parsed.text) || r.stderr.trim() || parsed.text || t("coreApi.exitCode", { code: String(r.code) });
      throw new ModelError(`${this.o.preset.label}: ${msg}`, isLimitText(msg));
    }
    return { text: parsed.text, ...(parsed.json !== undefined ? { json: parsed.json } : {}) };
  }
}
