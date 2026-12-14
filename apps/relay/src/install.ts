// otto-relay 설치·해제 (맥 전용 — 모모 install.ts 에서 고쳐 옴, U07).
//   pnpm relay:install <호스트 이름> [--home DIR] [--load]   토큰을 화면에 안 보이게 받아 Keychain·설정·hook·plist 를 쓴다
//   pnpm relay:hooks [--home DIR]                            relay 를 고친 뒤 settings.json 의 relay hook 만 새로 쓴다(토큰은 그대로)
//   pnpm relay:uninstall [--home DIR] [--load]               모두 원래대로(settings.json 은 백업 후 relay hook 만 뺀다)
//
// 모모와 다른 점:
//   - 기본은 파일만 쓴다: <HOME>/.otto-relay/config.json, <HOME>/.claude/settings.json(hook·상태줄 중계),
//     <HOME>/Library/LaunchAgents/com.akadia.otto-relay.plist. launchd 등록·시작·내리기는 --load 를 줄 때만
//     (아래 「허용」 주석 구간 한 곳 — apps/core/src/repo-rules.test.ts 가 저장소 전체를 grep 으로 지킨다).
//   - 대상 HOME 은 --home 인자 > OTTO_INSTALL_HOME > 실제 HOME. relay 폴더는 OTTO_RELAY_DIR 이 있으면 그것.
//   - 바깥 명령(security·plutil·launchd)과 파일 쓰기는 주입식 — 시험은 임시 HOME 과 가짜 실행기로만 돈다.
//     에이전트는 실제 HOME 에서 이 스크립트를 실행하지 않는다(~/.claude/settings.json·~/Library/LaunchAgents 를 건드림).
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { CoreToRelay, HostName, RELAY_PROTOCOL } from "@otto/shared";
import { DEFAULTS, PERMISSION_HOOK_TIMEOUT_S, RelayConfig } from "./config.ts";
import { addRelayHooks, hookUrl, removeRelayHooks, type Settings } from "./settings-hooks.ts";
import { addStatusTee, removeStatusTee, teeCommand, teeScript, type StatusLine } from "./statusline-tee.ts";
import { bootLanguage, t as tr } from "./i18n.ts";

export const LABEL = "com.akadia.otto-relay";
export const KEYCHAIN_SERVICE = "otto-relay-token";
export const KEYCHAIN_ACCOUNT = "otto";
const REPO = path.resolve(import.meta.dirname, "../../..");

/** 바깥 명령 실행기. 결과 status 0 이 성공 */
export type Runner = (cmd: string, args: string[], opts?: { input?: string }) => { status: number | null; stderr?: string };

/** 파일 쓰기(시험은 이것을 감싸 모든 쓰기가 임시 HOME 안인지 본다) */
export type FileOps = {
  write(file: string, data: string, mode?: number): void;
  mkdir(dir: string, mode?: number): void;
  copy(from: string, to: string): void;
  remove(p: string): void;
};

export const realFiles: FileOps = {
  write: (f, d, mode) => writeFileSync(f, d, mode === undefined ? undefined : { mode }),
  mkdir: (d, mode) => void mkdirSync(d, { recursive: true, ...(mode === undefined ? {} : { mode }) }),
  copy: (a, b) => copyFileSync(a, b),
  remove: (p) => rmSync(p, { recursive: true, force: true }),
};

export const realRunner: Runner = (cmd, args, opts) => {
  const r = spawnSync(cmd, args, { input: opts?.input, stdio: [opts?.input === undefined ? "ignore" : "pipe", "ignore", "pipe"] });
  return { status: r.status, stderr: r.stderr?.toString() ?? "" };
};

export type InstallCtx = {
  home: string;
  relayDir: string;
  repo: string;
  uid: number;
  /** security·plutil 등 */
  exec: Runner;
  /** launchd 에만 쓰는 실행기 — --load 일 때만 불린다 */
  launchd: Runner;
  files: FileOps;
  log: (m: string) => void;
  now: () => Date;
};

export type Paths = { plist: string; settingsFile: string; logsDir: string; config: string; teeScript: string; originalJson: string; originalCmd: string };

export function pathsFor(ctx: Pick<InstallCtx, "home" | "relayDir">): Paths {
  return {
    plist: path.join(ctx.home, "Library/LaunchAgents", `${LABEL}.plist`),
    settingsFile: path.join(ctx.home, ".claude/settings.json"),
    logsDir: path.join(ctx.home, "Library/Logs/otto"),
    config: path.join(ctx.relayDir, "config.json"),
    teeScript: path.join(ctx.relayDir, "statusline-tee.sh"),
    originalJson: path.join(ctx.relayDir, "statusline-original.json"),
    originalCmd: path.join(ctx.relayDir, "statusline-original.cmd"),
  };
}

