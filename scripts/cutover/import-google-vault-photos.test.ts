// 나날로그 Google 보관함·Drive 사진 → OTTO 가져오기 시험(U47b). 가짜 Google(가짜 시트·가짜 Drive)·메모리 비밀 저장소·합성 DB 로만 —
// 실제 Google·Keychain·모모 데이터 없음. 보관함 값·계정·메모는 모두 가짜 글자(needle)이고, DB 바이트·로그에 없는지 본다.
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openDb } from "../../apps/core/src/db/db.ts";
import { Repo } from "../../apps/core/src/db/repo.ts";
import { MemorySecrets } from "../../apps/core/src/memory-secrets.ts";
import { fakeJpeg, fakePng } from "../../apps/core/src/photos/test-images.ts";
import { formatKey, generateKey, VAULT_KEY_NAME } from "../../apps/core/src/vault/crypto.ts";
import { VaultService } from "../../apps/core/src/vault/service.ts";
import { fakeDoc, fakeGoogle, type FakeFile, type FakeGoogle } from "./google-records/fake-google.ts";
import { exifTime } from "./google-records/vault-photos.ts";
import { main as importRecords, realDeps as recordDeps } from "./import-google-records.mjs";
import { main, parseArgs, realDeps } from "./import-google-vault-photos.mjs";
import { isoToSerial } from "./nanalog-read/ledger/ledger.ts";
import { docUrl, fileUrl, rangeOf } from "./nanalog-read/store/schema.ts";
import { SECRETS } from "./nanalog-read/vault/spec.ts";

const d = (iso: string) => isoToSerial(iso);
// 드라이브 파일 id 는 나날로그 fileIdOf 가 읽는 꼴(20자 이상)
const PHOTO = { receipt: "fakeReceiptPhoto00000001", meal: "fakeMealPhoto00000000001", diary: "fakeDiaryPhoto0000000001" };
const DIARY_DOC = "fakeDiaryDoc000000000001";
// 보관함 평문(가짜) — DB·로그 어디에도 나오면 안 된다
const PLAIN = ["needle-pw-Zx9!first", "needle-pw-Qq7#second", "needle-acct@example.invalid", "needle-note-가짜 메모"] as const;

function nanalogFiles(): { files: FakeFile[]; docs: Record<string, unknown> } {
  const files: FakeFile[] = [
    {
      id: "sheet-ledger",
      name: "나날로그 가계부",
      prop: "ledger",
      ranges: {
        "'거래'!A2:G": [
          [d("2026-11-01"), "김밥", 4500, "식비", "현금", `영수증 ${fileUrl(PHOTO.receipt)}`, "tx-1"],
          [d("2026-11-02"), "버스", 1500, "교통", "현금", "", "tx-2"],
        ],
        "'계정'!A2:D": [
          ["현금", "자산", 0, false],
          ["식비", "비용", 0, false],
          ["교통", "비용", 0, false],
        ],
      },
    },
    {
      id: "sheet-meal",
      name: "나날로그 식사",
      prop: "meal",
      ranges: { "'식사'!A2:K": [[d("2026-11-01"), "점심", "비빔밥", fileUrl(PHOTO.meal), 650, 20, "추정", "가짜 식당", 4, "", "m-1"]] },
    },
    {
      id: "sheet-diary",
      name: "나날로그 일기",
      prop: "diary",
      ranges: { "'일기'!A2:I": [[d("2026-11-03"), "사진 일기", "🙂", "☀️", "", "", "", docUrl(DIARY_DOC), "d-1"]] },
    },
    {
      id: "sheet-vault",
      name: "나날로그 비밀 보관함",
      prop: "vault",
      ranges: {
        [rangeOf(SECRETS)]: [
          ["가짜 서비스 하나", PLAIN[2], PLAIN[0], PLAIN[3], "금융, 집", d("2026-10-01"), "v-1"],
          ["가짜 서비스 둘", "", PLAIN[1], "", "", "", "v-2"],
        ],
      },
    },
    // 드라이브 사진 파일(나날로그가 올린 것 — 표시 <앱>-photo)
    { id: PHOTO.receipt, name: "영수증.jpg", prop: "ledger-photo", bytes: fakeJpeg(40, 30, "receipt"), mimeType: "image/jpeg", imageTime: "2026:11:01 12:30:00" },
    { id: PHOTO.meal, name: "점심.jpg", prop: "meal-photo", bytes: fakeJpeg(64, 48, "meal"), mimeType: "image/jpeg" },
    { id: PHOTO.diary, name: "산책.png", prop: "diary-photo", bytes: fakePng(20, 10, "diary"), mimeType: "image/png" },
  ];
  const docs = { [DIARY_DOC]: fakeDoc([{ text: "공원에 갔다." }, { image: PHOTO.diary }]) };
  return { files, docs };
}

