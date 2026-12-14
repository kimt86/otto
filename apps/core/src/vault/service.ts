// 비밀 보관함 저장소(U24, docs/decisions.md O-16): vault_items 에 암호문만 둔다.
// - 값·계정·메모는 JSON 하나로 묶어 AES-256-GCM(vault/crypto.ts)으로 암호화. 평문 칸은 title·kind·tags·date(목록·찾기용).
// - 열쇠는 비밀 저장소(Keychain otto-vault-key, 시험은 memory)에서 읽는다. 없거나 틀리면 VaultUnavailable(API 503 + 까닭).
//   열쇠를 만드는 것은 사용자가 돌리는 scripts/vault-key.mjs 뿐이다 — core 는 열쇠를 만들지 않는다(값을 모르게 새 열쇠로 덮지 않게).
// - 열쇠 지문(kv vault.key_fp)을 처음 쓸 때 남기고, 다른 열쇠가 들어오면 쓰기·읽기를 막는다(두 열쇠로 섞여 쓰이지 않게).
// - 값 읽기(reveal)는 한 번마다 감사 로그 vault.read 한 줄(값 없음, via api·agent). 쓰기는 vault.created·updated·deleted(칸 이름만).
import type { Repo } from "../db/repo.ts";
import type { EventBus } from "../events/bus.ts";
import { t as tr } from "../i18n.ts";
import { normExtId } from "../records/store.ts";
import { decrypt, encrypt, keyFingerprint, parseKey, VAULT_KEY_NAME, VaultDecryptError, VaultKeyFormatError, type VaultKey } from "./crypto.ts";

export interface SecretGetter {
  get(name: string): Promise<string | undefined>;
}

export const VAULT_KINDS = ["password", "pin", "card", "bank", "key", "note", "other"] as const;
export type VaultKind = (typeof VAULT_KINDS)[number];
/** 화면 글(나날로그에는 종류 칸이 없었다 — 가져오기는 password) */
export const VAULT_KIND_LABELS: Record<VaultKind, string> = {
  password: "비밀번호", // i18n-ignore — 도구 글(모델)·한국어 입력 맞춰 보기(asKind)에 쓰는 낱말, 웹은 제 글을 씀
  pin: "PIN",
  card: "카드", // i18n-ignore — 도구 글(모델)·한국어 입력 맞춰 보기(asKind)에 쓰는 낱말, 웹은 제 글을 씀
  bank: "계좌", // i18n-ignore — 도구 글(모델)·한국어 입력 맞춰 보기(asKind)에 쓰는 낱말, 웹은 제 글을 씀
  key: "열쇠·토큰", // i18n-ignore — 도구 글(모델)·한국어 입력 맞춰 보기(asKind)에 쓰는 낱말, 웹은 제 글을 씀
  note: "비밀 메모", // i18n-ignore — 도구 글(모델)·한국어 입력 맞춰 보기(asKind)에 쓰는 낱말, 웹은 제 글을 씀
  other: "그 밖", // i18n-ignore — 도구 글(모델)·한국어 입력 맞춰 보기(asKind)에 쓰는 낱말, 웹은 제 글을 씀
};

const FP_KV = "vault.key_fp";

/** 목록에 보이는 것(값 없음) */
export interface VaultItemMeta {
  id: number;
  title: string;
  kind: VaultKind;
  tags: string[];
  date: string | null;
  keyVersion: number;
  sourceLineId: number | null;
  extId: string | null;
  createdAt: string;
  updatedAt: string;
}

/** 암호문 안의 것 */
export interface VaultSecret {
  value: string;
  account: string;
  note: string;
}

export interface VaultInput {
  title?: unknown;
  kind?: unknown;
  tags?: unknown;
  date?: unknown;
  value?: unknown;
  account?: unknown;
  note?: unknown;
}

export type VaultUnavailableReason = "no_key" | "bad_key" | "wrong_key" | "key_error";
/** 화면 글(주인 언어 — 부를 때 읽는다) */
export const VAULT_REASON_TEXT: Record<VaultUnavailableReason, string> = {
  get no_key() {
    return tr("coreWork.workVaultNoKey");
  },
  get bad_key() {
    return tr("coreWork.workVaultBadKey");
  },
  get wrong_key() {
    return tr("coreWork.workVaultWrongKey");
  },
  get key_error() {
    return tr("coreWork.workVaultKeyError");
  },
};