export class InstallError extends Error {}

/** 명령줄 → 할 일. 대상 HOME 은 --home > OTTO_INSTALL_HOME > 실제 HOME */
export function parseArgs(argv: string[], env: NodeJS.ProcessEnv = process.env, realHome = os.homedir()) {
  const rest: string[] = [];
  let home: string | undefined;
  let load = false;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === "--load") load = true;
    else if (a === "--home") home = argv[++i];
    else if (a.startsWith("--home=")) home = a.slice("--home=".length);
    else if (a.startsWith("--")) throw new InstallError(tr("relay.cliUnknownOption", { option: a }));
    else rest.push(a);
  }
  if (home === "") throw new InstallError(tr("relay.cliEmptyHome"));
  const targetHome = path.resolve(home ?? (env.OTTO_INSTALL_HOME || realHome));
  const relayDir = env.OTTO_RELAY_DIR ? path.resolve(env.OTTO_RELAY_DIR) : path.join(targetHome, ".otto-relay");
  const [cmd, host] = rest;
  return { cmd, host, home: targetHome, relayDir, load };
}

function readSettings(p: Paths): Settings {
  return existsSync(p.settingsFile) ? (JSON.parse(readFileSync(p.settingsFile, "utf8")) as Settings) : {};
}

function writeSettings(ctx: InstallCtx, p: Paths, next: Settings): void {
  if (existsSync(p.settingsFile)) {
    const backup = `${p.settingsFile}.otto-backup-${ctx.now().toISOString().replace(/[:.]/g, "-")}`;
    ctx.files.copy(p.settingsFile, backup);
    ctx.log(`  settings.json 백업: ${backup}`);
  }
  ctx.files.mkdir(path.dirname(p.settingsFile));
  ctx.files.write(p.settingsFile, `${JSON.stringify(next, null, 2)}\n`);
}

/** 상태줄 중계를 넣은 설정. 중계 스크립트와 원래 설정 보관본도 쓴다. */
function withStatusTee(ctx: InstallCtx, p: Paths, s: Settings): Settings {
  ctx.files.mkdir(ctx.relayDir, 0o700);
  ctx.files.write(p.teeScript, teeScript(ctx.relayDir), 0o700);
  const { next, original } = addStatusTee(s as Settings & { statusLine?: StatusLine }, teeCommand(ctx.relayDir, ctx.home));
  if (original !== undefined) {
    ctx.files.write(p.originalJson, `${JSON.stringify(original)}\n`, 0o600);
    ctx.files.write(p.originalCmd, original?.type === "command" && typeof original.command === "string" ? original.command : "", 0o600);
  }
  return next;
}

function withoutStatusTee(ctx: InstallCtx, p: Paths, s: Settings): Settings {
  let original: StatusLine | null = null;
  try {
    original = JSON.parse(readFileSync(p.originalJson, "utf8")) as StatusLine | null;
  } catch {
    // 보관본이 없으면 상태줄 설정을 지운다(중계일 때만)
  }
  return removeStatusTee(s as Settings & { statusLine?: StatusLine }, original, teeCommand(ctx.relayDir, ctx.home));
}

/** plist 템플릿 → 대상 HOME 의 LaunchAgents 에 파일로만 쓴다 */
export function plistText(repo: string, home: string): string {
  const tpl = readFileSync(path.join(repo, `scripts/launchd/${LABEL}.plist.template`), "utf8");
  return tpl.replaceAll("__REPO__", repo).replaceAll("__HOME__", home);
}

// launchctl 허용 시작 — 저장소에서 launchd 를 부르는 곳은 이 구간 하나뿐(옵션을 명시한 install·uninstall 만 부른다)
export const LAUNCHD_TOOL = "launchctl";
/** launchd 에 서비스를 올리거나(load) 내린다(unload). --load 를 명시했을 때만 불린다 */
export function applyLaunchd(ctx: InstallCtx, action: "load" | "unload", plist: string): void {
  const domain = `gui/${ctx.uid}`;
  const run = (...args: string[]) => ctx.launchd(LAUNCHD_TOOL, args);
  run("bootout", `${domain}/${LABEL}`);
  if (action === "unload") return;
  // bootout 은 비동기 — 이전 서비스가 내려가기 전에 bootstrap 하면 실패한다
  for (let i = 0; i < 50 && run("print", `${domain}/${LABEL}`).status === 0; i++) spawnSync("sleep", ["0.1"]);
  run("bootstrap", domain, plist);
  run("kickstart", "-k", `${domain}/${LABEL}`);
}
// launchctl 허용 끝

