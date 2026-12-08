import { Hono } from "hono";
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from "jose";
import { beforeAll, describe, expect, it } from "vitest";
import { accessGuard, cachedRemoteKeys, createAccessVerifier, type AccessVerifier } from "./access.ts";

const cfg = { mode: "enforce" as const, teamDomain: "akadia.cloudflareaccess.com", aud: "aud-123", ownerEmail: "me@example.com" };
const issuer = `https://${cfg.teamDomain}`;

let privateKey: CryptoKey;
let verify: AccessVerifier;

beforeAll(async () => {
  const kp = await generateKeyPair("RS256");
  privateKey = kp.privateKey;
  const jwk = { ...(await exportJWK(kp.publicKey)), kid: "k1", alg: "RS256" };
  verify = createAccessVerifier(cfg, createLocalJWKSet({ keys: [jwk] }));
});

function sign(claims: Record<string, unknown>, opts: { iss?: string; aud?: string; exp?: string } = {}) {
  return new SignJWT(claims)
    .setProtectedHeader({ alg: "RS256", kid: "k1" })
    .setIssuer(opts.iss ?? issuer)
    .setAudience(opts.aud ?? cfg.aud)
    .setIssuedAt()
    .setExpirationTime(opts.exp ?? "5m")
    .sign(privateKey);
}

function app(mode: "enforce" | "off") {
  const a = new Hono();
  a.use("/api/*", accessGuard(mode, verify));
  a.get("/api/ping", (c) => c.text("pong"));
  return a;
}

describe("Access JWT 검증 (enforce)", () => {
  it("사용자 계정의 유효한 토큰은 통과", async () => {
    const res = await app("enforce").request("/api/ping", {
      headers: { "cf-access-jwt-assertion": await sign({ email: "Me@Example.com" }) },
    });
    expect(res.status).toBe(200);
  });

  it("CF_Authorization 쿠키로도 통과", async () => {
    const res = await app("enforce").request("/api/ping", {
      headers: { cookie: `a=b; CF_Authorization=${await sign({ email: "me@example.com" })}` },
    });
    expect(res.status).toBe(200);
  });

  it("토큰 없음 → 401", async () => {
    expect((await app("enforce").request("/api/ping")).status).toBe(401);
  });

  it("다른 계정 → 401", async () => {
    const res = await app("enforce").request("/api/ping", {
      headers: { "cf-access-jwt-assertion": await sign({ email: "other@example.com" }) },
    });
    expect(res.status).toBe(401);
  });

  it("aud 불일치 / issuer 불일치 / 만료 → 401", async () => {
    for (const t of [
      await sign({ email: "me@example.com" }, { aud: "other-app" }),
      await sign({ email: "me@example.com" }, { iss: "https://evil.cloudflareaccess.com" }),
      await sign({ email: "me@example.com" }, { exp: "-1m" }),
    ]) {
      const res = await app("enforce").request("/api/ping", { headers: { "cf-access-jwt-assertion": t } });
      expect(res.status).toBe(401);
    }
  });

  it("다른 키로 서명한 토큰 → 401", async () => {
    const other = await generateKeyPair("RS256");
    const t = await new SignJWT({ email: "me@example.com" })
      .setProtectedHeader({ alg: "RS256", kid: "k1" })
      .setIssuer(issuer)
      .setAudience(cfg.aud)
      .setExpirationTime("5m")
      .sign(other.privateKey);
    const res = await app("enforce").request("/api/ping", { headers: { "cf-access-jwt-assertion": t } });
    expect(res.status).toBe(401);
  });
});

describe("Access 모드 off (로컬 개발)", () => {
  it("로컬 요청은 통과", async () => {
    expect((await app("off").request("/api/ping")).status).toBe(200);
  });

  it("Cloudflare 를 거친 요청(cf-ray)은 403", async () => {
    expect((await app("off").request("/api/ping", { headers: { "cf-ray": "abc-ICN" } })).status).toBe(403);
  });
});

