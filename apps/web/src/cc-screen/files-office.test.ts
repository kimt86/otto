// 파일 탭 xlsx·docx 풀기(O-24, 명세 4.2) — 합성 zip 만. zip 은 시험 안에서 node:zlib deflateRawSync 로 만든다.
import { deflateRawSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { fmtShape, formatNumber, numText, OfficeError, parseDocx, parseXlsx, parseXml, serialToText, zipEntries } from "./files-office.ts";

/** 작은 zip 만들기(stored 와 deflate 를 번갈아) */
function zip(files: Record<string, string>): ArrayBuffer {
  const enc = new TextEncoder();
  const locals: Uint8Array[] = [];
  const centrals: Uint8Array[] = [];
  let off = 0;
  Object.entries(files).forEach(([name, text], k) => {
    const raw = enc.encode(text);
    const method = k % 2 === 0 ? 8 : 0;
    const data = method === 8 ? new Uint8Array(deflateRawSync(raw)) : raw;
    const nm = enc.encode(name);
    const lh = new Uint8Array(30 + nm.length);
    const lv = new DataView(lh.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(8, method, true);
    lv.setUint32(18, data.length, true);
    lv.setUint32(22, raw.length, true);
    lv.setUint16(26, nm.length, true);
    lh.set(nm, 30);
    const ch = new Uint8Array(46 + nm.length);
    const cv = new DataView(ch.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(10, method, true);
    cv.setUint32(20, data.length, true);
    cv.setUint32(24, raw.length, true);
    cv.setUint16(28, nm.length, true);
    cv.setUint32(42, off, true);
    ch.set(nm, 46);
    locals.push(lh, data);
    centrals.push(ch);
    off += lh.length + data.length;
  });
  const cdSize = centrals.reduce((a, b) => a + b.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, centrals.length, true);
  ev.setUint16(10, centrals.length, true);
  ev.setUint32(12, cdSize, true);
  ev.setUint32(16, off, true);
  const all = [...locals, ...centrals, eocd];
  const out = new Uint8Array(all.reduce((a, b) => a + b.length, 0));
  let at = 0;
  for (const a of all) {
    out.set(a, at);
    at += a.length;
  }
  return out.buffer;
}

const NS = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
function xlsx(o: { sheets: { name: string; xml: string }[]; shared?: string[]; d1904?: boolean; styles?: string }): ArrayBuffer {
  const files: Record<string, string> = {
    "xl/workbook.xml": `<?xml version="1.0"?><workbook ${NS}>${o.d1904 ? '<workbookPr date1904="1"/>' : "<workbookPr/>"}<sheets>${o.sheets.map((s, i) => `<sheet name="${s.name}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets></workbook>`,
    "xl/_rels/workbook.xml.rels": `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${o.sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="ws" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}</Relationships>`,
  };
  o.sheets.forEach((s, i) => (files[`xl/worksheets/sheet${i + 1}.xml`] = `<worksheet ${NS}><sheetData>${s.xml}</sheetData></worksheet>`));
  if (o.shared) files["xl/sharedStrings.xml"] = `<sst ${NS}>${o.shared.map((t) => `<si><t>${t}</t></si>`).join("")}<si><r><t>굵</t></r><r><t>은 글</t></r><rPh><t>소리</t></rPh></si></sst>`;
  if (o.styles) files["xl/styles.xml"] = o.styles;
  return zip(files);
}
const STYLES = `<styleSheet ${NS}><numFmts count="2"><numFmt numFmtId="164" formatCode="yyyy&quot;년&quot; m&quot;월&quot; d&quot;일&quot;"/><numFmt numFmtId="165" formatCode="#,##0.0"/></numFmts>
<cellXfs count="7"><xf numFmtId="0"/><xf numFmtId="14"/><xf numFmtId="9"/><xf numFmtId="10"/><xf numFmtId="22"/><xf numFmtId="164"/><xf numFmtId="165"/><xf numFmtId="20"/></cellXfs></styleSheet>`;

describe("xlsx", () => {
  it("공유 문자열·인라인·참거짓·서식(날짜·백분율·천 단위·시간)", async () => {
    const x = await parseXlsx(
      xlsx({
        shared: ["이름", "값 &amp; 더"],
        styles: STYLES,
        sheets: [
          {
            name: "첫 시트",
            xml:
              '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="s"><v>2</v></c></row>' +
              '<row r="2"><c r="A2" s="1"><v>45000</v></c><c r="B2" s="2"><v>0.25</v></c><c r="C2" s="3"><v>0.1234</v></c><c r="D2" s="4"><v>45000.5</v></c></row>' +
              '<row r="4"><c r="A4" s="5"><v>45000</v></c><c r="B4" s="6"><v>1234567.891</v></c><c r="C4" t="b"><v>1</v></c><c r="E4" t="inlineStr"><is><t>인라인</t></is></c><c r="F4" s="7"><v>0.75</v></c></row>' +
              '<row r="5"><c r="A5"><v>0.1</v></c><c r="B5" t="str"><v>식 결과</v></c></row>',
          },
        ],
      }),
    );
    const r = x.sheets[0]!.rows;
    expect(x.sheets[0]!.name).toBe("첫 시트");
    expect(r[0]).toEqual(["이름", "값 & 더", "굵은 글"]);
    expect(r[1]).toEqual(["2023-03-15", "25%", "12.34%", "2023-03-15 12:00"]);
    expect(r[2]).toEqual([]);
    expect(r[3]).toEqual(["2023-03-15", "1,234,567.9", "TRUE", "", "인라인", "18:00"]);
    expect(r[4]).toEqual(["0.1", "식 결과"]);
  });

  it("1904 날짜 체계", async () => {
    const x = await parseXlsx(xlsx({ d1904: true, styles: STYLES, sheets: [{ name: "S", xml: '<row r="1"><c r="A1" s="1"><v>0</v></c><c r="B1" s="1"><v>43538</v></c></row>' }] }));
    expect(x.sheets[0]!.rows[0]).toEqual(["1904-01-01", "2023-03-15"]);
  });

  it("2,000행 × 100열에서 자르고 truncated", async () => {
    let xml = "";
    for (let i = 1; i <= 2003; i++) xml += `<row r="${i}"><c r="A${i}"><v>${i}</v></c></row>`;
    xml += '<row r="2"><c r="CW2"><v>1</v></c></row>';
    const x = await parseXlsx(xlsx({ sheets: [{ name: "긴", xml }, { name: "넓은", xml: '<row r="1"><c r="CV1"><v>1</v></c><c r="CW1"><v>2</v></c></row>' }] }));
    expect(x.sheets[0]!.rows).toHaveLength(2000);
    expect(x.sheets[0]!.truncated).toBe(true);
    expect(x.sheets[1]!.rows[0]).toHaveLength(100); // CV = 100번째 열
    expect(x.sheets[1]!.truncated).toBe(true);
  });

  it("서식 꼴·날짜 일련번호", () => {
    expect(fmtShape("General")).toEqual({ t: "general" });
    expect(fmtShape("0.0%")).toEqual({ t: "percent", dp: 1 });
    expect(fmtShape('[$-412]yyyy"년" mm"월"')).toMatchObject({ t: "date", date: true, time: false });
    expect(fmtShape("h:mm:ss AM/PM")).toEqual({ t: "date", date: false, time: true, secs: true });
    expect(fmtShape("mm:ss.0")).toMatchObject({ t: "date", time: true });
    expect(fmtShape("#,##0.00;[Red]-#,##0.00")).toEqual({ t: "number", dp: 2, group: true });
    expect(serialToText(1, { date: true, time: false, secs: false }, false)).toBe("1900-01-01");
    expect(serialToText(60, { date: true, time: false, secs: false }, false)).toBe("1900-02-29");
    expect(serialToText(61, { date: true, time: false, secs: false }, false)).toBe("1900-03-01");
    expect(formatNumber(0.1 + 0.2, "General", false)).toBe("0.3");
    expect(formatNumber(-1234.5, "#,##0.00", false)).toBe("-1,234.50");
  });

  it("zip 이 아니면 OfficeError", async () => {
    await expect(parseXlsx(new TextEncoder().encode("그냥 글").buffer)).rejects.toBeInstanceOf(OfficeError);
    expect(() => zipEntries(new ArrayBuffer(10))).toThrow(OfficeError);
    await expect(parseXlsx(zip({ "a.txt": "x" }))).rejects.toThrow(/workbook/);
  });
});

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
const p = (text: string, ppr = "") => `<w:p>${ppr ? `<w:pPr>${ppr}</w:pPr>` : ""}<w:r><w:t xml:space="preserve">${text}</w:t></w:r></w:p>`;
const num = (id: number, lvl = 0) => `<w:numPr><w:ilvl w:val="${lvl}"/><w:numId w:val="${id}"/></w:numPr>`;
function docx(body: string): ArrayBuffer {
  return zip({
    "word/document.xml": `<w:document ${W}><w:body>${body}<w:sectPr/></w:body></w:document>`,
    "word/styles.xml": `<w:styles ${W}><w:style w:styleId="Heading1"><w:name w:val="heading 1"/><w:pPr><w:outlineLvl w:val="0"/></w:pPr></w:style><w:style w:styleId="a3"><w:name w:val="제목 2"/></w:style><w:style w:styleId="ListPara"><w:name w:val="List Paragraph"/><w:pPr>${num(3)}</w:pPr></w:style></w:styles>`,
    "word/numbering.xml": `<w:numbering ${W}>
      <w:abstractNum w:abstractNumId="10"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%1."/></w:lvl><w:lvl w:ilvl="1"><w:start w:val="1"/><w:numFmt w:val="ganada"/><w:lvlText w:val="%2."/></w:lvl><w:lvl w:ilvl="2"><w:start w:val="1"/><w:numFmt w:val="lowerRoman"/><w:lvlText w:val="%3)"/></w:lvl></w:abstractNum>
      <w:abstractNum w:abstractNumId="11"><w:lvl w:ilvl="0"><w:numFmt w:val="bullet"/><w:lvlText w:val="·"/></w:lvl></w:abstractNum>
      <w:abstractNum w:abstractNumId="12"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="upperLetter"/><w:lvlText w:val="%1."/></w:lvl></w:abstractNum>
      <w:num w:numId="1"><w:abstractNumId w:val="10"/></w:num><w:num w:numId="2"><w:abstractNumId w:val="11"/></w:num><w:num w:numId="3"><w:abstractNumId w:val="12"/><w:lvlOverride w:ilvl="0"><w:startOverride w:val="3"/></w:lvlOverride></w:num>
    </w:numbering>`,
  });
}

describe("docx", () => {
  it("제목·번호 목록(1. 가. i))·글머리·스타일 번호·표·자리 표시", async () => {
    const blocks = await parseDocx(
      docx(
        p("큰 제목", '<w:pStyle w:val="Heading1"/>') +
          p("둘째 제목", '<w:pStyle w:val="a3"/>') +
          p("하나", num(1)) +
          p("가 항목", num(1, 1)) +
          p("나 항목", num(1, 1)) +
          p("로마", num(1, 2)) +
          p("둘", num(1)) +
          p("다시 가", num(1, 1)) +
          p("점", num(2)) +
          p("스타일 번호", '<w:pStyle w:val="ListPara"/>') +
          `<w:p><w:r><w:t>그림 앞</w:t></w:r><w:r><w:drawing><a:graphic xmlns:a="x"><c:chart xmlns:c="y"/></a:graphic></w:drawing></w:r></w:p>` +
          `<w:p><w:r><w:pict/></w:r></w:p>` +
          `<w:tbl><w:tr><w:tc>${p("칸1")}</w:tc><w:tc>${p("칸2")}</w:tc></w:tr></w:tbl>` +
          `<w:p><w:r><w:t>지운</w:t></w:r><w:del><w:r><w:delText>없음</w:delText></w:r></w:del><w:r><w:tab/><w:t>&lt;끝&gt;</w:t></w:r></w:p>`,
      ),
    );
    expect(blocks).toEqual([
      { kind: "heading", level: 1, text: "큰 제목" },
      { kind: "heading", level: 2, text: "둘째 제목" },
      { kind: "para", text: "하나", list: { level: 0, label: "1." } },
      { kind: "para", text: "가 항목", list: { level: 1, label: "가." } },
      { kind: "para", text: "나 항목", list: { level: 1, label: "나." } },
      { kind: "para", text: "로마", list: { level: 2, label: "i)" } },
      { kind: "para", text: "둘", list: { level: 0, label: "2." } },
      { kind: "para", text: "다시 가", list: { level: 1, label: "가." } },
      { kind: "para", text: "점", list: { level: 0, label: "•" } },
      { kind: "para", text: "스타일 번호", list: { level: 0, label: "C." } },
      { kind: "para", text: "그림 앞" },
      { kind: "placeholder", what: "차트" },
      { kind: "placeholder", what: "그림" },
      { kind: "table", rows: [["칸1", "칸2"]] },
      { kind: "para", text: "지운\t<끝>" },
    ]);
  });

  it("번호 글자", () => {
    expect([1, 4, 9, 14].map((n) => numText(n, "lowerRoman"))).toEqual(["i", "iv", "ix", "xiv"]);
    expect([1, 14, 15].map((n) => numText(n, "ganada"))).toEqual(["가", "하", "가"]);
    expect([1, 27].map((n) => numText(n, "upperLetter"))).toEqual(["A", "AA"]);
  });

  it("본문이 없으면 OfficeError", async () => {
    await expect(parseDocx(zip({ "word/x.xml": "<a/>" }))).rejects.toThrow(/document\.xml/);
  });
});

describe("작은 XML 파서", () => {
  it("속성 안 > · 문자 참조 · CDATA · 주석", () => {
    const r = parseXml('<?xml version="1.0"?><!-- 주석 --><a k="x>y &amp; &#x41;"><b>글 &lt;<![CDATA[<날>]]></b><c/></a>');
    const a = r.children[0]!;
    expect(a.attrs.k).toBe("x>y & A");
    expect(a.children.map((c) => c.name)).toEqual(["b", "c"]);
    expect(a.children[0]!.text).toBe("글 <<날>");
  });
  it("닫히지 않으면 OfficeError", () => {
    expect(() => parseXml("<a><b></a>")).toThrow(OfficeError);
    expect(() => parseXml("<a>")).toThrow(OfficeError);
  });
});
