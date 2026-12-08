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
    const body = handlerBody(app, "candidates.changed");
    expect(body).toContain('heardEvent("talk")');
  });

  // App.tsx 처리기 묶음 맨 위의 `...core`(HEARD_CORE_TYPES) 를 같은 이름 줄이 덮으면 window "otto:core" 로 안 간다 —
  // 같은 이름을 다시 쓰는 줄은 core[type] 을 함께 불러야 한다(대화 상세 후보함·첫 화면이 버스로 다시 읽힘).
  it("HEARD_CORE_TYPES 이름을 다시 쓰는 App.tsx 처리기는 core[type] 도 부른다", () => {
    const app = readFileSync(path.join(root, "apps/web/src/App.tsx"), "utf8");
    const coreEvents = readFileSync(path.join(root, "apps/web/src/heard/core-events.ts"), "utf8");
    const list = /HEARD_CORE_TYPES = \[([^\]]+)\]/.exec(coreEvents)?.[1] ?? "";
    const types = [...list.matchAll(/"([^"]+)"/g)].map((m) => m[1]!);
    expect(types).toContain("candidates.changed");
    expect(app).toContain("...core,");
    const overridden = types.filter((t) => app.includes(`"${t}":`));
    expect(overridden).toEqual(expect.arrayContaining(["talk.project", "candidates.changed"]));
    for (const t of overridden) expect(handlerBody(app, t), t).toContain(`core["${t}"]!(ev, info)`);
  });
});

/** App.tsx 에서 `"type": …` 처리기 한 개의 글(다음 처리기 줄 또는 묶음 끝까지) */
function handlerBody(app: string, type: string): string {
  const start = app.indexOf(`"${type}":`);
  expect(start, type).toBeGreaterThanOrEqual(0);
  const rest = app.slice(start);
  const end = rest.slice(1).search(/\n\s*("[a-z0-9_.]+":|\/\/|\},?\n\s*\{)/i);
  return end < 0 ? rest : rest.slice(0, end + 1);
}
