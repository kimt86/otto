// Google 문서 탭·서식(docs.ts) — 마크다운 → 블록, 블록 → batchUpdate 요청(위치 계산을 글 모형에 적용해 확인), 탭 읽기, 행동(승인 카드).
import { describe, expect, it } from "vitest";
import { googleActions, type WriteAction } from "./actions.ts";
import * as docs from "./docs.ts";
import type { GoogleApi } from "./http.ts";

/**
 * batchUpdate 요청을 글 모형에 차례로 적용한다(탭 하나, 본문만). 표는 Docs 구조 길이대로 자리 글자로:
 * insertTable(R×C) at i → i 에 "\n"(표 앞 빈 문단), 그 뒤 표 시작 "T", 줄마다 "R", 칸마다 "C" + 칸 빈 문단 "\n".
 * updateTextStyle·updateParagraphStyle 은 그때 범위의 글을 적어 둔다(어디에 무엇이 입혀졌는지).
 */
function simulate(reqs: unknown[], initial = "\n") {
  let text = initial;
  const styled: { kind: string; text: string; style: unknown }[] = [];
  const at = (loc: { index: number }) => {
    if (loc.index < 1 || loc.index > text.length) throw new Error(`자리 밖: ${loc.index} (길이 ${text.length})`);
    return loc.index;
  };
  // 본문은 위치 1 부터(0 은 구역 나눔) — 글 모형 앞에 자리 하나
  text = `§${text}`;
  for (const r of reqs as Record<string, any>[]) {
    const [k, v] = Object.entries(r)[0]!;
    if (k === "insertText") {
      const i = at(v.location);
      text = text.slice(0, i) + v.text + text.slice(i);
    } else if (k === "insertTable") {
      const i = at(v.location);
      const table = "T" + Array.from({ length: v.rows }, () => "R" + "C\n".repeat(v.columns)).join("");
      text = text.slice(0, i) + "\n" + table + text.slice(i);
    } else if (k === "deleteContentRange") {
      text = text.slice(0, v.range.startIndex) + text.slice(v.range.endIndex);
    } else if (k === "updateTextStyle" || k === "updateParagraphStyle" || k === "createParagraphBullets") {
      const { startIndex: s, endIndex: e } = v.range;
      if (s < 1 || e > text.length || s >= e) throw new Error(`${k} 범위 밖: ${s}~${e}`);
      styled.push({ kind: k, text: text.slice(s, e), style: v.textStyle ?? v.paragraphStyle ?? v.bulletPreset });
    } else if (k === "updateTableCellStyle") {
      const s = v.tableRange.tableCellLocation.tableStartLocation.index;
      if (text[s] !== "T") throw new Error(`표 시작이 아님: ${s} → ${text[s]}`);
      styled.push({ kind: k, text: "표", style: v.tableCellStyle });
    } else if (k === "pinTableHeaderRows") {
      if (text[v.tableStartLocation.index] !== "T") throw new Error("표 시작이 아님(pin)");
    }
  }
  return { text: text.slice(1), styled };
}

describe("마크다운 → 블록", () => {
  it("제목·부제·제목1~3·글머리·번호·표(머리줄)·구분선·문단(이어진 줄은 한 문단)", () => {
    const b = docs.markdownToBlocks(
      ["#! 나날로그 가이드", "#? 앱별 사용법", "# 시작", "첫 줄", "이어진 줄", "", "- 하나", "- **둘**", "1. 첫째", "2. 둘째", "", "| 이름 | 값 |", "| --- | --- |", "| a | 1 |", "---", "### 끝"].join("\n"),
    );
    expect(b.map((x) => x.type)).toEqual(["title", "subtitle", "heading", "paragraph", "bullets", "bullets", "table", "divider", "heading"]);
    expect(b[3]).toEqual({ type: "paragraph", text: "첫 줄 이어진 줄" });
    expect(b[4]).toEqual({ type: "bullets", items: ["하나", [{ text: "둘", bold: true }]], ordered: false });
    expect(b[5]).toMatchObject({ ordered: true, items: ["첫째", "둘째"] });
    expect(b[6]).toEqual({ type: "table", rows: [["이름", "값"], ["a", "1"]], header: true });
    expect(b[8]).toMatchObject({ level: 3 });
  });
  it("글 안 서식: 굵게·기울임·취소선·링크(http·mailto 만)·고정폭", () => {
    expect(docs.inlineMd("가 **굵게** *기울* ~~취소~~ [링크](https://x.y/z) `code`")).toEqual([
      { text: "가 " },
      { text: "굵게", bold: true },
      { text: " " },
      { text: "기울", italic: true },
      { text: " " },
      { text: "취소", strike: true },
      { text: " " },
      { text: "링크", link: "https://x.y/z" },
      { text: " " },
      { text: "code", font: "Roboto Mono" },
    ]);
    expect(docs.inlineMd("[나쁜](javascript:alert(1))")).toBe("[나쁜](javascript:alert(1))");
    expect(docs.inlineMd("그냥 글")).toBe("그냥 글");
  });
});

