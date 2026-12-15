// 코딩 에이전트 살피기(O-55): 표(@otto/shared agents.ts)의 에이전트마다 이 맥에 깔렸나·판·로그인 여부.
// 읽기만 한다 — 판(`--version` 등)과 로그인 확인 명령(모델을 부르지 않는 것: `claude auth status --json`·`agy login --status`·`codex login status`).
// 확인할 길이 없는 에이전트(opencode·gemini·grok·cursor)는 「모름」. 입력을 닫아 로그인 창을 기다리느라 멈추지 않게 하고, 명령마다 시간 상한.
// launchd 로 뜬 relay 는 PATH 가 짧아(claude-install.ts) /opt/homebrew/bin·/usr/local/bin·~/.local/bin 을 더해 찾는다(agy·claude 네이티브 설치는 ~/.local/bin).
import { execFile } from "node:child_process";
import { accessSync, constants, statSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { AGENTS, cleanVersion, type AgentLogin, type AgentProbe, type AgentSpec } from "@otto/shared";
import { PATH_EXTRA } from "./claude-install.ts";

/** 실행 결과: 끝 코드(시간 초과·실행 실패는 null)와 표준 출력 */
export interface ProbeRun {
  code: number | null;
  stdout: string;
}

export interface ProbeDeps {
  /** 실행 파일 경로를 찾는다(없으면 null) */
  which(bin: string): string | null;
  run(file: string, args: readonly string[], timeoutMs: number): Promise<ProbeRun>;
}

/** 찾을 폴더: 지금 PATH + 늘 더하는 곳(앞의 것이 먼저) */
export function searchDirs(envPath: string | undefined, home: string): string[] {
  const dirs = [...(envPath ?? "").split(":"), ...PATH_EXTRA, path.join(home, ".local", "bin")].filter((d) => d && path.isAbsolute(d));
  return [...new Set(dirs)];
}

/** 폴더들에서 실행할 수 있는 파일을 찾는다(isExec 는 시험에서 바꾼다) */
export function findBin(bin: string, dirs: readonly string[], isExec: (p: string) => boolean): string | null {
  if (!/^[a-z0-9][a-z0-9._-]*$/i.test(bin)) return null;
  for (const d of dirs) {
    const p = path.join(d, bin);
    if (isExec(p)) return p;
  }
  return null;
}

function isExecFile(p: string): boolean {
  try {
    if (!statSync(p).isFile()) return false;
    accessSync(p, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

/** `claude auth status --json` 출력 → 로그인 여부(loggedIn 만 본다 — 메일·조직 같은 칸은 읽지도 보내지도 않는다) */
export function parseClaudeAuth(r: ProbeRun): AgentLogin {
  try {
    const j = JSON.parse(r.stdout) as { loggedIn?: unknown };
    if (typeof j?.loggedIn === "boolean") return j.loggedIn ? "yes" : "no";
  } catch {
    // JSON 이 아니면 끝 코드로(문서: 로그인돼 있으면 0, 아니면 1)
  }
  return r.code === 0 ? "yes" : r.code === 1 ? "no" : "unknown";
}

/** 끝 코드 → 로그인 여부(0 됨 · 1 안 됨 · 그 밖은 모름 — 시간 초과·모르는 오류를 「로그인 필요」로 잘못 알리지 않게) */
export const exitLogin = (r: ProbeRun): AgentLogin => (r.code === 0 ? "yes" : r.code === 1 ? "no" : "unknown");

export async function probeAgent(spec: AgentSpec, d: ProbeDeps): Promise<AgentProbe> {
  let file: string | null = null;
  for (const b of spec.bins) {
    file = d.which(b);
    if (file) break;
  }
  if (!file) return { id: spec.id, installed: false, version: null, login: "unknown" };
  const [ver, login] = await Promise.all([
    d.run(file, spec.versionArgs, 15_000).then(
      (r) => (r.code === 0 ? cleanVersion(r.stdout.match(/\d+\.\d+\.\d+/)?.[0]) : null),
      () => null,
    ),
    loginOf(spec, file, d),
  ]);
  return { id: spec.id, installed: true, version: ver, login };
}

async function loginOf(spec: AgentSpec, file: string, d: ProbeDeps): Promise<AgentLogin> {
  const c = spec.login;
  try {
    if (c.kind === "claude-auth") return parseClaudeAuth(await d.run(file, ["auth", "status", "--json"], 20_000));
    if (c.kind === "exit-code") return exitLogin(await d.run(file, c.args, 20_000));
  } catch {
    // 실행 실패는 모름
  }
  return "unknown";
}

/** 표의 모든 에이전트를 함께 살핀다 */
export function probeAll(d: ProbeDeps, specs: readonly AgentSpec[] = AGENTS): Promise<AgentProbe[]> {
  return Promise.all(specs.map((s) => probeAgent(s, d)));
}

/** 실제 실행기(셸 없이, 입력 닫음, 출력 1MB 상한) */
export function realProbeDeps(env: NodeJS.ProcessEnv = process.env, home = os.homedir()): ProbeDeps {
  const dirs = searchDirs(env.PATH, home);
  const childEnv = { ...env, PATH: dirs.join(":") };
  return {
    which: (bin) => findBin(bin, dirs, isExecFile),
    run: (file, args, timeoutMs) =>
      new Promise((resolve) => {
        const c = execFile(file, [...args], { cwd: os.tmpdir(), env: childEnv, timeout: timeoutMs, maxBuffer: 1024 * 1024 }, (e, stdout) => {
          const code = e ? (typeof (e as { code?: unknown }).code === "number" && !(e as { killed?: boolean }).killed ? ((e as { code: number }).code) : null) : 0;
          resolve({ code, stdout: String(stdout ?? "") });
        });
        c.stdin?.end();
      }),
  };
}
