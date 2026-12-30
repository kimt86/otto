// 바꿔치기 runbook(docs/cutover.md) 문서 시험과 저장소 grep 규칙(U49).
//   - 문서: 주소 두 개·launchd Label 두 개·Keychain 짝 표(이어받기 KEYCHAIN_PAIRS 와 같음)·되돌리는 법 절·네 스크립트·dry-run.
//   - grep: scripts/·apps/** 어디에도 launchd 등록·로드 명령과 터널 DNS route 명령 실행이 없다(명령 이름은 시험 안에서 조각을 이어 만든다).
//     허용: apps/relay/src/install.ts 와 apps/core/src/machines/remote-setup.ts 의 「launchctl 허용 시작~끝」 구간. 문서(.md) 안 명령 예시와 규칙 시험의 검사용 글자는 뺀다.
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { DATA_DIRS, KEYCHAIN_PAIRS } from "./inherit/run.ts";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, "../..");
const doc = () => readFileSync(path.join(REPO, "docs", "cutover.md"), "utf8");

/** 「## 」 머리 절 하나의 글(다음 「## 」 까지) */
function section(md: string, head: RegExp): string {
  const lines = md.split("\n");
  const i = lines.findIndex((l) => l.startsWith("## ") && head.test(l));
  if (i < 0) return "";
  const j = lines.findIndex((l, k) => k > i && l.startsWith("## "));
  return lines.slice(i, j < 0 ? undefined : j).join("\n");
}

describe("docs/cutover.md", () => {
  it("주소 두 개와 그 포트", () => {
    const t = doc();
    expect(t).toMatch(/otto\.akadia\.app\*\* → 127\.0\.0\.1:8800/);
    expect(t).toMatch(/otto-api\.akadia\.app\*\* → 127\.0\.0\.1:8801/);
    expect(t).toContain("service: http://127.0.0.1:8800");
    expect(t).toContain("service: http://127.0.0.1:8801");
  });

  it("launchd Label 두 개(com.akadia.otto-core·com.akadia.otto-relay)와 등록 절", () => {
    const t = doc();
    expect(t).toContain("com.akadia.otto-core");
    expect(t).toContain("com.akadia.otto-relay");
    const s = section(t, /launchd/);
    expect(s).toContain("scripts/launchd/com.akadia.otto-core.plist.template");
    expect(s).toContain("pnpm relay:install");
  });

  it("Keychain 짝 표: 이어받기 KEYCHAIN_PAIRS 의 모든 줄(모모 이름 → OTTO 이름)이 표에 있다", () => {
    const s = section(doc(), /Keychain/);
    expect(s).not.toBe("");
    const rows = s.split("\n").filter((l) => l.startsWith("| ") && !l.startsWith("|---"));
    for (const p of KEYCHAIN_PAIRS) {
      const row = rows.find((r) => r.split("|")[2]?.trim() === p.otto);
      expect(row, p.otto).toBeTruthy();
      expect(row!.split("|")[1]!.trim()).toBe(p.momo ?? "(없음)");
    }
    expect(rows.length - 1).toBe(KEYCHAIN_PAIRS.length); // 머리 줄 하나 빼고
    // 값은 적지 않는다 — -w 뒤에 값이 붙은 add 명령이 없다(copy_kc 의 printf 자리 %s 만 허용 — 값은 표준입력으로)
    expect(s).not.toMatch(/add-generic-password[^\n]*-w (?!%s)\S/);
  });

  it("이어받기 절: 이어받기 DATA_DIRS 의 모든 폴더가 복사 목록에 있다", () => {
    const s = section(doc(), /이어받기/);
    const line = s.split("\n").find((l) => l.includes("복사(account* 제외)"));
    expect(line).toBeTruthy();
    for (const d of DATA_DIRS) expect(line!, d).toContain(d);
  });

  it("되돌리는 법 절: OTTO 끄기·모모 다시 켜기·백업으로 되돌리기", () => {
    const s = section(doc(), /되돌리기/);
    expect(s).toMatch(/^## \d+\. 모모로 되돌리기/);
    expect(s).toContain(`${LC} bootout gui/$(id -u)/com.akadia.otto-core`);
    expect(s).toContain(`${LC} bootstrap gui/$(id -u) ~/Library/LaunchAgents/com.akadia.momo-core.plist`);
    expect(s).toContain("otto-cutover/momo-");
  });

  it("절 차례와 네 스크립트·dry-run·대조 스크립트", () => {
    const t = doc();
    const heads = t.split("\n").filter((l) => /^## \d+\. /.test(l)).map((l) => l.replace(/^## \d+\. /, ""));
    const want = ["미리 해 보기", "멈춤 전 확인", "멈추기·백업", "Keychain", "이어받기", "가져오기", "launchd", "Cloudflare", "Google OAuth", "웹 푸시", "안경", "MCP", "relay", "그대로 두는 것", "점검 목록", "되돌리기"];
    expect(heads).toHaveLength(want.length);
    want.forEach((w, i) => expect(heads[i], w).toContain(w));
    for (const s of ["inherit-momo.mjs", "import-google-records.mjs", "import-google-vault-photos.mjs", "import-tasks.mjs", "dry-run.mjs", "momo-coverage.mjs", "copy-nanalog-keys.mjs", "vault-key.mjs"]) expect(t).toContain(s);
    // Access 앱·OAuth 리디렉트·hook 포트·MCP 주소
    expect(t).toContain("https://otto-api.akadia.app/google/callback");
    expect(t).toContain("https://otto-api.akadia.app/mcp");
    expect(t).toContain("127.0.0.1:8810");
    expect(section(t, /그대로 두는 것/)).toMatch(/opencode[\s\S]*herdr/);
  });
});

// ── grep 규칙 ──
const SELF = path.relative(REPO, fileURLToPath(import.meta.url));
/** 검사용 글자를 시험 자료로 가진 규칙 시험(실행이 아님) */
const RULE_TESTS = new Set([SELF, "apps/core/src/repo-rules.test.ts"]);
/** 표시한 구간 안에서만 launchd 를 부르는 파일 둘(apps/core/src/repo-rules.test.ts 와 같은 목록). 뒤의 것은 다른 기기에서만 돈다(O-120) */
const ALLOW_FILES = ["apps/relay/src/install.ts", "apps/core/src/machines/remote-setup.ts"];
/** 가짜 실행 파일을 만드는 시험 도구 — 진짜 launchd 를 부르지 않는다 */
const FAKE_FILES = ["apps/core/src/machines/test-remote.ts"];
const SKIP_DIRS = new Set(["node_modules", "dist", "dist-remote", ".vite", "coverage"]);

function scanFiles(): string[] {
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      if (SKIP_DIRS.has(name) || name.startsWith(".")) continue;
      const p = path.join(dir, name);
      const st = statSync(p);
      if (st.isDirectory()) walk(p);
      else if (st.size < 2_000_000 && !name.endsWith(".md")) out.push(path.relative(REPO, p));
    }
  };
  for (const d of ["scripts", "apps"]) walk(path.join(REPO, d));
  return out;
}

