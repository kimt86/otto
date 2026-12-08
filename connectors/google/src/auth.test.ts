import { describe, expect, it } from "vitest";
import { GOOGLE_SCOPES, GoogleAuth, GoogleAuthError, SECRET_CLIENT, SECRET_GRANT, type SecretStore } from "./auth.ts";

class MemSecrets implements SecretStore {
  readonly m = new Map<string, string>();
  async get(n: string) {
    return this.m.get(n);
  }
  async set(n: string, v: string) {
    this.m.set(n, v);
  }
  async delete(n: string) {
    this.m.delete(n);
  }
}

const idToken = (claims: object) => `h.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.s`;

/** 토큰 엔드포인트 흉내. 요청 본문을 기록하고 순서대로 응답한다. */
function fakeFetch(responses: { status?: number; body: object }[]) {
  const calls: { url: string; body: URLSearchParams }[] = [];
  const fn = (async (url: string | URL, init?: RequestInit) => {
    calls.push({ url: String(url), body: new URLSearchParams(String(init?.body ?? "")) });
    const r = responses.shift() ?? { status: 500, body: {} };
    return new Response(JSON.stringify(r.body), { status: r.status ?? 200 });
  }) as typeof fetch;
  return { fn, calls };
}

const CLIENT_ID = "123-abc.apps.googleusercontent.com";

async function setup(responses: { status?: number; body: object }[], t = { now: 1_000_000 }) {
  const secrets = new MemSecrets();
  const f = fakeFetch(responses);
  const auth = new GoogleAuth({
    secrets,
    redirectUri: "https://otto-api.akadia.app/google/callback",
    ownerEmail: "me@gmail.com",
    fetch: f.fn,
    now: () => t.now,
  });
  await auth.setClient(CLIENT_ID, "sec");
  return { auth, secrets, calls: f.calls, t };
}