/** 열쇠가 없어 보관함을 못 씀(API 503) */
export class VaultUnavailable extends Error {
  readonly reason: VaultUnavailableReason;
  constructor(reason: VaultUnavailableReason) {
    super(VAULT_REASON_TEXT[reason]);
    this.reason = reason;
  }
}

/** 검사 실패·없음(API 400·404) */
export class VaultError extends Error {
  readonly code: "invalid" | "not_found" | "decrypt_failed";
  constructor(code: VaultError["code"], message: string) {
    super(message);
    this.code = code;
  }
}

type Row = Record<string, unknown>;
const now = () => new Date().toISOString();
const ISO_DATE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const VALUE_MAX = 20_000;

function asTags(v: unknown): string[] | undefined {
  if (v === undefined) return undefined;
  if (v === null || v === "") return [];
  const list = Array.isArray(v) ? v : String(v).split(",");
  const out: string[] = [];
  for (const t of list) {
    const s = String(t).trim().slice(0, 50);
    if (s && !out.includes(s)) out.push(s);
  }
  return out.slice(0, 30);
}

function asKind(v: unknown): VaultKind | undefined {
  if (v === undefined || v === null || v === "") return undefined;
  const s = String(v).trim();
  if ((VAULT_KINDS as readonly string[]).includes(s)) return s as VaultKind;
  const byLabel = (Object.entries(VAULT_KIND_LABELS) as [VaultKind, string][]).find(([, l]) => l === s);
  if (byLabel) return byLabel[0];
  throw new VaultError("invalid", tr("coreWork.workVaultBadKind", { kinds: VAULT_KINDS.join("·") }));
}

function asText(v: unknown, label: string, max: number): string | undefined {
  if (v === undefined) return undefined;
  if (v === null) return "";
  if (typeof v !== "string" && typeof v !== "number") throw new VaultError("invalid", tr("coreWork.workVaultNotText", { label }));
  const s = String(v);
  if (s.length > max) throw new VaultError("invalid", tr("coreWork.workVaultTooLong", { label, max }));
  return s;
}

export class VaultService {
  private readonly repo: Repo;
  private readonly secrets: SecretGetter;
  private readonly bus: EventBus | undefined;
  private cached: VaultKey | null = null;

  constructor(o: { repo: Repo; secrets: SecretGetter; bus?: EventBus }) {
    this.repo = o.repo;
    this.secrets = o.secrets;
    this.bus = o.bus;
  }

  private get db() {
    return this.repo.db;
  }

  /** 열쇠 읽기. 성공한 열쇠만 기억한다(없을 때는 다음 부름에 다시 읽어 — 사용자가 열쇠를 만든 뒤 재시작 없이 쓰이게) */
  async key(): Promise<VaultKey> {
    if (this.cached) return this.cached;
    let raw: string | undefined;
    try {
      raw = await this.secrets.get(VAULT_KEY_NAME);
    } catch {
      throw new VaultUnavailable("key_error");
    }
    if (!raw) throw new VaultUnavailable("no_key");
    let k: VaultKey;
    try {
      k = parseKey(raw);
    } catch (e) {
      if (e instanceof VaultKeyFormatError) throw new VaultUnavailable("bad_key");
      throw e;
    }
    const fp = this.repo.getKv(FP_KV);
    if (fp && fp !== keyFingerprint(k)) throw new VaultUnavailable("wrong_key");
    this.cached = k;
    return k;
  }

  /** 시험·열쇠를 바꾼 뒤: 기억한 열쇠를 버린다 */
  forgetKey(): void {
    this.cached = null;
  }

  /** 열쇠 상태(값 없음) */
  async status(): Promise<{ ok: true; keyVersion: number; items: number } | { ok: false; reason: VaultUnavailableReason; message: string; items: number }> {
    const items = this.count();
    try {
      const k = await this.key();
      return { ok: true, keyVersion: k.version, items };
    } catch (e) {
      if (e instanceof VaultUnavailable) return { ok: false, reason: e.reason, message: e.message, items };
      throw e;
    }
  }

  count(): number {
    return Number((this.db.prepare("SELECT COUNT(*) AS n FROM vault_items").get() as { n: number }).n);
  }

  private meta(r: Row): VaultItemMeta {
    return {
      id: r.id as number,
      title: r.title as string,
      kind: r.kind as VaultKind,
      tags: JSON.parse(r.tags as string) as string[],
      date: (r.date as string | null) ?? null,
      keyVersion: r.key_version as number,
      sourceLineId: (r.source_line_id as number | null) ?? null,
      extId: (r.ext_id as string | null) ?? null,
      createdAt: r.created_at as string,
      updatedAt: r.updated_at as string,
    };
  }

