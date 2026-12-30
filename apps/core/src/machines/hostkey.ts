// 기기 지문 — 읽기(ssh-keyscan)·견주기. 적는 것은 사용자가 확인한 것뿐이다(service.ts trust).
// 경유가 있거나 ssh 설정으로 들어가는 기기는 ssh-keyscan 이 닿지 못한다. 그때는 ssh 로 지문만 받고 로그인은 시도하지 않는다
// (인증 방법을 none 하나로 두어 열쇠를 내밀지 않는다). 받은 지문은 빈 임시 파일에 적히고, 사용자가 확인하기 전에는 쓰지 않는다.
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import path from "node:path";
import type { MachineFail, MachineFingerprint, MachineScan } from "@otto/shared/machines";
import { classify } from "./fail.ts";
import type { HostKeyLine, Machine } from "./model.ts";
import { sshArgs, SSH_BIN, SSH_KEYSCAN_BIN, type Runner, type SshFiles } from "./ssh.ts";

export const fingerprint = (k: HostKeyLine): MachineFingerprint => ({ type: k.type, sha256: `SHA256:${createHash("sha256").update(Buffer.from(k.key, "base64")).digest("base64").replace(/=+$/, "")}` });

/** known_hosts 꼴의 글 → 열쇠 줄. 글 안의 종류와 열쇠 앞머리에 든 종류가 다르면 버린다 */
export function parseHostKeys(text: string): HostKeyLine[] {
  const out: HostKeyLine[] = [];
  for (const line of text.split("\n")) {
    if (!line || line.startsWith("#") || line.startsWith("@")) continue;
    const [, type, key] = line.trim().split(/\s+/);
    if (!type || !key || !/^[A-Za-z0-9+/]{20,4000}={0,2}$/.test(key) || !/^[a-z0-9@.-]{3,80}$/.test(type)) continue;
    const buf = Buffer.from(key, "base64");
    const n = buf.length > 4 ? buf.readUInt32BE(0) : 0;
    if (buf.subarray(4, 4 + n).toString("latin1") !== type) continue;
    if (!out.some((k) => k.key === key)) out.push({ type, key });
  }
  const rank = (t: string) => (t === "ssh-ed25519" ? 0 : t.startsWith("ecdsa") ? 1 : 2);
  return out.sort((a, b) => rank(a.type) - rank(b.type)).slice(0, 12);
}

/**
 * 확인한 것과 견주기. 확인한 종류 가운데 하나라도 다른 열쇠면 바뀐 것이다.
 * 겹치는 종류가 하나도 없어도 바뀐 것으로 본다(같은 기기인지 알 길이 없다).
 */
export function matchKeys(known: readonly HostKeyLine[] | null, seen: readonly HostKeyLine[]): MachineScan["match"] {
  if (!known?.length) return "new";
  const common = seen.filter((s) => known.some((k) => k.type === s.type));
  return common.length > 0 && common.every((s) => known.some((k) => k.key === s.key)) ? "same" : "changed";
}

export async function readHostKeys(
  m: Machine,
  chain: readonly Machine[],
  f: SshFiles,
  run: Runner,
  bins: { ssh?: string; keyscan?: string } = {},
): Promise<{ ok: true; keys: HostKeyLine[] } | { ok: false; fail: MachineFail }> {
  if (!m.jump && m.auth.kind !== "config") {
    const r = await run(bins.keyscan ?? SSH_KEYSCAN_BIN, ["-T", "8", "-p", String(m.port), "--", m.address], { timeoutMs: 15_000 });
    const keys = parseHostKeys(r.stdout);
    if (keys.length) return { ok: true, keys };
    // 닿지 않아도 아무 말 없이 끝나는 판이 있다
    const fail = classify(r.stderr.replace(/^#.*$/gm, ""), { ...m, hostKey: null }, [], r.timedOut);
    return { ok: false, fail: fail.reason === "other" || fail.reason === "hostkey_unknown" ? { reason: /getaddrinfo|nodename|not known/i.test(r.stderr) ? "name_unknown" : "unreachable" } : fail };
  }
  const tmp = mkdtempSync(path.join(f.dir, "scan-"));
  const file = path.join(tmp, "k");
  try {
    const extra = ["-T", "-o", `UserKnownHostsFile=${file}`, "-o", "StrictHostKeyChecking=accept-new", "-o", "HashKnownHosts=no", "-o", "PreferredAuthentications=none", "-o", "PubkeyAuthentication=no", "-o", "ClearAllForwardings=yes"];
    const r = await run(bins.ssh ?? SSH_BIN, sshArgs(m, "batch", f, extra, ["true"]), { timeoutMs: 25_000 });
    let text = "";
    try {
      text = readFileSync(file, "utf8");
    } catch {
      // 지문을 받기 전에 끊겼다
    }
    const keys = parseHostKeys(text);
    return keys.length ? { ok: true, keys } : { ok: false, fail: classify(r.stderr, { ...m, hostKey: null }, chain, r.timedOut) };
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}
