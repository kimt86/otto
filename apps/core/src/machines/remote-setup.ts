// 기기 쪽 설치 글 — 그 기기의 node 가 표준 입력으로 받아 돌린다(remote.ts 가 타입을 벗겨 보낸다). node 에 들어 있는 것만 쓴다.
// 파일로 남지 않고, 토큰이 든 요청도 명령줄이 아니라 이 글의 끝에 붙어 온다. 규칙은 docs/ref/own-terminal.md §4.
//
//   ~/.otto-remote/<판>/        relay·지킴이와 의존성(묶음 그대로)
//   ~/.otto-remote/current      지금 도는 판(링크). 감독은 이 이름만 부르므로 올릴 때 다시 등록하지 않아도 된다
//   ~/.otto-remote/node/<판>/   기기에 쓸 node 가 없을 때만 넣는 전용 node(node-dist.ts)
//   ~/.otto-remote/relay/       relay 설정·토큰(0600)·상태줄 중계
//   ~/Applications/OTTO 터미널.app   맥의 허락(문서·데스크탑…)이 붙는 앱. 이 맥에서 서명한 것을 그대로 옮긴다
//   ~/.otto-remote/state.json   무엇을 넣었는지. 넣기 전에 적는다 — 중간에 끊겨도 지우기가 빠뜨리지 않는다
// 순서: 옆 폴더(.new-…)에 풀고 해시·실행을 확인 → 이름 바꾸기 → 적기 → 설정·hook → 링크 → 감독. 다시 부르면 된 것은 건너뛴다.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { accessSync, chmodSync, constants, cpSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, readlinkSync, realpathSync, renameSync, rmdirSync, rmSync, statfsSync, statSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";

export interface SetupState {
  v: 1;
  machineId: string;
  host: string;
  /** hub 로 이어지는 이 기기의 포트 */
  port: number;
  hookPort: number;
  /** 켜기로 한 판 */
  version: string;
  /** 켜는 일이 끝까지 갔는가 */
  done: boolean;
  /** 우리가 만든 폴더·파일 — 지울 때 비었으면 함께 지운다 */
  made: string[];
  /** 지킴이 폴더를 우리가 만들었는가 */
  keeperDir: boolean;
  /** 「OTTO 터미널」 앱을 우리가 넣었는가. 옛 판의 기록에는 없다 */
  app?: boolean;
}
export type SetupBlock = "os" | "arch" | "disk" | "home" | "build_tools" | "no_systemd" | "linger" | "no_gui" | "other_relay" | "settings_broken";
export interface SetupStatus {
  platform: string;
  arch: string;
  node: string;
  home: string;
  blocks: SetupBlock[];
  state: SetupState | null;
  /** 다 풀어 확인까지 끝난 판들 */
  ready: string[];
  /** 살아 있는 터미널 수. 지킴이가 대답하지 않으면 null */
  live: number | null;
}
export type SetupRequest = { hooks: string; tee: string; permissionTimeoutS: number; holdS: number; nodeMin: readonly [number, number] } & (
  | { do: "status" }
  | { do: "prepare"; version: string; sha256: string }
  | { do: "activate"; version: string; machineId: string; host: string; port: number; hookPort: number; path: string; node: string; token?: string }
  | { do: "settle"; version: string }
  | { do: "uninstall"; allow: number | "any" }
);
export type SetupFail = SetupBlock | "damaged" | "build_failed" | "verify_failed" | "start_failed" | "sessions" | "not_installed" | "other";

type Settings = Record<string, unknown>;
interface Hooks {
  hookUrl(port: number): string;
  addRelayHooks(s: Settings, url: string, timeout: number): Settings;
  removeRelayHooks(s: Settings, url: string): Settings;
}
interface Tee {
  teeCommand(dir: string, home: string): string;
  teeScript(dir: string): string;
  addStatusTee(s: Settings, cmd: string): { next: Settings; original: unknown };
  removeStatusTee(s: Settings, original: unknown, cmd: string): Settings;
}

class Fail extends Error {
  readonly reason: SetupFail;
  constructor(reason: SetupFail, detail = "") {
    super(detail);
    this.reason = reason;
  }
}

