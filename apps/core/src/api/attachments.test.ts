import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { attachmentRoutes, parseRange } from "./attachments.ts";

const A = `${"a".repeat(64)}.mov`;
let dir: string;
beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "otto-attach-"));
  mkdirSync(path.join(dir, "attachments"));
  writeFileSync(path.join(dir, "attachments", A), "0123456789");
  writeFileSync(path.join(dir, "secret"), "x");
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));
const get = (name: string, range?: string, method = "GET") => attachmentRoutes(dir).request(`/attachments/${name}`, { method, headers: range ? { range } : {} });

describe("본문 첨부 읽기(O-113)", () => {
  it("전체는 200, 크기와 크롬이 트는 형식", async () => {
    const r = await get(A);
    expect([r.status, r.headers.get("content-type"), r.headers.get("content-length"), await r.text()]).toEqual([200, "video/mp4", "10", "0123456789"]);
  });
  it("Range 는 206 과 그 구간만(처음·가운데·뒤에서), 넘치면 416", async () => {
    const r = await get(A, "bytes=0-1");
    expect([r.status, r.headers.get("content-range"), await r.text()]).toEqual([206, "bytes 0-1/10", "01"]);
    expect(await (await get(A, "bytes=8-")).text()).toBe("89");
    expect(await (await get(A, "bytes=-3")).text()).toBe("789");
    expect(await (await get(A, "bytes=4-999")).text()).toBe("456789");
    expect((await get(A, "bytes=10-")).status).toBe(416);
    expect(parseRange("bytes=0-1,4-5", 10)).toBeNull();
  });
  it("HEAD 는 몸 없이 크기만", async () => {
    const r = await get(A, undefined, "HEAD");
    expect([r.status, r.headers.get("content-length"), await r.text()]).toEqual([200, "10", ""]);
  });
  it("정한 이름 모양 밖·없는 파일·심볼릭 링크는 내주지 않는다", async () => {
    expect((await get("..%2Fsecret")).status).toBe(400);
    expect((await get("manifest.json")).status).toBe(400);
    expect((await get(`${"b".repeat(64)}.mov`)).status).toBe(404);
    symlinkSync(path.join(dir, "secret"), path.join(dir, "attachments", `${"c".repeat(64)}.pdf`));
    expect((await get(`${"c".repeat(64)}.pdf`)).status).toBe(404);
  });
});