describe("블록 → 요청(뒤에서부터 같은 자리에)", () => {
  const blocks: docs.Block[] = [
    { type: "title", text: "가이드", align: "center" },
    { type: "heading", level: 1, text: [{ text: "앱 " }, { text: "모모", bold: true, color: "#5b4cf5" }] },
    { type: "paragraph", text: "본문 글", spaceBelow: 8 },
    { type: "bullets", items: ["하나", "둘"] },
    { type: "divider" },
    { type: "table", rows: [["이름", "값"], ["a", [{ text: "1", italic: true }]]], header: true, headerColor: "#eef0ff" },
    { type: "paragraph", text: [{ text: "링크", link: "https://example.com" }] },
  ];
  const sim = simulate(docs.blocksToRequests(blocks, "t.0", 1));
  it("최종 글 차례가 블록 차례와 같다(표는 칸마다 글이 제자리)", () => {
    expect(sim.text).toBe("가이드\n앱 모모\n본문 글\n하나\n둘\n\n\nTRC이름\nC값\nRCa\nC1\n링크\n\n");
  });
  it("서식은 그 글에만: 제목 스타일·굵게·글자색·글머리·구분선 테두리·표 머리줄·링크", () => {
    const on = (kind: string, text: string) => sim.styled.filter((x) => x.kind === kind && x.text === text).map((x) => x.style);
    expect(on("updateParagraphStyle", "가이드\n")).toContainEqual({ namedStyleType: "TITLE", alignment: "CENTER" });
    expect(on("updateParagraphStyle", "앱 모모\n")).toContainEqual({ namedStyleType: "HEADING_1" });
    expect(on("updateTextStyle", "모모")).toContainEqual({ bold: true, foregroundColor: docs.rgb("#5b4cf5") });
    expect(on("updateParagraphStyle", "본문 글\n")).toContainEqual({ namedStyleType: "NORMAL_TEXT", spaceBelow: { magnitude: 8, unit: "PT" } });
    expect(on("createParagraphBullets", "하나\n둘\n")).toEqual(["BULLET_DISC_CIRCLE_SQUARE"]);
    expect(sim.styled.some((x) => x.kind === "updateParagraphStyle" && x.text === "\n" && (x.style as { borderBottom?: unknown }).borderBottom)).toBe(true);
    expect(on("updateTextStyle", "이름")).toContainEqual({ bold: true });
    expect(on("updateTextStyle", "1")).toContainEqual({ italic: true });
    expect(on("updateTableCellStyle", "표")).toEqual([{ backgroundColor: docs.rgb("#eef0ff") }]);
    expect(on("updateTextStyle", "링크")).toContainEqual({ link: { url: "https://example.com" } });
  });
  it("넣은 글마다 이어받은 서식을 먼저 되돌린다(문단·글머리·글자)", () => {
    const reqs = docs.blocksToRequests([{ type: "paragraph", text: "x" }], "t.0", 1) as Record<string, any>[];
    expect(reqs.map((r) => Object.keys(r)[0])).toEqual(["insertText", "updateParagraphStyle", "deleteParagraphBullets", "updateTextStyle", "updateParagraphStyle"]);
    expect(reqs[3]!.updateTextStyle).toMatchObject({ textStyle: {}, fields: expect.stringContaining("bold") });
    // 모든 위치에 탭 ID
    expect(JSON.stringify(reqs).match(/"tabId":"t\.0"/g)!.length).toBeGreaterThanOrEqual(5);
  });
  it("문단 서식(제목 단계)을 글자 서식보다 먼저 — 뒤에 입히면 글자 서식이 지워진다(실제 문서 확인). 표 칸도 이어받은 서식을 되돌린다", () => {
    const reqs = docs.blocksToRequests([{ type: "heading", level: 2, text: [{ text: "굵게", bold: true }] }], "t.0", 1) as Record<string, any>[];
    const named = reqs.findIndex((r) => r.updateParagraphStyle?.paragraphStyle?.namedStyleType === "HEADING_2");
    const bold = reqs.findIndex((r) => r.updateTextStyle?.textStyle?.bold);
    expect(named).toBeGreaterThan(-1);
    expect(bold).toBeGreaterThan(named);
    const t = docs.blocksToRequests([{ type: "table", rows: [["a", ""]] }], "t.0", 1) as Record<string, any>[];
    // 칸 둘(빈 칸 포함) 모두 문단·글자 서식 되돌림
    const cellResets = t.filter((r) => r.updateTextStyle && Object.keys(r.updateTextStyle.textStyle).length === 0).map((r) => r.updateTextStyle.range.startIndex);
    expect(cellResets).toEqual(expect.arrayContaining([docs.tableCellIndex(2, 2, 0, 0), docs.tableCellIndex(2, 2, 0, 1)]));
  });
  it("표 칸 자리: 표 시작 + 3 + r·(1+2C) + 2c", () => {
    expect(docs.tableCellIndex(10, 2, 0, 0)).toBe(13);
    expect(docs.tableCellIndex(10, 2, 0, 1)).toBe(15);
    expect(docs.tableCellIndex(10, 2, 1, 0)).toBe(18);
  });
  it("탭 바꾸기: 지금 본문(마지막 줄바꿈 앞까지)을 지우고 처음부터", () => {
    const tab: docs.Tab = { tabProperties: { tabId: "t.1" }, documentTab: { body: { content: [{ startIndex: 0, endIndex: 1, sectionBreak: {} }, { startIndex: 1, endIndex: 12, paragraph: {} }] } } };
    const reqs = docs.replaceTabRequests(tab, [{ type: "paragraph", text: "새 글" }]);
    expect(reqs[0]).toEqual({ deleteContentRange: { range: { startIndex: 1, endIndex: 11, tabId: "t.1" } } });
    // 본문 1~11: 글 10자 + 마지막 줄바꿈(endIndex 12)
    expect(simulate(reqs, "가나다라마바사아자차\n").text).toBe("새 글\n\n");
  });
  it("검사: 색 형식·링크 종류·글자 크기·빈 표·개수", () => {
    expect(docs.checkBlocks([])).toBe("넣을 내용이 없음");
    expect(docs.checkBlocks([{ type: "paragraph", text: [{ text: "x", color: "red" }] }])).toContain("#rrggbb");
    expect(docs.checkBlocks([{ type: "paragraph", text: [{ text: "x", link: "javascript:1" }] }])).toContain("http(s)");
    expect(docs.checkBlocks([{ type: "paragraph", text: [{ text: "x", size: 200 }] }])).toContain("6~96");
    expect(docs.checkBlocks([{ type: "table", rows: [[]] }])).toBe("빈 표");
    expect(docs.checkBlocks(Array.from({ length: 401 }, () => ({ type: "divider" as const })))).toContain("너무 많음");
    expect(docs.checkBlocks([{ type: "heading", level: 2, text: "ok" }])).toBeNull();
  });
});

