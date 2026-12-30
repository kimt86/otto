// ssh 가 낸 글 → 막힌 까닭. LC_ALL=C 라 OpenSSH 의 영어 원문만 본다. 모르면 other 로 두고 지어내지 않는다.
import type { MachineFail, MachineReason } from "@otto/shared/machines";
import type { Machine } from "./model.ts";
import { hostAlias } from "./ssh.ts";

const CLEAN = /[\p{C}]/gu;

function reasonOf(s: string): MachineReason | null {
  if (/REMOTE HOST IDENTIFICATION HAS CHANGED|Host key for \S+ has changed/.test(s)) return "hostkey_changed";
  if (/No \S+ host key is known for|Host key verification failed|no matching host key type found/i.test(s)) return "hostkey_unknown";
  if (/remote port forwarding failed/i.test(s)) return "forward_refused";
  if (/Could not resolve hostname/i.test(s)) return "name_unknown";
  if (/UNPROTECTED PRIVATE KEY FILE|bad permissions/i.test(s)) return "key_perms";
  if (/Permission denied|Too many authentication failures|No more authentication methods/i.test(s)) return "auth_denied";
  if (/timed out/i.test(s)) return "timeout";
  if (/kex_exchange_identification/i.test(s)) return "dropped";
  if (/Connection refused|No route to host|Network is unreachable|Host is down|Connection reset|Connection closed by|stdio forwarding failed|Broken pipe|not responding/i.test(s)) return "unreachable";
  return null;
}

/** chain: 경유 기기들(가까운 것부터) */
export function classify(stderr: string, m: Machine, chain: readonly Machine[] = [], timedOut = false): MachineFail {
  const inner = /UNKNOWN port 65535|stdio forwarding failed/i.test(stderr);
  // 지문 문제는 이름(HostKeyAlias)이 글에 있어 어느 기기인지 바로 안다
  const at = chain.find((c) => new RegExp(`(?:known for|key for) ${hostAlias(c.id)}\\b`).test(stderr));
  if (at) return { reason: "jump_failed", via: at.id, viaReason: reasonOf(stderr) ?? "other" };
  if (inner && chain.length) {
    // 경유 기기까지는 갔고 거기서 이 기기로 못 간 것
    if (/open failed|stdio forwarding failed/i.test(stderr)) return { reason: /name|resolve/i.test(/open failed:.*/i.exec(stderr)?.[0] ?? "") ? "name_unknown" : /timed out/i.test(stderr) ? "timeout" : "unreachable" };
    const own = stderr.replace(/^.*UNKNOWN port 65535.*$/gim, "");
    // 어느 경유에서 막혔는지: 글에 나온 주소로. 모르면 가장 가까운 것
    const hop = chain.find((c) => own.includes(`${c.user}@${c.address}:`) || own.includes(`host ${c.address} port ${c.port}`)) ?? chain[0]!;
    return { reason: "jump_failed", via: hop.id, viaReason: reasonOf(own) ?? "unreachable" };
  }
  const r = reasonOf(stderr);
  if (r === "hostkey_unknown" && m.hostKey) return { reason: "hostkey_changed" };
  if (r) return { reason: r };
  if (timedOut) return { reason: "timeout" };
  const last = stderr.replace(/\r/g, "").split("\n").map((l) => l.replace(CLEAN, "").trim()).filter(Boolean).at(-1);
  return { reason: "other", ...(last ? { detail: last.slice(0, 200) } : {}) };
}
