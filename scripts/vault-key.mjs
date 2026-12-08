#!/usr/bin/env node
// OTTO 비밀 보관함 열쇠(U24, docs/decisions.md O-16) — 사용자가 맥에서 돌리는 명령. 실제 Keychain 에 쓴다(에이전트는 돌리지 않는다).
//   node scripts/vault-key.mjs               열쇠가 없으면 새로 만들어 Keychain otto-vault-key 에 넣는다(값은 화면에 안 나옴). 있으면 그대로 둔다.
//   node scripts/vault-key.mjs --status      열쇠가 있나만 본다(값 없음)
//   node scripts/vault-key.mjs --export-once 복구 문구(OTTO1-XXXXX-…)를 화면에 한 번만 보여 준다. 파일로 쓰지 않는다.
//                                            보여 준 뒤 Keychain otto-vault-key-exported 에 날짜를 남기고, 그 뒤로는 거절한다.
//                                            (다시 보려면 그 표지를 손으로 지운다: security delete-generic-password -s otto-vault-key-exported -a otto)
//   node scripts/vault-key.mjs --import      복구 문구를 표준입력으로 받아 열쇠를 되살린다(열쇠가 이미 있으면 거절 — 덮어쓰지 않는다).
//                                            인자로 받지 않는다 — 프로세스 인자는 ps 로 보인다.
// Keychain 모양은 core 의 secrets/keychain.ts 와 같다: 서비스 = 이름, 계정 otto, 값 = 글자의 base64.
// 쓰기는 `security -i` 의 표준입력으로 보낸다(값이 프로세스 인자에 실리지 않게). 열쇠 값·base64 는 표준 출력·오류·로그에 쓰지 않는다.
// security 실행기는 주입식(runVaultKey 의 runner) — 시험은 가짜 실행기만 쓰고, 진짜 실행기(securityRunner)는 이 파일을 바로 돌릴 때만 만든다.
import { pathToFileURL } from "node:url";
import { formatKey, fromRecoveryPhrase, generateKey, parseKey, toRecoveryPhrase, VAULT_KEY_NAME } from "../apps/core/src/vault/crypto.ts";

export const ACCOUNT = "otto";
export const EXPORT_MARK = `${VAULT_KEY_NAME}-exported`;

/** 진짜 security 실행기. runner(args, stdin?) → {code, stdout, stderr} */
export async function securityRunner() {
  const { spawn } = await import("node:child_process");
  return (args, stdin) =>
    new Promise((resolve, reject) => {
      const p = spawn("security", args, { stdio: ["pipe", "pipe", "pipe"] });
      let stdout = "";
      let stderr = "";
      p.stdout.on("data", (d) => (stdout += d));
      p.stderr.on("data", (d) => (stderr += d));
      p.on("error", reject);
      p.on("close", (code) => resolve({ code: code ?? 1, stdout, stderr }));
      p.stdin.end(stdin ?? "");
    });
}

const b64 = (s) => Buffer.from(s, "utf8").toString("base64");

/** Keychain 에 그 이름이 있나(값은 안 읽음 — -w 없이) */
async function exists(run, name) {
  return (await run(["find-generic-password", "-s", name, "-a", ACCOUNT])).code === 0;
}

/** 값 읽기(프로세스 안에서만 — 출력하지 않는다). 없으면 undefined */
async function read(run, name) {
  const r = await run(["find-generic-password", "-s", name, "-a", ACCOUNT, "-w"]);
  if (r.code !== 0) return undefined;
  return Buffer.from(r.stdout.trim(), "base64").toString("utf8");
}

/** 새로 넣기(-U 없음 — 있으면 실패, 덮어쓰지 않는다). 값은 표준입력으로만 */
async function add(run, name, value) {
  return run(["-i"], `add-generic-password -s ${name} -a ${ACCOUNT} -l ${name} -w ${b64(value)}\n`);
}

/**
 * 명령 본체. 돌려주는 값 = 끝 코드.
 * deps: runner(security 실행기 — 필수), out·err(글 한 줄 쓰기), readStdin(표준입력 전부), rand(무작위 바이트 — 시험용), now(날짜)
 */