let dir: string;
let dbPath: string;
let dataDir: string;
let google: FakeGoogle;
let secrets: MemorySecrets;
let lines: string[];

const run = (argv: string[], deps: { freeBytes?: (d: string) => number; reserveBytes?: number } = {}) =>
  main(["--db", dbPath, "--data-dir", dataDir, ...argv], {
    api: () => google.api,
    secrets: () => secrets,
    freeBytes: deps.freeBytes ?? (() => 100 * 1024 ** 3),
    ...(deps.reserveBytes != null ? { reserveBytes: deps.reserveBytes } : {}),
    log: (s) => lines.push(s),
  });
const records = () => importRecords(["--db", dbPath, "--apply"], { api: () => google.api, log: () => {} });

function count(table: string): number {
  const db = new DatabaseSync(dbPath, { readOnly: true });
  try {
    return (db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n;
  } finally {
    db.close();
  }
}

/** data/photos 아래 파일 목록(상대 경로) */
function photoFiles(): string[] {
  const root = path.join(dataDir, "photos");
  if (!fs.existsSync(root)) return [];
  return (fs.readdirSync(root, { recursive: true }) as string[]).filter((f) => fs.statSync(path.join(root, f)).isFile()).sort();
}

/** DB 폴더의 모든 파일 바이트(본 파일·-wal·-shm) */
function dbBytes(): Buffer {
  return Buffer.concat(fs.readdirSync(dir).filter((f) => f.startsWith("otto.db")).map((f) => fs.readFileSync(path.join(dir, f))));
}
const sha = (f: string) => createHash("sha256").update(fs.readFileSync(f)).digest("hex");

beforeEach(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "otto-u47b-"));
  dbPath = path.join(dir, "otto.db");
  dataDir = path.join(dir, "data");
  openDb(dbPath).close(); // OTTO 가 만든 빈 DB(합성)
  const { files, docs } = nanalogFiles();
  google = fakeGoogle(files, docs);
  secrets = new MemorySecrets();
  await secrets.set(VAULT_KEY_NAME, formatKey(generateKey()));
  lines = [];
});

afterEach(() => {
  vi.restoreAllMocks();
  fs.rmSync(dir, { recursive: true, force: true });
});

