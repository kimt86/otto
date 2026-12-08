// 프로세스 메모리 비밀값 저장소 (테스트·OTTO_SECRETS=memory 임시 실행).
// 운영 Keychain 구현(secrets/keychain.ts)은 .gitignore 의 secrets/ 에 걸려 git 에 없다 — worktree 에도 없으니
// 시험과 메모리 실행은 이 파일만 쓴다. 비밀값은 담지 않는다.
import type { SecretStore } from "@otto/connector-google";

export class MemorySecrets implements SecretStore {
  private readonly m = new Map<string, string>();
  async get(name: string) {
    return this.m.get(name);
  }
  async set(name: string, value: string) {
    this.m.set(name, value);
  }
  async delete(name: string) {
    this.m.delete(name);
  }
}
