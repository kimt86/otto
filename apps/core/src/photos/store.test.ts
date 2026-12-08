// 사진 저장소 시험(U24): 임시 data 폴더, 가짜 그림 바이트(형식 머리만 맞춘 것).
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { beforeEach, describe, expect, it } from "vitest";
import { migrate } from "../db/db.ts";
import { Repo } from "../db/repo.ts";
import { PhotoError, photoSize, PhotoStore, sniffPhoto } from "./store.ts";
import { fakeJpeg, fakePng } from "./test-images.ts";


let dir: string;
let repo: Repo;
let store: PhotoStore;
const known = new Set(["ledger:1", "meal:2"]);

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "otto-photos-"));
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  migrate(db);
  repo = new Repo(db);
  store = new PhotoStore({
    repo,
    dataDir: dir,
    lookup: (kind, id) => (!["ledger", "meal", "diary"].includes(kind) ? "unknown_app" : known.has(`${kind}:${id}`) ? "ok" : "not_found"),
  });
});

const files = (): string[] => {
  const out: string[] = [];
  const walk = (d: string) => {
    if (!existsSync(d)) return;
    for (const n of readdirSync(d, { withFileTypes: true })) n.isDirectory() ? walk(path.join(d, n.name)) : out.push(path.relative(store.root, path.join(d, n.name)));
  };
  walk(store.root);
  return out;
};

describe("사진 형식", () => {
  it("바이트 머리로 형식·크기를 읽는다", () => {
    expect(sniffPhoto(fakePng(3, 2))).toBe("png");
    expect(sniffPhoto(fakeJpeg(640, 480))).toBe("jpg");
    expect(sniffPhoto(Buffer.from("GIF89a\x02\x00\x03\x00", "latin1"))).toBe("gif");
    expect(sniffPhoto(Buffer.concat([Buffer.from("RIFF\0\0\0\0WEBP", "latin1")]))).toBe("webp");
    expect(sniffPhoto(Buffer.from("\0\0\0\x18ftypheic\0\0\0\0", "latin1"))).toBe("heic");
    expect(sniffPhoto(Buffer.from("<html>"))).toBeNull();
    expect(photoSize(fakePng(3, 2), "png")).toEqual({ width: 3, height: 2 });
    expect(photoSize(fakeJpeg(640, 480), "jpg")).toEqual({ width: 640, height: 480 });
  });
});