describe("--apply", () => {
  it("사진 3장(1장은 가계부 줄에 붙음)·보관함 2행 → rec_photos 3·vault_items 2, 두 번 돌려도 줄 수·파일 수가 같다", async () => {
    await records();
    const rep = await run(["--apply"]);
    expect(count("rec_photos")).toBe(3);
    expect(count("vault_items")).toBe(2);
    expect(photoFiles()).toHaveLength(3);
    expect(rep.photos).toMatchObject({ refs: 3, files: 3, created: 3, existing: 0, attached: 3, skipped: [] });
    expect(rep.vault).toMatchObject({ found: true, read: 2, created: 2, updated: 0, skipped: [] });

    const db = new DatabaseSync(dbPath, { readOnly: true });
    const ledgerId = (db.prepare("SELECT id FROM rec_ledger WHERE ext_id = 'nanalog:ledger:tx-1'").get() as { id: number }).id;
    const receipt = db.prepare("SELECT record_kind, record_id, taken_at, path, width, height FROM rec_photos WHERE ext_id = ?").get(`drive:${PHOTO.receipt}`) as Record<string, unknown>;
    expect(receipt).toMatchObject({ record_kind: "ledger", record_id: ledgerId, taken_at: "2026-11-01T12:30:00", width: 40, height: 30 });
    expect(String(receipt.path)).toMatch(/^2026\/11\/[0-9a-f]{64}\.jpg$/);
    const mealId = (db.prepare("SELECT id FROM rec_meal WHERE ext_id = 'nanalog:meal:m-1'").get() as { id: number }).id;
    expect(db.prepare("SELECT record_kind, record_id FROM rec_photos WHERE ext_id = ?").get(`drive:${PHOTO.meal}`)).toEqual({ record_kind: "meal", record_id: mealId });
    // 일기 본문의 드라이브 사진 자리 → OTTO 사진 주소
    const diaryPhoto = db.prepare("SELECT id, record_kind FROM rec_photos WHERE ext_id = ?").get(`drive:${PHOTO.diary}`) as { id: number; record_kind: string };
    expect(diaryPhoto.record_kind).toBe("diary");
    const body = (db.prepare("SELECT body_md FROM rec_diary WHERE ext_id = 'nanalog:diary:d-1'").get() as { body_md: string }).body_md;
    expect(body).toBe(`공원에 갔다.\n\n![사진](/api/photos/${diaryPhoto.id}/file)`);
    db.close();

    const files = photoFiles();
    const second = await run(["--apply"]);
    expect(count("rec_photos")).toBe(3);
    expect(count("vault_items")).toBe(2);
    expect(photoFiles()).toEqual(files);
    expect(second.photos).toMatchObject({ created: 0, existing: 3, attached: 3 });
    expect(second.vault).toMatchObject({ created: 0, updated: 2 });
    // 다시 돌릴 때는 이미 있는 사진을 받지 않는다
    const downloads = google.calls.filter((c) => new URL(c.url).searchParams.get("alt") === "media" && c.url.includes("Photo"));
    expect(downloads).toHaveLength(3);
  });

  it("vault_items·DB 파일·로그 출력에 보관함 평문(값·계정·메모)이 없고, 같은 열쇠로는 열린다", async () => {
    await records();
    await run(["--apply"]);
    await run(["--apply"]);
    const bytes = dbBytes();
    for (const p of PLAIN) {
      expect(bytes.includes(Buffer.from(p, "utf8"))).toBe(false);
      expect(lines.join("\n")).not.toContain(p);
    }
    const db = openDb(dbPath);
    const cols = db.prepare("SELECT title, kind, tags, date FROM vault_items ORDER BY ext_id").all().map((r) => ({ ...r }));
    expect(cols).toEqual([
      { title: "가짜 서비스 하나", kind: "password", tags: '["금융","집"]', date: "2026-10-01" },
      { title: "가짜 서비스 둘", kind: "password", tags: "[]", date: null },
    ]);
    const vault = new VaultService({ repo: new Repo(db), secrets });
    const first = vault.getByExtId("nanalog:vault:v-1")!;
    const open = await vault.reveal(first.id, { actor: "test", via: "script" });
    expect([open.value, open.account, open.note]).toEqual([PLAIN[0], PLAIN[2], PLAIN[3]]);
    db.close();
  });

  it("가짜 디스크 여유가 사진 총용량보다 작으면 쓰기 전에 멈춘다(사진·보관함 모두 0, data 폴더 없음)", async () => {
    await records();
    await expect(run(["--apply"], { freeBytes: () => 10, reserveBytes: 0 })).rejects.toThrow(/디스크 여유.*멈춤/);
    expect(count("rec_photos")).toBe(0);
    expect(count("vault_items")).toBe(0);
    expect(fs.existsSync(dataDir)).toBe(false);
    expect(lines.join("\n")).toMatch(/사진 3장 · 총 0\.0MB/);
    expect(google.calls.some((c) => new URL(c.url).searchParams.get("alt") === "media" && c.url.includes("Photo"))).toBe(false);
  });

  it("남길 몫(기본 512MB)까지 셈한다 — 사진보다 여유가 커도 남길 몫이 모자라면 멈춤", async () => {
    await records();
    await expect(run(["--apply"], { freeBytes: () => 100 * 1024 * 1024 })).rejects.toThrow(/남길 몫/);
    expect(count("rec_photos")).toBe(0);
  });

  it("보관함 열쇠가 없으면 --apply 는 아무것도 쓰기 전에 멈춘다", async () => {
    await records();
    secrets = new MemorySecrets();
    await expect(run(["--apply"])).rejects.toThrow(/보관함 열쇠.*멈춤/);
    expect(count("rec_photos")).toBe(0);
    expect(count("vault_items")).toBe(0);
    expect(fs.existsSync(dataDir)).toBe(false);
  });

  it("기록을 아직 안 가져왔으면 사진만 넣고 확인에 적고, 기록을 가져온 뒤 다시 돌리면 붙는다", async () => {
    await run(["--apply", "--only", "photos"]);
    expect(count("rec_photos")).toBe(3);
    expect(lines.join("\n")).toMatch(/붙일 기록이 OTTO 에 없음/);
    await records();
    const rep = await run(["--apply", "--only", "photos"]);
    expect(rep.photos.attached).toBe(3);
    const db = new DatabaseSync(dbPath, { readOnly: true });
    expect(db.prepare("SELECT COUNT(*) AS n FROM rec_photos WHERE record_kind IS NULL").get()).toEqual({ n: 0 });
    db.close();
  });

  it("커넥터·비밀 저장소를 주입받고 실제 Google·Keychain 호출이 0건이다(가짜 fetch 기록만)", async () => {
    const realFetch = vi.spyOn(globalThis, "fetch");
    const api = vi.spyOn(realDeps, "api");
    const keychain = vi.spyOn(realDeps, "secrets");
    const recApi = vi.spyOn(recordDeps, "api");
    await records();
    await run(["--apply"]);
    expect(realFetch).not.toHaveBeenCalled();
    expect(api).not.toHaveBeenCalled();
    expect(keychain).not.toHaveBeenCalled();
    expect(recApi).not.toHaveBeenCalled();
    expect(google.calls.length).toBeGreaterThan(0);
    expect(new Set(google.calls.map((c) => c.method))).toEqual(new Set(["GET"]));
    for (const c of google.calls) expect(new URL(c.url).host).toMatch(/^(www|sheets|docs)\.googleapis\.com$/);
  });
});

