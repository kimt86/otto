// 로그인 API(O-51 ②-1) — web 리스너 /api/auth/*. 자체 로그인(builtin)에서는 문지기가 이 경로를 그냥 보낸다(로그인 전이라).
// 다른 사이트발 쓰기 막기(sameOriginWrites)는 그대로 받는다.
//   GET    /api/auth/state                    { mode, owner, loggedIn, setupCodeNeeded, name?, hasPassword?, passkeys?, timeZone, language }
//   POST   /api/auth/setup                    { name, password?, code? } 주인이 없을 때 한 번만 → 로그인 쿠키
//   POST   /api/auth/login                    { password } → 로그인 쿠키. 너무 많이 틀리면 429 + retryAfterMs
//   POST   /api/auth/logout                   이 세션 끝
//   POST   /api/auth/logout-all               모든 세션 끝(로그인 필요)
//   POST   /api/auth/password                 { current?, next } 비밀번호 바꾸기·처음 넣기(로그인 필요) — 다른 세션은 모두 끝
//   POST   /api/auth/passkey/register-options · /register   패스키 더하기(로그인 필요)
//   POST   /api/auth/passkey/login-options · /login         패스키로 들어오기
//   GET    /api/auth/passkeys · DELETE /api/auth/passkeys/:id   (로그인 필요) 이름·만든 때만 — 열쇠는 내보내지 않는다
// Access(운영)·끔(시험)에서는 state 만 둔다 — 그때 이 경로는 다른 /api 처럼 Access 뒤.
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type RegistrationResponseJSON,
} from "@simplewebauthn/server";
import { Hono, type Context, type MiddlewareHandler } from "hono";
import type { Config } from "../config.ts";
import { t } from "../i18n.ts";
import type { OwnerSettings } from "../owner/settings.ts";
import { cleanOwnerPatch } from "../owner/settings.ts";
import { passwordProblem, removeSetupCode, SESSION_COOKIE, SESSION_TTL_MS, setupCodeMatches, type BuiltinAuth, type LoginLimiter } from "./builtin.ts";
import type { Identify } from "./access.ts";

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);

export function hostnameOf(c: Context): string {
  const host = c.req.header("host") ?? "";
  return host.startsWith("[") ? host.slice(0, host.indexOf("]") + 1) : host.replace(/:\d+$/, "");
}

/** 이 서버 앞에 앉은 사람의 요청인가 — 이 맥 이름(localhost·127.0.0.1)으로 왔고 Cloudflare·프록시 표가 없다 */
export function isLocalRequest(c: Context): boolean {
  return LOCAL_HOSTS.has(hostnameOf(c)) && !c.req.header("cf-ray") && !c.req.header("cf-connecting-ip") && !c.req.header("x-forwarded-for");
}

/** 틀림을 세는 열쇠: Cloudflare 가 붙인 주소, 없으면 이 맥 */
export function clientKey(c: Context): string {
  return (c.req.header("cf-connecting-ip") ?? "local").slice(0, 64);
}

export function readSessionCookie(c: Context): string | undefined {
  const m = c.req.header("cookie")?.match(new RegExp(`(?:^|;\\s*)${SESSION_COOKIE}=([^;]+)`));
  return m?.[1];
}

/** 쿠키 글. Secure 는 이 맥 http://localhost 로 온 요청만 뺀다(그 밖은 https 앞단 — cloudflared·Caddy 등) */
export function sessionCookie(c: Context, token: string, maxAgeMs: number): string {
  const secure = LOCAL_HOSTS.has(hostnameOf(c)) && !c.req.header("x-forwarded-proto")?.startsWith("https") ? "" : "; Secure";
  return `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${Math.max(0, Math.floor(maxAgeMs / 1000))}${secure}`;
}

function setCookie(c: Context, value: string): void {
  c.header("set-cookie", value, { append: true });
}

/** 자체 로그인 문지기: /api/auth/* 는 그냥, 그 밖 /api 는 살아 있는 세션이 있어야. 하루 지난 세션은 새 쿠키를 붙인다 */
export function builtinGuard(auth: BuiltinAuth): MiddlewareHandler {
  return async (c, next) => {
    if (c.req.path === "/api/auth" || c.req.path.startsWith("/api/auth/")) return next();
    const r = auth.checkSession(readSessionCookie(c));
    if (!r.ok) return c.json({ error: "unauthorized" }, 401);
    await next();
    if (r.rotated) {
      const v = sessionCookie(c, r.rotated.token, SESSION_TTL_MS);
      try {
        c.res.headers.append("set-cookie", v);
      } catch {
        // 머리를 고칠 수 없는 응답(이미 보낸 흐름) — 다음 요청이 옛 값의 2분 틈 안에서 다시 바꾼다
      }
    }
  };
}

