// Cloudflare Access JWT 검증 — web 리스너 /api/* 의 이중 방어 (docs/DECISIONS.md D-04, D-12).
// Access 가 앞단에서 막아 주더라도, 터널 설정 실수로 Access 없이 들어온 요청을 core 가 다시 거른다.
import type { Context, MiddlewareHandler } from "hono";
import { createLocalJWKSet, errors, jwtVerify, type JSONWebKeySet, type JWTVerifyGetKey } from "jose";
import type { Config } from "../config.ts";

export interface KeyCacheOptions {
  /** 이만큼 지나면 다음 요청 때 뒤에서 새로 받는다(요청은 기다리지 않음). jose 기본과 같은 10분 */
  refreshMs?: number;
  /** 이만큼 넘게 못 받았으면 요청이 기다려서라도 받는다(옛 열쇠를 끝없이 믿지 않게) */
  maxStaleMs?: number;
  /** 모르는 열쇠(kid)가 와서 다시 받은 뒤 이만큼은 또 받지 않는다(jose 기본과 같은 30초) */
  cooldownMs?: number;
  timeoutMs?: number;
  fetch?: typeof fetch;
  now?: () => number;
  log?: (line: string) => void;
}

/**
 * Cloudflare Access 공개 열쇠(JWKS) 캐시 — 요청이 열쇠 받기를 기다리지 않게(2026-11-21 사용자 「PWA 가 한 번씩 로딩이 느리다」).
 * jose createRemoteJWKSet 은 받은 지 10분이 지나면 그다음 요청이 새 열쇠를 다 받을 때까지(최대 5초) 기다리고, 그 순간 들어온 요청도 모두 같이 기다린다.
 * 앱은 한참 쉬었다 여는 일이 많아 열 때마다 이 받기에 걸릴 수 있다. core 로그에 요청 10~19개가 함께 5초 근처에서 끝난 묶음이 있었다
 * (11-14 14:27, 11-16 13:24 — 뒤의 것은 401). 그래서 이렇게 바꾼다:
 * - 켜질 때 미리 받는다. 10분이 지나면 다음 요청 때 뒤에서 받고, 요청은 가진 열쇠로 바로 검사한다.
 * - 모르는 kid(열쇠 교체)면 그때만 기다려서 받는다(30초에 한 번까지).
 * - 24시간 넘게 못 받았거나 아직 한 번도 못 받았으면 기다려서 받는다.
 * - 받기가 1초를 넘거나 실패하면 로그 한 줄(원인 확인용).
 */
export function cachedRemoteKeys(url: URL, o: KeyCacheOptions = {}): JWTVerifyGetKey & { refresh: () => Promise<void> } {
  const refreshMs = o.refreshMs ?? 10 * 60_000;
  const maxStaleMs = o.maxStaleMs ?? 24 * 3600_000;
  const cooldownMs = o.cooldownMs ?? 30_000;
  const timeoutMs = o.timeoutMs ?? 5000;
  const doFetch = o.fetch ?? fetch;
  const now = o.now ?? Date.now;
  const log = o.log ?? ((line: string) => console.log(`[otto-core] ${new Date().toISOString()} ${line}`));
  let local: ReturnType<typeof createLocalJWKSet> | null = null;
  let at = -Infinity;
  let pending: Promise<void> | null = null;

  const refresh = (): Promise<void> => {
    pending ??= (async () => {
      const t0 = now();
      try {
        const res = await doFetch(url.href, { redirect: "manual", signal: AbortSignal.timeout(timeoutMs), headers: { accept: "application/json" } });
        if (res.status !== 200) throw new Error(`HTTP ${res.status}`);
        const json = (await res.json()) as JSONWebKeySet;
        local = createLocalJWKSet(json);
        at = now();
        const ms = now() - t0;
        if (ms > 1000) log(`Access 열쇠 받기 느림 ${ms}ms`);
      } catch (e) {
        log(`Access 열쇠 받기 실패 ${now() - t0}ms: ${e instanceof Error ? e.message : String(e)}`);
        throw e;
      }
    })().finally(() => {
      pending = null;
    });
    return pending;
  };

  const getKey: JWTVerifyGetKey = async (header, token) => {
    const age = now() - at;
    if (!local || age > maxStaleMs) await refresh();
    else if (age > refreshMs) refresh().catch(() => {});
    try {
      return await local!(header, token);
    } catch (e) {
      if (e instanceof errors.JWKSNoMatchingKey && now() - at > cooldownMs) {
        await refresh();
        return local!(header, token);
      }
      throw e;
    }
  };
  return Object.assign(getKey, { refresh });
}

