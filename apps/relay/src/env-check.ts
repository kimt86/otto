// 칸마다 같은 일을 할 수 있는지 견준다(O-120 세션 옮기기 전에): 이 파일을 herdr 칸과 지킴이 칸에서 한 번씩 돌려 줄을 맞대 본다.
//   node apps/relay/src/env-check.ts [항목…]      안 주면 모두
// 맥의 허락(문서 폴더·자동화·화면 기록)은 띄운 앱마다 따로라, 같은 셸이라도 어느 터미널 안인지에 따라 되고 안 되고가 갈린다.
// 한 줄에 하나씩 JSON: { "check", "ok", "ms", "detail" }. 비밀 값은 읽지도 싣지도 않는다(있는지·개수·지문만).
// 허락 창이 뜨면 그 명령은 답을 기다리며 멈춘다 → 항목마다 시간 제한을 두고, 넘으면 「timeout」.
import { execFile } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { rmSync, statSync } from "node:fs";
import os from "node:os";
import path from "node:path";

export interface EnvLine {
  check: string;
  ok: boolean;
  ms: number;
  detail: Record<string, unknown>;
}

const LIMIT_MS = 8_000;

interface Ran {
  code: number | null;
  out: string;
  err: string;
  timeout: boolean;
}
function run(file: string, args: string[], ms = LIMIT_MS): Promise<Ran> {
  return new Promise((resolve) => {
    const c = execFile(file, args, { encoding: "utf8", timeout: ms, killSignal: "SIGKILL", maxBuffer: 8 * 1024 * 1024 }, (e, out, err) => {
      const x = e as (NodeJS.ErrnoException & { killed?: boolean; code?: number | string }) | null;
      resolve({ code: x ? (typeof x.code === "number" ? x.code : null) : 0, out, err: x && typeof x.code === "string" ? x.code : err, timeout: x?.killed === true });
    });
    c.stdin?.end();
  });
}

/** 오류 글에서 집 폴더 이름을 지우고 한 줄로 */
export const tidy = (s: string): string => s.replaceAll(os.homedir(), "~").replace(/\s+/g, " ").trim().slice(0, 160);
const failed = (r: Ran) => (r.timeout ? { why: "timeout" } : { why: tidy(r.err) || `exit ${r.code}` });
const mark = (s: string) => createHash("sha256").update(s).digest("hex").slice(0, 12);

type Check = () => Promise<{ ok: boolean; detail: Record<string, unknown> }>;

const folder = (name: string): Check => async () => {
  // node 안에서 읽으면 허락 창이 떴을 때 멈춘 것을 끊을 수 없다
  const r = await run("/bin/ls", ["-A", path.join(os.homedir(), name)]);
  return { ok: r.code === 0, detail: r.code === 0 ? { entries: r.out.split("\n").filter(Boolean).length } : failed(r) };
};

