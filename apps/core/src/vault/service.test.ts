// 비밀 보관함 저장소 시험(U24): 메모리 비밀 저장소 + 임시 폴더의 파일 DB. 시험 값은 모두 가짜.
import { mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openDb } from "../db/db.ts";
import { Repo } from "../db/repo.ts";
import { MemorySecrets } from "../memory-secrets.ts";
import { formatKey, generateKey, VAULT_KEY_NAME } from "./crypto.ts";
import { VaultError, VaultService, VaultUnavailable } from "./service.ts";

const PLAIN = "가짜비번-Zx9!plain-needle";
const ACCOUNT = "fake-user@example.invalid";
const NOTE = "가짜 메모 needle-note";

let dir: string;
let db: DatabaseSync;
let repo: Repo;
let secrets: MemorySecrets;
let vault: VaultService;

beforeEach(async () => {
  dir = mkdtempSync(path.join(tmpdir(), "otto-vault-"));
  db = openDb(path.join(dir, "otto.db"));
  repo = new Repo(db);
  secrets = new MemorySecrets();
  await secrets.set(VAULT_KEY_NAME, formatKey(generateKey()));
  vault = new VaultService({ repo, secrets });
});
afterEach(() => {
  try {
    db.close();
  } catch {
    // 이미 닫힘
  }
});

/** DB 폴더의 모든 파일 바이트(본 파일·-wal·-shm) */
function dbBytes(): Buffer {
  return Buffer.concat(readdirSync(dir).map((f) => readFileSync(path.join(dir, f))));
}

