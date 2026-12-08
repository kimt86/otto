#!/usr/bin/env node
// 허브에 껍데기 올리기(0.4.0~, 11-04 사용자 「even hub cli 기능을 사용해서 업데이트하자」): Even Hub CLI 0.2.0 으로 upload → promote --to beta.
// 껍데기·app.json(권한·이름 등)이 바뀔 때만 쓴다 — 앱 코드만 바뀐 배포는 서버 판(build:remote)으로 충분하다.
//   pnpm --filter @otto/g2 run hub -- -m "바뀐 점"          (먼저 pnpm --filter @otto/g2 run pack)
//   pnpm --filter @otto/g2 run hub -- -m "…" --dry          (명령만 보이고 허브에 쓰지 않음)
// 로그인(비밀번호)은 사용자가 한 번: `! cd ~/Projects/otto/apps/g2 && npx evenhub login` — 자격은 ~/.config/evenhub/credentials.yaml.
// 이 스크립트는 자격 파일을 읽거나 찍지 않는다.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const BIN = path.join(here, "node_modules", ".bin", "evenhub");
const PKG = path.join(here, "otto.ehpk");
const args = process.argv.slice(2).filter((a) => a !== "--");
const dry = args.includes("--dry");
const mi = args.findIndex((a) => a === "-m" || a === "--changelog");
const changelog = mi >= 0 ? (args[mi + 1] ?? "") : "";

const fail = (code, msg) => {
  console.error(`허브 올리기 멈춤: ${msg}`);
  process.exit(code);
};

if (!changelog.trim()) fail(1, "-m \"바뀐 점\" 이 필요합니다(500자 안)");
if (changelog.length > 500) fail(1, "바뀐 점은 500자 안");
const manifest = JSON.parse(readFileSync(path.join(here, "app.json"), "utf8"));
const version = manifest.version;
const pkgId = manifest.package_id;
if (!existsSync(PKG)) fail(1, "otto.ehpk 가 없습니다 — 먼저 pnpm --filter @otto/g2 run pack");
const built = JSON.parse(readFileSync(path.join(here, "dist", "version.json"), "utf8"));
if (built.version !== version) fail(1, `dist/version.json(${built.version}) 와 app.json(${version}) 이 다릅니다 — 다시 pack`);
if (built.dirty) fail(1, "커밋 안 된 코드로 만든 묶음입니다(dist/version.json dirty) — 커밋하고 다시 pack");

/** CLI 를 --json 으로 부르고 stdout 의 JSON 을 돌려준다 */
function eh(cmd) {
  const full = [...cmd, "--json"];
  if (dry && cmd[0] !== "self-check" && cmd[0] !== "ls") {
    console.log(`(dry) evenhub ${full.join(" ")}`);
    return { exit: 0, out: { ok: true, dry: true } };
  }
  const r = spawnSync(BIN, full, { cwd: here, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  let out = null;
  try {
    out = JSON.parse(r.stdout || "null");
  } catch {
    out = null;
  }
  return { exit: r.status ?? 1, out, err: (r.stderr || "").trim().split("\n").slice(-3).join(" / ") };
}

const who = eh(["self-check"]);
if (who.exit === 2) fail(2, "Even Hub 에 로그인이 안 돼 있습니다 — 사용자가 한 번: ! cd ~/Projects/otto/apps/g2 && npx evenhub login");
if (who.exit !== 0) fail(who.exit, `self-check 실패(exit ${who.exit}) ${who.out?.message ?? who.err ?? ""}`);

const list = eh(["ls", pkgId]);
if (list.exit !== 0) fail(list.exit, `빌드 목록 실패(exit ${list.exit}) ${list.out?.message ?? list.err ?? ""}`);
const has = JSON.stringify(list.out ?? {}).includes(`"${version}"`);
if (has) console.log(`v${version} 은 이미 허브에 있습니다 — 올리기는 건너뜀`);
else {
  const up = eh(["upload", PKG, "-m", changelog]);
  if (up.exit !== 0) fail(up.exit, `upload 실패(exit ${up.exit}) ${up.out?.message ?? up.err ?? ""}${up.out?.partial ? ` partial=${JSON.stringify(up.out.partial)}` : ""}`);
  console.log(`v${version} 올림`);
}
const pr = eh(["promote", version, "--to", "beta"]);
if (pr.exit !== 0) fail(pr.exit, `promote 실패(exit ${pr.exit}) ${pr.out?.message ?? pr.err ?? ""}`);
console.log(`v${version} → Beta${dry ? " (dry)" : ""}. 폰: Even 앱 Me › Beta tester › Install`);