const HOME = os.homedir();
const ROOT = path.join(HOME, ".otto-remote");
const at = (...p: string[]): string => path.join(ROOT, ...p);
const KEEPER = path.join(HOME, ".otto-keeper");
const MAC = process.platform === "darwin";
const VERSION = /^[a-z0-9]{8,40}$/;
const RELAY_LABEL = "com.akadia.otto-remote-relay";
const KEEPER_LABEL = "com.akadia.otto-remote-keeper";
const RELAY_UNIT = "otto-remote-relay.service";
const KEEPER_UNIT = "otto-remote-keeper";

const say = (o: object): void => void process.stdout.write(`otto:${JSON.stringify(o)}\n`);
const step = (name: string): void => say({ step: name });
const read = (f: string): string | null => {
  try {
    return readFileSync(f, "utf8");
  } catch {
    return null;
  }
};
const run = (cmd: string, args: string[], o: { env?: NodeJS.ProcessEnv; cwd?: string; timeout?: number } = {}) => {
  const r = spawnSync(cmd, args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: o.timeout ?? 60_000, maxBuffer: 1 << 25, ...(o.env ? { env: o.env } : {}), ...(o.cwd ? { cwd: o.cwd } : {}) });
  return { ok: r.status === 0, out: r.stdout ?? "", err: `${r.stderr ?? ""}${r.error?.message ?? ""}` };
};
const tail = (s: string, n = 300): string => s.trim().slice(-n);
const has = (cmd: string): boolean =>
  (process.env.PATH ?? "").split(":").concat("/usr/bin", "/usr/local/bin").some((d) => {
    try {
      accessSync(path.join(d, cmd), constants.X_OK);
      return true;
    } catch {
      return false;
    }
  });