describe("보관함 저장소", () => {
  it("값을 넣으면 DB 파일 바이트에 평문(값·계정·메모)이 없다 — WAL 을 접은 뒤와 접기 전 둘 다", async () => {
    const it0 = await vault.create({ title: "가짜 은행", kind: "bank", value: PLAIN, account: ACCOUNT, note: NOTE, tags: "은행, 가짜" });
    await vault.update(it0.id, { value: `${PLAIN}-2` });
    const before = dbBytes();
    db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
    db.close();
    const after = dbBytes();
    for (const bytes of [before, after]) {
      for (const needle of [PLAIN, "plain-needle", ACCOUNT, "needle-note", "가짜비번"]) {
        expect(bytes.includes(Buffer.from(needle, "utf8"))).toBe(false);
      }
      // 평문 칸(이름)은 그대로 있어 찾기가 살아 있다 — 검색이 실제로 바이트를 본다는 확인
      expect(bytes.includes(Buffer.from("가짜 은행", "utf8"))).toBe(true);
    }
  });

  it("열면 값·계정·메모가 나오고, 목록·메타에는 값이 없다", async () => {
    const made = await vault.create({ title: "가짜 메일", value: PLAIN, account: ACCOUNT });
    expect(made.kind).toBe("password");
    expect(JSON.stringify(vault.list())).not.toContain("plain-needle");
    const r = await vault.reveal(made.id, { actor: "me", via: "api" });
    expect(r).toMatchObject({ title: "가짜 메일", value: PLAIN, account: ACCOUNT, note: "" });
  });

  it("다른 열쇠로 열면 실패한다(지문이 달라 막히고, 지문을 지워도 GCM 이 거절)", async () => {
    const made = await vault.create({ title: "가짜", value: PLAIN });
    await secrets.set(VAULT_KEY_NAME, formatKey(generateKey()));
    const other = new VaultService({ repo, secrets });
    await expect(other.reveal(made.id, { actor: "me", via: "api" })).rejects.toMatchObject({ reason: "wrong_key" });
    await expect(other.create({ title: "섞이면 안 됨", value: "x" })).rejects.toBeInstanceOf(VaultUnavailable);
    repo.db.prepare("DELETE FROM kv WHERE key = 'vault.key_fp'").run();
    const other2 = new VaultService({ repo, secrets });
    await expect(other2.reveal(made.id, { actor: "me", via: "api" })).rejects.toMatchObject({ code: "decrypt_failed" });
    // 열지 못한 시도도 감사 로그에 남는다(값 없음)
    const reads = repo.listAudit().filter((a) => a.action === "vault.read");
    expect(reads[0]!.detail).toMatchObject({ id: made.id, ok: false });
  });

  it("열쇠가 없으면 VaultUnavailable(no_key), 모양이 틀리면 bad_key — 만든 뒤에는 재시작 없이 열린다", async () => {
    const empty = new MemorySecrets();
    const v = new VaultService({ repo, secrets: empty });
    await expect(v.create({ title: "x", value: "y" })).rejects.toMatchObject({ reason: "no_key" });
    expect(await v.status()).toMatchObject({ ok: false, reason: "no_key" });
    await empty.set(VAULT_KEY_NAME, "망가진 값");
    await expect(v.key()).rejects.toMatchObject({ reason: "bad_key" });
    await empty.set(VAULT_KEY_NAME, (await secrets.get(VAULT_KEY_NAME))!);
    expect(await v.status()).toMatchObject({ ok: true, keyVersion: 1 });
  });

  it("값 읽기마다 audit_log 에 vault.read 한 줄(값 없음)", async () => {
    const made = await vault.create({ title: "가짜 카드", kind: "카드", value: PLAIN, account: ACCOUNT, note: NOTE });
    expect(made.kind).toBe("card");
    for (let i = 0; i < 3; i++) await vault.reveal(made.id, { actor: "me", via: "api" });
    await vault.reveal(made.id, { actor: "agent", via: "agent", threadId: "t-가짜" });
    const reads = repo.listAudit().filter((a) => a.action === "vault.read");
    expect(reads).toHaveLength(4);
    expect(reads[0]).toMatchObject({ actor: "agent", target: `vault:${made.id}`, detail: { via: "agent", threadId: "t-가짜", ok: true } });
    const all = JSON.stringify(repo.listAudit(1000));
    for (const needle of ["plain-needle", ACCOUNT, "needle-note"]) expect(all).not.toContain(needle);
  });

  it("같은 ext_id 로 두 번 넣으면 한 줄(두 번째는 고치기), 빈 ext_id 는 NULL", async () => {
    const a = await vault.upsertByExtId("sheet-row-7", { title: "가짜 와이파이", value: "v1" });
    const b = await vault.upsertByExtId(" sheet-row-7 ", { title: "가짜 와이파이", value: "v2" });
    expect(a.created).toBe(true);
    expect(b.created).toBe(false);
    expect(b.item.id).toBe(a.item.id);
    expect(vault.count()).toBe(1);
    expect((await vault.reveal(a.item.id, { actor: "me", via: "api" })).value).toBe("v2");
    await expect(vault.create({ title: "겹침", value: "x" }, { extId: "sheet-row-7" })).rejects.toBeInstanceOf(VaultError);
    await vault.create({ title: "빈 ext 1", value: "x" }, { extId: "" });
    await vault.create({ title: "빈 ext 2", value: "x" }, { extId: "  " });
    expect(vault.list().filter((i) => i.extId === null)).toHaveLength(2);
  });

  it("고치기는 준 칸만 — 값을 안 주면 암호문이 그대로, 계정만 주면 값은 남는다", async () => {
    const made = await vault.create({ title: "가짜", value: PLAIN, account: "a" });
    const ct = () => (repo.db.prepare("SELECT ciphertext FROM vault_items WHERE id = ?").get(made.id) as { ciphertext: Uint8Array }).ciphertext;
    const c0 = Buffer.from(ct());
    await vault.update(made.id, { title: "새 이름", tags: ["x"] });
    expect(Buffer.from(ct()).equals(c0)).toBe(true);
    await vault.update(made.id, { account: "b" });
    expect(Buffer.from(ct()).equals(c0)).toBe(false);
    expect(await vault.reveal(made.id, { actor: "me", via: "api" })).toMatchObject({ title: "새 이름", tags: ["x"], value: PLAIN, account: "b" });
    await expect(vault.update(made.id, { title: "" })).rejects.toBeInstanceOf(VaultError);
    await expect(vault.create({ title: "x", kind: "모름" })).rejects.toBeInstanceOf(VaultError);
    expect(await vault.delete(made.id)).toBe(true);
    expect(await vault.delete(made.id)).toBe(false);
  });

  it("source_line_id: 있는 한 줄만 받는다", async () => {
    const line = Number(repo.db.prepare("INSERT INTO record_lines (text, via, received_at) VALUES ('가짜 줄', 'text', '2026-12-08T00:00:00Z')").run().lastInsertRowid);
    const made = await vault.create({ title: "가짜", value: "x" }, { sourceLineId: line });
    expect(made.sourceLineId).toBe(line);
    await expect(vault.create({ title: "가짜", value: "x" }, { sourceLineId: 9999 })).rejects.toBeInstanceOf(VaultError);
  });
});
