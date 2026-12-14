// macOS Keychain 비밀값 저장소 (ARCHITECTURE §4.6). `security` CLI 를 쓴다.
// 값이 프로세스 인자(ps 로 보임)에 실리지 않도록 쓰기·지우기는 `security -i` 의 표준입력으로 명령을 보낸다.
// 값은 base64 로 저장한다 — `security -i` 의 따옴표 해석을 피하고 JSON 도 그대로 담기 위해.
import { execFile, spawn } from "node:child_process";
import { promisify } from "node:util";
import type { SecretStore } from "@otto/connector-google";

// 시험·임시 실행용 메모리 구현은 ../memory-secrets.ts 에 있다(keychain 은 시험에서 부르지 않는다).

const run = promisify(execFile);
const ACCOUNT = "otto";
const NAME_RE = /^[a-z0-9][a-z0-9.-]{0,63}$/;

function checkName(name: string): void {
  // i18n-ignore — 내부 오류(로그)
  if (!NAME_RE.test(name)) throw new Error(`비밀값 이름 형식이 아님: ${name}`);
}

function securityStdin(command: string): Promise<{ code: number; out: string }> {
  return new Promise((resolve, reject) => {
    const p = spawn("security", ["-i"], { stdio: ["pipe", "pipe", "pipe"] });
    let out = "";
    p.stdout.on("data", (d) => (out += d));
    p.stderr.on("data", (d) => (out += d));
    p.on("error", reject);
    p.on("close", (code) => resolve({ code: code ?? 1, out }));
    p.stdin.end(`${command}\n`);
  });
}

export class KeychainSecrets implements SecretStore {
  async get(name: string): Promise<string | undefined> {
    checkName(name);
    try {
      const { stdout } = await run("security", ["find-generic-password", "-s", name, "-a", ACCOUNT, "-w"]);
      return Buffer.from(stdout.trim(), "base64").toString("utf8");
    } catch {
      return undefined;
    }
  }

  async set(name: string, value: string): Promise<void> {
    checkName(name);
    const b64 = Buffer.from(value, "utf8").toString("base64");
    const r = await securityStdin(`add-generic-password -U -s ${name} -a ${ACCOUNT} -l ${name} -w ${b64}`);
    // `security -i` 는 명령이 실패해도 0 으로 끝날 수 있어 읽어서 확인한다.
    // i18n-ignore — 내부 오류(로그)
    if ((await this.get(name)) !== value) throw new Error(`Keychain 저장 실패: ${name} ${r.out.slice(0, 200)}`);
  }

  async delete(name: string): Promise<void> {
    checkName(name);
    await securityStdin(`delete-generic-password -s ${name} -a ${ACCOUNT}`);
  }
}