describe("--dry-run(기본)", () => {
  it("DB·data 를 바꾸지 않는다 — DB 바이트가 같고 data 폴더가 생기지 않으며 사진을 받지 않는다. 보고는 넣을 수를 낸다", async () => {
    await records();
    const before = sha(dbPath);
    const rep = await run([]);
    expect(rep.apply).toBe(false);
    expect(sha(dbPath)).toBe(before);
    expect(fs.existsSync(dataDir)).toBe(false);
    expect(count("rec_photos")).toBe(0);
    expect(count("vault_items")).toBe(0);
    expect(rep.photos).toMatchObject({ files: 3, newFiles: 3, created: 3, attached: 3 });
    expect(rep.vault).toMatchObject({ created: 2 });
    expect(lines[0]).toMatch(/사진 3장/);
    expect(lines.join("\n")).toMatch(/dry-run/);
    expect(google.calls.some((c) => new URL(c.url).searchParams.get("alt") === "media" && c.url.includes("Photo"))).toBe(false);
  });

  it("이미 가져온 뒤 dry-run 은 새로 받을 것 0 으로 센다", async () => {
    await records();
    await run(["--apply"]);
    const files = photoFiles();
    const before = sha(dbPath);
    const rep = await run(["--dry-run"]);
    expect(sha(dbPath)).toBe(before);
    expect(photoFiles()).toEqual(files);
    expect(rep.photos).toMatchObject({ newFiles: 0, newBytes: 0, existing: 3 });
    expect(rep.vault).toMatchObject({ created: 0, updated: 2 });
  });

  it("열쇠가 없어도 dry-run 은 셈만 하고 까닭을 알린다", async () => {
    secrets = new MemorySecrets();
    const rep = await run([]);
    expect(rep.vault).toMatchObject({ created: 2 });
    expect(rep.vault.keyNote).toMatch(/열쇠 없음/);
  });
});

