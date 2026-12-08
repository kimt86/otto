// O-01(이름 OTTO) 규칙 시험(F1-8): 시험 아닌 소스의 문자열 리터럴 안에 「모모」가 허용 목록 밖에 없다.
// 허용 = 「파일 + 그 줄의 식별자」 셋뿐: cc/tokens.ts LEGACY_AGENT_HOSTS(옛 비서 이름)·google drive.ts LEGACY_MINUTES_FOLDER(옛 회의록 폴더)·
// memory/facts.ts 불용어 목록(STOPWORDS). 줄 어디든 낱말이 있으면 통과시키던 넓은 허용(stop·momo- 등)은 새 화면 글을 놓쳐 좁혔다.
// 주석(//·/* */·*)은 보지 않는다. 줄 단위라 따옴표가 앞줄에 있는 여러 줄 템플릿 리터럴 안의 「모모」는 못 잡는다(2026-12-08 직접 grep 으로 없음 확인).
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

/** 허용 — 저장소 기준 파일 경로 + 그 줄에 있어야 하는 식별자 */
const ALLOW: readonly { file: string; id: RegExp }[] = [
  { file: "apps/core/src/cc/tokens.ts", id: /\bLEGACY_AGENT_HOSTS\b/ },
  { file: "connectors/google/src/drive.ts", id: /\bLEGACY_MINUTES_FOLDER\b/ },
  { file: "apps/core/src/memory/facts.ts", id: /"otto", "모모",\s*$/ }, // STOP 목록 줄(낱말 목록 끝 — 따옴표만 있는 줄)
];

describe("O-01 이름", () => {
  it("문자열 리터럴 안의 「모모」는 허용 목록뿐", () => {
    const files: string[] = [];
    for (const d of ["apps/web/src", "apps/core/src", "connectors"]) walk(path.join(root, d), files);
    const bad: string[] = [];
    for (const f of files) {
      const rel = path.relative(root, f);
      readFileSync(f, "utf8").split("\n").forEach((l, i) => {
        const c = code(l);
        if (!/["'`][^"'`]*모모/.test(c)) return;
        if (ALLOW.some((a) => a.file === rel && a.id.test(c))) return;
        bad.push(`${rel}:${i + 1}: ${l.trim().slice(0, 120)}`);
      });
    }
    expect(bad).toEqual([]);
  });
});
