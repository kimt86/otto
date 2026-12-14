// 앱에서 넣는 열쇠(O-51 ②-1 첫 실행 마법사): Soniox 받아쓰기 키 · Claude 토큰.
// 운영은 이 둘을 run-core.sh 가 Keychain(otto-soniox-api-key·otto-claude-oauth-token, 날 값)에서 읽어 env 로 넘긴다.
// 앱이 쓰는 값은 다른 이름(otto-app-…)에 비밀 저장소 꼴(KeychainSecrets 는 base64)로 둔다 — 같은 이름에 쓰면 run-core.sh 가
// base64 글을 그대로 env 로 넘겨 엉뚱한 키가 된다(NOTES 「KeychainSecrets 는 값을 base64 로」).
// - env 에 값이 있으면(운영) 앱에서 넣지 못한다(409 env_managed) — 운영 Keychain 은 이 길로 건드리지 않는다.
// - 앱에서 넣은 적이 있는 것만(kv secrets.app 표) 켤 때 비밀 저장소에서 읽는다 — 운영은 표가 없어 Keychain 을 부르지 않는다.
// 어떤 API 도 값을 돌려주지 않는다(있음/없음만).
import type { SecretStore } from "@otto/connector-google";
import type { Config } from "../config.ts";
import type { Repo } from "../db/repo.ts";
import { t } from "../i18n.ts";

export const APP_SECRETS_KEY = "secrets.app";

export const APP_SECRETS = {
  soniox: {
    name: "otto-app-soniox-api-key",
    env: "OTTO_SONIOX_API_KEY",
    get label() {
      return t("coreApi.secretSonioxLabel");
    },
  },
  claude: {
    name: "otto-app-claude-oauth-token",
    env: "CLAUDE_CODE_OAUTH_TOKEN",
    get label() {
      return t("coreApi.secretClaudeLabel");
    },
  },
} as const;
export type AppSecretId = keyof typeof APP_SECRETS;
export const isAppSecretId = (s: string): s is AppSecretId => Object.hasOwn(APP_SECRETS, s);

export class EnvManagedError extends Error {}

const VALUE_MAX = 4096;

function put(cfg: Config, id: AppSecretId, v: string | undefined): void {
  if (id === "soniox") cfg.listen.sonioxApiKey = v ?? "";
  else {
    try {
      cfg.claudeOauthToken = v || undefined;
    } catch {
      // accounts 모듈이 이 칸을 「지금 계정 열쇠」 게터로 바꿔 두었다 — 다시 켜면 fallbackToken 으로 들어간다(restartNeeded)
    }
  }
}

export class AppSecrets {
  private readonly repo: Pick<Repo, "getKv" | "setKv">;
  private readonly secrets: SecretStore;
  private readonly cfg: Config;
  private readonly fromEnv: Record<AppSecretId, boolean>;

  constructor(d: { repo: Pick<Repo, "getKv" | "setKv">; secrets: SecretStore; cfg: Config; env: NodeJS.ProcessEnv }) {
    this.repo = d.repo;
    this.secrets = d.secrets;
    this.cfg = d.cfg;
    this.fromEnv = { soniox: !!d.env.OTTO_SONIOX_API_KEY, claude: !!d.env.CLAUDE_CODE_OAUTH_TOKEN };
  }

  private marked(): AppSecretId[] {
    try {
      const v = JSON.parse(this.repo.getKv(APP_SECRETS_KEY) ?? "[]") as unknown;
      return Array.isArray(v) ? v.filter((x): x is AppSecretId => typeof x === "string" && isAppSecretId(x)) : [];
    } catch {
      return [];
    }
  }

  private mark(ids: AppSecretId[]): void {
    this.repo.setKv(APP_SECRETS_KEY, JSON.stringify([...new Set(ids)]));
  }

  /** 켤 때: 앱에서 넣은 것만, env 가 비었을 때만 cfg 에 */
  async load(): Promise<void> {
    for (const id of this.marked()) {
      if (this.fromEnv[id]) continue;
      put(this.cfg, id, await this.secrets.get(APP_SECRETS[id].name));
    }
  }

  async set(id: AppSecretId, value: string): Promise<void> {
    if (this.fromEnv[id]) throw new EnvManagedError(t("coreApi.secretEnvManagedWhy", { label: APP_SECRETS[id].label, env: APP_SECRETS[id].env }));
    const v = value.trim();
    if (!v || v.length > VALUE_MAX || /\s/.test(v)) throw new Error(t("coreApi.secretBadValue"));
    await this.secrets.set(APP_SECRETS[id].name, v);
    this.mark([...this.marked(), id]);
    put(this.cfg, id, v);
  }

  async delete(id: AppSecretId): Promise<void> {
    if (this.fromEnv[id]) throw new EnvManagedError(t("coreApi.secretEnvManaged", { label: APP_SECRETS[id].label }));
    await this.secrets.delete(APP_SECRETS[id].name);
    this.mark(this.marked().filter((x) => x !== id));
    put(this.cfg, id, undefined);
  }

  /** 있음/없음·어디서 왔나만 */
  status(): Record<AppSecretId, { set: boolean; fromEnv: boolean }> {
    return {
      soniox: { set: !!this.cfg.listen.sonioxApiKey, fromEnv: this.fromEnv.soniox },
      claude: { set: !!this.cfg.claudeOauthToken, fromEnv: this.fromEnv.claude },
    };
  }
}