// 명령 이름은 조각을 이어 만든다 — 이 파일 글자가 apps/core/src/repo-rules.test.ts 의 grep 에 걸리지 않게
const LC = ["launch", "ctl"].join("");
const CF = ["cloud", "flared"].join("");
const LC_RUN = new RegExp(`\\b${LC}\\b[^\\n]*\\b(bootstrap|load)\\b`);
const LC_SPAWN = new RegExp(`["'\`]${LC}["'\`]`);
const CF_ROUTE = new RegExp(`\\b${CF}\\b[^\\n]*\\btunnel\\b[^\\n]*\\broute\\b`);
const CF_SPAWN = new RegExp(`["'\`]${CF}["'\`]`);

type Rule = "launchd" | "tunnel";
function ruleHits(text: string): { line: number; rule: Rule }[] {
  const out: { line: number; rule: Rule }[] = [];
  text.split("\n").forEach((l, i) => {
    if (LC_RUN.test(l) || LC_SPAWN.test(l)) out.push({ line: i + 1, rule: "launchd" });
    if (CF_ROUTE.test(l) || CF_SPAWN.test(l)) out.push({ line: i + 1, rule: "tunnel" });
  });
  return out;
}

/** relay install.ts 의 허용 구간(「… 허용 시작」~「… 허용 끝」 주석 사이) */
function allowedRange(text: string): [number, number] | null {
  const lines = text.split("\n");
  const a = lines.findIndex((l) => l.includes(`${LC} 허용 시작`));
  const b = lines.findIndex((l, i) => i > a && l.includes(`${LC} 허용 끝`));
  return a >= 0 && b > a ? [a + 1, b + 1] : null;
}

describe("저장소 grep: launchd 등록·로드와 터널 DNS route 실행 없음", () => {
  it("검사 함수가 흔한 꼴을 잡는다", () => {
    expect(ruleHits(`${LC} bootstrap gui/501 x.plist`).map((h) => h.rule)).toEqual(["launchd"]);
    expect(ruleHits(`${LC} load -w x`).map((h) => h.rule)).toEqual(["launchd"]);
    expect(ruleHits(`execFileSync("${LC}", ["print"])`).map((h) => h.rule)).toEqual(["launchd"]);
    expect(ruleHits(`${CF} tunnel route dns t otto.akadia.app`).map((h) => h.rule)).toEqual(["tunnel"]);
    expect(ruleHits(`spawn('${CF}', ['tunnel', 'route', 'dns'])`).map((h) => h.rule)).toEqual(["tunnel"]);
    // 설명 글의 낱말만으로는 걸리지 않는다
    expect(ruleHits(`// 바깥 노출은 ${CF} 만 — launchd 에 등록하지 않는다`)).toEqual([]);
  });

  it("scripts/·apps/** 에 없다(relay install --load·기기 설치 글의 허용 구간 제외, .md 문서 예시 제외)", () => {
    const bad: string[] = [];
    for (const f of scanFiles()) {
      if (RULE_TESTS.has(f) || FAKE_FILES.includes(f)) continue;
      const text = readFileSync(path.join(REPO, f), "utf8");
      const hits = ruleHits(text);
      if (!hits.length) continue;
      const range = ALLOW_FILES.includes(f) ? allowedRange(text) : null;
      for (const h of hits) {
        if (range && h.rule === "launchd" && h.line > range[0] && h.line < range[1]) continue;
        bad.push(`${f}:${h.line} ${h.rule}`);
      }
    }
    expect(bad).toEqual([]);
  });

  it("dry-run·대조 스크립트에는 두 명령 이름이 아예 없다", () => {
    for (const f of ["dry-run.mjs", "dry-run/run.ts", "dry-run/no-network.mjs", "momo-coverage.mjs"]) {
      const t = readFileSync(path.join(HERE, f), "utf8");
      expect(t.includes(LC) || t.includes(CF), f).toBe(false);
    }
  });
});
