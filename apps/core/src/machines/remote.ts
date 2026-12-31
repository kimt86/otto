// 설치 글을 기기에서 돌리기. 글과 요청은 모두 표준 입력으로 가고, 명령줄에는 정해진 글과 node 의 경로만 있다 — 토큰이 그 기기의 프로세스 목록에 보이지 않는다.
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import path from "node:path";
import { MACHINE_STEPS, type InstallReason, type MachineFail, type MachineStep } from "@otto/shared/machines";
import { REPO } from "./bundle.ts";
import { FIND_PATH } from "./inspect.ts";
import type { SetupRequest, SetupStatus } from "./remote-setup.ts";
import { shq, type RunResult } from "./ssh.ts";

/**
 * 원격 기기의 relay 와 지킴이가 돌 수 있는 가장 낮은 node [major, minor]. 24 는 24.6.0 으로 돌려 본 것까지만 받는다.
 * 이 저장소를 돌리는 hub 는 더 높다(package.json 의 engines). 기기는 남의 것이라 node 를 올리게 하지 않는 쪽을 택했다.
 */
export const NODE_MIN = [24, 6] as const;
type NodeVersion = readonly [number, number];
export const nodeOk = ([major, minor]: NodeVersion): boolean => major > NODE_MIN[0] || (major === NODE_MIN[0] && minor >= NODE_MIN[1]);
/** relay 의 config.ts 와 같은 값 */
const PERMISSION_HOOK_TIMEOUT_S = 7 * 24 * 3600;

/** ssh 한 번. 연결이 안 되면 fail */
export type Remote = (command: string[], o: { input: string | Buffer; timeoutMs?: number; onOut?: (s: string) => void }) => Promise<{ ok: true; r: RunResult } | { ok: false; fail: MachineFail }>;

export class SetupError extends Error {
  readonly reason: InstallReason;
  readonly ssh: MachineFail | undefined;
  constructor(reason: InstallReason, detail = "", ssh?: MachineFail) {
    super(detail);
    this.reason = reason;
    this.ssh = ssh;
  }
}

const PROBE = `
${FIND_PATH}echo "otto:path=$PATH"
echo "otto:os=$(uname -s)"
echo "otto:arch=$(uname -m)"
echo "otto:owner=$(sed -n 's/.*"machineId": *"\\([A-Za-z0-9_-]*\\)".*/\\1/p' "$HOME/.otto-remote/state.json" 2>/dev/null | head -n 1)"
for d in "$HOME"/.otto-remote/node/v*/bin; do [ -x "$d/node" ] && v=$("$d/node" --version 2>/dev/null </dev/null) && echo "otto:node=$v $d/node"; done
IFS=:
for d in $PATH; do
  [ -x "$d/node" ] || continue
  v=$("$d/node" --version 2>/dev/null </dev/null) || continue
  echo "otto:node=$v $d/node"
done
echo "otto:end=1"
`;
export interface Probe {
  /** PATH 에서 찾은 자리 그대로(링크를 풀지 않는다). 이 자리가 실행 글에 적힌다 */
  node: string;
  path: string;
}

/** 쓸 node 가 없는 기기. 전용 node 를 넣을 수 있는지 가릴 것들 */
export interface NodeNeed {
  reason: "node_missing" | "node_old";
  detail: string;
  /** nodejs.org 배포본의 이름 꼴(darwin-arm64) */
  platform: string;
  /** 그 기기에 이미 있는 설치 기록의 기기 id */
  owner: string | null;
}
export class NodeMissing extends SetupError {
  readonly need: NodeNeed;
  constructor(need: NodeNeed) {
    super(need.reason, need.detail);
    this.need = need;
  }
}