  /** 목록(값 없음 — 열쇠가 없어도 된다) */
  list(): VaultItemMeta[] {
    return (this.db.prepare("SELECT * FROM vault_items ORDER BY title COLLATE NOCASE, id").all() as Row[]).map((r) => this.meta(r));
  }

  get(id: number): VaultItemMeta | undefined {
    const r = this.db.prepare("SELECT * FROM vault_items WHERE id = ?").get(id) as Row | undefined;
    return r ? this.meta(r) : undefined;
  }

  getByExtId(extId: unknown): VaultItemMeta | undefined {
    const e = normExtId(extId);
    if (!e) return undefined;
    const r = this.db.prepare("SELECT * FROM vault_items WHERE ext_id = ?").get(e) as Row | undefined;
    return r ? this.meta(r) : undefined;
  }

  private lineCheck(v: unknown): number | null {
    if (v === undefined || v === null || v === "") return null;
    const n = Number(v);
    if (!Number.isInteger(n) || n <= 0) throw new VaultError("invalid", tr("coreWork.workVaultBadLineId"));
    if (!this.db.prepare("SELECT 1 FROM record_lines WHERE id = ?").get(n)) throw new VaultError("invalid", tr("coreWork.workVaultNoLine", { n }));
    return n;
  }

  private async seal(secret: VaultSecret) {
    const k = await this.key();
    if (!this.repo.getKv(FP_KV)) this.repo.setKv(FP_KV, keyFingerprint(k));
    return encrypt(k, JSON.stringify({ v: 1, ...secret }));
  }

  private plainFields(input: VaultInput, mode: "create" | "patch") {
    const title = asText(input.title, tr("coreWork.workVaultFieldTitle"), 200)?.trim();
    if (mode === "create" && !title) throw new VaultError("invalid", tr("coreWork.workVaultTitleRequired"));
    if (mode === "patch" && title !== undefined && !title) throw new VaultError("invalid", tr("coreWork.workVaultTitleEmpty"));
    const date = input.date === undefined ? undefined : input.date === null || input.date === "" ? null : String(input.date);
    if (date && !ISO_DATE.test(date)) throw new VaultError("invalid", tr("coreWork.workVaultBadDate"));
    return { title, kind: asKind(input.kind), tags: asTags(input.tags), date };
  }

  private changed(actor: string, op: "created" | "updated" | "deleted", id: number, detail: Record<string, unknown>): void {
    this.repo.audit(actor, `vault.${op}`, `vault:${id}`, { id, ...detail });
    this.bus?.publish("vault.changed", { id, op });
  }

