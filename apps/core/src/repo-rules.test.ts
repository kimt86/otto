// 저장소 규칙 시험(U03): launchd 는 파일(템플릿)만 두고, 코드·스크립트가 launchctl 로 등록·로드하지 않는다.
// 허용 목록은 둘뿐이다: apps/relay/src/install.ts 의 --load 분기(U07)와, 다른 기기에 보내 돌리는 설치 글 apps/core/src/machines/remote-setup.ts(O-120).
// 그 자리는
// 「launchctl 허용 시작」·「launchctl 허용 끝」 주석 사이에 두고, 파일마다 그런 구간은 하나만 둔다.
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = path.resolve(import.meta.dirname, "../../..");
const SELF = path.relative(root, import.meta.filename);
const ALLOW_FILES = ["apps/relay/src/install.ts", "apps/core/src/machines/remote-setup.ts"];
/** 가짜를 만들어 놓고 그것만 부르는 시험 도구 */
const FAKE_FILES = ["apps/core/src/machines/test-remote.ts"];
const ALLOW_START = "launchctl 허용 시작";
const ALLOW_END = "launchctl 허용 끝";

/** scripts/ 전체 + apps/** 에서 살필 파일(node_modules·dist·빌드 결과 제외) */
function scanFiles(): string[] {
  const out: string[] = [];
  const skip = new Set(["node_modules", "dist", "dist-remote", ".vite", "coverage"]);
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      if (skip.has(name)) continue;
      const p = path.join(dir, name);
      const st = statSync(p);
      if (st.isDirectory()) walk(p);
      else if (st.size < 2_000_000) out.push(path.relative(root, p));
    }
  };
  for (const d of ["scripts", "apps"]) if (existsSync(path.join(root, d))) walk(path.join(root, d));
  return out;
}

