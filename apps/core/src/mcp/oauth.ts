// 바깥 에이전트 OAuth 2.1(O-75 — 2026-12-20 사용자 「muse나 듀엣같은 에이전트 비서앱에서 otto를 잘 다룰수있게」 · 「OAuth 더하기 + 로컬 CLI」).
// MCP 인가 규격(2025-11-25 · 2025-06-18)과 claude.ai 커넥터 요구(claude.com/docs/connectors/building/authentication)에 맞춘 작은 인가 서버.
//   - 자원(resource) = machine 리스너 /mcp(cfg.publicMachineUrl + /mcp). 발급자(issuer) = cfg.publicMachineUrl.
//   - 찾기 문서(RFC 9728 보호 자원 · RFC 8414 인가 서버)·등록(RFC 7591)·토큰·끊기(RFC 7009)는 machine 리스너(Access 없음 — 바깥 앱이 부른다).
//   - 허락 화면(authorization_endpoint)은 web 리스너 /api/oauth/authorize(Cloudflare Access 또는 자체 로그인 뒤) — 로그인한 주인만 허락한다.
//     화면은 core 가 그리는 HTML 한 장(웹앱 번들과 상관없음). 허락 폼 POST 는 같은 출처 검사(apps.ts sameOriginWrites) + 기다리는 요청 번호(추측 불가, 10분).
//   - 공개 클라이언트만(token_endpoint_auth_method none) · 인가 코드 + PKCE S256 만(plain·implicit·password·client_credentials 없음).
//   - redirect_uri: 등록 때 https 또는 루프백 http(localhost·127.0.0.1·[::1])만. 인가 때는 등록한 것과 글자 그대로 같아야 한다 —
//     루프백만 포트를 보지 않는다(RFC 8252 7.3, Claude Code 가 포트를 바꿔 부른다).
//   - 접근 토큰 1시간 · 갱신 토큰 30일(갱신할 때마다 둘 다 새로 — 회전). 옛 갱신 토큰이 다시 오면 그 허가를 통째로 끊는다(도난 의심).
//     인가 코드 60초 · 한 번만(다시 쓰이면 그 코드로 낸 허가도 끊는다).
//   - 토큰 값은 응답에만, DB 에는 sha256 해시만(mcp/tokens.ts 와 같은 생각). 접근 토큰은 자원(/mcp)에만 맞는다(audience).
//   - 범위: read | write(mcp/tokens.ts McpScope). 요청 scope 에 write 가 있으면 허락 화면의 「쓰기도 허락」이 켜진 채로 나오고, 주인이 끌 수 있다.
//   - 동의한 허가는 설정 화면 「외부 도구」에 토큰과 함께 보이고 거기서 끊는다(revokeGrant).
// 하지 않은 것: Client ID Metadata Document(client_id 가 URL — 서버가 바깥 주소를 받아 오므로 SSRF 막기가 필요해 이번엔 뺌. Claude 는 등록(DCR)으로 넘어간다).
import { createHash, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { Hono, type Context } from "hono";
import { t } from "../i18n.ts";
import type { McpCaller, McpScope } from "./tokens.ts";

export const ACCESS_TTL_MS = 60 * 60_000;
export const REFRESH_TTL_MS = 30 * 86_400_000;
export const CODE_TTL_MS = 60_000;
/** 허락 화면을 띄운 뒤 누를 때까지 */
export const PENDING_TTL_MS = 10 * 60_000;
/** 등록한 앱 상한(허가 없이 하루 지난 등록은 새 등록 때 걷는다) */
export const CLIENT_MAX = 100;
/** 회전 뒤 이 안에 옛 갱신 토큰이 다시 오면 동시 갱신으로 보고 끊지 않는다 */
export const REFRESH_GRACE_MS = 30_000;
/** 허가가 없는 등록을 남겨 두는 시간 */
export const CLIENT_IDLE_MS = 24 * 3600_000;
/** IP 하나가 REGISTER_WINDOW_MS 에 등록할 수 있는 수 */
export const REGISTER_MAX = 20;
export const REGISTER_WINDOW_MS = 10 * 60_000;
/** 마지막 사용 시각은 이만큼에 한 번만 적는다 */
const TOUCH_MS = 60_000;

export const ACCESS_PREFIX = "otto_oat_";
export const REFRESH_PREFIX = "otto_ort_";
export const CODE_PREFIX = "otto_oac_";

const sha = (v: string) => createHash("sha256").update(v).digest("hex");
const token = (prefix: string) => prefix + randomBytes(32).toString("base64url");
const iso = (ms: number) => new Date(ms).toISOString();

export interface OAuthDeps {
  db: DatabaseSync;
  audit: (actor: string, action: string, target: string, detail: unknown) => void;
  /** 발급자·찾기 문서 주인(machine 공개 주소, 끝 / 없음) */
  issuer: string;
  /** 허락 화면이 있는 web 공개 주소(끝 / 없음) */
  webUrl: string;
  /** 보호 자원(MCP 주소 그대로 — issuer + /mcp) */
  resource: string;
  now?: () => number;
}

export interface OAuthClient {
  id: string;
  name: string;
  redirectUris: string[];
  clientUri: string | null;
  createdAt: string;
  lastUsedAt: string | null;
}

export interface OAuthGrantInfo {
  id: string;
  clientId: string;
  clientName: string;
  /** 돌아갈 주소의 호스트(설정 화면에 보임) */
  redirectHost: string;
  scope: McpScope;
  createdAt: string;
  lastUsedAt: string | null;
}

/** 허락 화면에 띄울 기다리는 요청 */
export interface PendingAuth {
  id: string;
  client: OAuthClient;
  redirectUri: string;
  state: string | null;
  codeChallenge: string;
  /** 앱이 청한 범위(write 를 청했나) */
  scope: McpScope;
  resource: string;
  at: number;
}

export class OAuthError extends Error {
  readonly code: string;
  readonly status: number;
  constructor(code: string, message: string, status = 400) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

/** 인가 요청이 잘못됐을 때: redirect 가 믿을 만하면 그리로 오류를 돌려보내고, 아니면 화면에 글만 */
export type AuthorizeCheck = { ok: true; pending: PendingAuth } | { ok: false; redirect: string | null; message: string };

const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);

/** 등록 때 받는 redirect_uri: https(조각 없음) 또는 http 루프백 */
export function redirectAllowed(u: string): boolean {
  let url: URL;
  try {
    url = new URL(u);
  } catch {
    return false;
  }
  if (url.hash || url.username || url.password) return false;
  if (url.protocol === "https:") return true;
  return url.protocol === "http:" && LOOPBACK.has(url.hostname);
}

/** 이름을 아는 돌아갈 곳: claude.ai·claude.com(과 그 아래) · 이 컴퓨터. 그 밖이면 허락 화면에 강한 경고(O-75 보안 검토 5) */
export const KNOWN_REDIRECT_HOSTS: readonly string[] = ["claude.ai", "claude.com"];
export function knownRedirect(u: string): boolean {
  if (isLoopback(u)) return true;
  try {
    const h = new URL(u).hostname.toLowerCase();
    return KNOWN_REDIRECT_HOSTS.some((k) => h === k || h.endsWith(`.${k}`));
  } catch {
    return false;
  }
}

const isLoopback = (u: string) => {
  try {
    const url = new URL(u);
    return url.protocol === "http:" && LOOPBACK.has(url.hostname);
  } catch {
    return false;
  }
};

/** 인가 때 redirect_uri 가 등록된 것과 맞나: 글자 그대로, 루프백만 포트를 뺀 채 비교(RFC 8252 7.3) */
export function redirectMatches(registered: readonly string[], asked: string): boolean {
  if (registered.includes(asked)) return true;
  if (!isLoopback(asked)) return false;
  const strip = (u: string) => {
    const x = new URL(u);
    x.port = "";
    return x.toString();
  };
  const a = strip(asked);
  return registered.some((r) => isLoopback(r) && strip(r) === a);
}

/** 자원 주소 맞추기: 스킴·호스트는 소문자, 끝 / 는 뺀다 */
export function canonicalResource(u: string): string | null {
  try {
    const x = new URL(u);
    if (x.hash) return null;
    return `${x.protocol}//${x.host}${x.pathname}`.toLowerCase().replace(/\/+$/, "") + (x.search ?? "");
  } catch {
    return null;
  }
}

/** 청한 scope 글 → 범위(write 가 들었으면 write, 아니면 read). 모르는 낱말(offline_access 등)은 무시 */
export function scopeOf(s: string | null | undefined): McpScope {
  return (s ?? "").split(/\s+/).includes("write") ? "write" : "read";
}

/** PKCE S256: base64url(sha256(verifier)) === challenge. verifier 는 43~128자 unreserved */
export function pkceOk(verifier: string, challenge: string): boolean {
  if (!/^[A-Za-z0-9\-._~]{43,128}$/.test(verifier)) return false;
  const a = Buffer.from(createHash("sha256").update(verifier).digest("base64url"));
  const b = Buffer.from(challenge);
  return a.length === b.length && timingSafeEqual(a, b);
}

interface ClientRow {
  id: string;
  name: string;
  redirect_uris: string;
  client_uri: string | null;
  created_at: string;
  last_used_at: string | null;
}
interface GrantRow {
  id: string;
  client_id: string;
  scope: McpScope;
  resource: string;
  access_hash: string;
  access_expires_at: string;
  refresh_hash: string;
  refresh_expires_at: string;
  prev_refresh_hash: string | null;
  rotated_at: string | null;
  alt_access_hash: string | null;
  alt_refresh_hash: string | null;
  created_at: string;
  last_used_at: string | null;
  revoked_at: string | null;
}

const clientOf = (r: ClientRow): OAuthClient => ({
  id: r.id,
  name: r.name,
  redirectUris: JSON.parse(r.redirect_uris) as string[],
  clientUri: r.client_uri,
  createdAt: r.created_at,
  lastUsedAt: r.last_used_at,
});

export class McpOAuth {
  private readonly d: OAuthDeps;
  private readonly now: () => number;
  private readonly pending = new Map<string, PendingAuth>();
  private readonly registers = new Map<string, number[]>();

  constructor(d: OAuthDeps) {
    this.d = d;
    this.now = d.now ?? Date.now;
  }

  get resource(): string {
    return this.d.resource;
  }

  /** 보호 자원 찾기 문서 주소(401 의 WWW-Authenticate resource_metadata) */
  get resourceMetadataUrl(): string {
    return `${this.d.issuer}/.well-known/oauth-protected-resource`;
  }

  // ── 찾기 문서 ──────────────────────────────

  resourceMetadata() {
    return {
      resource: this.d.resource,
      authorization_servers: [this.d.issuer],
      scopes_supported: ["read", "write"],
      bearer_methods_supported: ["header"],
      resource_name: "OTTO",
    };
  }

  serverMetadata() {
    return {
      issuer: this.d.issuer,
      authorization_endpoint: `${this.d.webUrl}/api/oauth/authorize`,
      token_endpoint: `${this.d.issuer}/oauth/token`,
      registration_endpoint: `${this.d.issuer}/oauth/register`,
      revocation_endpoint: `${this.d.issuer}/oauth/revoke`,
      scopes_supported: ["read", "write"],
      response_types_supported: ["code"],
      response_modes_supported: ["query"],
      grant_types_supported: ["authorization_code", "refresh_token"],
      token_endpoint_auth_methods_supported: ["none"],
      revocation_endpoint_auth_methods_supported: ["none"],
      code_challenge_methods_supported: ["S256"],
      authorization_response_iss_parameter_supported: true,
    };
  }

  // ── 등록(RFC 7591) ──────────────────────────

  register(body: unknown, ip: string): Record<string, unknown> {
    const now = this.now();
    const times = (this.registers.get(ip) ?? []).filter((x) => now - x < REGISTER_WINDOW_MS);
    if (times.length >= REGISTER_MAX) throw new OAuthError("invalid_client_metadata", t("coreAgent.oauthTooMany"), 429);
    times.push(now);
    this.registers.set(ip, times);
    while (this.registers.size > 1000) this.registers.delete(this.registers.keys().next().value as string);

    const b = (body && typeof body === "object" && !Array.isArray(body) ? body : {}) as Record<string, unknown>;
    const uris = Array.isArray(b.redirect_uris) ? b.redirect_uris : [];
    if (!uris.length || uris.length > 10 || !uris.every((u) => typeof u === "string" && u.length <= 500 && redirectAllowed(u)))
      throw new OAuthError("invalid_redirect_uri", "redirect_uris must be 1-10 https URLs or http loopback URLs without fragments");
    const grants = Array.isArray(b.grant_types) ? b.grant_types : ["authorization_code"];
    if (!grants.every((g) => g === "authorization_code" || g === "refresh_token")) throw new OAuthError("invalid_client_metadata", "only authorization_code and refresh_token grants are supported");
    const responses = Array.isArray(b.response_types) ? b.response_types : ["code"];
    if (!responses.every((r) => r === "code")) throw new OAuthError("invalid_client_metadata", "only response_type code is supported");
    const name = (typeof b.client_name === "string" && b.client_name.trim() ? b.client_name.trim() : "MCP client").replace(/\s+/g, " ").slice(0, 80);
    const clientUri = typeof b.client_uri === "string" && /^https:\/\//.test(b.client_uri) ? b.client_uri.slice(0, 300) : null;

    this.prune();
    // 가득 찼으면 허가가 하나도 없는 가장 오래된 등록부터 걷는다 — 아무나 등록만 해서 진짜 앱의 등록을 막지 못하게(DoS)
    let count = (this.d.db.prepare("SELECT count(*) AS n FROM mcp_oauth_clients").get() as { n: number }).n;
    while (count >= CLIENT_MAX) {
      const victim = this.d.db
        .prepare("SELECT id FROM mcp_oauth_clients c WHERE NOT EXISTS (SELECT 1 FROM mcp_oauth_grants g WHERE g.client_id = c.id) ORDER BY created_at, rowid LIMIT 1")
        .get() as { id: string } | undefined;
      if (!victim) throw new OAuthError("invalid_client_metadata", t("coreAgent.oauthTooMany"), 429);
      this.d.db.prepare("DELETE FROM mcp_oauth_clients WHERE id = ?").run(victim.id);
      for (const [k, p] of this.pending) if (p.client.id === victim.id) this.pending.delete(k);
      count--;
    }
    const id = `otto-client-${randomUUID()}`;
    this.d.db.prepare("INSERT INTO mcp_oauth_clients (id, name, redirect_uris, client_uri, created_at) VALUES (?, ?, ?, ?, ?)").run(id, name, JSON.stringify(uris), clientUri, iso(now));
    this.d.audit("mcp", "mcp.oauth.register", id, { name, redirectHosts: [...new Set((uris as string[]).map((u) => new URL(u).host))] });
    return {
      client_id: id,
      client_id_issued_at: Math.floor(now / 1000),
      client_name: name,
      redirect_uris: uris,
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
      ...(clientUri ? { client_uri: clientUri } : {}),
    };
  }

  client(id: string): OAuthClient | null {
    const r = this.d.db.prepare("SELECT * FROM mcp_oauth_clients WHERE id = ?").get(id) as ClientRow | undefined;
    return r ? clientOf(r) : null;
  }

  /** 오래된 것 걷기: 지난 코드, 허가 없이 하루 지난 등록, 끝난(끊긴·만료) 허가 */
  private prune(): void {
    const now = iso(this.now());
    this.d.db.prepare("DELETE FROM mcp_oauth_codes WHERE expires_at < ?").run(iso(this.now() - CODE_TTL_MS));
    this.d.db.prepare("DELETE FROM mcp_oauth_grants WHERE refresh_expires_at < ? OR (revoked_at IS NOT NULL AND revoked_at < ?)").run(now, iso(this.now() - 7 * 86_400_000));
    this.d.db
      .prepare("DELETE FROM mcp_oauth_clients WHERE created_at < ? AND NOT EXISTS (SELECT 1 FROM mcp_oauth_grants g WHERE g.client_id = mcp_oauth_clients.id AND g.revoked_at IS NULL)")
      .run(iso(this.now() - CLIENT_IDLE_MS));
    for (const [k, p] of this.pending) if (this.now() - p.at > PENDING_TTL_MS) this.pending.delete(k);
  }

  // ── 인가(허락 화면 앞뒤) ─────────────────────

  /** 인가 요청 살피기 → 기다리는 요청(허락 화면) 또는 오류 */
  checkAuthorize(q: Record<string, string | undefined>): AuthorizeCheck {
    this.prune();
    const client = q.client_id ? this.client(q.client_id) : null;
    if (!client) return { ok: false, redirect: null, message: t("coreAgent.oauthBad", { why: t("coreAgent.oauthUnknownClient") }) };
    const redirectUri = q.redirect_uri ?? (client.redirectUris.length === 1 ? client.redirectUris[0]! : "");
    if (!redirectUri || !redirectMatches(client.redirectUris, redirectUri)) return { ok: false, redirect: null, message: t("coreAgent.oauthBad", { why: t("coreAgent.oauthBadRedirect") }) };
    const state = q.state ?? null;
    const back = (error: string, description: string) => {
      const u = new URL(redirectUri);
      u.searchParams.set("error", error);
      u.searchParams.set("error_description", description);
      if (state !== null) u.searchParams.set("state", state);
      u.searchParams.set("iss", this.d.issuer);
      return { ok: false as const, redirect: u.toString(), message: description };
    };
    if (q.response_type !== "code") return back("unsupported_response_type", "response_type must be code");
    if (!q.code_challenge || q.code_challenge_method !== "S256") return back("invalid_request", "PKCE with code_challenge_method=S256 is required");
    if (!/^[A-Za-z0-9\-_]{43,128}$/.test(q.code_challenge)) return back("invalid_request", "bad code_challenge");
    let resource = this.d.resource;
    if (q.resource) {
      const r = this.resourceOk(q.resource);
      if (!r) return back("invalid_target", "unknown resource");
      resource = r;
    }
    const pending: PendingAuth = { id: randomBytes(24).toString("base64url"), client, redirectUri, state, codeChallenge: q.code_challenge, scope: scopeOf(q.scope), resource, at: this.now() };
    this.pending.set(pending.id, pending);
    return { ok: true, pending };
  }

  /** resource 값이 이 서버 것인가(MCP 주소 또는 그 출처) → 맞춘 자원 주소 */
  private resourceOk(v: string): string | null {
    const c = canonicalResource(v);
    const mine = canonicalResource(this.d.resource);
    const origin = canonicalResource(this.d.issuer);
    return c && (c === mine || c === origin) ? this.d.resource : null;
  }

  pendingOf(id: string): PendingAuth | null {
    const p = this.pending.get(id);
    if (!p || this.now() - p.at > PENDING_TTL_MS) return null;
    return p;
  }

  /** 주인이 허락·거절을 눌렀다 → 돌아갈 주소(코드 또는 access_denied). 허락 범위는 청한 것보다 넓힐 수 없다 */
  decide(id: string, allow: boolean, write: boolean, actor: string): string {
    const p = this.pendingOf(id);
    if (!p) throw new OAuthError("expired", t("coreAgent.oauthExpired"));
    this.pending.delete(id);
    const u = new URL(p.redirectUri);
    if (p.state !== null) u.searchParams.set("state", p.state);
    u.searchParams.set("iss", this.d.issuer);
    if (!allow) {
      u.searchParams.set("error", "access_denied");
      this.d.audit(actor, "mcp.oauth.denied", p.client.id, { name: p.client.name });
      return u.toString();
    }
    const scope: McpScope = write && p.scope === "write" ? "write" : "read";
    const code = token(CODE_PREFIX);
    const now = this.now();
    this.d.db
      .prepare("INSERT INTO mcp_oauth_codes (code_hash, client_id, redirect_uri, code_challenge, scope, resource, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
      .run(sha(code), p.client.id, p.redirectUri, p.codeChallenge, scope, p.resource, iso(now), iso(now + CODE_TTL_MS));
    this.d.audit(actor, "mcp.oauth.approved", p.client.id, { name: p.client.name, scope, redirectHost: u.host });
    u.searchParams.set("code", code);
    return u.toString();
  }

  // ── 토큰 ───────────────────────────────────

  /** 토큰 끝점 하나(authorization_code · refresh_token). 실패는 OAuthError(invalid_grant 등) */
  token(f: Record<string, string | undefined>): Record<string, unknown> {
    if (f.grant_type === "authorization_code") return this.byCode(f);
    if (f.grant_type === "refresh_token") return this.byRefresh(f);
    throw new OAuthError("unsupported_grant_type", "grant_type must be authorization_code or refresh_token");
  }

  private byCode(f: Record<string, string | undefined>): Record<string, unknown> {
    if (!f.code || !f.client_id || !f.code_verifier) throw new OAuthError("invalid_request", "code, client_id and code_verifier are required");
    const h = sha(f.code);
    const row = this.d.db.prepare("SELECT * FROM mcp_oauth_codes WHERE code_hash = ?").get(h) as
      | { client_id: string; redirect_uri: string; code_challenge: string; scope: McpScope; resource: string; expires_at: string; used_at: string | null; grant_id: string | null }
      | undefined;
    if (!row) throw new OAuthError("invalid_grant", "unknown code");
    if (row.used_at) {
      // 같은 코드가 두 번 — 처음 낸 허가도 끊는다(OAuth 2.1 4.1.3)
      if (row.grant_id) this.revoke(row.grant_id, "code_reuse", "mcp");
      throw new OAuthError("invalid_grant", "code already used");
    }
    if (row.client_id !== f.client_id) throw new OAuthError("invalid_grant", "code was issued to another client");
    if (Date.parse(row.expires_at) < this.now()) throw new OAuthError("invalid_grant", "code expired");
    if (f.redirect_uri !== undefined && f.redirect_uri !== row.redirect_uri) throw new OAuthError("invalid_grant", "redirect_uri does not match");
    if (f.resource !== undefined && this.resourceOk(f.resource) !== row.resource) throw new OAuthError("invalid_target", "resource does not match");
    if (!pkceOk(f.code_verifier, row.code_challenge)) throw new OAuthError("invalid_grant", "PKCE verification failed");
    const now = this.now();
    const access = token(ACCESS_PREFIX);
    const refresh = token(REFRESH_PREFIX);
    const id = randomUUID();
    this.d.db
      .prepare(
        `INSERT INTO mcp_oauth_grants (id, client_id, scope, resource, access_hash, access_expires_at, refresh_hash, refresh_expires_at, created_at, last_used_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(id, row.client_id, row.scope, row.resource, sha(access), iso(now + ACCESS_TTL_MS), sha(refresh), iso(now + REFRESH_TTL_MS), iso(now), iso(now));
    this.d.db.prepare("UPDATE mcp_oauth_codes SET used_at = ?, grant_id = ? WHERE code_hash = ?").run(iso(now), id, h);
    this.d.db.prepare("UPDATE mcp_oauth_clients SET last_used_at = ? WHERE id = ?").run(iso(now), row.client_id);
    this.d.audit("mcp", "mcp.oauth.grant", id, { client: row.client_id, scope: row.scope });
    return this.tokenBody(access, refresh, row.scope);
  }

  private byRefresh(f: Record<string, string | undefined>): Record<string, unknown> {
    if (!f.refresh_token) throw new OAuthError("invalid_request", "refresh_token is required");
    const h = sha(f.refresh_token);
    const g = this.d.db.prepare("SELECT * FROM mcp_oauth_grants WHERE refresh_hash = ? OR alt_refresh_hash = ?").get(h, h) as GrantRow | undefined;
    if (!g) {
      const old = this.d.db.prepare("SELECT * FROM mcp_oauth_grants WHERE prev_refresh_hash = ? AND revoked_at IS NULL").get(h) as GrantRow | undefined;
      if (old && old.rotated_at && this.now() - Date.parse(old.rotated_at) <= REFRESH_GRACE_MS && Date.parse(old.refresh_expires_at) >= this.now()) {
        // 회전 직후 같은 옛 토큰이 또 옴 = 앱이 동시에 두 번 갱신했다(흔함). 끊지 않고 새 쌍을 하나 더 — 먼저 준 쌍도 살려 둔다(alt)
        if (f.client_id !== undefined && f.client_id !== old.client_id) throw new OAuthError("invalid_grant", "refresh_token was issued to another client");
        const now = this.now();
        const access = token(ACCESS_PREFIX);
        const refresh = token(REFRESH_PREFIX);
        this.d.db
          .prepare("UPDATE mcp_oauth_grants SET alt_access_hash = access_hash, alt_refresh_hash = refresh_hash, access_hash = ?, access_expires_at = ?, refresh_hash = ? WHERE id = ?")
          .run(sha(access), iso(now + ACCESS_TTL_MS), sha(refresh), old.id);
        return this.tokenBody(access, refresh, old.scope);
      }
      // 그보다 늦게 옛 갱신 토큰이 다시 왔다 → 그 허가를 끊는다(도난 의심)
      if (old) this.revoke(old.id, "refresh_reuse", "mcp");
      throw new OAuthError("invalid_grant", "unknown refresh_token");
    }
    if (g.revoked_at) throw new OAuthError("invalid_grant", "grant revoked");
    if (Date.parse(g.refresh_expires_at) < this.now()) throw new OAuthError("invalid_grant", "refresh_token expired");
    if (f.client_id !== undefined && f.client_id !== g.client_id) throw new OAuthError("invalid_grant", "refresh_token was issued to another client");
    if (f.resource !== undefined && this.resourceOk(f.resource) !== g.resource) throw new OAuthError("invalid_target", "resource does not match");
    const now = this.now();
    const access = token(ACCESS_PREFIX);
    const refresh = token(REFRESH_PREFIX);
    this.d.db
      .prepare(
        "UPDATE mcp_oauth_grants SET access_hash = ?, access_expires_at = ?, refresh_hash = ?, refresh_expires_at = ?, prev_refresh_hash = ?, rotated_at = ?, alt_access_hash = NULL, alt_refresh_hash = NULL WHERE id = ?",
      )
      .run(sha(access), iso(now + ACCESS_TTL_MS), sha(refresh), iso(now + REFRESH_TTL_MS), h, iso(now), g.id);
    return this.tokenBody(access, refresh, g.scope);
  }

  private tokenBody(access: string, refresh: string, scope: McpScope) {
    return { access_token: access, token_type: "Bearer", expires_in: Math.floor(ACCESS_TTL_MS / 1000), refresh_token: refresh, scope: scope === "write" ? "read write" : "read" };
  }

  /** 끊기 끝점(RFC 7009): 접근·갱신 토큰 어느 것이든 그 허가를 끊는다. 모르는 토큰도 성공으로(규격) */
  revokeToken(v: string): void {
    if (!v) return;
    const h = sha(v);
    const g = this.d.db
      .prepare("SELECT id FROM mcp_oauth_grants WHERE (access_hash = ? OR refresh_hash = ? OR alt_access_hash = ? OR alt_refresh_hash = ?) AND revoked_at IS NULL")
      .get(h, h, h, h) as { id: string } | undefined;
    if (g) this.revoke(g.id, "client", "mcp");
  }

  /** 허가 끊기(설정 화면·끊기 끝점·재사용 감지). 끊겼으면 true */
  revoke(id: string, why: string, actor: string): boolean {
    const r = this.d.db.prepare("UPDATE mcp_oauth_grants SET revoked_at = ?, revoked_why = ? WHERE id = ? AND revoked_at IS NULL").run(iso(this.now()), why, id);
    if (!r.changes) return false;
    this.d.audit(actor, "mcp.oauth.revoke", id, { why });
    return true;
  }

  /** 접근 토큰 → 부른 쪽(끊겼거나 지났거나 다른 자원이면 null) */
  verify(accessToken: string): McpCaller | null {
    if (!accessToken.startsWith(ACCESS_PREFIX) || accessToken.length > 200) return null;
    const g = this.d.db
      .prepare("SELECT g.*, c.name AS client_name FROM mcp_oauth_grants g JOIN mcp_oauth_clients c ON c.id = g.client_id WHERE g.access_hash = ? OR g.alt_access_hash = ?")
      .get(sha(accessToken), sha(accessToken)) as (GrantRow & { client_name: string }) | undefined;
    const now = this.now();
    if (!g || g.revoked_at || Date.parse(g.access_expires_at) < now || g.resource !== this.d.resource) return null;
    if (!g.last_used_at || now - Date.parse(g.last_used_at) >= TOUCH_MS) this.d.db.prepare("UPDATE mcp_oauth_grants SET last_used_at = ? WHERE id = ?").run(iso(now), g.id);
    return { id: g.id, name: g.client_name, scope: g.scope, kind: "oauth" };
  }

  /** 설정 화면 목록: 끊기지 않고 갱신 기한이 남은 허가 */
  grants(): OAuthGrantInfo[] {
    const rows = this.d.db
      .prepare(
        `SELECT g.id, g.client_id, g.scope, g.created_at, g.last_used_at, c.name, c.redirect_uris FROM mcp_oauth_grants g JOIN mcp_oauth_clients c ON c.id = g.client_id
         WHERE g.revoked_at IS NULL AND g.refresh_expires_at > ? ORDER BY g.created_at DESC`,
      )
      .all(iso(this.now())) as { id: string; client_id: string; scope: McpScope; created_at: string; last_used_at: string | null; name: string; redirect_uris: string }[];
    return rows.map((r) => {
      const uris = JSON.parse(r.redirect_uris) as string[];
      return { id: r.id, clientId: r.client_id, clientName: r.name, redirectHost: uris[0] ? new URL(uris[0]).host : "", scope: r.scope, createdAt: r.created_at, lastUsedAt: r.last_used_at };
    });
  }
}

// ── 경로 ──────────────────────────────────────

const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, content-type, mcp-protocol-version", "Access-Control-Allow-Methods": "GET, POST, OPTIONS" };
const NO_STORE = { "Cache-Control": "no-store", Pragma: "no-cache" };

/** 폼(application/x-www-form-urlencoded) 또는 JSON 몸통 → 글 값만 */
async function formOf(c: Context): Promise<Record<string, string | undefined>> {
  const type = c.req.header("content-type") ?? "";
  const raw = await c.req.text().catch(() => "");
  if (raw.length > 16 * 1024) return {};
  if (type.includes("application/json")) {
    try {
      const j = JSON.parse(raw) as Record<string, unknown>;
      return Object.fromEntries(Object.entries(j).filter(([, v]) => typeof v === "string")) as Record<string, string>;
    } catch {
      return {};
    }
  }
  return Object.fromEntries(new URLSearchParams(raw));
}

const ipOf = (c: Context) => c.req.header("cf-connecting-ip") ?? c.req.header("x-forwarded-for")?.split(",")[0]?.trim() ?? "local";

/** machine 리스너: 찾기 문서 · 등록 · 토큰 · 끊기(바깥 앱이 부른다 — Access 없음) */
export function oauthMachineRoutes(o: McpOAuth): Hono {
  const app = new Hono();
  const json = (c: Context, v: unknown, status = 200, extra: Record<string, string> = {}) => c.body(JSON.stringify(v), status as 200, { "Content-Type": "application/json", ...CORS, ...extra });
  const err = (c: Context, e: unknown) => {
    if (e instanceof OAuthError) return json(c, { error: e.code, error_description: e.message }, e.status, NO_STORE);
    throw e;
  };
  for (const p of ["/.well-known/oauth-protected-resource", "/.well-known/oauth-protected-resource/mcp", "/.well-known/oauth-authorization-server", "/oauth/register", "/oauth/token", "/oauth/revoke"])
    app.options(p, (c) => c.body(null, 204, CORS));
  app.get("/.well-known/oauth-protected-resource", (c) => json(c, o.resourceMetadata()));
  app.get("/.well-known/oauth-protected-resource/mcp", (c) => json(c, o.resourceMetadata()));
  app.get("/.well-known/oauth-authorization-server", (c) => json(c, o.serverMetadata()));
  app.post("/oauth/register", async (c) => {
    const raw = await c.req.text().catch(() => "");
    let body: unknown = null;
    try {
      body = raw.length <= 16 * 1024 ? JSON.parse(raw) : null;
    } catch {
      body = null;
    }
    try {
      return json(c, o.register(body, ipOf(c)), 201, NO_STORE);
    } catch (e) {
      return err(c, e);
    }
  });
  app.post("/oauth/token", async (c) => {
    try {
      return json(c, o.token(await formOf(c)), 200, NO_STORE);
    } catch (e) {
      return err(c, e);
    }
  });
  app.post("/oauth/revoke", async (c) => {
    const f = await formOf(c);
    o.revokeToken(f.token ?? "");
    return c.body(null, 200, CORS);
  });
  return app;
}

const esc = (s: string) => s.replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]!);

const PAGE_CSS =
  "body{font:16px/1.5 system-ui,-apple-system,sans-serif;max-width:32rem;margin:3rem auto;padding:0 1.25rem;color:#1d1d1f;background:#fbfbfa}" +
  "h1{font-size:1.3rem}p{margin:.6rem 0}.host{font:600 1rem ui-monospace,monospace}.note{color:#6e6e73;font-size:.9rem}.warn{color:#b3261e}.strong{font-weight:600;border:2px solid #b3261e;border-radius:6px;padding:.6rem .8rem}" +
  "label{display:flex;gap:.5rem;align-items:flex-start;margin:1rem 0}button{font:inherit;padding:.55rem 1.4rem;margin-right:.6rem;border-radius:.5rem;border:1px solid #c7c7cc;background:#fff}" +
  "button[value=allow]{background:#1d1d1f;color:#fff;border-color:#1d1d1f}@media(prefers-color-scheme:dark){body{background:#161616;color:#eee}button{background:#222;color:#eee}button[value=allow]{background:#eee;color:#111}}";

/** 허락 화면 HTML — 폼은 같은 주소로 POST. formAction: 허락 뒤 돌아갈 출처(브라우저가 리디렉트에도 form-action 을 본다) */
function page(c: Context, body: string, status: 200 | 400 = 200, formAction = "") {
  return c.body(`<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(t("coreAgent.oauthTitle"))}</title><style>${PAGE_CSS}</style></head><body>${body}</body></html>`, status, {
    "Content-Type": "text/html; charset=utf-8",
    "Content-Security-Policy": `default-src 'none'; style-src 'unsafe-inline'; form-action 'self'${formAction ? ` ${formAction}` : ""}; frame-ancestors 'none'; base-uri 'none'`,
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer",
    "Cache-Control": "no-store",
  });
}

/** web 리스너 /api 아래(Access·자체 로그인 뒤): 허락 화면과 그 답 */
export function oauthWebRoutes(o: McpOAuth): Hono {
  const app = new Hono();
  app.get("/oauth/authorize", (c) => {
    const r = o.checkAuthorize(c.req.query());
    if (!r.ok) return r.redirect ? c.redirect(r.redirect, 302) : page(c, `<h1>${esc(t("coreAgent.oauthTitle"))}</h1><p class="warn">${esc(r.message)}</p>`, 400);
    const p = r.pending;
    const host = new URL(p.redirectUri).host;
    const loopOnly = p.client.redirectUris.every(isLoopback);
    const known = knownRedirect(p.redirectUri);
    return page(
      c,
      [
        `<h1>${esc(t("coreAgent.oauthTitle"))}</h1>`,
        `<p>${esc(t("coreAgent.oauthAsk", { client: p.client.name }))}</p>`,
        `<p class="note">${esc(t("coreAgent.oauthNameNote"))}</p>`,
        `<p>${esc(t("coreAgent.oauthRedirect", { host: "" }))}<span class="host">${esc(host)}</span></p>`,
        loopOnly ? `<p class="warn">${esc(t("coreAgent.oauthLoopback"))}</p>` : "",
        known ? "" : `<p class="warn strong">${esc(t("coreAgent.oauthUnknownHost", { host }))}</p>`,
        `<form method="post" action="/api/oauth/authorize">`,
        `<input type="hidden" name="request" value="${esc(p.id)}">`,
        `<p>${esc(t("coreAgent.oauthRead"))}</p>`,
        p.scope === "write" ? `<label><input type="checkbox" name="write" value="1"> <span>${esc(t("coreAgent.oauthWrite"))}</span></label>` : "",
        `<p class="note">${esc(t("coreAgent.oauthNever"))}</p>`,
        `<p><button type="submit" name="decision" value="allow">${esc(t("coreAgent.oauthAllow"))}</button><button type="submit" name="decision" value="deny">${esc(t("coreAgent.oauthDeny"))}</button></p>`,
        `</form>`,
      ].join(""),
      200,
      new URL(p.redirectUri).origin,
    );
  });
  app.post("/oauth/authorize", async (c) => {
    const f = await formOf(c);
    try {
      const to = o.decide(f.request ?? "", f.decision === "allow", f.write === "1", "me");
      return c.redirect(to, 302);
    } catch (e) {
      if (e instanceof OAuthError) return page(c, `<h1>${esc(t("coreAgent.oauthTitle"))}</h1><p class="warn">${esc(e.message)}</p>`, 400);
      throw e;
    }
  });
  return app;
}