const CHECKS: Record<string, Check> = {
  documents: folder("Documents"),
  desktop: folder("Desktop"),
  downloads: folder("Downloads"),
  osascript: async () => {
    const r = await run("/usr/bin/osascript", ["-e", 'tell application "System Events" to get name of first process whose frontmost is true']);
    return { ok: r.code === 0 && r.out.trim() !== "", detail: r.code === 0 ? {} : failed(r) };
  },
  screencapture: async () => {
    const f = path.join(os.tmpdir(), `otto-env-${randomBytes(6).toString("hex")}.png`);
    try {
      const r = await run("/usr/sbin/screencapture", ["-x", "-t", "png", f]);
      let bytes = 0;
      try {
        bytes = statSync(f).size;
      } catch {
        // 만들지 못함
      }
      return { ok: r.code === 0 && bytes > 0, detail: r.code === 0 && bytes > 0 ? {} : failed(r) };
    } finally {
      rmSync(f, { force: true });
    }
  },
  keychain: async () => {
    // -w·-g 없이 부르면 값은 나오지 않는다. 이름도 싣지 않는다
    const list = await run("/usr/bin/security", ["list-keychains"]);
    const item = await run("/usr/bin/security", ["find-generic-password", "-s", "Claude Code-credentials"]);
    return { ok: list.code === 0 && item.code === 0, detail: { keychains: list.out.split("\n").filter((l) => l.trim()).length, item: item.code === 0, ...(item.code === 0 ? {} : failed(item)) } };
  },
  ssh_agent: async () => {
    const r = await run("/usr/bin/ssh-add", ["-l"]);
    // 0 열쇠 있음 · 1 비어 있음 · 2 붙지 못함
    const keys = r.code === 0 ? r.out.split("\n").filter(Boolean) : [];
    return { ok: r.code === 0 || r.code === 1, detail: { socket: !!process.env.SSH_AUTH_SOCK, keys: keys.length, ...(r.code === 0 || r.code === 1 ? {} : failed(r)) } };
  },
  path: async () => {
    const dirs = (process.env.PATH ?? "").split(":").map((d) => d.replace(os.homedir(), "~"));
    return { ok: dirs.length > 0, detail: { mark: mark(dirs.join(":")), dirs } };
  },
  locale: async () => ({ ok: true, detail: { LANG: process.env.LANG ?? null, LC_ALL: process.env.LC_ALL ?? null, LC_CTYPE: process.env.LC_CTYPE ?? null, TERM: process.env.TERM ?? null, COLORTERM: process.env.COLORTERM ?? null, SHELL: process.env.SHELL ?? null } }),
  ulimit: async () => {
    const r = await run("/bin/sh", ["-c", "ulimit -n; ulimit -u; ulimit -s; umask"]);
    const [files, procs, stack, umask] = r.out.trim().split("\n");
    return { ok: r.code === 0, detail: { files, procs, stack, umask } };
  },
  env_names: async () => {
    // 이름만. 칸마다 다른 것이 당연한 이름은 뺀다
    const names = Object.keys(process.env).filter((n) => !/^(HERDR_|OTTO_|TERM_|_$|SHLVL$|PWD$|OLDPWD$)/.test(n)).sort();
    return { ok: true, detail: { count: names.length, names } };
  },
  claude: async () => {
    const v = await run("claude", ["--version"]);
    if (v.code !== 0) return { ok: false, detail: failed(v) };
    const a = await run("claude", ["auth", "status"], 15_000);
    let loggedIn: boolean | null = null;
    try {
      loggedIn = (JSON.parse(a.out) as { loggedIn?: unknown }).loggedIn === true;
    } catch {
      // 모르는 모양
    }
    return { ok: loggedIn === true, detail: { version: /[\d.]+/.exec(v.out)?.[0] ?? null, loggedIn, ...(a.timeout ? { why: "timeout" } : {}) } };
  },
};

export async function checkEnv(names = Object.keys(CHECKS), each: (l: EnvLine) => void = () => {}): Promise<EnvLine[]> {
  const out: EnvLine[] = [];
  for (const check of names) {
    const at = Date.now();
    const r = await CHECKS[check]!().catch((e: unknown) => ({ ok: false, detail: { why: tidy(e instanceof Error ? e.message : String(e)) } }));
    const l = { check, ok: r.ok, ms: Date.now() - at, detail: r.detail };
    out.push(l);
    each(l);
  }
  return out;
}

/** 볼 항목. 모르는 인자가 하나라도 있으면 null — 허락 창이 뜰 수 있는 일을 뜻하지 않게 돌리지 않는다 */
export function parseChecks(args: readonly string[]): string[] | null {
  if (args.some((a) => !Object.hasOwn(CHECKS, a))) return null;
  return args.length ? [...args] : Object.keys(CHECKS);
}

if (import.meta.main) {
  const names = parseChecks(process.argv.slice(2));
  if (names) await checkEnv(names, (l) => console.log(JSON.stringify(l)));
  else {
    console.error(`node apps/relay/src/env-check.ts [${Object.keys(CHECKS).join("|")} …]`);
    process.exitCode = 2;
  }
}
