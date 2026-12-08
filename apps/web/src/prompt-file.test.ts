// 입력창 첨부 규칙(사진 + 아무 파일, 계약 6): PDF 알아보기, 한도, 크기·이름 글자, 요청 본문.
import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "./api.ts";
import { attachError, extOf, formatSize, isPdfFile, looksLikePdf, MAX_FILE_BYTES, middleEllipsis, planAttach, promptBody } from "./prompt-file.ts";

const MB = 1024 * 1024;
const f = (name: string, type: string, size = 1000) => ({ name, type, size });

describe("PDF 알아보기(내용 검사는 PDF 만)", () => {
  it("mime 이 application/pdf 이거나 이름이 .pdf", () => {
    expect(isPdfFile(f("a.pdf", "application/pdf"))).toBe(true);
    expect(isPdfFile(f("설계서.PDF", ""))).toBe(true);
    expect(isPdfFile(f("a.pdf", "application/octet-stream"))).toBe(true);
    expect(isPdfFile(f("a", "application/pdf"))).toBe(true);
    expect(isPdfFile(f("a.pdf.zip", ""))).toBe(false);
    expect(isPdfFile(f("a.png", "image/png"))).toBe(false);
    expect(isPdfFile(f("a.docx", ""))).toBe(false);
  });
  it("PDF 머리(%PDF-)", () => {
    expect(looksLikePdf(btoa("%PDF-1.7 binary"))).toBe(true);
    expect(looksLikePdf(Buffer.from("# 메모").toString("base64"))).toBe(false);
  });
  it("확장자 꼬리표", () => {
    expect(extOf("메모.md")).toBe("MD");
    expect(extOf("묶음.tar.gz")).toBe("GZ");
    expect(extOf("Makefile")).toBe("파일");
  });
});

describe("한도(계약 6: 아무 파일 3개·하나 25MB·합 30MB, 사진 4장)", () => {
  const none = { images: 0, fileBytes: [] as number[] };
  it("사진과 파일을 나눈다 — 파일은 종류를 가리지 않는다(.md·.zip·.docx)", () => {
    const p = planAttach([f("a.png", "image/png"), f("b.pdf", "application/pdf"), f("c.docx", "application/vnd.openxmlformats"), f("d.md", "")], {
      images: 0,
      fileBytes: [],
    });
    expect(p.images.map((x) => x.name)).toEqual(["a.png"]);
    expect(p.files.map((x) => x.name)).toEqual(["b.pdf", "c.docx", "d.md"]);
    expect(p.error).toBeNull();
  });
  it("빈 파일은 빼고 까닭", () => {
    const p = planAttach([f("빈.txt", "text/plain", 0), f("a.zip", "application/zip")], none);
    expect(p.files.map((x) => x.name)).toEqual(["a.zip"]);
    expect(p.error).toContain("빈 파일");
  });
  it("파일 하나 25MB 넘으면 빼고 까닭", () => {
    const p = planAttach([f("큰.zip", "application/zip", MAX_FILE_BYTES + 1), f("작은.pdf", "application/pdf")], none);
    expect(p.files.map((x) => x.name)).toEqual(["작은.pdf"]);
    expect(p.error).toContain("25MB");
    expect(planAttach([f("딱.bin", "", MAX_FILE_BYTES)], none).error).toBeNull();
  });
  it("파일은 3개까지(이미 붙인 것 포함), 합계 30MB 까지", () => {
    const four = planAttach([1, 2, 3, 4].map((i) => f(`${i}.md`, "text/markdown")), none);
    expect(four.files).toHaveLength(3);
    expect(four.error).toContain("3개까지");
    const more = planAttach([f("x.pdf", "application/pdf")], { images: 0, fileBytes: [1, 1, 1] });
    expect(more.files).toHaveLength(0);
    expect(more.error).toContain("3개까지");
    const total = planAttach([f("a.pdf", "application/pdf", 20 * MB), f("b.zip", "application/zip", 11 * MB)], none);
    expect(total.files.map((x) => x.name)).toEqual(["a.pdf"]);
    expect(total.error).toContain("30MB");
  });
  it("사진 4장 한도는 그대로이고, 파일과 같이 붙일 수 있다", () => {
    const p = planAttach([f("a.pdf", "application/pdf"), ...[1, 2, 3].map((i) => f(`${i}.jpg`, "image/jpeg"))], { images: 2, fileBytes: [] });
    expect(p.images).toHaveLength(2);
    expect(p.files).toHaveLength(1);
    expect(p.error).toContain("4장까지");
  });
  it("보내기 직전 검사", () => {
    expect(attachError(4, [MB, MB, MB])).toBeNull();
    expect(attachError(5, [])).toContain("4장");
    expect(attachError(0, [1, 1, 1, 1])).toContain("3개");
    expect(attachError(0, [MAX_FILE_BYTES + 1])).toContain("25MB");
    expect(attachError(0, [15 * MB, 15 * MB + 1])).toContain("30MB");
  });
});

describe("칩 글자", () => {
  it("크기: 2.3MB · 340KB · 512B", () => {
    expect(formatSize(2.3 * MB)).toBe("2.3MB");
    expect(formatSize(25 * MB)).toBe("25MB");
    expect(formatSize(340 * 1024)).toBe("340KB");
    expect(formatSize(512)).toBe("512B");
  });
  it("긴 이름은 가운데를 줄여 확장자가 보이게", () => {
    expect(middleEllipsis("짧은.pdf")).toBe("짧은.pdf");
    const long = "모모 Claude Code 화면 입력창 PDF 첨부 상세 설계서 최종본 v3.pdf";
    const short = middleEllipsis(long);
    expect(Array.from(short)).toHaveLength(28);
    expect(short).toContain("…");
    expect(short.startsWith("모모 Claude")).toBe(true);
    expect(short.endsWith("v3.pdf")).toBe(true);
  });
});

describe("요청 본문", () => {
  afterEach(() => vi.unstubAllGlobals());
  const pdf = { mime: "application/pdf" as const, name: "a.pdf", data: "JVBERi0=" };

  it("파일이 없으면 files 필드가 없다", () => {
    expect(promptBody("x", [], [])).toEqual({ text: "x", images: [] });
    expect(promptBody("x", [], [])).not.toHaveProperty("files");
    expect(promptBody("", [], [pdf])).toEqual({ text: "", images: [], files: [pdf] });
  });

  it("api.ccPrompt 가 실제로 보내는 본문", async () => {
    const bodies: unknown[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: RequestInit) => {
        bodies.push(JSON.parse(String(init.body)));
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }),
    );
    await api.ccPrompt("mbp", "s1", "글만");
    await api.ccPrompt("mbp", "s1", "설계대로", [], [pdf]);
    expect(bodies[0]).toEqual({ text: "글만", images: [] });
    expect(bodies[0]).not.toHaveProperty("files");
    expect(bodies[1]).toEqual({ text: "설계대로", images: [], files: [pdf] });
  });
});
