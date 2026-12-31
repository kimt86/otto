// 시스템 ssh 부르기 — 설정 파일 두 벌·argv·셸 한 줄·실행기. 규칙은 docs/ref/own-terminal.md §4.
//
// 기기 값(주소·계정·열쇠·경유)은 명령줄이 아니라 OTTO 가 쓰는 설정 파일에만 적고, 명령줄에는 우리가 지은 이름(otto-m_…)만 넘긴다.
//  - 값이 옵션이나 셸 글로 읽힐 자리가 없다(검사는 model.ts 가 한 번 더 한다).
//  - 경유(ProxyJump)로 ssh 가 스스로 띄우는 안쪽 ssh 는 -o 를 물려받지 않지만 -F 는 물려받는다. 그래서 안쪽도 같은 지문 파일로 엄격히 확인한다.
//  - 사용자의 ~/.ssh/config 는 읽지 않는다. 「ssh 설정」으로 넣은 기기만 그 별칭으로 부르고 지킬 것은 -o 로 덮는다.
import { spawn } from "node:child_process";
import { chmodSync, mkdirSync, renameSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { expandHome, jumpChain, MachineRow, type Machine } from "./model.ts";

export const SSH_BIN = "/usr/bin/ssh";
export const SSH_KEYSCAN_BIN = "/usr/bin/ssh-keyscan";
export const SSH_KEYGEN_BIN = "/usr/bin/ssh-keygen";

export interface SshFiles {
  dir: string;
  batch: string;
  shell: string;
  knownHosts: string;
}
export const sshFiles = (dataDir: string): SshFiles => {
  const dir = path.join(dataDir, "machines");
  return { dir, batch: path.join(dir, "batch.conf"), shell: path.join(dir, "shell.conf"), knownHosts: path.join(dir, "known_hosts") };
};

/** ssh 에 넘기는 이름이자 지문 파일의 이름(HostKeyAlias) — 주소가 같아도 기기마다 따로 확인한다 */
export const hostAlias = (id: string): string => `otto-${id}`;

/** ProxyJump 로 뜨는 안쪽 ssh 는 -F 값을 따옴표 없이 셸에 넘긴다. 그래서 자료 폴더 경로에 셸 글자가 있으면 쓰지 않는다 */
const PLAIN_PATH = /^\/[A-Za-z0-9._/@+-]{1,400}$/;
export function assertPlainPath(p: string): string {
  if (!PLAIN_PATH.test(p)) throw new Error("기기 폴더 경로에 쓸 수 없는 글자가 있음"); // i18n-ignore — 운영 설정 오류
  return p;
}

type Mode = "batch" | "shell";

/** 늘 지키는 것. 처음 나온 값이 이기므로 설정 파일 맨 위에 둔다 */
function common(mode: Mode, f: SshFiles): [string, string][] {
  return [
    ["BatchMode", mode === "batch" ? "yes" : "no"],
    ["StrictHostKeyChecking", "yes"],
    ["UserKnownHostsFile", `"${assertPlainPath(f.knownHosts)}"`],
    ["GlobalKnownHostsFile", "/dev/null"],
    ["KnownHostsCommand", "none"],
    ["VerifyHostKeyDNS", "no"],
    ["UpdateHostKeys", "no"],
    ["ForwardAgent", "no"],
    ["ForwardX11", "no"],
    ["PermitLocalCommand", "no"],
    ["ControlMaster", "no"],
    ["ControlPath", "none"],
    ["ExitOnForwardFailure", "yes"],
    ["ConnectTimeout", "8"],
    ["ConnectionAttempts", "1"],
    ["ServerAliveInterval", "15"],
    ["ServerAliveCountMax", "3"],
  ];
}

export function renderConfig(machines: readonly Machine[], mode: Mode, f: SshFiles, home = os.homedir()): string {
  const out = ["# OTTO 가 쓰는 파일. 고쳐도 다시 덮어쓴다(core machines/ssh.ts).", "Host *", ...common(mode, f).map(([k, v]) => `  ${k} ${v}`)]; // i18n-ignore — 설정 파일 주석
  // 맥의 키체인에 이미 있는 암호 문구만 찾아 쓴다. 터미널 쪽에는 넣지 않는다(친 문구를 키체인에 담는 동작이 따라온다)
  if (mode === "batch") out.push("  IgnoreUnknown UseKeychain", "  UseKeychain yes");
  for (const raw of machines) {
    if (raw.auth.kind === "config") continue;
    // 어떤 길로 왔든 여기서 한 번 더 — 틀린 값은 설정 파일에 닿지 않는다
    const m = MachineRow.parse(raw);
    if (jumpChain(m.id, m.jump, machines) === null) continue;
    out.push(`Host ${hostAlias(m.id)}`, `  HostName ${m.address}`, `  Port ${m.port}`, `  User ${m.user}`, `  HostKeyAlias ${hostAlias(m.id)}`);
    if (m.auth.kind === "key") out.push("  IdentitiesOnly yes", `  IdentityFile "${expandHome(m.auth.path, home)}"`);
    if (m.jump) out.push(`  ProxyJump ${hostAlias(m.jump)}`);
  }
  return `${out.join("\n")}\n`;
}

export const renderKnownHosts = (machines: readonly Machine[]): string =>
  machines.flatMap((m) => (m.hostKey?.keys ?? []).map((k) => `${hostAlias(m.id)} ${k.type} ${k.key}\n`)).join("");

function writePrivate(file: string, text: string): void {
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, text, { mode: 0o600 });
  renameSync(tmp, file);
}

