#!/usr/bin/env node
// 나날로그 전용 Google 열쇠를 모모 Keychain → OTTO Keychain 으로 옮긴다(U47). 바꿔치기 전 사용자가 한 번 돌린다 — 에이전트는 돌리지 않는다.
//   모모 momo.nanalog-oauth-client → otto-nanalog-oauth-client
//   모모 momo.nanalog-oauth-grant  → otto-nanalog-oauth-grant
// 까닭: 나날로그 파일 표시(appProperties)는 그것을 붙인 OAuth 클라이언트(나날로그 GCP 프로젝트)로만 보인다.
// OTTO 본 연결(otto-google-oauth-*)로는 가져오기(import-google-records.mjs)가 파일을 하나도 못 찾는다.
// 모모 쪽은 읽기만 한다(지우지 않음). 값은 화면·로그에 내지 않는다. 이미 OTTO 쪽에 있으면 --force 없이는 덮지 않는다.
//
// 사용: node scripts/cutover/copy-nanalog-keys.mjs [--force]
import { execFile } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { NANALOG_SECRET_NAMES } from "./import-google-records.mjs";

export const MOMO_NAMES = { client: "momo.nanalog-oauth-client", grant: "momo.nanalog-oauth-grant" };

/**
 * from(모모 읽기)·to(OTTO 저장소) 를 주입받아 옮긴다. 값 형식(JSON)은 모모·OTTO GoogleAuth 가 같다.
 * 돌려주는 것: 이름마다 copied | kept(이미 있음) | missing(모모에 없음) — 값은 담지 않는다.
 */
export async function copyNanalogKeys(from, to, { force = false } = {}) {
  const out = {};
  for (const k of /** @type {const} */ (["client", "grant"])) {
    const v = await from.get(MOMO_NAMES[k]);
    if (!v) {
      out[k] = "missing";
      continue;
    }
    JSON.parse(v); // 형식이 깨졌으면 옮기지 않고 멈춤
    if (!force && (await to.get(NANALOG_SECRET_NAMES[k]))) {
      out[k] = "kept";
      continue;
    }
    await to.set(NANALOG_SECRET_NAMES[k], v);
    out[k] = "copied";
  }
  return out;
}

/** 모모 Keychain 읽기(계정 momo, base64 값 — 모모 apps/core/src/secrets/keychain.ts 와 같은 모양). 쓰기 함수는 없다 */
export const momoKeychainReader = {
  async get(name) {
    try {
      const { stdout } = await promisify(execFile)("security", ["find-generic-password", "-s", name, "-a", "momo", "-w"]);
      return Buffer.from(stdout.trim(), "base64").toString("utf8");
    } catch {
      return undefined;
    }
  },
};

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const force = process.argv.includes("--force");
  const { KeychainSecrets } = await import("../../apps/core/src/secrets/keychain.ts");
  try {
    const r = await copyNanalogKeys(momoKeychainReader, new KeychainSecrets(), { force });
    for (const k of ["client", "grant"]) console.log(`${NANALOG_SECRET_NAMES[k]}: ${{ copied: "옮김", kept: "이미 있음 — 그대로(--force 로 덮기)", missing: `모모 ${MOMO_NAMES[k]} 가 없음` }[r[k]]}`);
    if (Object.values(r).includes("missing")) {
      console.error("모모에 나날로그 열쇠가 없어요 — 모모 설정에서 나날로그 연결을 먼저 하거나, 나날로그 클라이언트로 새로 동의해 넣으세요(docs/open-items.md U47).");
      process.exit(1);
    }
  } catch (e) {
    console.error(`옮기기 실패: ${e instanceof Error ? e.message : String(e)}`);
    process.exit(1);
  }
}