export async function runVaultKey(argv, deps) {
  const run = deps.runner;
  if (typeof run !== "function") throw new Error("security 실행기를 주입해야 해요");
  const out = deps.out ?? ((s) => process.stdout.write(`${s}\n`));
  const err = deps.err ?? ((s) => process.stderr.write(`${s}\n`));
  const cmd = argv.find((a) => a.startsWith("--")) ?? "--create";

  if (cmd === "--status") {
    const has = await exists(run, VAULT_KEY_NAME);
    const marked = await exists(run, EXPORT_MARK);
    out(has ? `열쇠 있음(Keychain ${VAULT_KEY_NAME}).${marked ? " 복구 문구는 이미 보여 줬어요." : " 복구 문구를 아직 안 봤어요 — --export-once"}` : `열쇠 없음. 만들기: node scripts/vault-key.mjs`);
    return has ? 0 : 1;
  }

  if (cmd === "--create") {
    if (await exists(run, VAULT_KEY_NAME)) {
      out(`열쇠가 이미 있어요(Keychain ${VAULT_KEY_NAME}) — 그대로 둡니다.`);
      return 0;
    }
    const k = generateKey(undefined, deps.rand);
    const value = formatKey(k);
    const r = await add(run, VAULT_KEY_NAME, value);
    // security -i 는 실패해도 0 으로 끝날 수 있어 읽어서 맞춰 본다(값은 출력하지 않음)
    if (r.code !== 0 || (await read(run, VAULT_KEY_NAME)) !== value) {
      err("Keychain 에 넣지 못했어요. 로그인 키체인이 잠겼는지 확인해 주세요.");
      return 1;
    }
    out(`새 열쇠를 Keychain ${VAULT_KEY_NAME} 에 넣었어요(값은 화면에 안 보여요).`);
    out("이제 복구 문구를 받아 두세요: node scripts/vault-key.mjs --export-once");
    return 0;
  }

  if (cmd === "--export-once") {
    if (await exists(run, EXPORT_MARK)) {
      err("복구 문구는 이미 한 번 보여 줬어요. 다시 보려면 표지를 손으로 지운 뒤 돌려 주세요:");
      err(`  security delete-generic-password -s ${EXPORT_MARK} -a ${ACCOUNT}`);
      return 1;
    }
    const raw = await read(run, VAULT_KEY_NAME);
    if (!raw) {
      err("열쇠가 없어요. 먼저 node scripts/vault-key.mjs 로 만들어 주세요.");
      return 1;
    }
    let phrase;
    try {
      phrase = toRecoveryPhrase(parseKey(raw));
    } catch {
      err("Keychain 의 열쇠 모양이 틀려요 — 복구 문구로 다시 넣어 주세요(--import).");
      return 1;
    }
    const mark = await add(run, EXPORT_MARK, (deps.now ?? (() => new Date()))().toISOString());
    if (mark.code !== 0 || !(await exists(run, EXPORT_MARK))) {
      err("보여 줬다는 표지를 Keychain 에 남기지 못해 복구 문구를 보여 주지 않았어요.");
      return 1;
    }
    out("아래 복구 문구를 종이나 비밀번호 관리자에 옮겨 적으세요. 이 화면을 닫으면 다시 볼 수 없어요(파일로 남기지 않았어요).");
    out("");
    out(`  ${phrase}`);
    out("");
    out("되살리기: node scripts/vault-key.mjs --import (문구를 붙여 넣고 Enter, Ctrl-D)");
    return 0;
  }

  if (cmd === "--import") {
    if (await exists(run, VAULT_KEY_NAME)) {
      err(`열쇠가 이미 있어요(Keychain ${VAULT_KEY_NAME}). 덮어쓰지 않아요 — 바꾸려면 먼저 손으로 지워 주세요.`);
      return 1;
    }
    const text = deps.readStdin ? await deps.readStdin() : "";
    let k;
    try {
      k = fromRecoveryPhrase(text);
    } catch (e) {
      err(`복구 문구를 읽지 못했어요: ${e instanceof Error ? e.message : String(e)}`);
      return 1;
    }
    const value = formatKey(k);
    const r = await add(run, VAULT_KEY_NAME, value);
    if (r.code !== 0 || (await read(run, VAULT_KEY_NAME)) !== value) {
      err("Keychain 에 넣지 못했어요.");
      return 1;
    }
    out(`복구 문구로 열쇠를 되살려 Keychain ${VAULT_KEY_NAME} 에 넣었어요. OTTO core 를 다시 띄우면 보관함이 열려요.`);
    return 0;
  }

  err(`모르는 명령: ${cmd} (--status · --export-once · --import, 없으면 만들기)`);
  return 2;
}

async function readAllStdin() {
  const chunks = [];
  for await (const c of process.stdin) chunks.push(c);
  return Buffer.concat(chunks).toString("utf8");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const runner = await securityRunner();
  process.exitCode = await runVaultKey(process.argv.slice(2), { runner, readStdin: readAllStdin });
}
