// 미리 보기·시험 데이터의 보관함 열쇠(D2-5) — scripts/preview 가 지어낸 열쇠로 지어낸 항목을 잠그고 그 폴더에 열쇠 파일을 둔다.
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { VAULT_KEY_NAME } from "./crypto.ts";
import type { SecretGetter } from "./service.ts";

/** 미리 보기 가짜 데이터의 열쇠 파일(scripts/preview 가 지어낸 열쇠로 지어낸 항목을 잠그고 여기에 둔다) */
export const PREVIEW_VAULT_KEY_FILE = "preview-vault.key";

/**
 * 미리 보기·시험 데이터 폴더에서만: 그 폴더의 preview-vault.key 가 있으면 보관함 열쇠로 쓴다(지어낸 항목이 열리게 — D2-5 고칠 점 10).
 * 조건 = 시험 모드이거나 데이터 폴더 이름이 preview 로 시작. 운영 데이터 폴더(data/)에는 이 파일을 두지 않으며, 두어도 이름 조건에 걸리지 않는다.
 * 그 밖에는 비밀 저장소(Keychain) 그대로.
 */
export function previewVaultSecrets(secrets: SecretGetter, o: { dataDir: string; testMode: boolean }): SecretGetter {
  const file = path.join(o.dataDir, PREVIEW_VAULT_KEY_FILE);
  const allowed = o.testMode || path.basename(path.resolve(o.dataDir)).startsWith("preview");
  if (!allowed) return secrets;
  return {
    async get(name: string) {
      if (name === VAULT_KEY_NAME && existsSync(file)) return readFileSync(file, "utf8").trim();
      return secrets.get(name);
    },
  };
}

