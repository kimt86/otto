// 떠 있는 Claude Code 의 시작 인자를 되살린다(O-120 세션 옮기기).
//   - `ps` 는 인자 사이를 빈칸으로 이어 보여 주어 「띄어쓰기가 든 값」과 「인자 둘」이 구별되지 않는다. 커널이 가진 argv(NUL 로 나뉨)를 읽는다:
//     맥은 sysctl KERN_PROCARGS2(맥에 든 perl 로 부른다 — node 에는 길이 없다), 리눅스는 /proc/<pid>/cmdline.
//   - 같은 자리에 환경 변수도 있다. 칸 이름(HERDR_PANE_ID)의 값과 CLAUDE_·ANTHROPIC_ 변수의 「이름」만 꺼낸다. 다른 값은 perl 밖으로 나오지 않는다.
//   - 모르는 인자가 있으면 되살리지 않는다. 값을 받는 인자인지 모르면 첫 요청 글과 구별할 수 없고, 잘못 넣으면 옛 요청이 다시 실행된다.
// 인자 목록은 `claude --help`(2.1.358)와 공식 문서의 것이다.
import { execFile } from "node:child_process";
import { readFileSync } from "node:fs";
import { SETTABLE_MODES, type PermissionMode } from "@otto/shared";

export interface ProcArgs {
  argv: string[];
  /** 그 프로세스가 hook 에 싣는 칸 이름(HERDR_PANE_ID) */
  pane: string | null;
  /** CLAUDE_·ANTHROPIC_ 환경 변수의 이름(값은 읽지 않는다) */
  envNames: string[];
}

const PERL = String.raw`
my $pid = $ARGV[0]; my $n = 1048576; my $b = "\0" x $n; my $l = pack("Q", $n); my $m = pack("i3", 1, 49, $pid);
exit 1 if syscall(202, $m, 3, $b, $l, 0, 0) != 0;
$b = substr($b, 0, unpack("Q", $l)); my $argc = unpack("i", $b); my $s = substr($b, 4); $s =~ s/^[^\0]*\0+//;
my @p = split(/\0/, $s, -1); exit 1 if $argc < 1 || @p < $argc;
print "A$_\0" for @p[0 .. $argc - 1];
for (@p[$argc .. $#p]) { if (/^HERDR_PANE_ID=(.*)/s) { print "P$1\0" } elsif (/^((?:CLAUDE|ANTHROPIC)_?\w*)=/) { print "E$1\0" } }
`;

export function parseProcOutput(out: string): ProcArgs | null {
  const r: ProcArgs = { argv: [], pane: null, envNames: [] };
  for (const x of out.split("\0")) {
    if (x[0] === "A") r.argv.push(x.slice(1));
    else if (x[0] === "P") r.pane = x.slice(1) || null;
    else if (x[0] === "E") r.envNames.push(x.slice(1));
  }
  r.envNames.sort();
  return r.argv.length ? r : null;
}

/** 그 프로세스의 argv. 읽지 못하면 null */
export async function readProcArgs(pid: number): Promise<ProcArgs | null> {
  if (process.platform === "linux") {
    try {
      const argv = readFileSync(`/proc/${pid}/cmdline`, "utf8").split("\0").slice(0, -1);
      const env = readFileSync(`/proc/${pid}/environ`, "utf8").split("\0");
      const pick = env.flatMap((e) => (e.startsWith("HERDR_PANE_ID=") ? [`P${e.slice(14)}`] : /^(CLAUDE|ANTHROPIC)\w*=/.test(e) ? [`E${e.slice(0, e.indexOf("="))}`] : []));
      return parseProcOutput([...argv.map((a) => `A${a}`), ...pick].join("\0"));
    } catch {
      return null;
    }
  }
  return new Promise((resolve) => {
    execFile("/usr/bin/perl", ["-e", PERL, String(pid)], { encoding: "utf8", timeout: 5000, maxBuffer: 4 * 1024 * 1024, env: { PATH: "/usr/bin:/bin" } }, (e, out) => resolve(e ? null : parseProcOutput(out)));
  });
}

