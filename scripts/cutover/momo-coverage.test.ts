// 모모 소스 파일 목록 대조(U49 — O-02) 시험. 규칙은 합성 목록으로, 실제 대조는 모모 저장소가 있을 때만(읽기만 — 파일 목록과 이름).
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { candidates, coverage, globToRegExp, listSources, main, readNotMoved } from "./momo-coverage.mjs";

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const MOMO = path.join(os.homedir(), "Projects", "momo");
const migrationMd = () => fs.readFileSync(path.join(REPO, "docs", "migration.md"), "utf8");

describe("규칙", () => {
  it("글롭: * 는 한 조각, ** 는 여러 조각", () => {
    expect(globToRegExp("apps/web/src/home-*").test("apps/web/src/home-board.tsx")).toBe(true);
    expect(globToRegExp("apps/web/src/home-*").test("apps/web/src/home-x/y.ts")).toBe(false);
    expect(globToRegExp("apps/web/mock/**").test("apps/web/mock/a/b/c.ts")).toBe(true);
    expect(globToRegExp("apps/web/src/nanalog.ts").test("apps/web/src/nanalogXts")).toBe(false);
  });

  it("이름 바꿈: 표(파일 하나 → 폴더 앞머리 순) 다음 momo→otto", () => {
    expect(candidates("apps/web/src/nanalog/nanalog-space.css")).toContain("apps/web/src/records/records-space.css");
    expect(candidates("apps/web/src/nanalog/ledger/ledger.css")).toContain("apps/web/src/records/ledger/ledger.css");
    expect(candidates("apps/web/src/nanalog/lib/doc/blocks.ts")).toContain("scripts/cutover/nanalog-read/doc/blocks.ts");
    expect(candidates("apps/core/src/momo/line.ts")).toContain("apps/core/src/otto/line.ts");
    expect(candidates("apps/web/src/momo-chat.tsx")).toContain("apps/web/src/otto-chat.tsx");
    expect(candidates("apps/core/src/api/tasks.ts")).toContain("apps/core/src/api/aside.ts");
  });

  it("§2.1 읽기: 백틱 안 경로만 패턴, 까닭 글(「 — 」 뒤)의 백틱은 패턴이 아님", () => {
    const md = [
      "## 2. 표",
      "### 2.1 안 옮김 목록",
      "설명 줄",
      "- `apps/a/*`·`apps/b/c.ts` — 까닭 `scripts/x/` 를 보라",
      "- org_* 표 — 경로 아님",
      "## 3. 다음",
      "- `apps/zzz/**` — 절 밖",
    ].join("\n");
    expect(readNotMoved(md).map((n: { pattern: string }) => n.pattern)).toEqual(["apps/a/*", "apps/b/c.ts"]);
  });

  it("실제 docs/migration.md §2.1 에 패턴이 있다", () => {
    const pats = readNotMoved(migrationMd()).map((n: { pattern: string }) => n.pattern);
    expect(pats).toContain("apps/web/src/nanalog/lib/**");
    expect(pats).toContain("scripts/launchd/install*.sh");
    expect(pats.length).toBeGreaterThan(20);
  });

  it("차례: 경로로 옮김 → §2.1 안 옮김 → 같은 꾸러미 같은 이름 → 빠짐", () => {
    const notMoved = readNotMoved("### 2.1 x\n- `apps/web/src/home-*` — 다시 짬\n");
    const rep = coverage({
      momoFiles: ["apps/core/src/a.ts", "apps/web/src/home-view.tsx", "apps/web/src/videos.css", "apps/web/src/lost.ts", "packages/shared/src/b.ts"],
      ottoFiles: ["apps/core/src/a.ts", "apps/web/src/today/home-view.tsx", "apps/web/src/records/videos/videos.css", "apps/core/src/b.ts"],
      notMoved,
    });
    expect(rep.moved).toEqual([
      { momo: "apps/core/src/a.ts", otto: "apps/core/src/a.ts", how: "path" },
      { momo: "apps/web/src/videos.css", otto: "apps/web/src/records/videos/videos.css", how: "name" },
    ]);
    // home-view.tsx 는 같은 이름이 OTTO 에 있어도 §2.1 이 먼저(다시 짠 것을 옮김으로 세지 않음)
    expect(rep.notMoved).toEqual([{ momo: "apps/web/src/home-view.tsx", pattern: "apps/web/src/home-*" }]);
    // 다른 꾸러미(apps/core)의 같은 이름은 옮김이 아님
    expect(rep.missing).toEqual(["apps/web/src/lost.ts", "packages/shared/src/b.ts"]);
  });
});

describe("파일 목록", () => {
  let dir: string;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "otto-coverage-"));
  });
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  it("소스 확장자만, node_modules·dist·점 폴더는 뺀다", () => {
    const put = (p: string) => {
      fs.mkdirSync(path.dirname(path.join(dir, p)), { recursive: true });
      fs.writeFileSync(path.join(dir, p), "x");
    };
    for (const p of ["apps/web/src/a.tsx", "apps/web/src/a.css", "apps/asr/q.py", "scripts/run.sh", "scripts/x.mjs", "apps/web/src/b.json", "apps/web/node_modules/m/i.ts", "apps/web/dist/x.js", "apps/g2/dist-remote/y.ts", "apps/asr/.venv/lib/z.py", "apps/web/.nanalog-orig/k.ts", "docs/d.ts"])
      put(p);
    expect(listSources(dir)).toEqual(["apps/asr/q.py", "apps/web/src/a.css", "apps/web/src/a.tsx", "scripts/run.sh", "scripts/x.mjs"]);
  });
});

describe.skipIf(!fs.existsSync(path.join(MOMO, "apps")))("실제 모모 저장소 대조(O-02 — 모모는 읽기만)", () => {
  it("모모 apps/·packages/·connectors/·scripts/ 의 모든 소스 파일이 OTTO 에 옮겨졌거나 §2.1 안 옮김 목록에 있다 — 빠짐 0", () => {
    const lines: string[] = [];
    const rep = main(["--momo", MOMO, "--otto", REPO], { log: (s: string) => lines.push(s) });
    expect(rep.total).toBeGreaterThan(500);
    expect(rep.missing).toEqual([]);
    // §2.1 의 패턴은 모두 모모 파일 하나 이상에 맞는다(낡은 줄이 남지 않게)
    expect(rep.unusedPatterns).toEqual([]);
    expect(lines[0]).toMatch(/빠짐 0$/);
  });
});