export function builtinIdentity(auth: BuiltinAuth): Identify {
  return async (c) => (auth.checkSession(readSessionCookie(c)).ok ? "owner" : null);
}

export interface AuthRouteDeps {
  cfg: Pick<Config, "auth" | "publicWebUrl" | "dataDir" | "timeZone" | "language">;
  owner: OwnerSettings;
  /** builtin 일 때만 */
  auth?: BuiltinAuth;
  limiter?: LoginLimiter;
  /** 주인 만들기 코드(주인이 없을 때만). 없으면 이 맥 요청만 만들 수 있다 */
  setupCode?: () => string | null;
  audit?: (action: string, detail: unknown) => void;
  log?: (m: string) => void;
  now?: () => number;
}

const CHALLENGE_TTL_MS = 5 * 60_000;
const USER_ID = new TextEncoder().encode("otto-owner");

export function authRoutes(d: AuthRouteDeps): Hono {
  const app = new Hono();
  const now = d.now ?? Date.now;
  const audit = d.audit ?? (() => {});
  const { auth, limiter } = d;

  if (d.cfg.auth.mode !== "builtin" || !auth || !limiter) {
    // Access·끔: 이 경로까지 왔으면 이미 문지기를 지났다
    app.get("/auth/state", (c) => {
      const v = d.owner.view();
      return c.json({ mode: d.cfg.auth.mode, owner: true, loggedIn: true, setupCodeNeeded: false, name: v.name, timeZone: v.timeZone, language: v.language, setupDone: true });
    });
    return app;
  }

  const challenges = new Map<string, { kind: "register" | "login"; exp: number }>();
  const putChallenge = (ch: string, kind: "register" | "login") => {
    const t = now();
    for (const [k, v] of challenges) if (v.exp < t) challenges.delete(k);
    challenges.set(ch, { kind, exp: t + CHALLENGE_TTL_MS });
  };
  const takeChallenge = (kind: "register" | "login") => (ch: string) => {
    const v = challenges.get(ch);
    challenges.delete(ch);
    return !!v && v.kind === kind && v.exp >= now();
  };

  /** 패스키 출처·rpID — 공개 주소(OTTO_PUBLIC_WEB_URL) 또는 이 맥 http://localhost. 그 밖 이름으로 온 요청은 null */
  const webAuthnSite = (c: Context): { origin: string; rpID: string } | null => {
    const host = c.req.header("host") ?? "";
    const name = hostnameOf(c);
    if (name === "localhost" && isLocalRequest(c)) return { origin: `http://${host}`, rpID: "localhost" };
    try {
      const pub = new URL(d.cfg.publicWebUrl);
      if (pub.host === host && pub.protocol === "https:") return { origin: pub.origin, rpID: pub.hostname };
    } catch {
      /* 아래 null */
    }
    return null;
  };

  const loggedIn = (c: Context) => auth.checkSession(readSessionCookie(c)).ok;
  const login = (c: Context, method: "password" | "passkey" | "setup") => {
    const s = auth.createSession(method, (c.req.header("user-agent") ?? "").slice(0, 80));
    setCookie(c, sessionCookie(c, s.token, SESSION_TTL_MS));
  };
  const blocked = (c: Context) => {
    const r = limiter.check(clientKey(c));
    return r.ok ? null : c.json({ error: "too_many_attempts", message: t("coreApi.tooManyAttempts"), retryAfterMs: r.retryAfterMs }, 429, { "retry-after": String(Math.ceil(r.retryAfterMs / 1000)) });
  };

  const state = (c: Context) => {
    const o = auth.owner();
    const v = d.owner.view();
    const inn = !!o && loggedIn(c);
    return {
      mode: "builtin" as const,
      owner: !!o,
      loggedIn: inn,
      setupCodeNeeded: !o && !isLocalRequest(c),
      passkeyReady: webAuthnSite(c) !== null,
      timeZone: v.timeZone,
      language: v.language,
      ...(inn ? { name: o!.name, hasPassword: o!.hasPassword, passkeys: o!.passkeys, setupDone: !!v.setupDoneAt } : {}),
    };
  };

  app.get("/auth/state", (c) => c.json(state(c), 200, { "cache-control": "no-store" }));

  app.post("/auth/setup", async (c) => {
    if (auth.hasOwner()) return c.json({ error: "owner_exists", message: t("coreApi.ownerExists") }, 409);
    const stop = blocked(c);
    if (stop) return stop;
    const b = (await c.req.json().catch(() => null)) as { name?: unknown; password?: unknown; code?: unknown } | null;
    if (!b) return c.json({ error: "bad_request", message: t("coreApi.needJson") }, 400);
    if (!isLocalRequest(c)) {
      const code = d.setupCode?.() ?? null;
      if (!code || !setupCodeMatches(b.code, code)) {
        limiter.fail(clientKey(c));
        return c.json({ error: "bad_setup_code", message: t("coreApi.badSetupCode") }, 403);
      }
    }
    let name: string;
    try {
      name = cleanOwnerPatch({ name: b.name }).name!;
    } catch (e) {
      return c.json({ error: "bad_request", message: e instanceof Error ? e.message : String(e) }, 400);
    }
    const pw = typeof b.password === "string" && b.password !== "" ? b.password : null;
    if (pw !== null) {
      const p = passwordProblem(pw);
      if (p) return c.json({ error: "weak_password", message: p }, 400);
    }
    const made = await auth.createOwner(name, pw);
    if (!made) return c.json({ error: "owner_exists", message: t("coreApi.ownerExists") }, 409);
    removeSetupCode(d.cfg.dataDir);
    d.owner.update({ name });
    limiter.succeed(clientKey(c));
    audit("auth.setup", { password: pw !== null });
    d.log?.("자체 로그인: 주인을 만들었다");
    login(c, "setup");
    return c.json({ ok: true });
  });

  app.post("/auth/login", async (c) => {
    const stop = blocked(c);
    if (stop) return stop;
    const b = (await c.req.json().catch(() => null)) as { password?: unknown } | null;
    const pw = typeof b?.password === "string" ? b.password.slice(0, 1024) : "";
    const ok = pw !== "" && (await auth.checkPassword(pw));
    if (!ok) {
      limiter.fail(clientKey(c));
      audit("auth.login_failed", { method: "password" });
      return c.json({ error: "wrong_password", message: t("coreApi.wrongPassword") }, 401);
    }
    limiter.succeed(clientKey(c));
    audit("auth.login", { method: "password" });
    login(c, "password");
    return c.json({ ok: true });
  });

  app.post("/auth/logout", (c) => {
    auth.deleteSession(readSessionCookie(c));
    setCookie(c, sessionCookie(c, "", 0));
    return c.json({ ok: true });
  });

  app.post("/auth/logout-all", (c) => {
    if (!loggedIn(c)) return c.json({ error: "unauthorized" }, 401);
    const n = auth.deleteAllSessions();
    audit("auth.logout_all", { sessions: n });
    setCookie(c, sessionCookie(c, "", 0));
    return c.json({ ok: true, ended: n });
  });

  app.post("/auth/password", async (c) => {
    if (!loggedIn(c)) return c.json({ error: "unauthorized" }, 401);
    const stop = blocked(c);
    if (stop) return stop;
    const b = (await c.req.json().catch(() => null)) as { current?: unknown; next?: unknown } | null;
    const p = passwordProblem(b?.next);
    if (p) return c.json({ error: "weak_password", message: p }, 400);
    if (auth.owner()?.hasPassword) {
      const cur = typeof b?.current === "string" ? b.current.slice(0, 1024) : "";
      if (!cur || !(await auth.checkPassword(cur))) {
        limiter.fail(clientKey(c));
        return c.json({ error: "wrong_password", message: t("coreApi.wrongCurrentPassword") }, 401);
      }
    }
    await auth.setPassword(b!.next as string);
    auth.deleteAllSessions();
    audit("auth.password_changed", {});
    login(c, "password");
    return c.json({ ok: true });
  });

  app.post("/auth/passkey/register-options", async (c) => {
    if (!loggedIn(c)) return c.json({ error: "unauthorized" }, 401);
    const site = webAuthnSite(c);
    if (!site) return c.json({ error: "passkey_site", message: t("coreApi.passkeySiteMake") }, 400);
    const o = auth.owner()!;
    const opts = await generateRegistrationOptions({
      rpName: "OTTO",
      rpID: site.rpID,
      userName: o.name,
      userID: USER_ID,
      attestationType: "none",
      excludeCredentials: auth.passkeys().map((p) => ({ id: p.id, transports: p.transports })),
      authenticatorSelection: { residentKey: "required", userVerification: "preferred" },
    });
    putChallenge(opts.challenge, "register");
    return c.json(opts);
  });

  app.post("/auth/passkey/register", async (c) => {
    if (!loggedIn(c)) return c.json({ error: "unauthorized" }, 401);
    const site = webAuthnSite(c);
    if (!site) return c.json({ error: "passkey_site", message: t("coreApi.passkeySiteBad") }, 400);
    const b = (await c.req.json().catch(() => null)) as { response?: RegistrationResponseJSON; label?: unknown } | null;
    if (!b?.response) return c.json({ error: "bad_request", message: t("coreApi.needField", { field: "response" }) }, 400);
    try {
      const r = await verifyRegistrationResponse({ response: b.response, expectedChallenge: takeChallenge("register"), expectedOrigin: site.origin, expectedRPID: site.rpID, requireUserVerification: false });
      if (!r.verified) return c.json({ error: "passkey_failed", message: t("coreApi.passkeyVerifyFailed") }, 400);
      const cred = r.registrationInfo.credential;
      const label = typeof b.label === "string" && b.label.trim() ? b.label.trim() : t("coreApi.passkeyDefaultLabel");
      auth.addPasskey({ id: cred.id, publicKey: cred.publicKey, counter: cred.counter, ...(cred.transports ? { transports: cred.transports } : {}), label });
      audit("auth.passkey_added", { label });
      return c.json({ ok: true });
    } catch (e) {
      return c.json({ error: "passkey_failed", message: t("coreApi.passkeyVerifyFailedWhy", { message: e instanceof Error ? e.message : String(e) }) }, 400);
    }
  });

  app.post("/auth/passkey/login-options", async (c) => {
    if (!auth.hasOwner()) return c.json({ error: "no_owner" }, 409);
    const site = webAuthnSite(c);
    if (!site) return c.json({ error: "passkey_site", message: t("coreApi.passkeySiteUse") }, 400);
    const opts = await generateAuthenticationOptions({ rpID: site.rpID, userVerification: "preferred" });
    putChallenge(opts.challenge, "login");
    return c.json(opts);
  });

  app.post("/auth/passkey/login", async (c) => {
    const stop = blocked(c);
    if (stop) return stop;
    const site = webAuthnSite(c);
    if (!site) return c.json({ error: "passkey_site", message: t("coreApi.passkeySiteUse") }, 400);
    const b = (await c.req.json().catch(() => null)) as { response?: AuthenticationResponseJSON } | null;
    const pk = b?.response?.id ? auth.passkey(b.response.id) : null;
    const failed = () => {
      limiter.fail(clientKey(c));
      audit("auth.login_failed", { method: "passkey" });
      return c.json({ error: "passkey_failed", message: t("coreApi.passkeyLoginFailed") }, 401);
    };
    if (!b?.response || !pk) return failed();
    try {
      const r = await verifyAuthenticationResponse({
        response: b.response,
        expectedChallenge: takeChallenge("login"),
        expectedOrigin: site.origin,
        expectedRPID: site.rpID,
        credential: { id: pk.id, publicKey: pk.publicKey as Uint8Array<ArrayBuffer>, counter: pk.counter, transports: pk.transports as never },
        requireUserVerification: false,
      });
      if (!r.verified) return failed();
      auth.usedPasskey(pk.id, r.authenticationInfo.newCounter);
    } catch {
      return failed();
    }
    limiter.succeed(clientKey(c));
    audit("auth.login", { method: "passkey" });
    login(c, "passkey");
    return c.json({ ok: true });
  });

  app.get("/auth/passkeys", (c) => {
    if (!loggedIn(c)) return c.json({ error: "unauthorized" }, 401);
    return c.json({ passkeys: auth.passkeys().map((p) => ({ id: p.id, label: p.label, createdAt: p.createdAt, lastUsedAt: p.lastUsedAt })) });
  });

  app.delete("/auth/passkeys/:id", (c) => {
    if (!loggedIn(c)) return c.json({ error: "unauthorized" }, 401);
    const o = auth.owner()!;
    if (!o.hasPassword && o.passkeys <= 1) return c.json({ error: "last_credential", message: t("coreApi.lastCredential") }, 409);
    if (!auth.removePasskey(c.req.param("id"))) return c.json({ error: "not_found" }, 404);
    audit("auth.passkey_removed", {});
    return c.json({ ok: true });
  });

  return app;
}