type Kind = "flag" | "value" | "many" | "maybe";
/** keep: 그대로 되살림 / drop: 버림(대화 고르기·한 번만 하는 것) / 나머지는 지금 값으로 다시 만든다 */
type Use = "keep" | "drop" | "model" | "effort" | "mode" | "name" | "skip" | "remote";
const OPTIONS: Record<string, [Kind, Use]> = {
  "--add-dir": ["many", "keep"],
  "--agent": ["value", "keep"],
  "--agents": ["value", "keep"],
  "--allow-account-switch": ["flag", "drop"],
  "--allow-dangerously-skip-permissions": ["flag", "keep"],
  "--allowedTools": ["many", "keep"],
  "--allowed-tools": ["many", "keep"],
  "--append-system-prompt": ["value", "keep"],
  "--append-system-prompt-file": ["value", "keep"],
  "--autocompact": ["value", "keep"],
  "--ax-screen-reader": ["flag", "keep"],
  "--bare": ["flag", "keep"],
  "--betas": ["many", "keep"],
  "--brief": ["flag", "keep"],
  "--chrome": ["flag", "keep"],
  "-c": ["flag", "drop"],
  "--continue": ["flag", "drop"],
  "--dangerously-skip-permissions": ["flag", "skip"],
  "-d": ["maybe", "keep"],
  "--debug": ["maybe", "keep"],
  "--debug-file": ["value", "keep"],
  "--disable-slash-commands": ["flag", "keep"],
  "--disallowedTools": ["many", "keep"],
  "--disallowed-tools": ["many", "keep"],
  "--effort": ["value", "effort"],
  "--exclude-dynamic-system-prompt-sections": ["flag", "keep"],
  "--fallback-model": ["value", "keep"],
  "--file": ["many", "drop"],
  "--fork-session": ["flag", "drop"],
  "--from-pr": ["maybe", "drop"],
  "--ide": ["flag", "keep"],
  "--mcp-config": ["many", "keep"],
  "--model": ["value", "model"],
  "-n": ["value", "name"],
  "--name": ["value", "name"],
  "--no-chrome": ["flag", "keep"],
  "--permission-mode": ["value", "mode"],
  "--plugin-dir": ["value", "keep"],
  "--plugin-url": ["value", "keep"],
  "--prompt-suggestions": ["maybe", "keep"],
  "--remote-control": ["maybe", "remote"],
  "--remote-control-session-name-prefix": ["value", "keep"],
  "--restricted": ["flag", "keep"],
  "-r": ["maybe", "drop"],
  "--resume": ["maybe", "drop"],
  "--safe-mode": ["flag", "keep"],
  "--session-id": ["value", "drop"],
  "--setting-sources": ["value", "keep"],
  "--settings": ["value", "keep"],
  "--strict-mcp-config": ["flag", "keep"],
  "--system-prompt": ["value", "keep"],
  "--system-prompt-file": ["value", "keep"],
  "--system-prompt-snapshot": ["value", "keep"],
  "--teleport": ["maybe", "drop"],
  "--tmux": ["flag", "drop"],
  "--tools": ["many", "keep"],
  "--verbose": ["flag", "keep"],
  "-w": ["maybe", "drop"],
  "--worktree": ["maybe", "drop"],
};

export interface StartArgs {
  /** 그대로 되살릴 인자(모드·모델·effort·이름은 뺀 것) */
  keep: string[];
  /** 띄울 때 준 모델(별명일 수 있다) */
  model: string | null;
  /** --add-dir 로 준 폴더들 */
  dirs: string[];
}

