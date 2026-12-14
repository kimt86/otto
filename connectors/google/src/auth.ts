// Google OAuth: 웹 클라이언트 + 인가 코드 흐름 (DECISIONS D-06).
// 클라이언트 ID/보안 비밀과 refresh token 은 SecretStore(core 에서는 macOS Keychain)에만 둔다.
// access token 은 메모리에만 두고 만료 직전에 refresh token 으로 다시 받는다.
import { t } from "./i18n.ts";

/** 비밀값 저장소. core 는 Keychain 구현을, 테스트는 메모리 구현을 넣는다. */
export interface SecretStore {
  get(name: string): Promise<string | undefined>;
  set(name: string, value: string): Promise<void>;
  delete(name: string): Promise<void>;
}

/**
 * 결정 A(2026-10-16): 읽기·쓰기 범위를 한 번에 받는다. 결정 D: gmail.modify 없음.
 * 결정 B 변경(2026-10-21, 작업 #28): Drive 는 전체(drive) — 사용자의 기존 파일도 읽고 고친다. 쓰기는 여전히 승인 카드 뒤에만(늘 묻기).
 * 예전 연결(drive.readonly + drive.file)은 missingScopes 에 drive 가 떠서 다시 연결해야 한다.
 */
export const GOOGLE_SCOPES = [
  "openid",
  "email",
  "https://www.googleapis.com/auth/calendar.readonly",
  "https://www.googleapis.com/auth/calendar.events",
  "https://www.googleapis.com/auth/tasks",
  "https://www.googleapis.com/auth/gmail.readonly",
  "https://www.googleapis.com/auth/gmail.compose",
  "https://www.googleapis.com/auth/drive",
] as const;

export const SECRET_CLIENT = "otto-google-oauth-client";
export const SECRET_GRANT = "otto-google-oauth-grant";

const AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const REVOKE_URL = "https://oauth2.googleapis.com/revoke";

interface ClientCreds {
  id: string;
  secret: string;
}

interface Grant {
  refreshToken: string;
  email: string;
  scopes: string[];
  connectedAt: string;
}

export interface GoogleStatus {
  clientConfigured: boolean;
  connected: boolean;
  email: string | null;
  scopes: string[];
  missingScopes: string[];
  connectedAt: string | null;
  lastOkAt: string | null;
  /** refresh token 이 취소·만료되어 다시 연결해야 함 */
  needsReconnect: boolean;
  lastError: string | null;
}

/** 다시 연결해야 하는 상태(연결 안 됨, 토큰 취소·만료). 도구는 이 오류를 "Google 다시 연결 필요"로 바꿔 알린다. */
export class GoogleAuthError extends Error {
  override name = "GoogleAuthError";
}

type FetchFn = typeof fetch;

export interface GoogleAuthOptions {
  secrets: SecretStore;
  redirectUri: string;
  /** 이 계정으로만 연결을 허용한다 (모모는 1인용) */
  ownerEmail: string;
  /** 비밀 보관 이름(기본: OTTO 연결 SECRET_CLIENT·SECRET_GRANT). 다른 연결이 따로 이름을 줄 수 있다(OTTO 는 안 씀) */
  secretNames?: { client: string; grant: string };
  /** 받을 권한 범위(기본: GOOGLE_SCOPES) */
  scopes?: readonly string[];
  fetch?: FetchFn;
  now?: () => number;
}

export class GoogleAuth {
  private readonly opts: GoogleAuthOptions;
  private readonly fetchFn: FetchFn;
  private readonly now: () => number;
  private readonly names: { client: string; grant: string };
  private readonly scopes: readonly string[];
  private access: { token: string; expiresAt: number } | undefined;
  private refreshing: Promise<string> | undefined;
  private lastOkAt: string | null = null;
  private needsReconnect = false;
  private lastError: string | null = null;
  /** 상태가 바뀔 때(연결·끊김·재연결 필요) 호출 */
  onStatusChange: (() => void) | undefined;

  constructor(opts: GoogleAuthOptions) {
    this.opts = opts;
    this.fetchFn = opts.fetch ?? fetch;
    this.now = opts.now ?? Date.now;
    this.names = opts.secretNames ?? { client: SECRET_CLIENT, grant: SECRET_GRANT };
    this.scopes = opts.scopes ?? GOOGLE_SCOPES;
  }

  async setClient(id: string, secret: string): Promise<void> {
    if (!/^[\w.-]+\.apps\.googleusercontent\.com$/.test(id)) throw new Error(t("connectors.authBadClientId"));
    if (!secret.trim()) throw new Error(t("connectors.authEmptySecret"));
    await this.opts.secrets.set(this.names.client, JSON.stringify({ id, secret: secret.trim() } satisfies ClientCreds));
    this.emit();
  }

  async authUrl(state: string): Promise<string> {
    const client = await this.client();
    const q = new URLSearchParams({
      client_id: client.id,
      redirect_uri: this.opts.redirectUri,
      response_type: "code",
      scope: this.scopes.join(" "),
      access_type: "offline",
      // refresh token 을 확실히 다시 받기 위해 매번 동의 화면을 띄운다(연결은 드물게 한다).
      prompt: "consent",
      include_granted_scopes: "true",
      login_hint: this.opts.ownerEmail,
      state,
    });
    return `${AUTH_URL}?${q}`;
  }