/** launchctl 을 부르는 줄: 등록·로드 계열 하위 명령과 함께 쓰였거나, 실행 인자로 "launchctl" 을 넘김 */
const SUBCOMMAND = /\blaunchctl\b[^\n]*\b(bootstrap|bootout|load|unload|kickstart|enable|disable|submit|remove)\b/;
const SPAWN = /["'`]launchctl["'`]/;
function launchctlHits(text: string): number[] {
  const lines = text.split("\n");
  const hits: number[] = [];
  lines.forEach((l, i) => {
    if (SUBCOMMAND.test(l) || SPAWN.test(l)) hits.push(i + 1);
  });
  return hits;
}

/** 허용 구간(시작~끝 주석 사이) 줄 번호 범위. 구간 개수도 돌려준다 */
function allowedRanges(text: string): [number, number][] {
  const lines = text.split("\n");
  const ranges: [number, number][] = [];
  let start = -1;
  lines.forEach((l, i) => {
    if (l.includes(ALLOW_START)) start = i + 1;
    else if (l.includes(ALLOW_END) && start > 0) {
      ranges.push([start, i + 1]);
      start = -1;
    }
  });
  return ranges;
}

describe("launchctl grep 규칙", () => {
  it("검사 함수가 흔한 꼴을 잡는다(셸·execFile·spawn)", () => {
    expect(launchctlHits("launchctl bootstrap gui/501 x.plist")).toEqual([1]);
    expect(launchctlHits('a\nexecFile("launchctl", ["bootout", label])')).toEqual([2]);
    expect(launchctlHits("spawn('launchctl', args)")).toEqual([1]);
    expect(launchctlHits("launchctl load -w x")).toEqual([1]);
    // 설명 글의 낱말만으로는 걸리지 않는다
    expect(launchctlHits("# launchd 에 등록하지 않는다")).toEqual([]);
  });

  it("scripts/·apps/** 어디에도 launchctl 등록·로드 호출이 없다(허용 목록: relay install.ts --load 분기, 기기 설치 글)", () => {
    const bad: string[] = [];
    for (const f of scanFiles()) {
      if (f === SELF || FAKE_FILES.includes(f)) continue;
      const text = readFileSync(path.join(root, f), "utf8");
      const hits = launchctlHits(text);
      if (!hits.length) continue;
      if (ALLOW_FILES.includes(f)) {
        const ranges = allowedRanges(text);
        if (ranges.length > 1) bad.push(`${f}: 허용 구간이 ${ranges.length}개(한 곳만)`);
        for (const h of hits) if (!ranges.some(([a, b]) => h > a && h < b)) bad.push(`${f}:${h}`);
        continue;
      }
      for (const h of hits) bad.push(`${f}:${h}`);
    }
    expect(bad).toEqual([]);
  });

  it("허용 구간 검사: 구간 밖 호출·구간 둘은 실패로 센다", () => {
    const text = `x\n// ${ALLOW_START}\nexecFile("launchctl", ["bootstrap"])\n// ${ALLOW_END}\nexecFile("launchctl", ["bootout"])`;
    const ranges = allowedRanges(text);
    expect(ranges).toEqual([[2, 4]]);
    const outside = launchctlHits(text).filter((h) => !ranges.some(([a, b]) => h > a && h < b));
    expect(outside).toEqual([5]);
  });

  it("기기 설치 글: systemctl 도 허용 구간 안에서만, 다루는 이름은 otto-remote 것뿐, 진짜 HOME 이 아니면 먼저 멈춘다", () => {
    const text = readFileSync(path.join(root, "apps/core/src/machines/remote-setup.ts"), "utf8");
    const [range, ...more] = allowedRanges(text);
    expect(more).toEqual([]);
    const lines = text.split("\n");
    lines.forEach((l, i) => /["'`](?:systemctl|loginctl)["'`]|\b(?:LAUNCHD|SYSTEMD)\b/.test(l) && expect(i + 1 > range![0] && i + 1 < range![1], `${i + 1}`).toBe(true));
    for (const [, v] of text.matchAll(/const (?:RELAY|KEEPER)_(?:LABEL|UNIT) = "([^"]+)"/g)) expect(v).toMatch(/otto-remote-(relay|keeper)/);
    const inside = lines.slice(range![0], range![1]).join("\n");
    for (const f of ["superviseBlock", "unload", "load"]) expect(inside).toMatch(new RegExp(`function ${f}\\([^\\n]*\\n  guard\\(\\);`));
  });

  it("모모 scripts/launchd/install*.sh 는 옮기지 않았다", () => {
    const dir = path.join(root, "scripts", "launchd");
    const names = existsSync(dir) ? readdirSync(dir) : [];
    expect(names.filter((n) => /^install.*\.sh$/.test(n))).toEqual([]);
  });
});

describe("launchd 템플릿(파일만)", () => {
  const read = (n: string) => readFileSync(path.join(root, "scripts", "launchd", n), "utf8");

  it("core 템플릿: Label com.akadia.otto-core, run-core.sh 를 부른다, 로그는 otto 폴더", () => {
    const t = read("com.akadia.otto-core.plist.template");
    expect(t).toContain("<string>com.akadia.otto-core</string>");
    expect(t).toContain("<string>__REPO__/scripts/run-core.sh</string>");
    expect(t).toContain("__HOME__/Library/Logs/otto/core.log");
    expect(t).not.toMatch(/<string>com\.akadia\.momo|Logs\/momo/);
  });

  it("relay 템플릿: Label com.akadia.otto-relay", () => {
    const t = read("com.akadia.otto-relay.plist.template");
    expect(t).toContain("<string>com.akadia.otto-relay</string>");
    expect(t).toContain("__REPO__/scripts/run-relay.sh");
  });

  it("템플릿은 올바른 plist(plutil -lint)", () => {
    for (const n of ["com.akadia.otto-core.plist.template", "com.akadia.otto-relay.plist.template"]) {
      expect(String(execFileSync("plutil", ["-lint", path.join(root, "scripts", "launchd", n)]))).toMatch(/OK/);
    }
  });

  it("run-core.sh: 실행 가능, Keychain 은 otto-* 이름만 읽고 core main.ts 를 띄운다", () => {
    const f = path.join(root, "scripts", "run-core.sh");
    expect(statSync(f).mode & 0o111).not.toBe(0);
    const t = readFileSync(f, "utf8");
    const names = [...t.matchAll(/read_secret (\S+)\)/g)].map((m) => m[1]!);
    expect(names).toEqual(["otto-claude-oauth-token", "otto-soniox-api-key", "otto-kakao-rest-key", "otto-audd-api-token"]);
    expect(t).not.toMatch(/momo/);
    expect(t).toContain("apps/core/src/main.ts");
  });
});
