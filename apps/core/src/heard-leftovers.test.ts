// F2-3: 들은 것 잔재(없어진 이벤트·보내기 형식·죽은 회의록 폴더 이름)가 시험 아닌 소스에 다시 생기지 않는다.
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

describe("들은 것 잔재", () => {
  it("talk.card_updated·TalkPress·MINUTES_FOLDER 는 소스에 없다", () => {
    const files: string[] = [];
    for (const d of ["apps/web/src", "apps/core/src", "connectors"]) walk(path.join(root, d), files);
    const hits = files.filter((f) => /talk\.card_updated|TalkPress|MINUTES_FOLDER|findOrCreateMinutesFolder/.test(readFileSync(f, "utf8")));
    expect(hits.map((f) => path.relative(root, f))).toEqual([]);
  });

  it("App.tsx 는 candidates.changed 를 들은 것 화면에 알린다", () => {
    const app = readFileSync(path.join(root, "apps/web/src/App.tsx"), "utf8");
    expect(app).toMatch(/"candidates\.changed": \(\) => heardEvent\("talk"\)/);
  });
});