  async create(input: VaultInput, o: { actor?: string; extId?: unknown; sourceLineId?: unknown } = {}): Promise<VaultItemMeta> {
    const p = this.plainFields(input, "create");
    const secret: VaultSecret = {
      value: asText(input.value, tr("coreWork.workVaultFieldValue"), VALUE_MAX) ?? "",
      account: asText(input.account, tr("coreWork.workVaultFieldAccount"), 500) ?? "",
      note: asText(input.note, tr("coreWork.workVaultFieldNote"), VALUE_MAX) ?? "",
    };
    const extId = normExtId(o.extId);
    if (extId && this.getByExtId(extId)) throw new VaultError("invalid", tr("coreWork.workVaultDupExtId", { id: extId }));
    const line = this.lineCheck(o.sourceLineId);
    const s = await this.seal(secret);
    const t = now();
    const r = this.db
      .prepare(
        `INSERT INTO vault_items (title, kind, tags, date, ciphertext, iv, tag, key_version, source_line_id, ext_id, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(p.title!, p.kind ?? "password", JSON.stringify(p.tags ?? []), p.date ?? null, s.ciphertext, s.iv, s.tag, s.keyVersion, line, extId, t, t);
    const id = Number(r.lastInsertRowid);
    this.changed(o.actor ?? "me", "created", id, { fields: Object.keys(input).filter((k) => (input as Row)[k] !== undefined), ...(extId ? { extId } : {}), ...(line ? { sourceLineId: line } : {}) });
    return this.get(id)!;
  }

  /** 준 칸만 고친다. 값·계정·메모 중 하나라도 주면 셋을 다시 암호화한다(안 준 것은 지금 값 그대로) */
  async update(id: number, input: VaultInput, o: { actor?: string } = {}): Promise<VaultItemMeta | undefined> {
    const cur = this.db.prepare("SELECT * FROM vault_items WHERE id = ?").get(id) as Row | undefined;
    if (!cur) return undefined;
    const p = this.plainFields(input, "patch");
    const sets: string[] = [];
    const vals: (string | number | null | Buffer)[] = [];
    const put = (col: string, v: string | number | null | Buffer) => {
      sets.push(`${col} = ?`);
      vals.push(v);
    };
    if (p.title !== undefined) put("title", p.title);
    if (p.kind !== undefined) put("kind", p.kind);
    if (p.tags !== undefined) put("tags", JSON.stringify(p.tags));
    if (p.date !== undefined) put("date", p.date);
    if (input.value !== undefined || input.account !== undefined || input.note !== undefined) {
      const old = this.open(cur, await this.key());
      const s = await this.seal({
        value: asText(input.value, tr("coreWork.workVaultFieldValue"), VALUE_MAX) ?? old.value,
        account: asText(input.account, tr("coreWork.workVaultFieldAccount"), 500) ?? old.account,
        note: asText(input.note, tr("coreWork.workVaultFieldNote"), VALUE_MAX) ?? old.note,
      });
      put("ciphertext", s.ciphertext);
      put("iv", s.iv);
      put("tag", s.tag);
      put("key_version", s.keyVersion);
    }
    if (!sets.length) return this.meta(cur);
    put("updated_at", now());
    this.db.prepare(`UPDATE vault_items SET ${sets.join(", ")} WHERE id = ?`).run(...vals, id);
    this.changed(o.actor ?? "me", "updated", id, { fields: Object.keys(input).filter((k) => (input as Row)[k] !== undefined) });
    return this.get(id);
  }

  /** ext_id 로 넣거나 고치기(가져오기 다시 돌리기 — U47b). 같은 ext_id 로 몇 번을 돌려도 한 줄 */
  async upsertByExtId(extId: unknown, input: VaultInput, o: { actor?: string; sourceLineId?: unknown } = {}): Promise<{ item: VaultItemMeta; created: boolean }> {
    const e = normExtId(extId);
    if (!e) throw new VaultError("invalid", tr("coreWork.workVaultEmptyExtId"));
    const cur = this.getByExtId(e);
    if (cur) return { item: (await this.update(cur.id, input, o))!, created: false };
    return { item: await this.create(input, { ...o, extId: e }), created: true };
  }

  async delete(id: number, o: { actor?: string } = {}): Promise<boolean> {
    const n = Number(this.db.prepare("DELETE FROM vault_items WHERE id = ?").run(id).changes);
    if (n) this.changed(o.actor ?? "me", "deleted", id, {});
    return n > 0;
  }

  private open(r: Row, k: VaultKey): VaultSecret {
    let text: string;
    try {
      text = decrypt(k, {
        ciphertext: Buffer.from(r.ciphertext as Uint8Array),
        iv: Buffer.from(r.iv as Uint8Array),
        tag: Buffer.from(r.tag as Uint8Array),
        keyVersion: r.key_version as number,
      });
    } catch (e) {
      if (e instanceof VaultDecryptError) throw new VaultError("decrypt_failed", e.versions ? tr("coreWork.workVaultKeyVersion", e.versions) : tr("coreWork.workVaultCantOpen"));
      throw e;
    }
    const j = JSON.parse(text) as Partial<VaultSecret>;
    return { value: j.value ?? "", account: j.account ?? "", note: j.note ?? "" };
  }

  /**
   * 값 읽기. 한 번마다 감사 로그 vault.read 한 줄(값은 남기지 않음). via: api(사용자 앱)·agent(OTTO 비서 도구).
   * 열지 못해도(다른 열쇠) 시도는 남긴다(ok:false).
   */
  async reveal(id: number, o: { actor: string; via: "api" | "agent" | "script"; threadId?: string }): Promise<VaultItemMeta & VaultSecret> {
    const r = this.db.prepare("SELECT * FROM vault_items WHERE id = ?").get(id) as Row | undefined;
    if (!r) throw new VaultError("not_found", tr("coreWork.workVaultNotFound", { id }));
    const k = await this.key();
    const detail = { id, title: r.title as string, via: o.via, ...(o.threadId ? { threadId: o.threadId } : {}) };
    try {
      const s = this.open(r, k);
      this.repo.audit(o.actor, "vault.read", `vault:${id}`, { ...detail, ok: true });
      return { ...this.meta(r), ...s };
    } catch (e) {
      this.repo.audit(o.actor, "vault.read", `vault:${id}`, { ...detail, ok: false });
      throw e;
    }
  }
}