export function writeSshFiles(machines: readonly Machine[], f: SshFiles, home = os.homedir()): void {
  mkdirSync(f.dir, { recursive: true, mode: 0o700 });
  chmodSync(f.dir, 0o700);
  writePrivate(f.knownHosts, renderKnownHosts(machines));
  writePrivate(f.batch, renderConfig(machines, "batch", f, home));
  writePrivate(f.shell, renderConfig(machines, "shell", f, home));
}

/** 기기 하나를 가리키는 argv. extra 는 우리가 정한 옵션만(기기 값을 넣지 않는다), command 는 우리가 쓴 고정된 글만 */
export function sshArgs(m: Machine, mode: Mode, f: SshFiles, extra: readonly string[] = [], command: readonly string[] = []): string[] {
  if (m.auth.kind !== "config") return ["-F", assertPlainPath(mode === "batch" ? f.batch : f.shell), ...extra, "--", hostAlias(m.id), ...command];
  const { alias } = m.auth;
  if (alias.startsWith("-") || !MachineRow.safeParse(m).success) throw new Error("ssh 대상이 올바르지 않음"); // i18n-ignore — 내부 불변식
  // 앞에 온 -o 가 이긴다: extra 가 먼저
  // 터미널에서는 사용자 설정의 LocalForward 가 이미 쓰는 포트여도 셸이 열려야 한다
  const keep = common(mode, f).filter(([k]) => mode === "batch" || k !== "ExitOnForwardFailure");
  return [...extra, ...keep.flatMap(([k, v]) => ["-o", `${k}=${v}`]), "-o", `HostKeyAlias=${hostAlias(m.id)}`, "--", alias, ...command];
}

/** 작은따옴표로 감싼다. 작은따옴표와 제어 글자는 받지 않는다(우리가 만드는 값에는 나올 일이 없다) */
export function shq(s: string): string {
  if (/['\p{C}]/u.test(s)) throw new Error("셸에 넘길 수 없는 값"); // i18n-ignore — 내부 불변식
  return `'${s}'`;
}

/** 이 맥의 셸에 칠 한 줄. zsh 자리를 ssh 가 대신하므로 접속이 끝나면 셸도 끝난다 */
export const shellLine = (m: Machine, f: SshFiles, bin = SSH_BIN): string => `exec ${[bin, ...sshArgs(m, "shell", f)].map(shq).join(" ")}`;

/** 열쇠 등록 한 줄. 비밀번호는 ssh 가 그 터미널에서 직접 묻는다 — OTTO 는 받아 두지도 대신 넣지도 않는다 */
export function copyIdLine(m: Machine, f: SshFiles, home = os.homedir()): string | null {
  if (m.auth.kind !== "key") return null;
  return `ssh-copy-id -F ${shq(assertPlainPath(f.shell))} -i ${shq(`${expandHome(m.auth.path, home).replace(/\.pub$/, "")}.pub`)} ${shq(hostAlias(m.id))}`;
}

/** ssh 에 넘기는 환경. core 의 비밀(OTTO_*·토큰)은 넘기지 않는다 */
export function sshEnv(env: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const out: NodeJS.ProcessEnv = { LANG: "C", LC_ALL: "C", SSH_ASKPASS_REQUIRE: "never" };
  for (const k of ["HOME", "PATH", "USER", "LOGNAME", "SHELL", "TMPDIR", "SSH_AUTH_SOCK"]) if (env[k]) out[k] = env[k];
  return out;
}

export interface RunResult {
  code: number | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
}
export type Runner = (bin: string, args: readonly string[], o?: { input?: string | Buffer; timeoutMs?: number; onOut?: (chunk: string) => void }) => Promise<RunResult>;

const MAX_OUT = 256 * 1024;

export const runBin: Runner = (bin, args, o = {}) =>
  new Promise((resolve) => {
    const p = spawn(bin, [...args], { stdio: ["pipe", "pipe", "pipe"], env: sshEnv() });
    let stdout = "";
    let stderr = "";
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      p.kill("SIGKILL");
    }, o.timeoutMs ?? 20_000);
    p.stdout.setEncoding("utf8").on("data", (d: string) => {
      if (stdout.length < MAX_OUT) stdout += d;
      o.onOut?.(d);
    });
    p.stderr.setEncoding("utf8").on("data", (d: string) => {
      if (stderr.length < MAX_OUT) stderr += d;
    });
    const done = (code: number | null, err = "") => {
      clearTimeout(timer);
      resolve({ code, stdout, stderr: stderr + err, timedOut });
    };
    p.on("error", (e) => done(null, e.message));
    p.on("close", (code) => done(code));
    p.stdin.on("error", () => {
      // 먼저 끝난 ssh — close 가 뒤따른다
    });
    p.stdin.end(o.input ?? "");
  });
