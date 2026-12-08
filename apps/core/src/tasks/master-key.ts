// Aside 마스터 OpenRouter 키(U34 — 모모 12-03 셋째 판): Keychain 항목 otto-aside-openrouter(OTTO 비서의 otto-openrouter 는 안 씀).
// 모모는 `security` 를 직접 불러 원문 값을 읽었다. OTTO 는 core 비밀 저장소(ctx.secrets — Keychain, OTTO_SECRETS=memory 면 메모리)로 읽는다 —
// 그래서 시험·dry-run 서버는 Keychain 을 건드리지 않는다. 값은 5분 캐시, 어디에도 찍지 않는다.
import type { SecretStore } from "@otto/connector-google";

export const MASTER_KEY_ITEM = "otto-aside-openrouter";

export function asideOpenRouterKey(secrets: Pick<SecretStore, "get">, opts: { ttlMs?: number; now?: () => number } = {}): () => Promise<string | undefined> {
  const ttl = opts.ttlMs ?? 5 * 60_000;
  const now = opts.now ?? Date.now;
  let cache: { at: number; v: string | undefined } | null = null;
  return async () => {
    if (cache && now() - cache.at < ttl) return cache.v;
    let v: string | undefined;
    try {
      v = (await secrets.get(MASTER_KEY_ITEM))?.trim() || undefined;
    } catch {
      v = undefined;
    }
    // 없을 때는 짧게만 기억(넣자마자 쓰게)
    cache = { at: v ? now() : now() - ttl + 10_000, v };
    return v;
  };
}
