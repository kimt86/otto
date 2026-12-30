// ~/.ssh 읽기(읽기만) — 설정의 Host 이름과 열쇠 파일 이름.
//  - Host: 별칭이 또렷한 것만. 와일드카드·부정(!)이 든 이름은 뺀다.
//  - Match: 조건(특히 exec)을 셈하지 않는다. 그 토막은 다음 Host 까지 통째로 건너뛴다.
//  - Include: 따라가되 깊이·파일 수·크기를 막고, 환경 변수·% 글자·** 가 든 것은 따라가지 않는다. Match 안의 Include 도 따라가지 않는다.
//  - 여기서 읽은 주소·계정은 보여 주기만 한다. 실제 접속은 ssh 가 그 별칭으로 제 설정을 읽어 한다.
import { globSync, readdirSync, readFileSync, statSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { expandHome, validAddress, validAlias, validKeyPath, validPort, validUser } from "./model.ts";

export interface ConfigHost {
  alias: string;
  address: string;
  port: number;
  user: string;
  jump: string | null;
}

const MAX_DEPTH = 4;
const MAX_FILES = 64;
const MAX_BYTES = 256 * 1024;
const MAX_HOSTS = 300;

/** 한 줄 → [낱말, 값들]. ssh 처럼 `Key value`·`Key=value`·"따옴표 값" */
export function splitLine(line: string): [string, string[]] | null {
  const s = line.trim();
  if (!s || s.startsWith("#")) return null;
  const m = /^([A-Za-z0-9]+)(?:\s*=\s*|\s+)(.*)$/.exec(s);
  if (!m) return null;
  const args = [...m[2]!.matchAll(/"([^"]*)"|(\S+)/g)].map((x) => x[1] ?? x[2]!);
  const hash = args.findIndex((a) => a.startsWith("#"));
  return [m[1]!.toLowerCase(), hash < 0 ? args : args.slice(0, hash)];
}

export function readConfigHosts(home = os.homedir()): ConfigHost[] {
  const root = path.join(home, ".ssh");
  const found = new Map<string, Map<string, string>>();
  let files = 0;
  /** 지금 토막의 별칭들. null 이면 건너뛰는 토막(Match) */
  let block: string[] | null = [];

  const read = (file: string, depth: number): void => {
    if (depth > MAX_DEPTH || files >= MAX_FILES) return;
    let text: string;
    try {
      const st = statSync(file);
      if (!st.isFile() || st.size > MAX_BYTES) return;
      text = readFileSync(file, "utf8");
    } catch {
      return;
    }
    files++;
    for (const line of text.split(/\r?\n/)) {
      const kv = splitLine(line);
      if (!kv) continue;
      const [key, args] = kv;
      if (key === "match") block = null;
      else if (key === "host") {
        block = args.some((a) => a.startsWith("!")) ? [] : args.filter((a) => validAlias(a) && found.size < MAX_HOSTS);
        for (const a of block) if (!found.has(a)) found.set(a, new Map());
      } else if (key === "include") {
        if (block === null) continue;
        const outer: string[] = block;
        for (const a of args) {
          if (/[%$]|\*\*/.test(a)) continue;
          const pattern = path.resolve(root, expandHome(a, home));
          let hits: string[] = [];
          try {
            hits = /[*?[{]/.test(pattern) ? globSync(pattern).sort() : [pattern];
          } catch {
            // 못 읽는 폴더
          }
          for (const h of hits) {
            read(h, depth + 1);
            block = outer;
          }
        }
      } else if (block && ["hostname", "port", "user", "proxyjump"].includes(key) && args[0]) {
        // ssh 는 처음 나온 값을 쓴다
        for (const a of block) if (!found.get(a)!.has(key)) found.get(a)!.set(key, args[0]);
      }
    }
  };
  read(path.join(root, "config"), 0);

  const out: ConfigHost[] = [];
  for (const [alias, v] of found) {
    const address = (v.get("hostname") ?? alias).replace(/%h/g, alias).toLowerCase();
    const port = Number(v.get("port") ?? 22);
    const user = v.get("user") ?? "";
    const jump = v.get("proxyjump") ?? null;
    if (!validAddress(address) || !validPort(port)) continue;
    out.push({ alias, address, port, user: validUser(user) ? user : "", jump: jump && jump.toLowerCase() !== "none" ? jump.replace(/[\p{C}]/gu, "").slice(0, 120) : null });
  }
  return out;
}

/** ~/.ssh 의 열쇠 — .pub 짝이 있는 파일만. 비밀 열쇠의 내용은 읽지 않고, 종류는 .pub 첫 낱말에서 본다 */
export function readKeys(home = os.homedir()): { path: string; type: string }[] {
  const dir = path.join(home, ".ssh");
  let names: string[];
  try {
    names = readdirSync(dir);
  } catch {
    return [];
  }
  const out: { path: string; type: string }[] = [];
  for (const n of names.sort()) {
    if (!n.endsWith(".pub") || !names.includes(n.slice(0, -4))) continue;
    const p = `~/.ssh/${n.slice(0, -4)}`;
    if (!validKeyPath(p)) continue;
    try {
      if (statSync(path.join(dir, n)).size > 16_384 || !statSync(path.join(dir, n.slice(0, -4))).isFile()) continue;
      const type = readFileSync(path.join(dir, n), "utf8").split(/\s+/)[0] ?? "";
      if (/^(ssh|ecdsa|sk)-[a-z0-9@.-]{3,70}$/.test(type)) out.push({ path: p, type });
    } catch {
      // 못 읽는 파일
    }
  }
  // 흔히 쓰는 것 먼저
  return out.sort((a, b) => Number(b.path.endsWith("/id_ed25519")) - Number(a.path.endsWith("/id_ed25519")));
}