describe("고르기·옵션·나머지", () => {
  it("--only vault 는 사진을 보지 않는다", async () => {
    const rep = await run(["--apply", "--only", "vault"]);
    expect(count("vault_items")).toBe(2);
    expect(count("rec_photos")).toBe(0);
    expect(rep.photos.files).toBe(0);
    expect(google.calls.some((c) => c.url.includes("sheet-meal"))).toBe(false);
  });

  it("모르는 옵션·단계는 거절한다", () => {
    expect(() => parseArgs(["--force"])).toThrow(/모르는 옵션/);
    expect(() => parseArgs(["--only", "todo"])).toThrow(/모르는 단계/);
    expect(parseArgs([])).toMatchObject({ apply: false });
  });

  it("가져올 파일이 하나도 안 보이면 열쇠 안내와 함께 실패(DB 그대로)", async () => {
    google = fakeGoogle([]);
    const before = sha(dbPath);
    await expect(run(["--apply"])).rejects.toThrow(/하나도 안 보여요.*otto-nanalog-oauth-client/);
    expect(sha(dbPath)).toBe(before);
  });

  it("사진이 아닌 파일·드라이브에 없는 파일·서비스 이름 없는 보관함 줄은 건너뛰고 까닭을 적는다", async () => {
    const f = google.files.find((x) => x.id === PHOTO.meal)!;
    f.mimeType = "video/quicktime";
    google.files.splice(google.files.findIndex((x) => x.id === PHOTO.diary), 1);
    google.files.find((x) => x.prop === "vault")!.ranges![rangeOf(SECRETS)]!.push(["", "", "needle-pw-Zx9!first", "", "", "", "v-3"]);
    await records();
    const rep = await run(["--apply"]);
    expect(count("rec_photos")).toBe(1);
    expect(rep.photos.skipped.map((s) => s.why).join("\n")).toMatch(/사진이 아님\(video\/quicktime\)[\s\S]*드라이브에 없는 파일/);
    expect(rep.vault.skipped).toEqual([{ ref: "비밀 4행", why: "서비스 이름을 적어 주세요" }]);
    expect(count("vault_items")).toBe(2);
  });

  it("ID 없는 같은 서비스 두 줄(계정이 둘)은 따로 들어가고 둘 다 열린다 — 확인에 줄 번호만, 두 번 돌려도 2줄", async () => {
    const two = ["needle-pw-bank-one", "needle-pw-bank-two", "needle-acct-bank-one", "needle-acct-bank-two"] as const;
    google.files.find((x) => x.prop === "vault")!.ranges![rangeOf(SECRETS)] = [
      ["가짜 은행", two[2], two[0], "", "", "", ""],
      ["가짜 은행", two[3], two[1], "", "", "", ""],
    ];
    const rep = await run(["--apply", "--only", "vault"]);
    expect(count("vault_items")).toBe(2);
    expect(rep.vault).toMatchObject({ read: 2, created: 2, updated: 0, skipped: [] });
    expect(rep.vault.warnings).toHaveLength(1);
    expect(rep.vault.warnings[0]).toMatch(/^비밀 3행: 비밀 2행과 .*따로 넣음/);
    const again = await run(["--apply", "--only", "vault"]);
    expect(count("vault_items")).toBe(2);
    expect(again.vault).toMatchObject({ created: 0, updated: 2 });
    for (const p of two) expect(lines.join("\n")).not.toContain(p);
    const db = openDb(dbPath);
    const vault = new VaultService({ repo: new Repo(db), secrets });
    const ids = (db.prepare("SELECT id, ext_id FROM vault_items ORDER BY id").all() as { id: number; ext_id: string }[]);
    expect(ids[1]!.ext_id).toBe(`${ids[0]!.ext_id}:2`);
    const open = await Promise.all(ids.map((r) => vault.reveal(r.id, { actor: "test", via: "script" })));
    expect(open.map((o) => [o.value, o.account])).toEqual([
      [two[0], two[2]],
      [two[1], two[3]],
    ]);
    db.close();
  });

  it("바이트가 같은 드라이브 파일 두 장이 다른 기록에 붙어 있으면 한 줄만 두고 붙음으로 세지 않으며 확인에 적는다", async () => {
    const DUP = "fakeReceiptPhotoDup00001";
    const receipt = google.files.find((x) => x.id === PHOTO.receipt)!;
    google.files.push({ ...receipt, id: DUP, name: "영수증 다시.jpg" });
    google.files.find((x) => x.prop === "ledger")!.ranges!["'거래'!A2:G"]![1]![5] = `같은 영수증 ${fileUrl(DUP)}`;
    await records();
    const rep = await run(["--apply", "--only", "photos"]);
    expect(count("rec_photos")).toBe(3);
    expect(rep.photos).toMatchObject({ files: 4, created: 3, existing: 1, attached: 3 });
    expect(rep.photos.warnings.join("\n")).toMatch(/같은 사진\(바이트가 같음\)이 이미 ledger \d+번 기록에 들어와 있어 붙이지 못함/);
    const db = new DatabaseSync(dbPath, { readOnly: true });
    const tx1 = (db.prepare("SELECT id FROM rec_ledger WHERE ext_id = 'nanalog:ledger:tx-1'").get() as { id: number }).id;
    expect(db.prepare("SELECT record_kind, record_id FROM rec_photos WHERE ext_id = ?").get(`drive:${PHOTO.receipt}`)).toEqual({ record_kind: "ledger", record_id: tx1 });
    expect(db.prepare("SELECT COUNT(*) AS n FROM rec_photos WHERE ext_id = ?").get(`drive:${DUP}`)).toEqual({ n: 0 });
    db.close();
    const files = photoFiles();
    const again = await run(["--apply", "--only", "photos"]);
    expect(count("rec_photos")).toBe(3);
    expect(photoFiles()).toEqual(files);
    expect(again.photos).toMatchObject({ created: 0, existing: 4, attached: 3 });
    expect(again.photos.warnings.join("\n")).toMatch(/붙이지 못함/);
  });

  it("EXIF 찍은 때 꼴을 ISO 로", () => {
    expect(exifTime("2026:11:01 12:30:00")).toBe("2026-11-01T12:30:00");
    expect(exifTime("어제")).toBeNull();
    expect(exifTime(undefined)).toBeNull();
  });
});