  /** 콜백의 인가 코드를 refresh token 으로 바꾸고 저장한다. 소유자 계정이 아니면 저장하지 않고 취소한다. */
  async exchange(code: string): Promise<{ email: string; scopes: string[] }> {
    const client = await this.client();
    const body = await this.tokenRequest({
      grant_type: "authorization_code",
      code,
      client_id: client.id,
      client_secret: client.secret,
      redirect_uri: this.opts.redirectUri,
    });
    const email = idTokenEmail(body.id_token);
    const refreshToken = typeof body.refresh_token === "string" ? body.refresh_token : "";
    if (email !== this.opts.ownerEmail.toLowerCase()) {
      await this.revoke(refreshToken || String(body.access_token ?? ""));
      throw new Error(t("connectors.authAccountNotAllowed", { email: email || t("connectors.authUnknown") }));
    }
    if (!refreshToken) throw new Error(t("connectors.authNoRefreshToken"));
    const scopes = String(body.scope ?? "").split(/\s+/).filter(Boolean);
    const grant: Grant = { refreshToken, email, scopes, connectedAt: new Date(this.now()).toISOString() };
    await this.opts.secrets.set(this.names.grant, JSON.stringify(grant));
    this.setAccess(body);
    this.needsReconnect = false;
    this.lastError = null;
    this.lastOkAt = grant.connectedAt;
    this.emit();
    return { email, scopes };
  }

  /** 유효한 access token. 만료 60초 전이면 새로 받는다. 동시에 여러 번 불려도 갱신은 한 번만. */
  async accessToken(forceRefresh = false): Promise<string> {
    if (!forceRefresh && this.access && this.access.expiresAt - 60_000 > this.now()) return this.access.token;
    this.refreshing ??= this.refresh().finally(() => (this.refreshing = undefined));
    return this.refreshing;
  }

  /** API 호출이 성공했을 때 (상태 화면의 "마지막 성공 시각") */
  markOk(): void {
    this.lastOkAt = new Date(this.now()).toISOString();
  }

  async status(): Promise<GoogleStatus> {
    const client = await this.readJson<ClientCreds>(this.names.client);
    const grant = await this.readJson<Grant>(this.names.grant);
    const scopes = grant?.scopes ?? [];
    return {
      clientConfigured: Boolean(client),
      connected: Boolean(grant) && !this.needsReconnect,
      email: grant?.email ?? null,
      scopes,
      // openid·email 은 Google 이 다른 이름(userinfo.email)으로 돌려주므로 API 범위만 비교한다.
      missingScopes: grant ? this.scopes.filter((s) => s.startsWith("https://") && !scopes.includes(s)) : [],
      connectedAt: grant?.connectedAt ?? null,
      lastOkAt: this.lastOkAt,
      needsReconnect: this.needsReconnect,
      lastError: this.lastError,
    };
  }

  async disconnect(): Promise<void> {
    const grant = await this.readJson<Grant>(this.names.grant);
    if (grant) await this.revoke(grant.refreshToken);
    await this.opts.secrets.delete(this.names.grant);
    this.access = undefined;
    this.needsReconnect = false;
    this.lastError = null;
    this.emit();
  }

  private async refresh(): Promise<string> {
    const grant = await this.readJson<Grant>(this.names.grant);
    if (!grant) throw new GoogleAuthError(t("connectors.authNotConnected"));
    const client = await this.client();
    try {
      const body = await this.tokenRequest({
        grant_type: "refresh_token",
        refresh_token: grant.refreshToken,
        client_id: client.id,
        client_secret: client.secret,
      });
      this.setAccess(body);
      if (this.needsReconnect) {
        this.needsReconnect = false;
        this.emit();
      }
      return this.access!.token;
    } catch (e) {
      if (e instanceof TokenError && (e.code === "invalid_grant" || e.code === "unauthorized_client" || e.code === "invalid_client")) {
        this.access = undefined;
        this.needsReconnect = true;
        this.lastError = `${e.code}: ${e.message}`;
        this.emit();
        throw new GoogleAuthError(t("connectors.authExpired"));
      }
      throw e;
    }
  }

  private setAccess(body: Record<string, unknown>): void {
    const token = String(body.access_token ?? "");
    const ttl = Number(body.expires_in ?? 3600) * 1000;
    this.access = { token, expiresAt: this.now() + ttl };
  }

  private async tokenRequest(params: Record<string, string>): Promise<Record<string, unknown>> {
    const res = await this.fetchFn(TOKEN_URL, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams(params),
    });
    const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok) throw new TokenError(String(body.error ?? res.status), String(body.error_description ?? ""));
    return body;
  }

  private async revoke(token: string): Promise<void> {
    if (!token) return;
    await this.fetchFn(REVOKE_URL, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ token }),
    }).catch(() => {});
  }

  private async client(): Promise<ClientCreds> {
    const c = await this.readJson<ClientCreds>(this.names.client);
    if (!c) throw new GoogleAuthError(t("connectors.authNoClient"));
    return c;
  }

  private async readJson<T>(name: string): Promise<T | undefined> {
    const raw = await this.opts.secrets.get(name);
    if (!raw) return undefined;
    try {
      return JSON.parse(raw) as T;
    } catch {
      return undefined;
    }
  }

  private emit(): void {
    this.onStatusChange?.();
  }
}

class TokenError extends Error {
  readonly code: string;
  constructor(code: string, description: string) {
    super(description || code);
    this.code = code;
  }
}

/**
 * 토큰 엔드포인트가 TLS 로 직접 준 id_token 의 email.
 * OIDC 코어 3.1.3.7 에 따라 토큰 엔드포인트에서 직접 받은 id_token 은 서명 검증 대신 TLS 서버 검증으로 갈음할 수 있다.
 */
export function idTokenEmail(idToken: unknown): string {
  if (typeof idToken !== "string") return "";
  const part = idToken.split(".")[1];
  if (!part) return "";
  try {
    const claims = JSON.parse(Buffer.from(part, "base64url").toString("utf8")) as { email?: unknown; email_verified?: unknown };
    if (claims.email_verified === false) return "";
    return typeof claims.email === "string" ? claims.email.toLowerCase() : "";
  } catch {
    return "";
  }
}