describe("Access 열쇠 캐시(cachedRemoteKeys) — 요청이 열쇠 받기를 기다리지 않게(11-21)", () => {
  const url = new URL(`${issuer}/cdn-cgi/access/certs`);
  async function setup() {
    const kp1 = await generateKeyPair("RS256");
    const kp2 = await generateKeyPair("RS256");
    const jwk1 = { ...(await exportJWK(kp1.publicKey)), kid: "k1", alg: "RS256" };
    const jwk2 = { ...(await exportJWK(kp2.publicKey)), kid: "k2", alg: "RS256" };
    let keys = [jwk1];
    let calls = 0;
    let hang = false;
    let now = 1_000_000;
    const logs: string[] = [];
    const fetchFn = (async (_u: string, init?: RequestInit) => {
      calls++;
      if (hang)
        return new Promise<Response>((_, rej) => init?.signal?.addEventListener("abort", () => rej(new Error("timeout"))));
      return new Response(JSON.stringify({ keys }), { status: 200 });
    }) as typeof fetch;
    const remote = cachedRemoteKeys(url, { fetch: fetchFn, now: () => now, log: (l) => logs.push(l), timeoutMs: 50 });
    const tok = (kid: string, key: CryptoKey) =>
      new SignJWT({ email: cfg.ownerEmail }).setProtectedHeader({ alg: "RS256", kid }).setIssuer(issuer).setAudience(cfg.aud).setIssuedAt().setExpirationTime("5m").sign(key);
    const v = createAccessVerifier(cfg, remote);
    return {
      remote, v, logs, tok, kp1, kp2,
      calls: () => calls,
      setHang: (h: boolean) => (hang = h),
      addKey2: () => (keys = [jwk1, jwk2]),
      advance: (ms: number) => (now += ms),
    };
  }

  it("처음 한 번 받고, 10분 안엔 다시 받지 않는다", async () => {
    const s = await setup();
    await s.v(await s.tok("k1", s.kp1.privateKey));
    await s.v(await s.tok("k1", s.kp1.privateKey));
    expect(s.calls()).toBe(1);
  });

  it("10분이 지나면 뒤에서 받고 요청은 기다리지 않는다 — 받기가 멈춰 있어도 가진 열쇠로 바로 통과, 실패는 로그", async () => {
    const s = await setup();
    await s.v(await s.tok("k1", s.kp1.privateKey));
    s.advance(11 * 60_000);
    s.setHang(true);
    const t0 = performance.now();
    await expect(s.v(await s.tok("k1", s.kp1.privateKey))).resolves.toEqual({ email: cfg.ownerEmail });
    expect(performance.now() - t0).toBeLessThan(40); // 받기 시간 제한(50ms)을 기다리지 않음
    expect(s.calls()).toBe(2);
    await new Promise((r) => setTimeout(r, 80));
    expect(s.logs.some((l) => l.includes("Access 열쇠 받기 실패"))).toBe(true);
  });

  it("모르는 kid(열쇠 교체)면 그때는 받아서 검사, 30초 안에 또 모르는 kid 면 다시 받지 않는다", async () => {
    const s = await setup();
    await s.v(await s.tok("k1", s.kp1.privateKey));
    s.addKey2();
    s.advance(31_000);
    await expect(s.v(await s.tok("k2", s.kp2.privateKey))).resolves.toEqual({ email: cfg.ownerEmail });
    expect(s.calls()).toBe(2);
    await expect(s.v(await s.tok("k9", s.kp2.privateKey))).rejects.toThrow();
    expect(s.calls()).toBe(2);
  });

  it("24시간 넘게 못 받았으면 기다려서라도 받는다(받기 실패면 통과시키지 않음)", async () => {
    const s = await setup();
    await s.v(await s.tok("k1", s.kp1.privateKey));
    s.advance(25 * 3600_000);
    s.setHang(true);
    await expect(s.v(await s.tok("k1", s.kp1.privateKey))).rejects.toThrow();
  });
});