/** 그 기기의 node 와 PATH. 전에 넣은 전용 node 가 먼저고, 다음은 NODE_MIN 이상 가운데 PATH 에서 먼저 나오는 것 */
export async function probe(remote: Remote): Promise<Probe> {
  const x = await remote(["sh", "-s"], { input: PROBE, timeoutMs: 40_000 });
  if (!x.ok) throw new SetupError("ssh", "", x.fail);
  if (!/^otto:end=1\r?$/m.test(x.r.stdout)) throw new SetupError("other", x.r.stderr.trim().slice(-300));
  const nodes = [...x.r.stdout.matchAll(/^otto:node=v(\d+)\.(\d+)\.\S* (\/\S*)\r?$/gm)].map((m) => ({ v: [Number(m[1]), Number(m[2])] as const, file: m[3]! }));
  const word = (k: string) => new RegExp(`^otto:${k}=([A-Za-z0-9_-]+)\\r?$`, "m").exec(x.r.stdout)?.[1] ?? null;
  const cpu = word("arch") ?? "";
  const need = (reason: NodeNeed["reason"], detail = "") => new NodeMissing({ reason, detail, platform: `${(word("os") ?? "").toLowerCase()}-${/^(aarch64|arm64)$/.test(cpu) ? "arm64" : cpu === "x86_64" ? "x64" : cpu}`, owner: word("owner") });
  if (!nodes.length) throw need("node_missing");
  const good = nodes.find((n) => nodeOk(n.v) && /^\/[A-Za-z0-9._/@+-]{1,300}$/.test(n.file));
  if (!good) throw need("node_old", `v${nodes.map((n) => n.v).sort((a, b) => b[0] - a[0] || b[1] - a[1])[0]!.join(".")}`);
  // 셸 글에 끼워 넣을 것이라 이상한 칸은 버린다
  const dirs = (/^otto:path=(.*)$/m.exec(x.r.stdout)?.[1] ?? "").split(":").filter((d) => /^\/[^'"\\$`\p{C}]{0,300}$/u.test(d));
  return { node: good.file, path: [...new Set([...dirs, path.posix.dirname(good.file), "/usr/bin", "/bin", "/usr/sbin", "/sbin"])].join(":").slice(0, 8000) };
}

const js = (file: string): string => stripTypeScriptTypes(readFileSync(file, "utf8"));
/** 보낼 글: 설치 글(타입을 벗긴 것) + 마지막 줄에 요청. 끊겨 잘리면 마지막 줄이 없어 아무 일도 하지 않는다 */
export function setupScript(req: Record<string, unknown>, repo = REPO): string {
  const relay = path.join(repo, "apps/relay/src");
  const all = { ...req, hooks: js(path.join(relay, "settings-hooks.ts")), tee: js(path.join(relay, "statusline-tee.ts")), permissionTimeoutS: PERMISSION_HOOK_TIMEOUT_S, holdS: PERMISSION_HOOK_TIMEOUT_S - 30, nodeMin: NODE_MIN };
  return `${js(path.join(import.meta.dirname, "remote-setup.ts"))}\nawait main(${JSON.stringify(all)});\n`;
}

type Results = {
  status: SetupStatus;
  prepare: { port: number; hookPort: number };
  activate: Record<string, never>;
  settle: { kept: string[] };
  uninstall: { left: string[] };
};
type Req<K> = K extends SetupRequest["do"] ? Omit<Extract<SetupRequest, { do: K }>, "do" | "hooks" | "tee" | "permissionTimeoutS" | "holdS" | "nodeMin"> : never;

export async function setup<K extends SetupRequest["do"]>(remote: Remote, node: string, what: K, req: Req<K>, o: { timeoutMs?: number; onStep?: (s: MachineStep) => void; repo?: string | undefined } = {}): Promise<Results[K]> {
  let buf = "";
  const x = await remote([`${shq(node)} --input-type=module -`], {
    input: setupScript({ ...req, do: what }, o.repo),
    timeoutMs: o.timeoutMs ?? 120_000,
    onOut: (s) => {
      const lines = (buf + s).split("\n");
      buf = lines.pop()!.slice(-4096);
      for (const l of lines) {
        const m = /^otto:\{"step":"([a-z]+)"\}/.exec(l)?.[1];
        if (m && (MACHINE_STEPS as readonly string[]).includes(m)) o.onStep?.(m as MachineStep);
      }
    },
  });
  if (!x.ok) throw new SetupError("ssh", "", x.fail);
  for (const l of x.r.stdout.split("\n").reverse()) {
    if (!l.startsWith("otto:{")) continue;
    let v: { result?: Results[K]; fail?: InstallReason; detail?: string };
    try {
      v = JSON.parse(l.slice(5)) as typeof v;
    } catch {
      continue;
    }
    if (v.result) return v.result;
    if (v.fail) throw new SetupError(v.fail, v.detail ?? "");
  }
  throw new SetupError(x.r.timedOut || x.r.code === 255 ? "interrupted" : "other", x.r.stderr.trim().slice(-300));
}

/** 묶음 올리기. 끝까지 온 것만 제 이름을 얻고, 받은 쪽이 해시를 한 번 더 본다 */
export async function upload(remote: Remote, version: string, tgz: Buffer): Promise<void> {
  if (!/^[a-z0-9]{8,40}$/.test(version)) throw new SetupError("other", "version");
  const f = `$d/${version}.tgz`;
  const x = await remote([`sh -c 'umask 077; d="$HOME/.otto-remote"; mkdir -p "$d" && cat >"${f}.part" && mv -f "${f}.part" "${f}" && echo otto-sent'`], { input: tgz, timeoutMs: 900_000 });
  if (!x.ok) throw new SetupError("ssh", "", x.fail);
  if (!x.r.stdout.includes("otto-sent")) throw new SetupError(x.r.timedOut ? "interrupted" : "other", x.r.stderr.trim().slice(-300));
}
