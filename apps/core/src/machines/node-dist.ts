// OTTO 전용 node — 기기에 node 가 없거나 낮을 때 ~/.otto-remote/node/<판>/ 에 넣는다. 그 기기의 node·PATH·셸 설정은 건드리지 않고, 지울 때 ~/.otto-remote 와 함께 없어진다.
// nodejs.org 의 공식 배포본을 이 맥이 받아 여기 적힌 해시로 확인한 뒤 ssh 로 보내고, 기기가 해시를 한 번 더 본다. 해시는 https://nodejs.org/dist/<판>/SHASUMS256.txt.
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { SetupError, type NodeNeed, type Remote } from "./remote.ts";

/** 24.6 이상이면 돈다(remote.ts NODE_MIN). 이 판의 nodejs.org 배포본으로 설치 시험을 지났다. 올리면 새로 넣는 기기부터 쓴다 */
export const NODE_VERSION = "v26.15.1";
const SHA256: Record<string, string> = {
  "darwin-arm64": "61736b6519adcc3142aba5a7cffe0763cd750f96b58a27ea4c95f109d9fe6515",
  "darwin-x64": "e03baed9ebdf74d98987bff133984d3546458ace517fe6669c6e995ff0c61a32",
  "linux-arm64": "445cbe20f8dd106dabd470c81bcb0f7758684dac81dc2b68dffcb8af6de927b5",
  "linux-x64": "1866b4e5a0116e006cdffd40c32980429760613406df18fa5e8900efd0a662cd",
};
export const nodeFits = (platform: string): boolean => platform in SHA256;
export const nodeWhere = `~/.otto-remote/node/${NODE_VERSION}/`;

export type NodeDist = (platform: string) => Promise<Buffer>;
const sha = (b: Buffer): string => createHash("sha256").update(b).digest("hex");

/** 받아 둔 것이 온전하면 그것, 아니면 받는다. 해시가 다르면 쓰지 않는다 */
export const nodeDist = (dir: string, get: (url: string) => Promise<Buffer> = download): NodeDist => async (platform) => {
  const want = SHA256[platform]!;
  const name = `node-${NODE_VERSION}-${platform}.tar.gz`;
  const file = path.join(dir, name);
  try {
    const have = readFileSync(file);
    if (sha(have) === want) return have;
  } catch {
    // 아직 받지 않았다
  }
  let got: Buffer;
  try {
    got = await get(`https://nodejs.org/dist/${NODE_VERSION}/${name}`);
  } catch (e) {
    throw new SetupError("node_fetch", e instanceof Error ? e.message : String(e));
  }
  if (sha(got) !== want) throw new SetupError("node_fetch", "sha256");
  // 앞 판을 받아 둔 것은 다시 쓰지 않는다
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const tmp = `${file}.${process.pid}`;
  writeFileSync(tmp, got, { mode: 0o600 });
  renameSync(tmp, file);
  return got;
};
async function download(url: string): Promise<Buffer> {
  const r = await fetch(url, { signal: AbortSignal.timeout(300_000) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return Buffer.from(await r.arrayBuffer());
}

/**
 * 기기에 넣는다. 옆 폴더에 풀어 해시와 실행을 확인한 뒤에만 제 이름을 준다.
 * 맥은 node 하나면 되고, 리눅스는 node-pty 를 빌드할 때 쓰는 npm·헤더까지 둔다.
 */
export async function putNode(remote: Remote, need: NodeNeed, dist: NodeDist): Promise<void> {
  const tgz = await dist(need.platform);
  const top = `node-${NODE_VERSION}-${need.platform}`;
  const only = need.platform.startsWith("darwin") ? ` '${top}/bin/node' '${top}/LICENSE'` : "";
  const script = `umask 077; d="$HOME/.otto-remote/node"; n="$d/.new-$$"; mkdir -p "$n" && trap 'rm -rf "$n"; rmdir "$d" "$HOME/.otto-remote" 2>/dev/null' EXIT || exit 1
cat >"$n/a.tgz" || exit 1
h=$( (sha256sum "$n/a.tgz" 2>/dev/null || shasum -a 256 "$n/a.tgz") | cut -d" " -f1)
[ "$h" = "${sha(tgz)}" ] || { echo "sha256" >&2; exit 2; }
tar -xzf "$n/a.tgz" -C "$n"${only} || exit 1
v=$("$n/${top}/bin/node" --version </dev/null) || exit 3
[ "$v" = "${NODE_VERSION}" ] || exit 3
rm -rf "$d/${NODE_VERSION}" && mv "$n/${top}" "$d/${NODE_VERSION}" && echo otto-node`;
  const x = await remote([`sh -c '${script.replaceAll("'", `'\\''`)}'`], { input: tgz, timeoutMs: 900_000 });
  if (!x.ok) throw new SetupError("ssh", "", x.fail);
  if (x.r.stdout.includes("otto-node")) return;
  // 이 배포본이 돌지 않는 기기(옛 운영체제·musl)는 처음 까닭 그대로 알린다
  if (x.r.code === 3) throw new SetupError(need.reason, x.r.stderr.trim().slice(-300));
  throw new SetupError(x.r.timedOut || x.r.code === 255 ? "interrupted" : "damaged", x.r.stderr.trim().slice(-300));
}

/** 설치가 끝까지 가지 못했을 때 방금 넣은 node 만 뺀다 */
export async function dropNode(remote: Remote): Promise<void> {
  await remote([`sh -c 'd="$HOME/.otto-remote"; [ -e "$d/state.json" ] || { rm -rf "$d/node"; rmdir "$d" 2>/dev/null; }; :'`], { input: "" });
}