describe("사진 저장소", () => {
  it("data/photos/YYYY/MM/<sha256>.<ext> 에 쓰고 메타 줄을 남긴다", () => {
    const { photo, created } = store.add({ bytes: fakePng(30, 20), takenAt: "2026-11-03T09:00:00+09:00", caption: "가짜 캡션" });
    expect(created).toBe(true);
    expect(photo.path).toMatch(/^2026\/11\/[0-9a-f]{64}\.png$/);
    expect(photo).toMatchObject({ ext: "png", mime: "image/png", width: 30, height: 20, caption: "가짜 캡션", recordKind: null });
    expect(files()).toEqual([photo.path]);
    expect(store.readFile(photo.path).bytes.equals(fakePng(30, 20))).toBe(true);
    expect(repo.listAudit().find((a) => a.action === "photos.added")!.detail).not.toHaveProperty("caption");
  });

  it("같은 사진을 두 번 올리면 파일·줄이 하나다", () => {
    const a = store.add({ bytes: fakeJpeg(10, 10, "같음"), takenAt: "2026-12-01" });
    const b = store.add({ bytes: fakeJpeg(10, 10, "같음"), takenAt: "2025-01-01" });
    expect(b.created).toBe(false);
    expect(b.photo.id).toBe(a.photo.id);
    expect(store.list()).toHaveLength(1);
    expect(files()).toHaveLength(1);
    // 다른 바이트는 따로
    store.add({ bytes: fakeJpeg(10, 10, "다름"), takenAt: "2026-12-01" });
    expect(store.list()).toHaveLength(2);
    expect(files()).toHaveLength(2);
  });

  it("같은 ext_id 두 번 = 한 줄, 빈 ext_id 는 NULL", () => {
    const a = store.add({ bytes: fakePng(1, 1, "x") }, { extId: "drive-file-1" });
    const b = store.add({ bytes: fakePng(1, 1, "x") }, { extId: "drive-file-1" });
    expect(b.photo.id).toBe(a.photo.id);
    expect(store.getByExtId(" drive-file-1 ")!.id).toBe(a.photo.id);
    expect(store.add({ bytes: fakePng(1, 1, "y") }, { extId: "" }).photo.extId).toBeNull();
  });

  it("가계부 줄에 붙이면 record_kind=ledger·record_id 로 찾힌다, 없는 앱·줄은 거절, 떼기", () => {
    const { photo } = store.add({ bytes: fakePng(2, 2, "영수증") });
    store.attach(photo.id, "ledger", 1);
    expect(store.list({ recordKind: "ledger", recordId: 1 }).map((p) => p.id)).toEqual([photo.id]);
    expect(store.list({ recordKind: "ledger", recordId: 2 })).toEqual([]);
    const row = repo.db.prepare("SELECT record_kind, record_id FROM rec_photos WHERE id = ?").get(photo.id);
    expect(row).toEqual({ record_kind: "ledger", record_id: 1 });
    expect(() => store.attach(photo.id, "todo", 1)).toThrow(PhotoError);
    expect(() => store.attach(photo.id, "ledger", 99)).toThrow(PhotoError);
    store.update(photo.id, { recordKind: null, recordId: null });
    expect(store.list({ recordKind: "ledger" })).toEqual([]);
    // 올릴 때 바로 붙이기
    const m = store.add({ bytes: fakePng(2, 2, "식사"), recordKind: "meal", recordId: 2 });
    expect(m.photo).toMatchObject({ recordKind: "meal", recordId: 2 });
  });

  it("형식이 아니면 unsupported, 빈 파일·틀린 찍은 때는 invalid", () => {
    expect(() => store.add({ bytes: Buffer.from("#!/bin/sh\necho") })).toThrow(expect.objectContaining({ code: "unsupported" }));
    expect(() => store.add({ bytes: Buffer.alloc(0) })).toThrow(expect.objectContaining({ code: "invalid" }));
    expect(() => store.add({ bytes: fakePng(1, 1), takenAt: "어제" })).toThrow(expect.objectContaining({ code: "invalid" }));
    expect(files()).toEqual([]);
  });

  it("경로 탈출을 막는다 — 모양 밖·.. ·심볼릭 링크", () => {
    for (const bad of ["../../etc/passwd", "2026/11/../../../etc", "/etc/passwd", "2026/11/abc.png", "2026/13/" + "a".repeat(64) + ".png", "2026/11/" + "a".repeat(64) + ".exe", "2026\\11\\x", "2026/11/" + "a".repeat(64) + ".png\0"]) {
      expect(() => store.resolvePath(bad), bad).toThrow(expect.objectContaining({ code: "bad_path" }));
    }
    // photos 안 자리에 바깥을 가리키는 링크를 두어도 읽지 않는다
    const outside = path.join(dir, "secret.png");
    writeFileSync(outside, fakePng(1, 1, "밖"));
    const name = `${"b".repeat(64)}.png`;
    mkdirSync(path.join(store.root, "2026", "10"), { recursive: true });
    symlinkSync(outside, path.join(store.root, "2026", "10", name));
    expect(() => store.readFile(`2026/10/${name}`)).toThrow(expect.objectContaining({ code: "bad_path" }));
    expect(() => store.readFile(`2026/09/${name}`)).toThrow(expect.objectContaining({ code: "not_found" }));
  });

  it("지우면 줄과 파일이 함께 사라지고, 파일만 사라진 줄은 다시 올릴 때 채운다", () => {
    const { photo } = store.add({ bytes: fakePng(4, 4, "z") });
    rmSync(path.join(store.root, photo.path));
    store.add({ bytes: fakePng(4, 4, "z") });
    expect(files()).toEqual([photo.path]);
    expect(store.delete(photo.id)).toBe(true);
    expect(files()).toEqual([]);
    expect(store.delete(photo.id)).toBe(false);
  });
});