describe("문서 읽기", () => {
  const doc: docs.Document = {
    documentId: "d1",
    revisionId: "rev1",
    tabs: [
      {
        tabProperties: { tabId: "t.0", title: "모모", index: 0 },
        documentTab: {
          body: {
            content: [
              { endIndex: 1, sectionBreak: {} },
              { paragraph: { paragraphStyle: { namedStyleType: "HEADING_1" }, elements: [{ textRun: { content: "시작\n" } }] } },
              { paragraph: { bullet: { listId: "l" }, elements: [{ textRun: { content: "하나\n" } }] } },
              { paragraph: { elements: [{ textRun: { content: "여기", textStyle: { link: { url: "https://a.b" } } } }, { textRun: { content: "\n" } }] } },
              { table: { tableRows: [{ tableCells: [{ content: [{ paragraph: { elements: [{ textRun: { content: "칸|1\n" } }] } }] }, { content: [{ paragraph: { elements: [{ textRun: { content: "칸2\n" } }] } }] }] }] } },
              { paragraph: { elements: [{ horizontalRule: {} }, { textRun: { content: "\n" } }] } },
            ],
          },
        },
        childTabs: [{ tabProperties: { tabId: "t.1", title: "하위", nestingLevel: 1 }, documentTab: { body: { content: [] } } }],
      },
      { tabProperties: { tabId: "t.2", title: "Notion" } },
    ],
  };
  it("탭은 하위 탭까지 깊이 순, 이름·tabId 로 고르고 없으면 있는 탭 이름과 함께 오류", () => {
    expect(docs.flattenTabs(doc).map((t) => t.tabProperties.title)).toEqual(["모모", "하위", "Notion"]);
    expect(docs.pickTab(doc, "notion").tabProperties.tabId).toBe("t.2");
    expect(docs.pickTab(doc, "t.1").tabProperties.title).toBe("하위");
    expect(docs.pickTab(doc).tabProperties.tabId).toBe("t.0");
    expect(() => docs.pickTab(doc, "없음")).toThrow("있는 탭: 모모, 하위, Notion");
  });
  it("탭 글: 제목 #, 글머리 -, 링크 [](), 표 | |, 구분선 ---", () => {
    expect(docs.tabText(docs.flattenTabs(doc)[0]!)).toBe("# 시작\n- 하나\n[여기](https://a.b)\n| 칸\\|1 | 칸2 |\n\n---");
  });
  it("문서 ID: 주소·ID, 이름은 null. Docs API 꺼짐 안내", () => {
    expect(docs.documentIdOf("https://docs.google.com/document/d/1AbCdEfGhIjKlMnOpQrStUvWxYz012345/edit?tab=t.0")).toBe("1AbCdEfGhIjKlMnOpQrStUvWxYz012345");
    expect(docs.documentIdOf("나날로그 가이드")).toBeNull();
    expect(docs.docsApiHint(new Error("Google API 403: Google Docs API has not been used in project 1067048150475 before or it is disabled."))).toContain("project=1067048150475");
    expect(docs.docsApiHint(new Error("Google API 404: not found"))).toBeNull();
  });
});