export type AccessVerifier = (token: string) => Promise<{ email: string }>;

export function createAccessVerifier(cfg: Config["access"], keys?: JWTVerifyGetKey): AccessVerifier {
  if (!cfg.teamDomain || !cfg.aud || !cfg.ownerEmail) {
    // i18n-ignore — 운영 설정 오류(로그)
    throw new Error("Access 검증에 CF_ACCESS_TEAM_DOMAIN, CF_ACCESS_AUD, OTTO_OWNER_EMAIL 이 모두 필요함");
  }
  const issuer = `https://${cfg.teamDomain}`;
  let jwks = keys;
  if (!jwks) {
    const remote = cachedRemoteKeys(new URL(`${issuer}/cdn-cgi/access/certs`));
    remote.refresh().catch(() => {}); // 켜질 때 미리(첫 요청이 기다리지 않게)
    jwks = remote;
  }
  return async (token) => {
    const { payload } = await jwtVerify(token, jwks, { issuer, audience: cfg.aud });
    const email = typeof payload.email === "string" ? payload.email.toLowerCase() : "";
    // i18n-ignore — Access 검증 내부 오류(로그)
    if (email !== cfg.ownerEmail) throw new Error("허용되지 않은 계정");
    return { email };
  };
}

function readToken(header: string | undefined, cookie: string | undefined): string | undefined {
  if (header) return header;
  const m = cookie?.match(/(?:^|;\s*)CF_Authorization=([^;]+)/);
  return m?.[1];
}

/**
 * mode=enforce: 유효한 Access JWT(사용자 계정)가 없으면 401.
 * mode=off (로컬 개발 전용): JWT 를 보지 않는다. 단 Cloudflare 를 거쳐 온 요청(cf-ray 헤더)은 403 —
 * 개발 설정이 실수로 운영 터널에 붙어도 열리지 않게 한다.
 */
export function accessGuard(mode: Config["access"]["mode"], verify?: AccessVerifier): MiddlewareHandler {
  return async (c, next) => {
    if (mode === "off") {
      if (c.req.header("cf-ray")) return c.json({ error: "access_mode_off_rejects_tunnel" }, 403);
      return next();
    }
    const token = readToken(c.req.header("cf-access-jwt-assertion"), c.req.header("cookie"));
    if (!token || !verify) return c.json({ error: "unauthorized" }, 401);
    try {
      await verify(token);
    } catch {
      return c.json({ error: "unauthorized" }, 401);
    }
    return next();
  };
}

/** 요청한 사람(Access 계정). 파일 탭 열쇠 발급(O-24)이 받은 사람을 감사 기록에 남길 때 쓴다. 끔(시험)이면 늘 "local", 검증 실패는 null */
export type Identify = (c: Context) => Promise<string | null>;
export function accessIdentity(mode: Config["access"]["mode"], verify?: AccessVerifier): Identify {
  return async (c) => {
    if (mode === "off") return c.req.header("cf-ray") ? null : "local";
    const token = readToken(c.req.header("cf-access-jwt-assertion"), c.req.header("cookie"));
    if (!token || !verify) return null;
    try {
      return (await verify(token)).email;
    } catch {
      return null;
    }
  };
}
