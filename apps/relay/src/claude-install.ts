// Claude Code 설치 판(2026-11-12 세션 업데이트): 이 호스트의 `claude --version`, npm 최신판, 설치 방식, 그리고 올리기.
// 설치 방식은 실제 경로로 본다: `claude` 가 npm 전역 prefix 의 lib/node_modules/@anthropic-ai/claude-code 안을 가리키면 npm-global(이 맥: /opt/homebrew).
// 그 밖(네이티브 설치 등)은 way null — 올리기는 거절하고 판만 알린다. 올리기는 `npm install -g @anthropic-ai/claude-code@latest`(사용자가 앱에서 누른 것이 승인).
// launchd 로 뜬 relay 는 PATH 가 /usr/bin:/bin 뿐이라(실측) /opt/homebrew/bin·/usr/local/bin 을 앞에 더한다.
import { execFile } from "node:child_process";
import { realpathSync } from "node:fs";
import path from "node:path";
import { cleanVersion } from "@otto/shared";

export interface InstallInfo {
  installed: string | null;
  latest: string | null;
  way: "npm-global" | null;
}

export interface InstallRunner {
  run(cmd: string, args: string[], timeoutMs: number): Promise<string>;
}

export const PATH_EXTRA = ["/opt/homebrew/bin", "/usr/local/bin"];

export function execRunner(): InstallRunner {
  const env = { ...process.env, PATH: [...PATH_EXTRA, ...(process.env.PATH ?? "").split(":")].filter(Boolean).join(":") };
  return {
    run: (cmd, args, timeoutMs) =>
      new Promise((resolve, reject) => {
        execFile(cmd, args, { env, timeout: timeoutMs, maxBuffer: 4 * 1024 * 1024 }, (err, stdout, stderr) => {
          if (err) reject(new Error(`${cmd} ${args.join(" ")}: ${(stderr || err.message).toString().trim().slice(0, 300)}`));
          else resolve(stdout.toString());
        });
      }),
  };
}

export class ClaudeInstall {
  private readonly r: InstallRunner;
  private readonly realpath: (p: string) => string;
  constructor(r: InstallRunner = execRunner(), realpath: (p: string) => string = (p) => realpathSync(p)) {
    this.r = r;
    this.realpath = realpath;
  }

  /** 설치된 판(`claude --version`), 모르면 null */
  async installed(): Promise<string | null> {
    try {
      return cleanVersion(await this.r.run("claude", ["--version"], 15_000));
    } catch {
      return null;
    }
  }

  /** npm 최신판(네트워크 — 못 읽으면 null) */
  async latest(): Promise<string | null> {
    try {
      return cleanVersion(await this.r.run("npm", ["view", "@anthropic-ai/claude-code", "version"], 25_000));
    } catch {
      return null;
    }
  }

  /** 설치 방식: npm 전역이면 "npm-global", 아니면 null */
  async way(): Promise<"npm-global" | null> {
    try {
      const which = (await this.r.run("sh", ["-c", "command -v claude"], 5_000)).trim();
      if (!which) return null;
      const real = this.realpath(which);
      const prefix = (await this.r.run("npm", ["prefix", "-g"], 15_000)).trim();
      const inside = path.join(this.realpath(prefix), "lib", "node_modules", "@anthropic-ai", "claude-code") + path.sep;
      return real.startsWith(inside) ? "npm-global" : null;
    } catch {
      return null;
    }
  }

  async info(): Promise<InstallInfo> {
    const [installed, latest, way] = await Promise.all([this.installed(), this.latest(), this.way()]);
    return { installed, latest, way };
  }

  /**
   * info() 를 읽되, 설치 판을 못 읽었으면 조금 뒤 다시 읽는다(tries 번까지).
   * Claude Code 가 올라가는 몇 초 동안은 실행 파일이 잠깐 없어 `claude --version` 이 실패한다(2026-11-14 실측: 그때 한 번 읽은 값이
   * 「모름」으로 6시간 남아 앱의 「재시작」 단추가 사라졌다). 끝까지 못 읽으면 모르는 채로 돌려준다.
   */
  async infoSettled(tries = 4, waitMs = 20_000, sleep: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms))): Promise<InstallInfo> {
    let i = await this.info();
    for (let n = 1; n < tries && i.installed === null; n++) {
      await sleep(waitMs);
      i = await this.info();
    }
    return i;
  }

  /** 설치 판 올리기(npm 전역일 때만). 돌아오는 값은 올린 뒤 판 */
  async update(): Promise<string | null> {
    if ((await this.way()) !== "npm-global") throw new Error("이 호스트의 Claude Code 는 npm 전역 설치가 아니라 앱에서 올리지 못합니다(터미널에서 올려 주세요)");
    await this.r.run("npm", ["install", "-g", "@anthropic-ai/claude-code@latest", "--no-audit", "--no-fund", "--loglevel=error"], 240_000);
    return this.installed();
  }
}