describe("행동(승인 카드)", () => {
  const ID = "1AbCdEfGhIjKlMnOpQrStUvWxYz012345";
  const file = { id: ID, name: "나날로그 가이드", mimeType: "application/vnd.google-apps.document", owners: [{ displayName: "사용자" }], capabilities: { canEdit: true } };
  const docOf = (rev: string): docs.Document => ({
    documentId: ID,
    revisionId: rev,
    tabs: [
      { tabProperties: { tabId: "t.0", title: "모모" }, documentTab: { body: { content: [{ endIndex: 1, sectionBreak: {} }, { startIndex: 1, endIndex: 6, paragraph: { elements: [{ textRun: { content: "예전글\n" } }] } }] } } },
      { tabProperties: { tabId: "t.1", title: "노션" }, documentTab: { body: { content: [{ endIndex: 1, sectionBreak: {} }, { startIndex: 1, endIndex: 2, paragraph: {} }] } } },
    ],
  });
  function fake(rev = { now: "r1" }) {
    const calls: { method: string; url: string; json?: any }[] = [];
    const request = async (method: string, url: string, opts: { json?: unknown } = {}) => {
      calls.push({ method, url, json: opts.json });
      if (method === "GET" && url.includes("/drive/v3/files/")) return file;
      if (method === "GET" && url.includes("docs.googleapis.com")) return docOf(rev.now);
      if (method === "POST" && url.includes("upload/drive")) return { id: ID, name: "새 문서", mimeType: file.mimeType };
      if (method === "POST" && url.endsWith(":batchUpdate")) {
        const reqs = (opts.json as { requests: Record<string, unknown>[] }).requests;
        return { replies: reqs.map((r, i) => ("addDocumentTab" in r ? { addDocumentTab: { tabProperties: { tabId: `t.new${i}` } } } : {})) };
      }
      throw new Error(`라우트 없음: ${method} ${url}`);
    };
    const api = { request, get: (url: string, o?: { json?: unknown }) => request("GET", url, o) } as unknown as GoogleApi;
    const actions = googleActions(api);
    return { calls, w: (n: string) => actions.find((a) => a.name === n) as WriteAction };
  }

  it("탭 내용 바꾸기 카드: 읽기만(GET), 문서·탭·지울 글 수·내용 요약", async () => {
    const f = fake();
    const p = await f.w("docs_write_tab").prepare({ document: ID, tab: "노션", mode: "replace", markdown: "# 노션\n- 하나\n- 둘\n\n| a | b |\n|---|---|\n| 1 | 2 |" });
    expect(f.calls.every((c) => c.method === "GET")).toBe(true);
    expect(p.summary).toBe("문서 탭 내용 바꾸기: 나날로그 가이드 — 노션");
    expect(p.detail).toContain("탭 「노션」 의 지금 내용");
    expect(p.detail).toContain("제목 1 · 글머리 1(2줄) · 표 1(2×2)");
    expect(p.payload).toMatchObject({ documentId: ID, tabId: "t.1", revisionId: "r1", mode: "replace" });
  });

  it("실행: 카드 뒤 문서가 바뀌었으면 바꾸지 않는다. 그대로면 그 탭에만(requiredRevisionId)", async () => {
    const rev = { now: "r1" };
    const f = fake(rev);
    const p = (await f.w("docs_write_tab").prepare({ document: ID, tab: "노션", mode: "replace", markdown: "새 글" })).payload;
    rev.now = "r2";
    await expect(f.w("docs_write_tab").execute(p)).rejects.toThrow("문서가 바뀌어");
    rev.now = "r1";
    await f.w("docs_write_tab").execute(p);
    const b = f.calls.find((c) => c.url.endsWith(":batchUpdate"))!.json;
    expect(b.writeControl).toEqual({ requiredRevisionId: "r1" });
    expect(JSON.stringify(b.requests)).not.toContain('"tabId":"t.0"');
  });

  it("새 문서: Drive 로 빈 문서 → 첫 탭 이름·나머지 탭 더하기 → 탭마다 내용(새 tabId 로) 한 번에", async () => {
    const f = fake();
    const p = await f.w("docs_create").prepare({ title: "나날로그 가이드", tabs: [{ title: "모모", markdown: "# 모모" }, { title: "노션", markdown: "- a" }, { title: "할 일", blocks: [{ type: "divider" }] }] });
    expect(p.summary).toBe("Google 문서 만들기: 나날로그 가이드 (탭 3개)");
    expect(p.detail).toContain("탭 2. 노션 — 글머리 1(1줄)");
    const r = await f.w("docs_create").execute(p.payload);
    expect(r.link).toBe(`https://docs.google.com/document/d/${ID}/edit`);
    const batches = f.calls.filter((c) => c.url.endsWith(":batchUpdate")).map((c) => c.json.requests);
    expect(batches[0]).toEqual([
      { updateDocumentTabProperties: { tabProperties: { tabId: "t.0", title: "모모" }, fields: "title" } },
      { addDocumentTab: { tabProperties: { title: "노션", index: 1 } } },
      { addDocumentTab: { tabProperties: { title: "할 일", index: 2 } } },
    ]);
    const ids = new Set(JSON.stringify(batches[1]).match(/"tabId":"[^"]+"/g));
    expect([...ids].sort()).toEqual(['"tabId":"t.0"', '"tabId":"t.new1"', '"tabId":"t.new2"']);
  });

  it("탭 지우기: 하나뿐이면 거절, 카드 뒤 이름이 바뀌었으면 거절", async () => {
    const f = fake();
    const p = await f.w("docs_delete_tab").prepare({ document: ID, tab: "노션" });
    expect(p.summary).toBe("문서 탭 지우기: 나날로그 가이드 — 노션");
    await f.w("docs_delete_tab").execute(p.payload);
    expect(f.calls.at(-1)!.json.requests).toEqual([{ deleteTab: { tabId: "t.1" } }]);
    await expect(f.w("docs_delete_tab").execute({ ...(p.payload as object), tab: "예전 이름" })).rejects.toThrow("탭 이름이");
  });

  it("markdown 과 blocks 를 함께 주면 거절, 잘못된 색은 거절", async () => {
    const f = fake();
    await expect(f.w("docs_write_tab").prepare({ document: ID, mode: "append", markdown: "a", blocks: [{ type: "divider" }] })).rejects.toThrow("하나만");
    await expect(f.w("docs_write_tab").prepare({ document: ID, mode: "append", blocks: [{ type: "paragraph", text: [{ text: "x", color: "빨강" }] }] })).rejects.toThrow("#rrggbb");
  });
});