/** 다시 설치해도 남길 값: Remote Control 을 켜 둘 프로젝트(O-54) */
function keptProjects(file: string): Pick<RelayConfig, "remoteControlProjects"> {
  try {
    const v = RelayConfig.pick({ remoteControlProjects: true }).parse(JSON.parse(readFileSync(file, "utf8")));
    return v.remoteControlProjects ? { remoteControlProjects: v.remoteControlProjects } : {};
  } catch {
    return {};
  }
}

export type InstallOptions = { host: string; token: string; load: boolean; verify?: (url: string, host: string, token: string) => Promise<void> };

export async function install(ctx: InstallCtx, o: InstallOptions): Promise<void> {
  if (!HostName.safeParse(o.host).success) throw new InstallError(tr("relay.cliBadHost"));
  if (o.token.length < 32) throw new InstallError(tr("relay.cliTokenShort"));
  // 값이 프로세스 인자에 보이지 않게 security -i 의 표준입력으로 넣는다(토큰은 base64url 이라 따옴표 문제 없음)
  if (!/^[A-Za-z0-9_-]+$/.test(o.token)) throw new InstallError(tr("relay.cliTokenShape"));
  const p = pathsFor(ctx);

  const cfg: RelayConfig = { host: o.host, coreUrl: DEFAULTS.coreUrl, hookPort: DEFAULTS.hookPort, holdSeconds: DEFAULTS.holdSeconds, ...keptProjects(p.config) };
  ctx.log(`1/4 토큰 확인 (${cfg.coreUrl})`);
  await (o.verify ?? verify)(cfg.coreUrl, o.host, o.token).catch((e: Error) => {
    throw new InstallError(e.message);
  });

  ctx.log(`2/4 Keychain(${KEYCHAIN_SERVICE})·설정 저장`);
  const r = ctx.exec("security", ["-i"], { input: `add-generic-password -U -s ${KEYCHAIN_SERVICE} -a ${KEYCHAIN_ACCOUNT} -w ${o.token}\n` });
  if (r.status !== 0) throw new InstallError(tr("relay.cliKeychainFailed", { error: r.stderr ?? "" }));
  ctx.files.mkdir(ctx.relayDir, 0o700);
  ctx.files.write(p.config, `${JSON.stringify(cfg, null, 2)}\n`, 0o600);

  ctx.log(`3/4 Claude Code hook 추가 (${p.settingsFile})`);
  writeSettings(ctx, p, withStatusTee(ctx, p, addRelayHooks(readSettings(p), hookUrl(cfg.hookPort), PERMISSION_HOOK_TIMEOUT_S)));

  ctx.log(`4/4 LaunchAgent 파일 (${p.plist})`);
  ctx.files.mkdir(p.logsDir);
  ctx.files.mkdir(path.dirname(p.plist));
  ctx.files.write(p.plist, plistText(ctx.repo, ctx.home));
  if (ctx.exec("plutil", ["-lint", p.plist]).status !== 0) throw new InstallError(tr("relay.cliBadPlist", { path: p.plist }));
  if (o.load) {
    applyLaunchd(ctx, "load", p.plist);
    ctx.log(`✓ 설치하고 서비스를 띄움: ${o.host} (로그: ${p.logsDir}/relay.log)`);
  } else {
    ctx.log(`✓ 파일만 씀: ${o.host}. 서비스는 띄우지 않았습니다 — 바꿔치기 날 docs/cutover.md 대로 --load 를 주어 다시 실행`);
  }
  ctx.log("  이미 열려 있는 Claude Code 세션도 바뀐 hook 설정을 스스로 다시 읽습니다(다음 프롬프트부터).");
}

export function refreshHooks(ctx: InstallCtx): "updated" | "same" {
  const p = pathsFor(ctx);
  let cfg: RelayConfig;
  try {
    cfg = JSON.parse(readFileSync(p.config, "utf8")) as RelayConfig;
  } catch {
    throw new InstallError(tr("relay.cliNotInstalled"));
  }
  const before = readSettings(p);
  const after = withStatusTee(ctx, p, addRelayHooks(before, hookUrl(cfg.hookPort), PERMISSION_HOOK_TIMEOUT_S));
  if (JSON.stringify(before) === JSON.stringify(after)) {
    ctx.log("✓ 이미 최신입니다");
    return "same";
  }
  writeSettings(ctx, p, after);
  ctx.log("✓ Claude Code hook·상태줄 중계를 새로 썼습니다. 이미 열려 있는 세션도 다음 프롬프트부터 반영됩니다.");
  return "updated";
}

