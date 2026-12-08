// O-01(이름 OTTO) 규칙 시험(F1-8): 시험 아닌 소스의 문자열 리터럴 안에 「모모」가 허용 목록 밖에 없다.
// 허용 = 이어받기 자료(kv momo.*·momo_shifts·momo-uploads·.momo/·x-momo-device·MOMO_BAND·아이콘 값)·불용어·LEGACY_AGENT_HOSTS.
// 주석(//·/* */·*)은 보지 않는다. 사용자 실제 이름 글자도 코드에 두지 않는다.
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = path.resolve(import.meta.dirname, "../../..");
const SKIP = new Set(["node_modules", "dist", "dist-remote", ".vite", "coverage"]);

function walk(dir: string, out: string[]): void {
  for (const n of readdirSync(dir)) {
    if (SKIP.has(n)) continue;
    const p = path.join(dir, n);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(ts|tsx)$/.test(n) && !/\.test\.tsx?$/.test(n)) out.push(p);
  }
}

/** 줄에서 주석을 걷어 낸 나머지(문자열 안의 // 는 대충 건드리지 않게 앞에 공백이 있는 // 만) */
function code(line: string): string {
  if (/^\s*(\/\/|\*|\/\*)/.test(line)) return "";
  return line.replace(/\s\/\/ .*$/, "");
}

/** 허용 줄(이어받기 자료·불용어·옛 호스트) — 줄 안에 이 낱말이 있으면 통과 */
const ALLOW = [/LEGACY_MINUTES_FOLDER/, /momo\./i, /momo_/i, /momo-/i, /\.momo/i, /MOMO_BAND/, /LEGACY_AGENT_HOSTS/, /STOP/i, /불용어/, /x-momo/i];

describe("O-01 이름", () => {
  it("문자열 리터럴 안의 「모모」는 허용 목록뿐", () => {
    const files: string[] = [];
    for (const d of ["apps/web/src", "apps/core/src", "connectors"]) walk(path.join(root, d), files);
    const bad: string[] = [];
    for (const f of files) {
      if (f.endsWith("memory/facts.ts")) continue; // 불용어 목록(이어받기 자료)
      readFileSync(f, "utf8").split("\n").forEach((l, i) => {
        const c = code(l);
        if (!/["'`][^"'`]*모모/.test(c)) return;
        if (ALLOW.some((a) => a.test(c))) return;
        bad.push(`${path.relative(root, f)}:${i + 1}: ${l.trim().slice(0, 120)}`);
      });
    }
    expect(bad).toEqual([]);
  });
});