/** argv(맨 앞은 프로그램) → 되살릴 것. 모르는 인자면 { unknown } */
export function parseStartArgs(argv: readonly string[]): StartArgs | { unknown: string } {
  const out: StartArgs = { keep: [], model: null, dirs: [] };
  const a = argv.slice(1);
  for (let i = 0; i < a.length; i++) {
    const raw = a[i]!;
    if (raw === "--") break; // 뒤는 모두 첫 요청
    if (!raw.startsWith("-") || raw === "-") continue; // 첫 요청
    const eq = raw.startsWith("--") ? raw.indexOf("=") : -1;
    const name = eq > 0 ? raw.slice(0, eq) : raw;
    const o = OPTIONS[name];
    if (!o) return { unknown: name.slice(0, 60) };
    const [kind, use] = o;
    const values: string[] = eq > 0 ? [raw.slice(eq + 1)] : [];
    if (eq < 0 && kind !== "flag") {
      const more = () => i + 1 < a.length && (!a[i + 1]!.startsWith("-") || a[i + 1] === "-");
      if (kind === "value" && i + 1 < a.length) values.push(a[++i]!);
      else if (kind === "maybe" && more()) values.push(a[++i]!);
      else if (kind === "many") while (more()) values.push(a[++i]!);
    }
    if (name === "--add-dir") out.dirs.push(...values);
    if (use === "keep") out.keep.push(...(eq > 0 ? [raw] : [name, ...values]));
    else if (use === "model") out.model = values[0] ?? null;
    // 켜 둔 것을 「쓸 수 있음」으로만: 지금 모드는 --permission-mode 가 정한다
    else if (use === "skip") out.keep.push("--allow-dangerously-skip-permissions");
  }
  return out;
}

const MODE_ARG: Record<PermissionMode, string> = { auto: "auto", default: "manual", acceptEdits: "acceptEdits", plan: "plan", bypassPermissions: "bypassPermissions", dontAsk: "dontAsk" };
export const settable = (m: PermissionMode): boolean => (SETTABLE_MODES as readonly string[]).includes(m);

/**
 * 띄울 때 준 모델이 지금 모델의 별명이면 별명을 그대로 쓴다(opus → 그 별명의 1M·계획 때만 같은 뜻을 잃지 않게). 아니면 지금 모델.
 */
export function modelArg(given: string | null, now: string): string {
  if (!given || given === now) return now;
  // opusplan 은 계획 모드가 아니면 sonnet 으로 보인다(계획 모드인 세션은 옮기지 않는다)
  if (given === "opusplan" && now.includes("-sonnet-")) return given;
  const bare = given.replace(/\[1m\]$/, "");
  return /^(opus|sonnet|haiku|fable)$/.test(bare) && now.includes(`-${bare}-`) && given.endsWith("[1m]") === now.endsWith("[1m]") ? given : now;
}

/** 셸 한 낱말. 제어 문자가 든 것은 줄로 칠 수 없다(null) */
export function shellWord(s: string): string | null {
  if (/[\x00-\x1f\x7f]/.test(s)) return null;
  return /^[A-Za-z0-9_@%+:,./-]+$/.test(s) ? s : `'${s.replaceAll("'", `'\\''`)}'`;
}
export function shellWords(words: readonly string[]): string | null {
  const q = words.map(shellWord);
  return q.includes(null) ? null : q.join(" ");
}

/** shellWords 로 만든 줄을 도로 낱말로. 그 모양이 아니면 null */
export function shellSplit(line: string): string[] | null {
  const words = line.match(/(?:'[^']*'|\\'|[A-Za-z0-9_@%+:,./=-]+)+/g) ?? [];
  if (words.join(" ") !== line.trim()) return null;
  return words.map((w) => w.replace(/'([^']*)'|\\'/g, (m, q: string | undefined) => (m === "\\'" ? "'" : q!)));
}

export interface NowArgs {
  sessionId: string;
  mode: PermissionMode;
  model: string;
  effort: string | null;
  /** 대화 기록에 없는 이름일 때만 */
  name: string | null;
  remote: boolean;
}

/** 이어 열 인자. `--resume <ID>` 가 맨 앞이라 여러 값을 받는 인자가 그것을 먹지 않는다 */
export const resumeArgs = (s: StartArgs, n: NowArgs): string[] => [
  "--resume",
  n.sessionId,
  "--permission-mode",
  MODE_ARG[n.mode],
  "--model",
  modelArg(s.model, n.model),
  ...(n.effort ? ["--effort", n.effort] : []),
  ...(n.name ? ["--name", n.name] : []),
  ...s.keep,
  ...(n.remote ? ["--remote-control"] : []),
];

const MISSING = /command not found:?\s+\S*claude\b|claude: (?:command )?not found|no such file or directory:\s+\S*claude\b/;
/** 셸이 claude 를 찾지 못했다는 줄(zsh·bash·sh) */
export const claudeMissing = (screen: string): boolean => MISSING.test(screen);
