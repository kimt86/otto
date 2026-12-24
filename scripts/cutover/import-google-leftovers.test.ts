// 나날로그 나머지 가져오기(O-113) 시험 — 가짜 Google 만(실제 Google·Keychain 호출 0)
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openDb } from "../../apps/core/src/db/db.ts";
import type { GoogleGetter } from "./google-records/source.ts";
import { main, sheetToApp, weightNoteWithTables } from "./import-google-leftovers.mjs";

const ID = "FAKE_drive_file_id_0000001";
const LINK = `https://drive.google.com/file/d/${ID}/view`;
const BYTES = new TextEncoder().encode("가짜 동영상");
let dir: string;
let dbPath: string;
let md5: string;

const api = (): GoogleGetter => ({
  async get(url: string, o?: { query?: Record<string, unknown> }) {
    if (url.endsWith("/files")) return { files: [{ id: String(o?.query?.q).includes("투자") ? "S1" : "S2" }] } as never;
    if (url.includes("/values/")) return { values: [["날짜", "값", "ID"], ["2026-01-02", 3.5, "r1"], ["2026-01-03", "", "r2"]] } as never;
    if (o?.query?.alt) return BYTES as never;
    return { id: ID, name: "가짜.MOV", mimeType: "video/quicktime", size: String(BYTES.length), md5Checksum: md5 } as never;
  },
});
const run = (...a: string[]) => main([...(a.includes("--only") ? [] : ["--only", "files,links,sheets"]), ...a, "--db", dbPath, "--data-dir", dir], { api, log: () => {} });
const body = () => {
  const db = openDb(dbPath);
  try {
    return (db.prepare("SELECT body_md FROM rec_diary").get() as { body_md: string }).body_md;
  } finally {
    db.close();
  }
};

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "otto-leftovers-"));
  dbPath = path.join(dir, "otto.db");
  md5 = createHash("md5").update(BYTES).digest("hex");
  const db = openDb(dbPath);
  db.prepare("INSERT INTO rec_diary (date, body_md, created_at, updated_at) VALUES ('2026-01-01', ?, 't', 't')").run(`앞\n\n[🎬 가짜.mov](${LINK})\n\n뒤`);
  db.close();
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

describe("나날로그 나머지 가져오기", () => {
  it("미리 보기는 파일도 본문도 그대로", async () => {
    const r = await run();
    expect([r.files, r.got, r.bodies]).toEqual([1, 0, 0]);
    expect(fs.existsSync(path.join(dir, "attachments"))).toBe(false);
    expect(body()).toContain(LINK);
  });
  it("--apply: 받아서 링크를 바꾸고, 다시 돌려도 늘지 않는다", async () => {
    const r = await run("--apply");
    expect([r.got, r.bodies, r.links]).toEqual([1, 1, 1]);
    const m = /\/api\/attachments\/([0-9a-f]{64}\.mov)\)/.exec(body())!;
    expect(new Uint8Array(fs.readFileSync(path.join(dir, "attachments", m[1]!)))).toEqual(BYTES);
    expect(body()).toMatch(/^앞\n\n\[🎬 가짜\.mov\]\(\/api\/.*\)\n\n뒤$/);
    expect(r.apps.map((a) => [a.sheet, a.otto, a.diff])).toEqual(Array.from({ length: 6 }, () => [2, 2, 0]));
    const again = await run("--apply");
    expect(again.apps.every((a) => a.created === 0 && a.otto === 2)).toBe(true);
  });
  it("md5 가 다르면 본문을 고치지 않는다", async () => {
    md5 = "0".repeat(32);
    await expect(run("--apply", "--only", "files,links")).rejects.toThrow("받지 못한 첨부 1개");
    expect(body()).toContain(LINK);
  });
  it("웨이트 표: 비고 + 본문을 문서 순서로, 사진은 빼고, 표가 없으면 그대로 둔다", () => {
    const text = (s: string) => ({ kind: "text" as const, text: s, style: "NORMAL_TEXT", bullet: false });
    const table = { kind: "locked" as const, label: "표", sig: `t${JSON.stringify(["종목 | 무게", "스쿼트 | 100"])}`, preview: "" };
    const n = weightNoteWithTables("비고", [text("앞"), table, { kind: "image", uri: "", file: "f" }, text("뒤")] as never);
    expect(n).toBe("비고\n\n앞\n\n| 종목 | 무게 |\n| --- | --- |\n| 스쿼트 | 100 |\n\n뒤");
    expect(weightNoteWithTables("비고", [text("앞")] as never)).toBeNull();
    expect(weightNoteWithTables("", [text("벤치프레스: 65kg x 5회 x 5세트")] as never)).toBe("벤치프레스: 65kg x 5회 x 5세트");
  });
  it("시트 칸: 날짜·숫자·글을 가리고 ID 는 줄 표시로", () => {
    const { spec, rows } = sheetToApp([["날짜", "수", "말", "닫음", "ID"], ["2026-01-02", 1, "가", false, "x"]], "Star");
    expect(spec.cols.map((c) => c.kind)).toEqual(["date", "number", "text", "check"]);
    expect(rows).toEqual([{ ext: "x", data: { c1: "2026-01-02", c2: 1, c3: "가", c4: false } }]);
  });
});
