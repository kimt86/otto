// OTTO 자체 로그인(O-51 ②-1) — Cloudflare Access 없이 자기 서버에 OTTO 를 올린 사람을 위한 길.
// 주인은 한 사람(auth_owner id=1). 들어오는 길: 비밀번호(scrypt) · 패스키(WebAuthn). 세션은 서버 표(auth_sessions)에 sha256 만 두고,
// 쿠키(HttpOnly·SameSite=Lax·Secure — 이 맥 http://localhost 만 Secure 없이)에 날 값을 둔다. 하루가 지난 세션은 다음 요청에서 새 값으로 바꾼다.
// 비밀번호·쿠키 값·설정 코드는 로그·감사 기록·응답 어디에도 남기지 않는다.
import { createHash, randomBytes, scrypt as scryptCb, timingSafeEqual, type ScryptOptions } from "node:crypto";
import { chmodSync, existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { t } from "../i18n.ts";

const scrypt = (pw: string, salt: Buffer, len: number, o: ScryptOptions) =>
  new Promise<Buffer>((resolve, reject) => scryptCb(pw, salt, len, o, (e, k) => (e ? reject(e) : resolve(k))));

/** 운영 값: N=2^15·r=8·p=1(OWASP 권장 하한 이상, 이 맥에서 한 번 약 0.1초 — 가설, 시험은 작은 N) */
export interface ScryptCost {
  N: number;
  r: number;
  p: number;
}
export const SCRYPT_COST: ScryptCost = { N: 2 ** 15, r: 8, p: 1 };
const KEY_LEN = 64;

export const PASSWORD_MIN = 10;
export const PASSWORD_MAX = 256;

/** 비밀번호 글 → scrypt 저장 글(`scrypt$N$r$p$소금$값`, base64url). 주인마다 소금 16바이트 */
export async function hashPassword(pw: string, cost: ScryptCost = SCRYPT_COST): Promise<string> {
  const salt = randomBytes(16);
  const key = await scrypt(pw.normalize("NFC"), salt, KEY_LEN, { ...cost, maxmem: 128 * cost.N * cost.r * 2 });
  return `scrypt$${cost.N}$${cost.r}$${cost.p}$${salt.toString("base64url")}$${key.toString("base64url")}`;
}

/** 저장 글과 맞나(같은 길이 비교 — timingSafeEqual). 모양이 틀리면 false */
export async function verifyPassword(pw: string, stored: string | null | undefined): Promise<boolean> {
  const m = /^scrypt\$(\d+)\$(\d+)\$(\d+)\$([\w-]+)\$([\w-]+)$/.exec(stored ?? "");
  if (!m) return false;
  const [N, r, p] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (N < 2 ** 10 || N > 2 ** 20 || r < 1 || r > 32 || p < 1 || p > 16) return false;
  const want = Buffer.from(m[5]!, "base64url");
  const got = await scrypt(pw.normalize("NFC"), Buffer.from(m[4]!, "base64url"), want.length, { N, r, p, maxmem: 128 * N * r * 2 });
  return got.length === want.length && timingSafeEqual(got, want);
}

/** 비밀번호 규칙 — 틀리면 사람이 읽을 글, 맞으면 null */
export function passwordProblem(pw: unknown): string | null {
  if (typeof pw !== "string") return t("coreApi.passwordEmpty");
  if ([...pw].length < PASSWORD_MIN) return t("coreApi.passwordTooShort", { min: PASSWORD_MIN });
  if (pw.length > PASSWORD_MAX) return t("coreApi.passwordTooLong", { max: PASSWORD_MAX });
  return null;
}

const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const iso = (ms: number) => new Date(ms).toISOString();

export const SESSION_COOKIE = "otto_session";
/** 세션 수명(쓰지 않고 이만큼 지나면 끝). 바꿀 때마다 다시 이만큼 */
export const SESSION_TTL_MS = 30 * 24 * 3600_000;
/** 이만큼 지난 세션은 다음 요청에서 새 값으로 바꾼다 */
export const SESSION_ROTATE_MS = 24 * 3600_000;
/** 바꾼 뒤 옛 값이 더 사는 틈 — 동시에 나간 요청(SSE·여러 탭)이 401 을 받지 않게 */
export const SESSION_GRACE_MS = 2 * 60_000;

export interface OwnerInfo {
  name: string;
  hasPassword: boolean;
  passkeys: number;
  createdAt: string;
}

export interface Passkey {
  id: string;
  publicKey: Uint8Array;
  counter: number;
  transports: string[];
  label: string;
  createdAt: string;
  lastUsedAt: string | null;
}

export type SessionCheck = { ok: false } | { ok: true; rotated?: { token: string; expiresAt: number } };

export class BuiltinAuth {
  private readonly db: DatabaseSync;
  private readonly now: () => number;
  private readonly cost: ScryptCost;

  constructor(d: { db: DatabaseSync; now?: () => number; cost?: ScryptCost }) {
    this.db = d.db;
    this.now = d.now ?? Date.now;
    this.cost = d.cost ?? SCRYPT_COST;
  }

  owner(): OwnerInfo | null {
    const r = this.db.prepare("SELECT name, password_hash, created_at FROM auth_owner WHERE id = 1").get() as { name: string; password_hash: string | null; created_at: string } | undefined;
    if (!r) return null;
    const n = (this.db.prepare("SELECT COUNT(*) AS n FROM auth_passkeys").get() as { n: number }).n;
    return { name: r.name, hasPassword: !!r.password_hash, passkeys: n, createdAt: r.created_at };
  }

  hasOwner(): boolean {
    return !!this.db.prepare("SELECT 1 FROM auth_owner WHERE id = 1").get();
  }

  /** 주인 만들기 — 한 번만. 이미 있으면 false(같은 프로세스 안 두 요청이 겹쳐도 PRIMARY KEY 가 하나만 받는다) */
  async createOwner(name: string, password: string | null): Promise<boolean> {
    const hash = password ? await hashPassword(password, this.cost) : null;
    const at = iso(this.now());
    const r = this.db.prepare("INSERT OR IGNORE INTO auth_owner (id, name, password_hash, created_at, updated_at) VALUES (1, ?, ?, ?, ?)").run(name, hash, at, at);
    return Number(r.changes) === 1;
  }

  async setPassword(password: string): Promise<void> {
    const hash = await hashPassword(password, this.cost);
    this.db.prepare("UPDATE auth_owner SET password_hash = ?, updated_at = ? WHERE id = 1").run(hash, iso(this.now()));
  }

  setName(name: string): void {
    this.db.prepare("UPDATE auth_owner SET name = ?, updated_at = ? WHERE id = 1").run(name, iso(this.now()));
  }

  async checkPassword(password: string): Promise<boolean> {
    const r = this.db.prepare("SELECT password_hash FROM auth_owner WHERE id = 1").get() as { password_hash: string | null } | undefined;
    if (!r?.password_hash) {
      // 주인이 없거나 비밀번호가 없어도 같은 만큼 일한다(있고 없음을 시간으로 알리지 않게)
      await verifyPassword(password, `scrypt$${this.cost.N}$${this.cost.r}$${this.cost.p}$AAAAAAAAAAAAAAAAAAAAAA$${"A".repeat(86)}`);
      return false;
    }
    return verifyPassword(password, r.password_hash);
  }

  // ── 세션 ─────────────────────────────

  /** 새 세션 — 쿠키에 넣을 날 값과 끝나는 때. 표에는 sha256 만 */
  createSession(method: "password" | "passkey" | "setup" | "rotate", label?: string): { token: string; expiresAt: number } {
    const t = this.now();
    this.db.prepare("DELETE FROM auth_sessions WHERE expires_at < ?").run(iso(t));
    const token = randomBytes(32).toString("base64url");
    const expiresAt = t + SESSION_TTL_MS;
    this.db
      .prepare("INSERT INTO auth_sessions (id_hash, created_at, expires_at, last_seen_at, method, label) VALUES (?, ?, ?, ?, ?, ?)")
      .run(sha(token), iso(t), iso(expiresAt), iso(t), method, label?.slice(0, 80) ?? null);
    return { token, expiresAt };
  }

  /** 쿠키 값이 살아 있는 세션인가. 하루 지난 것은 새 값을 함께 돌려준다(옛 값은 2분 뒤 끝) */
  checkSession(token: string | undefined): SessionCheck {
    if (!token || token.length > 200) return { ok: false };
    const t = this.now();
    const h = sha(token);
    const r = this.db.prepare("SELECT created_at, expires_at, label FROM auth_sessions WHERE id_hash = ?").get(h) as { created_at: string; expires_at: string; label: string | null } | undefined;
    if (!r || Date.parse(r.expires_at) <= t) return { ok: false };
    if (!this.hasOwner()) return { ok: false };
    if (t - Date.parse(r.created_at) < SESSION_ROTATE_MS) {
      this.db.prepare("UPDATE auth_sessions SET last_seen_at = ? WHERE id_hash = ?").run(iso(t), h);
      return { ok: true };
    }
    const rotated = this.createSession("rotate", r.label ?? undefined);
    const graceEnd = Math.min(Date.parse(r.expires_at), t + SESSION_GRACE_MS);
    // 옛 값은 2분만 더 — created_at 도 지금으로 두어 그 2분 동안 또 바꾸지 않게
    this.db.prepare("UPDATE auth_sessions SET expires_at = ?, created_at = ?, last_seen_at = ? WHERE id_hash = ?").run(iso(graceEnd), iso(t), iso(t), h);
    return { ok: true, rotated };
  }

  deleteSession(token: string | undefined): void {
    if (token) this.db.prepare("DELETE FROM auth_sessions WHERE id_hash = ?").run(sha(token));
  }

  deleteAllSessions(): number {
    return Number(this.db.prepare("DELETE FROM auth_sessions").run().changes);
  }

  sessionCount(): number {
    return (this.db.prepare("SELECT COUNT(*) AS n FROM auth_sessions WHERE expires_at > ?").get(iso(this.now())) as { n: number }).n;
  }

  // ── 패스키 ─────────────────────────────

  passkeys(): Passkey[] {
    return (this.db.prepare("SELECT * FROM auth_passkeys ORDER BY created_at").all() as Record<string, unknown>[]).map((r) => ({
      id: r.id as string,
      publicKey: new Uint8Array(r.public_key as Uint8Array),
      counter: Number(r.counter),
      transports: r.transports ? (JSON.parse(r.transports as string) as string[]) : [],
      label: r.label as string,
      createdAt: r.created_at as string,
      lastUsedAt: (r.last_used_at as string | null) ?? null,
    }));
  }

  passkey(id: string): Passkey | null {
    return this.passkeys().find((p) => p.id === id) ?? null;
  }

  addPasskey(p: { id: string; publicKey: Uint8Array; counter: number; transports?: string[]; label: string }): void {
    this.db
      .prepare("INSERT INTO auth_passkeys (id, public_key, counter, transports, label, created_at) VALUES (?, ?, ?, ?, ?, ?)")
      .run(p.id, p.publicKey, p.counter, p.transports?.length ? JSON.stringify(p.transports) : null, p.label.slice(0, 80), iso(this.now()));
  }

  usedPasskey(id: string, counter: number): void {
    this.db.prepare("UPDATE auth_passkeys SET counter = ?, last_used_at = ? WHERE id = ?").run(counter, iso(this.now()), id);
  }

  removePasskey(id: string): boolean {
    return Number(this.db.prepare("DELETE FROM auth_passkeys WHERE id = ?").run(id).changes) === 1;
  }

  removeAllPasskeys(): number {
    return Number(this.db.prepare("DELETE FROM auth_passkeys").run().changes);
  }
}

// ── 로그인 막기(너무 많이 틀리면 기다리게) ─────────────────────────────

export interface LimiterOptions {
  /** 이만큼은 그냥 틀려도 된다(창 안) */
  free?: number;
  windowMs?: number;
  /** 넘으면 30초부터 두 배씩, 이것까지 */
  baseLockMs?: number;
  maxLockMs?: number;
  /** 모든 곳을 합쳐 창 안에 이만큼 틀리면 모두 잠근다(여러 주소로 나눠 찍기) */
  globalMax?: number;
  globalWindowMs?: number;
  now?: () => number;
}

/**
 * 비밀번호·패스키·설정 코드 틀림을 세어 기다리게 한다. 열쇠(key)는 요청한 곳(cf-connecting-ip, 없으면 "local").
 * 한 열쇠: 15분 안 5번까지는 그냥, 그다음부터 30초·1분·2분…최대 15분 잠금. 모든 열쇠 합: 1시간 안 30번이면 15분 모두 잠금.
 * 프로세스 메모리에만(재시작하면 비움 — 1인용이라 이것으로 충분하다고 봄, 가설).
 */
export class LoginLimiter {
  private readonly free: number;
  private readonly windowMs: number;
  private readonly baseLockMs: number;
  private readonly maxLockMs: number;
  private readonly globalMax: number;
  private readonly globalWindowMs: number;
  private readonly now: () => number;
  private readonly fails = new Map<string, number[]>();
  private readonly locks = new Map<string, number>();
  private global: number[] = [];
  private globalLock = 0;

  constructor(o: LimiterOptions = {}) {
    this.free = o.free ?? 5;
    this.windowMs = o.windowMs ?? 15 * 60_000;
    this.baseLockMs = o.baseLockMs ?? 30_000;
    this.maxLockMs = o.maxLockMs ?? 15 * 60_000;
    this.globalMax = o.globalMax ?? 30;
    this.globalWindowMs = o.globalWindowMs ?? 3600_000;
    this.now = o.now ?? Date.now;
  }

  /** 지금 해 봐도 되나. 안 되면 기다릴 ms */
  check(key: string): { ok: true } | { ok: false; retryAfterMs: number } {
    const t = this.now();
    const until = Math.max(this.locks.get(key) ?? 0, this.globalLock);
    return until > t ? { ok: false, retryAfterMs: until - t } : { ok: true };
  }

  fail(key: string): void {
    const t = this.now();
    const list = (this.fails.get(key) ?? []).filter((x) => t - x < this.windowMs);
    list.push(t);
    this.fails.set(key, list);
    if (list.length > this.free) {
      const over = list.length - this.free - 1;
      this.locks.set(key, t + Math.min(this.maxLockMs, this.baseLockMs * 2 ** Math.min(over, 20)));
    }
    this.global = this.global.filter((x) => t - x < this.globalWindowMs);
    this.global.push(t);
    if (this.global.length >= this.globalMax) this.globalLock = t + this.maxLockMs;
    // 오래된 열쇠 정리(기억이 끝없이 늘지 않게)
    if (this.fails.size > 1000) for (const [k, v] of this.fails) if (!v.some((x) => t - x < this.windowMs)) this.fails.delete(k);
  }

  succeed(key: string): void {
    this.fails.delete(key);
    this.locks.delete(key);
  }
}

// ── 첫 설정 코드 ─────────────────────────────

export const SETUP_CODE_FILE = "setup-code.txt";

/**
 * 주인이 아직 없을 때 첫 설정(주인 만들기)에 쓰는 한 번짜리 코드. 이 서버 데이터 폴더의 파일(0600)에만 쓴다 — 로그에는 경로만.
 * 이 맥에서 http://localhost 로 연 사람은 코드 없이 만든다(서버 앞에 앉은 사람). 바깥 주소로 연 사람은 파일을 읽을 수 있어야 한다.
 */
export function ensureSetupCode(dataDir: string): { file: string; code: string } {
  const file = path.join(dataDir, SETUP_CODE_FILE);
  if (existsSync(file)) {
    const code = readFileSync(file, "utf8").trim();
    if (/^[A-Z2-9]{4}-[A-Z2-9]{4}$/.test(code)) return { file, code };
  }
  const abc = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const b = randomBytes(8);
  const raw = [...b].map((x) => abc[x % abc.length]).join("");
  const code = `${raw.slice(0, 4)}-${raw.slice(4)}`;
  writeFileSync(file, `${code}\n`, { mode: 0o600 });
  chmodSync(file, 0o600);
  return { file, code };
}

export function removeSetupCode(dataDir: string): void {
  rmSync(path.join(dataDir, SETUP_CODE_FILE), { force: true });
}

/** 설정 코드 비교(대소문자·띄어쓰기·- 무시, 같은 길이 비교) */
export function setupCodeMatches(given: unknown, code: string): boolean {
  if (typeof given !== "string") return false;
  const norm = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, "");
  const a = Buffer.from(norm(given));
  const b = Buffer.from(norm(code));
  return a.length === b.length && timingSafeEqual(a, b);
}