describe("GoogleAuth", () => {
  it("인가 URL: 오프라인 접근·동의 화면·범위 전체·state", async () => {
    const { auth } = await setup([]);
    const u = new URL(await auth.authUrl("st-1"));
    expect(u.origin + u.pathname).toBe("https://accounts.google.com/o/oauth2/v2/auth");
    expect(u.searchParams.get("access_type")).toBe("offline");
    expect(u.searchParams.get("prompt")).toBe("consent");
    expect(u.searchParams.get("state")).toBe("st-1");
    expect(u.searchParams.get("redirect_uri")).toBe("https://otto-api.akadia.app/google/callback");
    const scopes = u.searchParams.get("scope")!.split(" ");
    // 작업 #28: Drive 는 전체(drive) 하나 — 예전 drive.readonly·drive.file 은 안 받는다
    expect(scopes).toContain("https://www.googleapis.com/auth/drive");
    expect(scopes.filter((s) => s.includes("/auth/drive"))).toEqual(["https://www.googleapis.com/auth/drive"]);
    // 작업 #30: Sheets API(읽기·append·update)는 drive 로 된다 — spreadsheets 범위를 따로 받지 않는다(sheets.ts 머리 주석)
    expect(scopes.filter((s) => s.includes("/auth/spreadsheets"))).toEqual([]);
    expect(scopes).not.toContain("https://www.googleapis.com/auth/gmail.modify");
  });

  it("예전 연결(drive.readonly + drive.file)은 drive 가 빠진 권한으로 보여 다시 연결하게 한다", async () => {
    const { auth, secrets } = await setup([]);
    const old: string[] = [
      ...GOOGLE_SCOPES.filter((s) => s.startsWith("https://") && !s.endsWith("/auth/drive")),
      "https://www.googleapis.com/auth/drive.readonly",
      "https://www.googleapis.com/auth/drive.file",
    ];
    await secrets.set(SECRET_GRANT, JSON.stringify({ refreshToken: "rt", email: "me@gmail.com", scopes: old, connectedAt: "2026-10-16T00:00:00.000Z" }));
    expect((await auth.status()).missingScopes).toEqual(["https://www.googleapis.com/auth/drive"]);
    await secrets.set(SECRET_GRANT, JSON.stringify({ refreshToken: "rt", email: "me@gmail.com", scopes: [...old, "https://www.googleapis.com/auth/drive"], connectedAt: "2026-10-21T00:00:00.000Z" }));
    expect((await auth.status()).missingScopes).toEqual([]);
  });

  it("클라이언트 ID 형식을 검사한다", async () => {
    const { auth } = await setup([]);
    await expect(auth.setClient("nope", "x")).rejects.toThrow(/형식/);
  });

  it("코드 교환: 소유자 계정이면 refresh token 을 저장하고 이후 access token 을 캐시한다", async () => {
    const { auth, secrets, calls, t } = await setup([
      { body: { access_token: "at1", expires_in: 3600, refresh_token: "rt1", scope: "openid https://www.googleapis.com/auth/tasks", id_token: idToken({ email: "Me@Gmail.com", email_verified: true }) } },
      { body: { access_token: "at2", expires_in: 3600 } },
    ]);
    const r = await auth.exchange("code-1");
    expect(r.email).toBe("me@gmail.com");
    expect(JSON.parse(secrets.m.get(SECRET_GRANT)!)).toMatchObject({ refreshToken: "rt1", email: "me@gmail.com" });
    expect(calls[0]!.body.get("grant_type")).toBe("authorization_code");
    expect(calls[0]!.body.get("client_secret")).toBe("sec");

    expect(await auth.accessToken()).toBe("at1");
    expect(calls).toHaveLength(1);
    // 만료 60초 전부터는 refresh token 으로 새로 받는다
    t.now += 3600_000 - 30_000;
    expect(await auth.accessToken()).toBe("at2");
    expect(calls[1]!.body.get("grant_type")).toBe("refresh_token");
    expect(calls[1]!.body.get("refresh_token")).toBe("rt1");

    const st = await auth.status();
    expect(st).toMatchObject({ clientConfigured: true, connected: true, email: "me@gmail.com", needsReconnect: false });
    expect(st.missingScopes).toContain("https://www.googleapis.com/auth/gmail.readonly");
  });

  it("다른 계정으로 동의하면 저장하지 않고 토큰을 취소한다", async () => {
    const { auth, secrets, calls } = await setup([
      { body: { access_token: "at", refresh_token: "rt-other", id_token: idToken({ email: "other@gmail.com" }) } },
      { body: {} },
    ]);
    await expect(auth.exchange("c")).rejects.toThrow(/허용되지 않은 계정/);
    expect(secrets.m.has(SECRET_GRANT)).toBe(false);
    expect(calls[1]!.url).toContain("/revoke");
    expect(calls[1]!.body.get("token")).toBe("rt-other");
  });

  it("동시에 여러 번 불려도 갱신 요청은 한 번", async () => {
    const { auth, secrets, calls } = await setup([{ body: { access_token: "at", expires_in: 3600 } }]);
    secrets.m.set(SECRET_GRANT, JSON.stringify({ refreshToken: "rt", email: "me@gmail.com", scopes: [], connectedAt: "x" }));
    const tokens = await Promise.all([auth.accessToken(), auth.accessToken(), auth.accessToken()]);
    expect(tokens).toEqual(["at", "at", "at"]);
    expect(calls).toHaveLength(1);
  });

  it("refresh token 이 취소되면(invalid_grant) 재연결 필요 상태가 되고 GoogleAuthError", async () => {
    const { auth, secrets } = await setup([{ status: 400, body: { error: "invalid_grant", error_description: "Token has been expired or revoked." } }]);
    secrets.m.set(SECRET_GRANT, JSON.stringify({ refreshToken: "rt", email: "me@gmail.com", scopes: [], connectedAt: "x" }));
    let changed = 0;
    auth.onStatusChange = () => changed++;
    await expect(auth.accessToken()).rejects.toBeInstanceOf(GoogleAuthError);
    expect(await auth.status()).toMatchObject({ connected: false, needsReconnect: true });
    expect(changed).toBe(1);
  });

  it("연결 전에는 GoogleAuthError", async () => {
    const { auth, secrets } = await setup([]);
    await expect(auth.accessToken()).rejects.toBeInstanceOf(GoogleAuthError);
    secrets.m.delete(SECRET_CLIENT);
    await expect(auth.authUrl("s")).rejects.toBeInstanceOf(GoogleAuthError);
  });

  it("비밀 이름·범위를 따로 주면(다른 연결) 그 이름에만 쓰고 그 범위만 청한다 — 기본값 연결과 섞이지 않음", async () => {
    const secrets = new MemSecrets();
    const f = fakeFetch([{ body: { access_token: "at", expires_in: 3600, refresh_token: "rt", scope: "https://www.googleapis.com/auth/drive", id_token: idToken({ email: "me@gmail.com" }) } }]);
    const scopes = ["openid", "email", "https://www.googleapis.com/auth/drive", "https://www.googleapis.com/auth/tasks"];
    const auth = new GoogleAuth({ secrets, redirectUri: "https://x/other/callback", ownerEmail: "me@gmail.com", secretNames: { client: "n.client", grant: "n.grant" }, scopes, fetch: f.fn });
    await auth.setClient(CLIENT_ID, "sec");
    expect([...secrets.m.keys()]).toEqual(["n.client"]);
    expect(new URL(await auth.authUrl("s")).searchParams.get("scope")).toBe(scopes.join(" "));
    await auth.exchange("code");
    expect([...secrets.m.keys()].sort()).toEqual(["n.client", "n.grant"]);
    expect(secrets.m.has(SECRET_CLIENT) || secrets.m.has(SECRET_GRANT)).toBe(false);
    expect((await auth.status()).missingScopes).toEqual(["https://www.googleapis.com/auth/tasks"]);
    // 같은 보관함의 기본값 연결은 아무것도 보지 못한다
    const base = new GoogleAuth({ secrets, redirectUri: "r", ownerEmail: "me@gmail.com" });
    expect(await base.status()).toMatchObject({ clientConfigured: false, connected: false });
    await auth.disconnect();
    expect([...secrets.m.keys()]).toEqual(["n.client"]);
  });
});
