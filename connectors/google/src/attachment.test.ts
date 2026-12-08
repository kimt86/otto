// 메일 첨부 읽기: 시험용으로 만든 xlsx·암호 zip(우리 구현 + 시스템 zip -P 로 만든 것)으로 읽기·틀린 비번·큰 파일·경로 탈출·이어 읽기.
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { crc32, deflateRawSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { CHUNK_CHARS, describeAttachment, downloadAttachment, page } from "./attachment.ts";
import type { GoogleApi } from "./http.ts";
import { readXlsx, serialToDate } from "./xlsx.ts";
import { listZip, readEntry, unsafeName, ZipError, ZipPasswordError, zipCryptoEncrypt } from "./zip.ts";

const PW = "test-pw-0427";

/** 작은 zip 만들기(시험용). password 면 ZipCrypto(확인 바이트 = CRC 위 바이트) */
function makeZip(files: { name: string; data: Buffer; store?: boolean; fakeSize?: number }[], password?: string): Buffer {
  const locals: Buffer[] = [];
  const cens: Buffer[] = [];
  let off = 0;
  for (const f of files) {
    const crc = crc32(f.data) >>> 0;
    const method = f.store ? 0 : 8;
    let body = f.store ? f.data : deflateRawSync(f.data);
    if (password) body = zipCryptoEncrypt(body, password, crc >>> 24);
    const name = Buffer.from(f.name, "utf8");
    const flags = 0x800 | (password ? 1 : 0);
    const size = f.fakeSize ?? f.data.length;
    const loc = Buffer.alloc(30);
    loc.writeUInt32LE(0x04034b50, 0);
    loc.writeUInt16LE(20, 4);
    loc.writeUInt16LE(flags, 6);
    loc.writeUInt16LE(method, 8);
    loc.writeUInt32LE(crc, 14);
    loc.writeUInt32LE(body.length, 18);
    loc.writeUInt32LE(size, 22);
    loc.writeUInt16LE(name.length, 26);
    const cen = Buffer.alloc(46);
    cen.writeUInt32LE(0x02014b50, 0);
    cen.writeUInt16LE(20, 4);
    cen.writeUInt16LE(20, 6);
    cen.writeUInt16LE(flags, 8);
    cen.writeUInt16LE(method, 10);
    cen.writeUInt32LE(crc, 16);
    cen.writeUInt32LE(body.length, 20);
    cen.writeUInt32LE(size, 24);
    cen.writeUInt16LE(name.length, 28);
    cen.writeUInt32LE(off, 42);
    locals.push(loc, name, body);
    cens.push(cen, name);
    off += 30 + name.length + body.length;
  }
  const cd = Buffer.concat(cens);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(files.length, 8);
  eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(cd.length, 12);
  eocd.writeUInt32LE(off, 16);
  return Buffer.concat([...locals, cd, eocd]);
}

const x = (s: string) => Buffer.from(s, "utf8");
/** 거래내역 꼴 시험 xlsx: 공유 문자열·인라인 글·날짜 서식(기본 14·직접 만든 yyyy-mm-dd hh:mm)·숫자·쉼표/따옴표 글, 시트 둘 */
function makeXlsx(rows = 3): Buffer {
  const shared = ["날짜", "내용", "금액", "편의점", '카페 "커피", 라떼'];
  const row = (r: number, cells: string) => `<row r="${r}">${cells}</row>`;
  const data = [row(1, `<c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="s"><v>2</v></c>`)];
  for (let i = 0; i < rows; i++) {
    const r = i + 2;
    data.push(
      row(r, `<c r="A${r}" s="1"><v>${45957 + i + 0.5}</v></c><c r="B${r}" t="s"><v>${i % 2 ? 4 : 3}</v></c><c r="C${r}"><v>${-(1000 + i)}</v></c>`),
    );
  }
  data.push(row(rows + 3, `<c r="B${rows + 3}" t="inlineStr"><is><t>합계 &amp; 메모</t></is></c><c r="D${rows + 3}" s="2"><v>45958</v></c>`));
  const files = [
    { name: "[Content_Types].xml", data: x("<Types/>") },
    {
      name: "xl/workbook.xml",
      data: x(`<workbook xmlns:r="r"><sheets><sheet name="가계부" sheetId="1" r:id="rId1"/><sheet name="요약" sheetId="2" r:id="rId2"/></sheets></workbook>`),
    },
    {
      name: "xl/_rels/workbook.xml.rels",
      data: x(`<Relationships><Relationship Id="rId1" Type="ws" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="ws" Target="worksheets/sheet2.xml"/></Relationships>`),
    },
    { name: "xl/sharedStrings.xml", data: x(`<sst>${shared.map((s) => `<si><t>${s.replace(/&/g, "&amp;").replace(/"/g, "&quot;")}</t></si>`).join("")}</sst>`) },
    {
      name: "xl/styles.xml",
      data: x(`<styleSheet><numFmts><numFmt numFmtId="164" formatCode="yyyy\\-mm\\-dd hh:mm"/></numFmts><cellXfs><xf numFmtId="0"/><xf numFmtId="164"/><xf numFmtId="14"/></cellXfs></styleSheet>`),
    },
    { name: "xl/worksheets/sheet1.xml", data: x(`<worksheet><sheetData>${data.join("")}</sheetData></worksheet>`) },
    { name: "xl/worksheets/sheet2.xml", data: x(`<worksheet><sheetData><row r="1"><c r="A1" t="str"><v>총</v></c><c r="B1" t="b"><v>1</v></c></row></sheetData></worksheet>`) },
  ];
  return makeZip(files);
}

describe("xlsx", () => {
  it("시트 이름·순서, 공유·인라인 글, 날짜 서식, 숫자, 빈 칸", () => {
    const [a, b] = readXlsx(makeXlsx());
    expect(a!.name).toBe("가계부");
    expect(a!.rows[0]).toEqual(["날짜", "내용", "금액"]);
    expect(a!.rows[1]).toEqual(["2025-10-27 12:00:00", "편의점", "-1000"]);
    expect(a!.rows[2]![1]).toBe('카페 "커피", 라떼');
    expect(a!.rows[4]).toEqual([]);
    expect(a!.rows[5]).toEqual(["", "합계 & 메모", "", "2025-10-28"]);
    expect(b).toEqual({ name: "요약", rows: [["총", "TRUE"]] });
    expect(serialToDate(45957)).toBe("2025-10-27");
    expect(serialToDate(45957.75)).toBe("2025-10-27 18:00:00");
  });
});

describe("암호 zip → xlsx 읽기", () => {
  const xlsx = makeXlsx();
  const zip = makeZip([{ name: "2025-10-27~2026-10-27.xlsx", data: xlsx }], PW);
  const file = { name: "김가나님_내역.zip", data: zip };

  it("맞는 비밀번호: zip 안 목록 → 시트 목록 → CSV(쉼표·따옴표는 감쌈)", () => {
    const out = describeAttachment(file, { password: PW });
    expect(out).toContain("zip 안 파일 1개: 2025-10-27~2026-10-27.xlsx(");
    expect(out).toContain("시트 2개: 1. 가계부(6줄), 2. 요약(1줄)");
    expect(out).toContain("읽은 시트: 가계부");
    expect(out).toContain("2025-10-27 12:00:00,편의점,-1000");
    expect(out).toContain('2025-10-28 12:00:00,"카페 ""커피"", 라떼",-1001');
    expect(out).toContain("(끝)");
    expect(describeAttachment(file, { password: PW, sheet: "2" })).toContain("총,TRUE");
  });

  it("틀린 비밀번호·비밀번호 없음은 오류, 오류 글에 비밀번호가 없다", () => {
    for (const pw of ["wrong", "test-pw-0428", "x".repeat(50)]) {
      let err: unknown;
      try {
        describeAttachment(file, { password: pw });
      } catch (e) {
        err = e;
      }
      expect(err).toBeInstanceOf(ZipPasswordError);
      expect((err as Error).message).toBe("비밀번호가 틀렸습니다");
      expect((err as Error).message).not.toContain(pw);
    }
    expect(() => describeAttachment(file, {})).toThrow(/password 를 주세요/);
  });

  it("시스템 zip -P(Info-ZIP, 다른 구현)로 잠근 것도 같은 결과", () => {
    if (!existsSync("/usr/bin/zip")) return;
    const dir = mkdtempSync(path.join(tmpdir(), "otto-zip-"));
    try {
      writeFileSync(path.join(dir, "a.xlsx"), xlsx);
      execFileSync("/usr/bin/zip", ["-q", "-P", PW, "out.zip", "a.xlsx"], { cwd: dir });
      const real = { name: "out.zip", data: readFileSync(path.join(dir, "out.zip")) };
      expect(describeAttachment(real, { password: PW })).toContain("2025-10-27 12:00:00,편의점,-1000");
      expect(() => describeAttachment(real, { password: "wrong" })).toThrow(ZipPasswordError);
      // 데이터 기술자(비트 3)를 쓰는 흐름 모드(stdin)
      const streamed = execFileSync("/usr/bin/zip", ["-q", "-P", PW, "-", "-"], { input: xlsx });
      const e = listZip(streamed)[0]!;
      expect(e.flags & 8).toBe(8);
      expect(readXlsx(readEntry(streamed, e, PW))[0]!.rows[1]![1]).toBe("편의점");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("거절: 큰 파일·zip 폭탄·경로 탈출·모르는 형식", () => {
  it("한 파일 상한·전체 상한·항목 수", () => {
    const z = makeZip([{ name: "a.csv", data: Buffer.alloc(5000, 0x41) }]);
    expect(() => listZip(z, { maxEntries: 10, maxEntryBytes: 4000, maxTotalBytes: 1e9, maxRatio: 1e9 })).toThrow(/너무 큽니다/);
    expect(() => listZip(z, { maxEntries: 0, maxEntryBytes: 1e9, maxTotalBytes: 1e9, maxRatio: 1e9 })).toThrow(/너무 많습니다/);
  });
  it("압축률이 비정상(2MB 0바이트 → 몇 KB)이면 zip 폭탄으로 거절", () => {
    const bomb = makeZip([{ name: "a.csv", data: Buffer.alloc(2_000_000) }]);
    expect(() => describeAttachment({ name: "b.zip", data: bomb }, {})).toThrow(/zip 폭탄/);
  });
  it("목록이 작게 속인 크기보다 더 풀리면 멈춘다(maxOutputLength)", () => {
    const lie = makeZip([{ name: "a.csv", data: Buffer.alloc(50_000, 0x41), fakeSize: 100 }]);
    expect(() => describeAttachment({ name: "b.zip", data: lie }, {})).toThrow(ZipError);
  });
  it("../·절대 경로·드라이브 문자 이름", () => {
    for (const n of ["../evil.csv", "a/../../b.csv", "/etc/passwd", "C:/x.csv", "a\\..\\b.csv"]) expect(unsafeName(n)).toBe(true);
    expect(unsafeName("폴더/2025.xlsx")).toBe(false);
    expect(() => listZip(makeZip([{ name: "../evil.csv", data: x("a") }]))).toThrow(/폴더 밖/);
  });
  it("엑셀 자체 암호(CFB)·모르는 형식", () => {
    const cfb = Buffer.from("d0cf11e0a1b11ae1" + "00".repeat(32), "hex");
    expect(() => describeAttachment({ name: "a.xlsx", data: cfb }, {})).toThrow(/엑셀 파일 자체에 암호/);
    expect(() => describeAttachment({ name: "a.pdf", data: x("%PDF") }, {})).toThrow(/읽지 못합니다/);
  });
  it("첨부가 20MB 를 넘으면 내려받지 않는다", async () => {
    const api = { get: async () => ({ id: "m", threadId: "t", payload: { parts: [{ filename: "big.zip", body: { attachmentId: "A", size: 25_000_000 } }] } }) } as unknown as GoogleApi;
    await expect(downloadAttachment(api, "m", "big.zip")).rejects.toThrow(/너무 큽니다/);
  });
});

describe("내려받기·이어 읽기", () => {
  it("이름으로 첨부를 찾아 base64url 을 푼다, 없으면 있는 첨부 이름을 알려 준다", async () => {
    const calls: string[] = [];
    const api = {
      get: async (url: string) => {
        calls.push(url);
        return url.includes("/attachments/")
          ? { data: Buffer.from("가,1\n나,2\n").toString("base64url") }
          : { id: "m1", threadId: "t", payload: { parts: [{ filename: "본문.txt" }, { filename: "내역.csv", body: { attachmentId: "AT1", size: 12 } }] } };
      },
    } as unknown as GoogleApi;
    const f = await downloadAttachment(api, "m1", "내역.csv");
    expect(calls[1]).toContain("/messages/m1/attachments/AT1");
    expect(describeAttachment(f, {})).toContain("가,1\n나,2");
    await expect(downloadAttachment(api, "m1", "없음.zip")).rejects.toThrow(/이 메일의 첨부: 내역.csv/);
  });
  it("글자 상한을 넘으면 다음 offset 을 알려 주고, 그 offset 으로 빈틈·겹침 없이 이어진다", () => {
    const lines = Array.from({ length: 5000 }, (_, i) => `${i},${"가".repeat(20)}`);
    const seen: string[] = [];
    let offset = 0;
    for (let n = 0; n < 50; n++) {
      const out = page(lines, offset);
      const body = out.slice(out.indexOf("<attachment_data>") + 1, out.indexOf("</attachment_data>"));
      expect(body.join("\n").length).toBeLessThanOrEqual(CHUNK_CHARS);
      seen.push(...body);
      const m = /offset=(\d+)/.exec(out[0]!);
      if (!m) break;
      offset = Number(m[1]);
    }
    expect(seen).toEqual(lines);
  });
});
