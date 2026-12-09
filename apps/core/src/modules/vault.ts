// 비밀 보관함 모듈(U24): VaultService 를 서비스 "vault" 로 내주고 /api/vault 경로와 비서 도구 묶음 "vault" 를 붙인다.
// 열쇠는 ctx.secrets(운영 Keychain otto-vault-key, 시험·OTTO_SECRETS=memory 는 메모리)에서 읽기만 한다 — 만들기는 scripts/vault-key.mjs(사용자).
// 기록 모듈 뒤(record_lines 를 source_line_id 로 가리킴), agent 뒤(도구 등록).
import { vaultRoutes } from "../api/vault.ts";
import type { OttoModule } from "../core.ts";
import { previewVaultSecrets } from "../vault/preview-key.ts";
import { VaultService } from "../vault/service.ts";
export { PREVIEW_VAULT_KEY_FILE, previewVaultSecrets } from "../vault/preview-key.ts";
import { VAULT_GROUP, VAULT_GUIDE, vaultTools } from "../vault/tools.ts";

declare module "../core.ts" {
  interface ServiceMap {
    /** 비밀 보관함(U24) — 가져오기(U47b)·한 줄 갈라 넣기(U28)가 쓴다 */
    vault: VaultService;
  }
}

export const vaultModule: OttoModule = {
  name: "vault",
  setup(ctx) {
    const vault = new VaultService({ repo: ctx.repo, secrets: previewVaultSecrets(ctx.secrets, ctx.cfg), bus: ctx.bus });
    ctx.services.provide("vault", vault);
    ctx.services.get("agent")?.tools.registerTools(VAULT_GROUP, vaultTools(vault), { guide: VAULT_GUIDE });
  },
  routes: {
    web(ctx) {
      return vaultRoutes(ctx.services.get("vault")!);
    },
  },
};