/** 반쯤 쓴 파일이 남지 않게. 링크로 둔 설정 파일이면 링크가 가리키는 파일을 고친다 */
function put(file: string, text: string, mode = 0o600): void {
  const real = existsSync(file) ? realpathSync(file) : file;
  const tmp = `${real}.otto-${process.pid}`;
  writeFileSync(tmp, text, { mode });
  chmodSync(tmp, mode);
  renameSync(tmp, real);
}
const mkdirs = (dir: string): void => void mkdirSync(dir, { recursive: true, mode: 0o700 });
const sq = (s: string): string => {
  if (/['\p{C}]/u.test(s)) throw new Fail("home");
  return `'${s}'`;
};

function state(): SetupState | null {
  try {
    const s = JSON.parse(read(at("state.json")) ?? "null") as SetupState | null;
    return s?.v === 1 ? s : null;
  } catch {
    return null;
  }
}
const saveState = (s: SetupState): void => put(at("state.json"), `${JSON.stringify(s, null, 2)}\n`);
const current = (): string | null => {
  try {
    return path.basename(readlinkSync(at("current")));
  } catch {
    return null;
  }
};
const versions = (): string[] => {
  try {
    return readdirSync(ROOT).filter((n) => VERSION.test(n) && existsSync(at(n, "bundle.json")));
  } catch {
    return [];
  }
};

// ── 지킴이 ──

interface KeeperStatus {
  mine?: string;
  keepers?: { gen: string; up: boolean; sessions?: { exited?: unknown }[] }[];
}
function keeper(dir: string, args: string[], env: NodeJS.ProcessEnv = {}) {
  return run(process.execPath, [path.join(dir, "apps/keeper/src/main.ts"), ...args], { env: { ...process.env, ...env } });
}
function keeperStatus(dir: string, env: NodeJS.ProcessEnv = {}): KeeperStatus | null {
  try {
    return JSON.parse(keeper(dir, ["status", "--json"], env).out) as KeeperStatus;
  } catch {
    return null;
  }
}
/** 살아 있는 터미널 수. 세는 데 쓸 판이 없거나 대답하지 않는 지킴이가 있으면 null */
function liveCount(): number | null {
  const v = current();
  if (!state() || !existsSync(path.join(KEEPER, "run"))) return 0;
  const s = v ? keeperStatus(at(v)) : null;
  if (!s?.keepers) return null;
  return s.keepers.reduce((n, k) => n + (k.sessions ?? []).filter((x) => !x.exited).length, 0);
}

// ── 감독 ──

const agents = path.join(HOME, "Library/LaunchAgents");
const units = path.join(HOME, ".config/systemd/user");
const xml = (s: string): string => s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
const plist = (label: string, script: string, more: string): string => `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>${label}</string>
  <key>ProgramArguments</key><array><string>/bin/sh</string><string>${xml(at(script))}</string></array>
  <key>RunAtLoad</key><true/>
  <key>ProcessType</key><string>Interactive</string>
  <key>StandardOutPath</key><string>${xml(at("logs", `${script}.log`))}</string>
  <key>StandardErrorPath</key><string>${xml(at("logs", `${script}.log`))}</string>
${more}
</dict>
</plist>
`;

/** 감독 파일들. relay 가 떼어 띄운 ACP 에이전트는 relay 를 다시 켜도 남아야 한다(systemd 는 KillMode=process). 지킴이는 짧은 ensure 만 돌린다 — 이 작업을 내려도 떼어 띄운 지킴이와 세션은 남는다 */
function superviseFiles(): Record<string, string> {
  if (MAC)
    return {
      [path.join(agents, `${RELAY_LABEL}.plist`)]: plist(RELAY_LABEL, "run-relay.sh", "  <key>KeepAlive</key><true/>\n  <key>ThrottleInterval</key><integer>10</integer>"),
      [path.join(agents, `${KEEPER_LABEL}.plist`)]: plist(KEEPER_LABEL, "run-keeper.sh", "  <key>StartInterval</key><integer>60</integer>\n  <key>AbandonProcessGroup</key><true/>"),
    };
  // systemd 는 % 를 제 뜻으로 읽는다
  const exec = (script: string): string => `/bin/sh "${at(script).replaceAll("%", "%%")}"`;
  return {
    [path.join(units, RELAY_UNIT)]: `[Unit]\nDescription=OTTO relay\n\n[Service]\nExecStart=${exec("run-relay.sh")}\nRestart=always\nRestartSec=10\nKillMode=process\n\n[Install]\nWantedBy=default.target\n`,
    [path.join(units, `${KEEPER_UNIT}.service`)]: `[Unit]\nDescription=OTTO terminal keeper (ensure)\n\n[Service]\nType=oneshot\nExecStart=${exec("run-keeper.sh")}\nKillMode=process\n`,
    [path.join(units, `${KEEPER_UNIT}.timer`)]: `[Unit]\nDescription=OTTO terminal keeper (ensure every minute)\n\n[Timer]\nOnStartupSec=5\nOnUnitInactiveSec=60\nAccuracySec=5\n\n[Install]\nWantedBy=timers.target\n`,
  };
}

// launchctl 허용 시작 — 이 글에서 launchd·systemd 를 부르는 곳은 이 구간 하나뿐. 다른 기기에서만 돌고, 우리 이름(otto-remote-*)만 다룬다
const LAUNCHD = "launchctl";
const SYSTEMD = "systemctl";
const domain = `gui/${process.getuid?.() ?? 0}`;
/** HOME 을 바꿔 돌린 자리에서 진짜 launchd·systemd 를 건드리지 않게: 시험이 넣은 가짜일 때만 지나간다 */
function guard(): void {
  if (HOME !== os.userInfo().homedir && !process.env.OTTO_SETUP_FAKE_SUPERVISOR) throw new Fail("home", "HOME is not the login home");
}
const sysd = (...a: string[]) => {
  const uid = process.getuid?.() ?? 0;
  const env = { ...process.env, XDG_RUNTIME_DIR: process.env.XDG_RUNTIME_DIR || `/run/user/${uid}` };
  return run(SYSTEMD, ["--user", ...a], { env });
};
function superviseBlock(): SetupBlock | null {
  guard();
  // 화면에 로그인해 있지 않은 맥에는 gui 자리가 없다
  if (MAC) return run(LAUNCHD, ["print", domain]).ok ? null : "no_gui";
  if (!sysd("show-environment").ok) return "no_systemd";
  return run("loginctl", ["show-user", os.userInfo().username, "--property=Linger", "--value"]).out.trim() === "yes" || existsSync(`/var/lib/systemd/linger/${os.userInfo().username}`) ? null : "linger";
}
function unload(): void {
  guard();
  if (!MAC) return void sysd("disable", "--now", RELAY_UNIT, `${KEEPER_UNIT}.timer`);
  for (const l of [RELAY_LABEL, KEEPER_LABEL]) {
    run(LAUNCHD, ["bootout", `${domain}/${l}`]);
    // 내려가는 데 시간이 걸린다. 다 내려가기 전에 다시 올리면 실패한다
    for (let i = 0; i < 100 && run(LAUNCHD, ["print", `${domain}/${l}`]).ok; i++) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100);
  }
}
function load(): void {
  guard();
  if (MAC) {
    unload();
    for (const l of [KEEPER_LABEL, RELAY_LABEL]) {
      const r = run(LAUNCHD, ["bootstrap", domain, path.join(agents, `${l}.plist`)]);
      if (!r.ok) throw new Fail("start_failed", tail(r.err));
    }
    return;
  }
  for (const a of [["daemon-reload"], ["enable", "--now", `${KEEPER_UNIT}.timer`], ["start", `${KEEPER_UNIT}.service`], ["enable", RELAY_UNIT], ["restart", RELAY_UNIT]]) {
    const r = sysd(...a);
    if (!r.ok) throw new Fail("start_failed", tail(r.err));
  }
}
const reload = (): void => void (MAC || sysd("daemon-reload"));
// launchctl 허용 끝

// ── 살펴보기 ──

const settingsFile = path.join(HOME, ".claude/settings.json");
function readSettings(): Settings {
  const t = read(settingsFile);
  if (t === null) {
    if (existsSync(settingsFile)) throw new Fail("settings_broken");
    return {};
  }
  try {
    const v = JSON.parse(t.trim() || "{}") as unknown;
    if (v && typeof v === "object" && !Array.isArray(v)) return v as Settings;
  } catch {
    // 아래에서 알린다
  }
  throw new Fail("settings_broken");
}

/** 리눅스에는 미리 빌드된 node-pty 가 없어 그 기기에서 빌드한다 */
const needsBuild = !MAC;
const prefix = (): string => path.dirname(path.dirname(realpathSync(process.execPath)));
const gyp = (): string | null => [path.join(prefix(), "lib/node_modules/npm"), "/usr/lib/node_modules/npm", "/usr/share/nodejs/npm"].map((d) => path.join(d, "node_modules/node-gyp/bin/node-gyp.js")).find((f) => existsSync(f)) ?? null;

function status(): SetupStatus {
  const blocks: SetupBlock[] = [];
  if (!MAC && process.platform !== "linux") blocks.push("os");
  if (MAC && !["arm64", "x64"].includes(process.arch)) blocks.push("arch");
  if (!/^\/[^'"\\%$`\p{C}]+$/u.test(HOME)) blocks.push("home");
  if (!blocks.length) {
    const b = superviseBlock();
    if (b) blocks.push(b);
  }
  if (needsBuild && !(has("make") && (has("g++") || has("c++")) && has("python3") && gyp())) blocks.push("build_tools");
  if (existsSync(path.join(HOME, ".otto-relay/config.json"))) blocks.push("other_relay");
  try {
    readSettings();
  } catch {
    blocks.push("settings_broken");
  }
  const fs = statfsSync(HOME);
  if (fs.bavail * fs.bsize < 300 * 1024 * 1024) blocks.push("disk");
  return { platform: process.platform, arch: process.arch, node: process.version, home: HOME, blocks, state: state(), ready: versions(), live: liveCount() };
}

// ── 풀기 ──

interface Bundle {
  version: string;
  files: Record<string, string>;
}
const sha = (b: Buffer): string => createHash("sha256").update(b).digest("hex");
/** 묶음의 목록과 하나라도 다르면 그 이름 */
function damaged(dir: string, version: string): string | null {
  try {
    const b = JSON.parse(readFileSync(path.join(dir, "bundle.json"), "utf8")) as Bundle;
    if (b.version !== version) return "bundle.json";
    for (const [f, h] of Object.entries(b.files)) if (read(path.join(dir, f)) === null || sha(readFileSync(path.join(dir, f))) !== h) return f;
    return null;
  } catch {
    return "bundle.json";
  }
}

function build(dir: string): void {
  step("build");
  const pty = path.join(dir, "node_modules/node-pty");
  const tool = gyp();
  if (!tool) throw new Fail("build_tools");
  const dev = path.join(dir, ".gyp");
  const args = [tool, "rebuild", `--devdir=${dev}`];
  if (existsSync(path.join(prefix(), "include/node/node.h"))) args.push(`--nodedir=${prefix()}`);
  const r = run(process.execPath, args, { cwd: pty, timeout: 600_000 });
  if (!r.ok) throw new Fail("build_failed", tail(r.err));
  const made = readFileSync(path.join(pty, "build/Release/pty.node"));
  rmSync(path.join(pty, "build"), { recursive: true });
  mkdirSync(path.join(pty, "build/Release"), { recursive: true });
  writeFileSync(path.join(pty, "build/Release/pty.node"), made, { mode: 0o755 });
  rmSync(dev, { recursive: true, force: true });
}

/** 실제로 터미널을 하나 열어 보고, 지킴이가 도는지 본다 */
function verify(dir: string): void {
  step("verify");
  const probe = `const p=require(process.argv[1]).spawn("/bin/sh",["-c","echo otto-pty"],{cols:80,rows:24});let s="";p.onData(d=>s+=d);p.onExit(()=>setTimeout(()=>process.exit(s.includes("otto-pty")?0:1),50));setTimeout(()=>process.exit(2),10000)`;
  const r = run(process.execPath, ["-e", probe, path.join(dir, "node_modules/node-pty")]);
  if (!r.ok) throw new Fail("verify_failed", tail(r.err) || "node-pty");
  // 세션 폴더를 만들지 않게 없는 폴더를 준다
  const k = keeper(dir, ["status", "--json"], { OTTO_KEEPER_DIR: path.join(dir, ".none") });
  if (!/"mine"/.test(k.out)) throw new Fail("verify_failed", tail(k.err) || "keeper");
}

async function prepare(version: string, sha256: string): Promise<{ port: number; hookPort: number }> {
  if (!VERSION.test(version)) throw new Fail("other", "version");
  const s = status();
  if (s.blocks.length) throw new Fail(s.blocks[0]!);
  const tar = at(`${version}.tgz`);
  if (damaged(at(version), version) !== null) {
    step("unpack");
    const data = existsSync(tar) ? readFileSync(tar) : Buffer.alloc(0);
    if (sha(data) !== sha256) {
      rmSync(tar, { force: true });
      throw new Fail("damaged", "bundle");
    }
    const fresh = at(`.new-${version}`);
    rmSync(fresh, { recursive: true, force: true });
    mkdirSync(fresh, { recursive: true, mode: 0o700 });
    const r = run("tar", ["-xzf", tar, "-C", fresh]);
    if (!r.ok) throw new Fail("damaged", tail(r.err));
    const bad = damaged(fresh, version);
    if (bad) throw new Fail("damaged", bad);
    if (needsBuild) build(fresh);
    verify(fresh);
    // 있던 것이 상한 판이면 옆으로 치운다. 그 폴더에서 도는 지킴이가 있을 수 있어 바로 지우지 않는다(settle 이 치운다)
    if (existsSync(at(version))) renameSync(at(version), at(`.old-${version}-${Date.now()}`));
    renameSync(fresh, at(version));
  }
  rmSync(tar, { force: true });
  return { port: s.state?.port ?? (await freePort(0)), hookPort: s.state?.hookPort ?? (await freePort(8810)) };
}

/** 비어 있는 루프백 포트. want 가 비었으면 그것. 나중에 저절로 잡히는 범위(32768~)는 피한다 */
async function freePort(want: number): Promise<number> {
  for (let i = 0; i < 200; i++) {
    const p = i === 0 && want ? want : 20_000 + Math.floor(Math.random() * 10_000);
    const ok = await new Promise<boolean>((r) => {
      const s = net.createServer();
      s.once("error", () => r(false));
      s.listen(p, "127.0.0.1", () => s.close(() => r(true)));
    });
    if (ok) return p;
  }
  throw new Fail("other", "no free port");
}

// ── 켜기 ──

const originals = { json: at("relay/statusline-original.json"), cmd: at("relay/statusline-original.cmd"), before: at("settings.before") };

// ── 「OTTO 터미널」 앱(맥) — 허락이 node 가 아니라 이 앱에 붙는다. 지킴이의 ensure 가 이 자리에서 찾는다 ──

const APPS = path.join(HOME, "Applications");
const APP = path.join(APPS, "OTTO 터미널.app"); // i18n-ignore — 앱 폴더 이름
const OLD_APP = ".otto-terminal-old-";
const appIn = (version: string): string => at(version, "apps/keeper/mac-app");
const appFiles = (dir: string): Record<string, string> => {
  const out: Record<string, string> = {};
  const walk = (rel: string): void => {
    for (const e of existsSync(path.join(dir, rel)) ? readdirSync(path.join(dir, rel), { withFileTypes: true }) : []) {
      const r = path.join(rel, e.name);
      if (e.isDirectory()) walk(r);
      else if (e.isFile()) out[r] = sha(readFileSync(path.join(dir, r)));
    }
  };
  walk("");
  return out;
};
/** 같으면 두고, 다르면 갈아 끼운다. 도는 지킴이는 제 앱 파일이 남아 있어야 허락을 지키므로 옛 앱은 옆으로 옮겨만 둔다 */
function putApp(version: string): void {
  const from = appIn(version);
  if (canon(appFiles(from)) === canon(appFiles(APP))) return;
  mkdirs(APPS);
  const fresh = path.join(APPS, `.otto-terminal-new-${process.pid}.app`);
  rmSync(fresh, { recursive: true, force: true });
  cpSync(from, fresh, { recursive: true });
  const r = run("/usr/bin/codesign", ["--verify", "--strict", fresh]);
  if (!r.ok) {
    rmSync(fresh, { recursive: true, force: true });
    throw new Fail("damaged", tail(r.err));
  }
  if (existsSync(APP)) renameSync(APP, path.join(APPS, `${OLD_APP}${Date.now()}.app`));
  renameSync(fresh, APP);
}
/** 쓰는 지킴이가 없어진 옛 앱을 치운다 */
function dropOldApps(): void {
  for (const n of existsSync(APPS) ? readdirSync(APPS).filter((x) => x.startsWith(OLD_APP)) : []) {
    const dir = path.join(APPS, n);
    if (!run("/usr/sbin/lsof", ["-t", path.join(dir, "Contents/MacOS/otto-terminal")]).out.trim()) rmSync(dir, { recursive: true, force: true });
  }
}

async function activate(o: Extract<SetupRequest, { do: "activate" }>, hooks: Hooks, tee: Tee): Promise<Record<string, never>> {
  if (damaged(at(o.version), o.version) !== null) throw new Fail("damaged");
  const was = state();
  if (!o.token && !existsSync(at("relay/token"))) throw new Fail("not_installed");
  const settings = readSettings();
  const s: SetupState = { v: 1, machineId: o.machineId, host: o.host, port: o.port, hookPort: o.hookPort, version: o.version, done: false, made: was?.made ?? [], keeperDir: was?.keeperDir ?? !existsSync(KEEPER) };
  const files = superviseFiles();
  // 만들 것을 먼저 적는다
  // 우리가 넣지 않은 앱이 이미 있으면 건드리지 않는다
  const app = MAC && existsSync(appIn(o.version)) && (was?.app === true || !existsSync(APP));
  if (app || was?.app) s.app = true;
  const plan = [...new Set([path.dirname(settingsFile), ...(app ? [APPS] : []), ...Object.keys(files).map((f) => path.dirname(f))])];
  for (const d of plan) for (let x = d; !existsSync(x); x = path.dirname(x)) if (!s.made.includes(x)) s.made.push(x);
  if (!existsSync(settingsFile) && !s.made.includes(settingsFile)) s.made.push(settingsFile);
  saveState(s);

  step("settings");
  mkdirs(at("relay"));
  mkdirs(at("logs"));
  if (o.token) put(at("relay/token"), o.token);
  put(at("relay/config.json"), `${JSON.stringify({ host: o.host, coreUrl: `ws://127.0.0.1:${o.port}/relay`, hookPort: o.hookPort, holdSeconds: o.holdS, machineId: o.machineId }, null, 2)}\n`);
  // node 는 찾은 자리로 적는다. process.execPath 는 링크를 푼 자리(brew 의 Cellar/node/<판>)라 brew upgrade 뒤에 사라진다
  const env = `export PATH=${sq(o.path)}\nN=${sq(o.node)}\nD=${sq(ROOT)}\n`;
  put(at("run-relay.sh"), `#!/bin/sh\numask 077\n${env}OTTO_RELAY_TOKEN=$(cat "$D/relay/token") || exit 78\nexport OTTO_RELAY_TOKEN OTTO_RELAY_DIR="$D/relay"\nexec "$N" "$D/current/apps/relay/src/main.ts"\n`, 0o700);
  put(at("run-keeper.sh"), `#!/bin/sh\numask 077\n${env}exec "$N" "$D/current/apps/keeper/src/main.ts" ensure --take-over\n`, 0o700);

  mkdirs(path.dirname(settingsFile));
  const cmd = tee.teeCommand(at("relay"), HOME);
  put(at("relay/statusline-tee.sh"), tee.teeScript(at("relay")), 0o700);
  // 원래 상태줄 보관본을 먼저 쓴다 — 설정만 바뀌고 보관본이 없는 때가 없게
  const t = tee.addStatusTee(settings, cmd);
  if (t.original !== undefined) {
    const c = (t.original as { type?: string; command?: unknown } | null)?.command;
    put(originals.json, `${JSON.stringify(t.original)}\n`);
    put(originals.cmd, typeof c === "string" ? c : "");
  }
  if (!existsSync(originals.before) && existsSync(settingsFile)) cpSync(realpathSync(settingsFile), originals.before);
  const url = hooks.hookUrl(o.hookPort);
  // 포트가 바뀌었으면 옛 포트의 줄도 뺀다
  const clean = was ? hooks.removeRelayHooks(t.next, hooks.hookUrl(was.hookPort)) : t.next;
  const next = hooks.addRelayHooks(clean, url, o.permissionTimeoutS);
  if (JSON.stringify(next) !== JSON.stringify(settings)) put(settingsFile, `${JSON.stringify(next, null, 2)}\n`, existsSync(settingsFile) ? statSync(settingsFile).mode & 0o777 : 0o600);

  if (app) putApp(o.version);

  step("start");
  const link = at(`.current-${process.pid}`);
  // node 24.6 의 rmSync 는 폴더를 가리키는 링크를 지우지 못한다(ERR_FS_EISDIR)
  if (readdirSync(ROOT).includes(path.basename(link))) unlinkSync(link);
  symlinkSync(o.version, link);
  renameSync(link, at("current"));
  for (const [f, text] of Object.entries(files)) {
    mkdirs(path.dirname(f));
    put(f, text, 0o644);
  }
  load();
  // 지킴이는 감독이 띄우게 두고 기다린다. 여기(ssh)서 띄우면 맥에서는 화면 로그인 밖이라 세션이 키체인을 못 열고, 리눅스에서는 로그아웃 때 함께 끝날 수 있다
  if (!(await keeperUp(at(o.version)))) throw new Fail("start_failed", tail(read(at("logs/run-keeper.sh.log")) ?? "keeper"));
  if (!(await answers(o.hookPort))) throw new Fail("start_failed", tail(read(at("logs/run-relay.sh.log")) ?? "relay"));
  saveState({ ...s, done: true });
  return {};
}

async function keeperUp(dir: string): Promise<boolean> {
  for (let i = 0; i < 40; i++) {
    const s = keeperStatus(dir);
    if (s?.mine && s.keepers?.some((k) => k.up && k.gen === s.mine)) return true;
    await new Promise((r) => setTimeout(r, 500));
  }
  return false;
}
async function answers(port: number): Promise<boolean> {
  for (let i = 0; i < 100; i++) {
    const ok = await new Promise<boolean>((r) => {
      const c = net.connect({ host: "127.0.0.1", port });
      c.once("connect", () => (c.destroy(), r(true)));
      c.once("error", () => r(false));
    });
    if (ok) return true;
    await new Promise((r) => setTimeout(r, 250));
  }
  return false;
}

/**
 * 옛 판 치우기. 지킴이의 옛 세대는 제 판 폴더의 파일을 늦게 읽을 수 있어, 살아 있는 세대와 같은 지킴이가 든 판은 남긴다.
 * 지킴이에 물어볼 수 없으면 아무것도 치우지 않는다.
 */
function settle(version: string): { kept: string[] } {
  const s = keeperStatus(at(version));
  if (!s?.keepers) return { kept: versions() };
  if (state()?.app) dropOldApps();
  const up = new Set(s.keepers.filter((k) => k.up).map((k) => k.gen));
  const kept: string[] = [];
  for (const n of readdirSync(ROOT)) {
    if (n === version) continue;
    if (n.startsWith(".new-") || n.endsWith(".tgz") || n.endsWith(".part")) rmSync(at(n), { recursive: true, force: true });
    else if (VERSION.test(n) || n.startsWith(".old-")) {
      const g = keeperStatus(at(n), { OTTO_KEEPER_DIR: at(".none") })?.mine;
      if (g && up.has(g)) kept.push(n);
      else rmSync(at(n), { recursive: true, force: true });
    }
  }
  // 전용 node 는 지금 쓰는 것만 둔다
  for (const n of existsSync(at("node")) ? readdirSync(at("node")) : []) if (!realpathSync(process.execPath).startsWith(realpathSync(at("node", n)) + path.sep)) rmSync(at("node", n), { recursive: true, force: true });
  return { kept };
}

// ── 지우기 ──

function uninstall(allow: number | "any", hooks: Hooks, tee: Tee): { left: string[] } {
  const s = state();
  if (!s) {
    // 켜기 전에 끊긴 것: 풀어 둔 것만 있다
    if (!existsSync(at("relay"))) rmSync(ROOT, { recursive: true, force: true });
    return { left: existsSync(ROOT) ? [ROOT] : [] };
  }
  const live = liveCount();
  if (allow !== "any" && (live ?? Infinity) > allow) throw new Fail("sessions", live === null ? "" : String(live));
  const settings = readSettings();
  step("remove");
  unload();
  const v = current();
  if (v && existsSync(path.join(KEEPER, "run"))) {
    const r = keeper(at(v), ["shutdown", "--force"]);
    // 끄지 못한 지킴이의 파일을 지우면 아무도 못 끄는 것이 남는다
    if (!r.ok && (keeperStatus(at(v))?.keepers ?? []).some((k) => k.up)) throw new Fail("other", tail(r.err));
  }
  let original: unknown = null;
  try {
    original = JSON.parse(read(originals.json) ?? "null");
  } catch {
    // 보관본이 상했으면 상태줄 중계만 뺀다
  }
  const next = tee.removeStatusTee(hooks.removeRelayHooks(settings, hooks.hookUrl(s.hookPort)), original, tee.teeCommand(at("relay"), HOME));
  if (existsSync(settingsFile)) {
    const before = read(originals.before);
    if (s.made.includes(settingsFile) && !Object.keys(next).length) rmSync(settingsFile);
    else if (JSON.stringify(next) !== JSON.stringify(settings)) {
      // 그 사이 아무도 고치지 않았으면 원래 글자 그대로 되돌린다
      let same = false;
      try {
        same = before !== null && canon(JSON.parse(before)) === canon(next);
      } catch {
        // 고친 것을 쓴다
      }
      put(settingsFile, same ? before! : `${JSON.stringify(next, null, 2)}\n`, statSync(settingsFile).mode & 0o777);
    }
  }
  for (const f of Object.keys(superviseFiles())) rmSync(f, { force: true });
  reload();
  if (s.app) {
    rmSync(APP, { recursive: true, force: true });
    for (const n of existsSync(APPS) ? readdirSync(APPS).filter((x) => x.startsWith(OLD_APP)) : []) rmSync(path.join(APPS, n), { recursive: true, force: true });
  }
  if (s.keeperDir) rmSync(KEEPER, { recursive: true, force: true });
  rmSync(ROOT, { recursive: true, force: true });
  // 우리가 만든 폴더라도 그 사이 다른 것이 들어 있으면 둔다
  for (const d of s.made.filter((x) => x !== settingsFile).sort((a, b) => b.length - a.length)) {
    try {
      if (lstatSync(d).isDirectory()) rmdirSync(d);
    } catch {
      // 비지 않았다
    }
  }
  return { left: [ROOT, ...(s.keeperDir ? [KEEPER] : [])].filter((p) => existsSync(p)) };
}
/** 키 차례와 상관없이 같은 값이면 같은 글 */
const canon = (v: unknown): string => JSON.stringify(v, (_k, x: unknown) => (x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1))) : x));

export async function main(o: SetupRequest): Promise<void> {
  // 연결이 끊겨도 시작한 일은 끝까지 한다 — 반쯤 바뀐 채로 남지 않게
  process.stdout.on("error", () => {});
  process.stderr.on("error", () => {});
  process.on("SIGHUP", () => {});
  process.umask(0o077);
  try {
    const [major = 0, minor = 0] = process.versions.node.split(".").map(Number);
    if (major < o.nodeMin[0] || (major === o.nodeMin[0] && minor < o.nodeMin[1])) throw new Fail("other", "node");
    const lib = async (src: string): Promise<unknown> => import(`data:text/javascript;base64,${Buffer.from(src).toString("base64")}`);
    const hooks = (await lib(o.hooks)) as Hooks;
    const tee = (await lib(o.tee)) as Tee;
    const result = o.do === "status" ? status() : o.do === "prepare" ? await prepare(o.version, o.sha256) : o.do === "activate" ? await activate(o, hooks, tee) : o.do === "settle" ? settle(o.version) : uninstall(o.allow, hooks, tee);
    say({ result });
  } catch (e) {
    const f = e instanceof Fail ? e : new Fail("other", e instanceof Error ? e.message : String(e));
    say({ fail: f.reason, detail: f.message.slice(0, 600) });
  }
}