export function uninstall(ctx: InstallCtx, o: { load: boolean }): void {
  const p = pathsFor(ctx);
  if (o.load) applyLaunchd(ctx, "unload", p.plist);
  ctx.files.remove(p.plist);
  ctx.log(o.load ? "서비스 내리고 plist 삭제" : "plist 삭제(서비스는 건드리지 않음 — 떠 있으면 --load 로 다시 실행)");
  let port: number = DEFAULTS.hookPort;
  try {
    port = (JSON.parse(readFileSync(p.config, "utf8")) as RelayConfig).hookPort;
  } catch {
    // 설정이 없으면 기본 포트의 hook 을 뺀다
  }
  const before = readSettings(p);
  const after = withoutStatusTee(ctx, p, removeRelayHooks(before, hookUrl(port)));
  if (JSON.stringify(before) !== JSON.stringify(after)) {
    writeSettings(ctx, p, after);
    ctx.log("Claude Code hook·상태줄 중계 제거(상태줄은 원래 설정으로)");
  }
  ctx.exec("security", ["delete-generic-password", "-s", KEYCHAIN_SERVICE, "-a", KEYCHAIN_ACCOUNT]);
  ctx.files.remove(ctx.relayDir);
  ctx.log(`Keychain 토큰·${ctx.relayDir} 삭제`);
  ctx.log("✓ 해제함. 웹앱 설정에서 이 호스트도 해제하세요.");
}

/** 설치 전에 토큰이 맞는지 core 에 직접 물어본다 */
async function verify(url: string, host: string, token: string): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const ws = new WebSocket(url);
    const timer = setTimeout(() => {
      ws.close();
      reject(new Error(tr("relay.cliCoreNoReply")));
    }, 5000);
    ws.addEventListener("open", () =>
      ws.send(JSON.stringify({ t: "hello", protocol: RELAY_PROTOCOL, host, token, version: "install-check", epoch: `install-${randomUUID()}` })),
    );
    ws.addEventListener("message", (e) => {
      const m = CoreToRelay.safeParse(JSON.parse(String(e.data)));
      if (m.success && m.data.t === "welcome") {
        clearTimeout(timer);
        ws.close(1000);
        resolve();
      }
    });
    ws.addEventListener("close", (e) => {
      clearTimeout(timer);
      reject(new Error(e.code === 4001 ? tr("relay.cliTokenRejected") : tr("relay.cliClosed", { code: e.code, reason: e.reason })));
    });
    ws.addEventListener("error", () => {
      // close 가 뒤따라 온다
    });
  });
}

function readToken(): Promise<string> {
  if (!process.stdin.isTTY) {
    return new Promise((resolve) => {
      let s = "";
      process.stdin.on("data", (d) => (s += d));
      process.stdin.on("end", () => resolve(s.trim()));
    });
  }
  // 터미널: 입력을 화면에 보이지 않게 받는다
  process.stdout.write(tr("relay.cliTokenPrompt"));
  return new Promise((resolve) => {
    let s = "";
    process.stdin.setRawMode(true);
    process.stdin.resume();
    process.stdin.on("data", (d) => {
      for (const ch of d.toString("utf8")) {
        if (ch === "\r" || ch === "\n") {
          process.stdin.setRawMode(false);
          process.stdin.pause();
          process.stdout.write("\n");
          resolve(s.trim());
          return;
        }
        if (ch === "\u0003") process.exit(130);
        if (ch === "\u007f") s = s.slice(0, -1);
        else s += ch;
      }
    });
  });
}

const USAGE = (): string => tr("relay.cliUsage");

async function main(argv: string[]): Promise<void> {
  // CLI 는 core 에 붙기 전이라 주인 언어를 모른다 — OTTO_LANGUAGE=en 이면 영어(O-51 ②-2b)
  bootLanguage();
  const a = parseArgs(argv);
  if (process.platform !== "darwin") throw new InstallError(tr("relay.cliMacOnly"));
  const ctx: InstallCtx = {
    home: a.home,
    relayDir: a.relayDir,
    repo: REPO,
    uid: process.getuid?.() ?? 501,
    exec: realRunner,
    launchd: realRunner,
    files: realFiles,
    log: (m) => console.log(m),
    now: () => new Date(),
  };
  console.log(`대상 HOME: ${ctx.home}${a.load ? " · launchd 에도 반영(--load)" : " · 파일만"}`);
  if (a.cmd === "install" && a.host) await install(ctx, { host: a.host, token: await readToken(), load: a.load });
  else if (a.cmd === "hooks") refreshHooks(ctx);
  else if (a.cmd === "uninstall") uninstall(ctx, { load: a.load });
  else throw new InstallError(USAGE());
}

if (import.meta.main) {
  await main(process.argv.slice(2)).catch((e: unknown) => {
    console.error(`✗ ${e instanceof Error ? e.message : String(e)}`);
    process.exit(1);
  });
}
