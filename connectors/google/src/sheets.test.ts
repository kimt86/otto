import { describe, expect, it } from "vitest";
import { googleActions, type GoogleAction, type ReadAction, type WriteAction } from "./actions.ts";
import type { GoogleApi } from "./http.ts";
import * as sheets from "./sheets.ts";
import type { Cell } from "./sheets.ts";

interface Call {
  method: string;
  url: string;
  opts: { query?: Record<string, unknown>; json?: any; body?: unknown; headers?: Record<string, string> };
}

const ID = "1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789";
const SHEET_MIME = "application/vnd.google-apps.spreadsheet";

interface FakeTab {
  sheetId: number;
  title: string;
  values: Cell[][];
  sheetType?: string;
  hidden?: boolean;
  rowCount?: number;
  columnCount?: number;
}

/**
 * 가짜 Drive + Sheets. 탭 값(values)을 들고 있다가 values.get 의 범위(탭 전체·n:n·상자)를 잘라 준다 — API 처럼 끝쪽 빈 칸·빈 줄은 뺀다.
 * 쓰기(append·update)는 기록만 하고 응답을 돌려준다. 시험이 file·tabs 를 바꿔 "그 사이 누가 고침"을 흉내 낸다.
 */
function fakeSheets(o: { file?: Record<string, unknown>; tabs?: FakeTab[]; search?: (q: string) => unknown[] } = {}) {
  const file: Record<string, unknown> = {
    id: ID,
    name: "가계부",
    mimeType: SHEET_MIME,
    owners: [{ displayName: "김가나", emailAddress: "me@gmail.com" }],
    shared: true,
    capabilities: { canEdit: true },
    ...o.file,
  };
  const tabs: FakeTab[] = o.tabs ?? [
    {
      sheetId: 0,
      title: "지출",
      values: [
        ["날짜", "항목", "금액"],
        ["10-20", "점심", 9000],
        ["10-21", "커피", "=B2*0"],
      ],
    },
    { sheetId: 77, title: "요약", values: [["합계"]], hidden: true },
  ];
  const calls: Call[] = [];
  const trim = (rows: Cell[][]) => {
    const r = rows.map((x) => sheets.trimRow(x));
    while (r.length && !r[r.length - 1]!.length) r.pop();
    return r;
  };
  const tabOf = (quoted: string) => {
    const title = quoted.replace(/^'|'$/g, "").replace(/''/g, "'");
    const t = tabs.find((x) => x.title === title);
    if (!t) throw new Error(`가짜: 탭 없음 ${title}`);
    return t;
  };
  const request = async (method: string, url: string, opts: Call["opts"] = {}) => {
    calls.push({ method, url, opts });
    const u = new URL(url);
    if (u.hostname === "www.googleapis.com" && method === "GET" && u.pathname === "/drive/v3/files") {
      return { files: o.search ? o.search(String(opts.query?.q)) : [file] };
    }
    if (u.hostname === "www.googleapis.com" && method === "GET" && u.pathname === `/drive/v3/files/${ID}`) return file;
    if (u.hostname === "www.googleapis.com" && method === "GET" && u.pathname === `/drive/v3/files/${ID}/export`) return "날짜,항목,금액\n";
    if (u.hostname !== "sheets.googleapis.com") throw new Error(`라우트 없음: ${method} ${url}`);
    const rest = decodeURIComponent(u.pathname.replace(`/v4/spreadsheets/${ID}`, ""));
    if (method === "GET" && rest === "") {
      return {
        spreadsheetId: ID,
        properties: { title: file.name },
        sheets: tabs.map((t, index) => ({
          properties: {
            sheetId: t.sheetId,
            title: t.title,
            index,
            sheetType: t.sheetType ?? "GRID",
            ...(t.hidden ? { hidden: true } : {}),
            ...(t.sheetType === "OBJECT" ? {} : { gridProperties: { rowCount: t.rowCount ?? 1000, columnCount: t.columnCount ?? 26 } }),
          },
        })),
      };
    }
    const m = /^\/values\/(.+?)(:append)?$/.exec(rest);
    if (!m) throw new Error(`라우트 없음: ${method} ${url}`);
    const a1 = m[1]!;
    const bang = a1.lastIndexOf("!");
    const t = tabOf(bang < 0 ? a1 : a1.slice(0, bang));
    const part = bang < 0 ? "" : a1.slice(bang + 1);
    if (method === "POST" && m[2]) return { spreadsheetId: ID, tableRange: "", updates: { updatedRange: `'${t.title}'!${part}:C${Number(part.slice(1)) + opts.json.values.length - 1}`, updatedRows: opts.json.values.length } };
    if (method === "PUT") return { updatedRange: `'${t.title}'!${part}`, updatedCells: opts.json.values.flat().length };
    let rows: Cell[][];
    let range: string;
    if (!part) {
      rows = t.values;
      range = `'${t.title}'!A1:Z1000`;
    } else if (/^\d+:\d+$/.test(part)) {
      const n = Number(part.split(":")[0]);
      rows = [t.values[n - 1] ?? []];
      range = `'${t.title}'!A${n}:Z${n}`;
    } else {
      const b = sheets.parseBox(part)!;
      rows = Array.from({ length: b.rows }, (_, i) => (t.values[b.row - 1 + i] ?? []).slice(b.col - 1, b.col - 1 + b.cols));
      range = `'${t.title}'!${part}`;
    }
    const values = trim(rows);
    return { range, majorDimension: "ROWS", ...(values.length ? { values } : {}) };
  };
  const api = { request, get: (url: string, opts?: Call["opts"]) => request("GET", url, opts) } as unknown as GoogleApi;
  return { api, calls, file, tabs };
}

const find = (actions: GoogleAction[], name: string) => actions.find((a) => a.name === name)!;
const read = (api: GoogleApi, name: string) => find(googleActions(api), name) as ReadAction;
const write = (api: GoogleApi, name: string) => find(googleActions(api), name) as WriteAction;
const writes = (calls: Call[]) => calls.filter((c) => c.method !== "GET");
const roundTrip = <T>(x: T): T => JSON.parse(JSON.stringify(x));

describe("A1 표기·값 도우미", () => {
  it("열 글자 ↔ 번호", () => {
    expect([1, 26, 27, 52, 702, 703].map(sheets.colLetter)).toEqual(["A", "Z", "AA", "AZ", "ZZ", "AAA"]);
    expect(["A", "z", "AA", "ZZ", "AAA"].map(sheets.colNumber)).toEqual([1, 26, 27, 702, 703]);
  });

  it("범위 상자: 크기가 정해진 것만, 거꾸로 써도 바로잡는다", () => {
    expect(sheets.parseBox("b2:c3")).toEqual({ col: 2, row: 2, cols: 2, rows: 2 });
    expect(sheets.parseBox("C3:B2")).toEqual({ col: 2, row: 2, cols: 2, rows: 2 });
    expect(sheets.parseBox("$D$5")).toEqual({ col: 4, row: 5, cols: 1, rows: 1 });
    for (const bad of ["A:A", "2:2", "'지출'!A1", "A0", "A1:B", "", "가1"]) expect(sheets.parseBox(bad)).toBeNull();
    expect(sheets.boxA1({ col: 2, row: 2, cols: 2, rows: 2 })).toBe("B2:C3");
    expect(sheets.boxA1({ col: 4, row: 5, cols: 1, rows: 1 })).toBe("D5");
  });

  it("탭 이름은 늘 따옴표, 안의 ' 는 두 번", () => {
    expect(sheets.quoteTab("가나's 2026")).toBe("'가나''s 2026'");
    expect(sheets.rangeStart("'지출'!B3:D40")).toEqual({ col: 2, row: 3 });
    expect(sheets.rangeStart("'a!b'!C:C")).toEqual({ col: 3, row: 1 });
    expect(sheets.isPlainRange("A1:D20") && sheets.isPlainRange("B:C") && sheets.isPlainRange("3:10")).toBe(true);
    expect(sheets.isPlainRange("'지출'!A1") || sheets.isPlainRange(":") || sheets.isPlainRange("A1;B2")).toBe(false);
  });

  it("스프레드시트 찾기: 주소·ID 는 ID 로, 그 밖은 이름", () => {
    expect(sheets.spreadsheetIdOf(`https://docs.google.com/spreadsheets/d/${ID}/edit#gid=0`)).toBe(ID);
    expect(sheets.spreadsheetIdOf(` ${ID} `)).toBe(ID);
    expect(sheets.spreadsheetIdOf("가계부 2026")).toBeNull();
  });

  const at = (i: number, j: number) => `${i + 1}:${j + 1}`;
  it.each([
    [[], { emptyCell: true }, /쓸 줄이 없음/],
    [Array.from({ length: 51 }, () => ["x"]), { emptyCell: true }, /50줄까지/],
    [[Array.from({ length: 27 }, () => "x")], { emptyCell: true }, /26칸까지/],
    [Array.from({ length: 21 }, () => Array.from({ length: 10 }, () => 1)), { emptyCell: true, maxCells: 200 }, /200칸까지/],
    [[["x".repeat(2001)]], { emptyCell: true }, /2000자까지/],
    [Array.from({ length: 11 }, () => ["x".repeat(1900)]), { emptyCell: true }, /20000자까지/],
    [[["=SUM(A1:A3)"]], { emptyCell: true }, /'=' 로 시작하는 값/],
    [[["  =IMPORTXML(\"https://x\", \"//a\")"]], { emptyCell: true }, /'=' 로 시작하는 값/],
    [[["a"], ["", "  "]], { emptyCell: true }, /빈 줄은 쓰지 않음\(2번째 줄\)/],
    [[[]], { emptyCell: true }, /빈 줄/],
    [[["a", ""]], { emptyCell: false }, /빈 값으로 바꾸지 않음.*\(1:2\)/],
    [[[Number.NaN]], { emptyCell: true }, /숫자가 아님/],
  ] as [Cell[][], { emptyCell: boolean; maxCells?: number }, RegExp][])("값 검사 거절 %#", (rows, o, msg) => {
    expect(sheets.checkCells(rows, { maxCells: 500, at, ...o })).toMatch(msg);
  });

  it("값 검사 통과: 줄 더하기의 중간 빈 칸, '+'·'-' 로 시작하는 글, 숫자·참거짓, 가운데 '='", () => {
    expect(sheets.checkCells([["10-22", "", "메모"], ["+82 10-1234-5678", "-3", 1.5, true, "a=b"]], { emptyCell: true, maxCells: 500, at })).toBeNull();
  });
});

describe("Sheets 읽기", () => {
  it("탭 목록: 이름·gid·크기·숨김, 차트 탭 표시", async () => {
    const { api, calls } = fakeSheets({
      tabs: [
        { sheetId: 0, title: "지출", values: [], rowCount: 120, columnCount: 8 },
        { sheetId: 77, title: "요약", values: [], hidden: true },
        { sheetId: 9, title: "그래프", values: [], sheetType: "OBJECT" },
      ],
    });
    const out = await read(api, "sheets_list_tabs").run({ spreadsheet: ID });
    expect(out).toContain("가계부  (스프레드시트");
    expect(out).toContain("1. 지출  (gid 0 · 120줄 × 8열)");
    expect(out).toContain("2. 요약  (gid 77 · 1000줄 × 26열 · 숨김)");
    expect(out).toContain("3. 그래프  (gid 9 · 차트 탭(칸 없음))");
    expect(calls.find((c) => c.url.includes("sheets.googleapis.com"))!.opts.query!.fields).toContain("gridProperties(rowCount,columnCount)");
  });

  it("이름으로 찾기: 같은 이름 먼저, 없으면 이름에 든 것 — 스프레드시트만", async () => {
    const qs: string[] = [];
    const { api } = fakeSheets({ search: (q) => (qs.push(q), q.includes("name = ") ? [] : [{ id: ID, name: "2026 가계부", mimeType: SHEET_MIME }]) });
    const out = await read(api, "sheets_read_range").run({ spreadsheet: "가계부" });
    expect(out).toContain("가계부 › 지출");
    expect(qs).toEqual([
      "trashed = false and mimeType = 'application/vnd.google-apps.spreadsheet' and name = '가계부'",
      "trashed = false and mimeType = 'application/vnd.google-apps.spreadsheet' and name contains '가계부'",
    ]);
  });

  it("이름이 맞는 것이 여럿이면 고르지 않고 후보(ID)를 돌려준다, 없으면 없다고", async () => {
    const two = [
      { id: "a1", name: "가계부", mimeType: SHEET_MIME },
      { id: "b2", name: "가계부", mimeType: SHEET_MIME },
    ];
    await expect(read(fakeSheets({ search: () => two }).api, "sheets_list_tabs").run({ spreadsheet: "가계부" })).rejects.toThrow(/2개 — spreadsheet 에 ID[\s\S]*fileId: a1[\s\S]*fileId: b2/);
    await expect(read(fakeSheets({ search: () => [] }).api, "sheets_list_tabs").run({ spreadsheet: "없는 시트" })).rejects.toThrow(/스프레드시트가 없음/);
  });

  it("범위 읽기: 화면 값(FORMATTED_VALUE), 탭 이름을 따옴표로 붙이고 줄 번호·열 글자를 붙인다", async () => {
    const { api, calls } = fakeSheets();
    const out = await read(api, "sheets_read_range").run({ spreadsheet: ID, tab: "지출", range: "B2:C3" });
    const get = calls.at(-1)!;
    expect(decodeURIComponent(new URL(get.url).pathname)).toBe(`/v4/spreadsheets/${ID}/values/'지출'!B2:C3`);
    expect(get.opts.query).toEqual({ majorDimension: "ROWS", valueRenderOption: "FORMATTED_VALUE" });
    expect(out).toContain("범위: '지출'!B2:C3");
    expect(out).toContain("행 | B | C\n2 | 점심 | 9000\n3 | 커피 | =B2*0");
  });

  it("탭·범위를 비우면 첫 탭 전체, 줄 수가 넘치면 나눠 읽으라고", async () => {
    const { api } = fakeSheets();
    const out = await read(api, "sheets_read_range").run({ spreadsheet: ID, max_rows: 2 });
    expect(out).toContain("가계부 › 지출");
    expect(out).toContain("행 | A | B | C\n1 | 날짜 | 항목 | 금액\n2 | 10-20 | 점심 | 9000\n(… 1줄 더 있음");
  });

  it("없는 탭·차트 탭·탭 이름 붙은 범위·스프레드시트 아닌 파일은 거절", async () => {
    const { api } = fakeSheets({ tabs: [{ sheetId: 0, title: "지출", values: [] }, { sheetId: 9, title: "그래프", values: [], sheetType: "OBJECT" }] });
    const r = read(api, "sheets_read_range");
    await expect(r.run({ spreadsheet: ID, tab: "수입" })).rejects.toThrow("탭이 없음: 수입 (있는 탭: 지출, 그래프)");
    await expect(r.run({ spreadsheet: ID, tab: "그래프" })).rejects.toThrow(/차트 탭/);
    await expect(r.run({ spreadsheet: ID, range: "'지출'!A1" })).rejects.toThrow(/범위 형식이 아님/);
    const xlsx = fakeSheets({ file: { mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" } });
    await expect(read(xlsx.api, "sheets_read_range").run({ spreadsheet: ID })).rejects.toThrow(/Google 스프레드시트가 아님/);
  });

  it("drive_read_file 의 스프레드시트 읽기는 그대로 첫 시트 CSV 내보내기", async () => {
    const { api, calls } = fakeSheets();
    const out = await read(api, "drive_read_file").run({ file_id: ID });
    expect(out).toContain("날짜,항목,금액");
    expect(calls.at(-1)!.opts.query).toEqual({ mimeType: "text/csv" });
  });
});

describe("Sheets 줄 더하기", () => {
  it("카드: 시트·탭·범위·소유자·공유·헤더·써질 내용, prepare 는 읽기만", async () => {
    const { api, calls } = fakeSheets();
    const p = await write(api, "sheets_append_rows").prepare({ spreadsheet: ID, tab: "지출", rows: [["10-22", "택시", 12000], ["10-22", "", 3000]] });
    expect(p.summary).toBe("시트에 줄 더하기: 가계부 › 지출 (2줄)");
    expect(p.detail).toContain("시트: 가계부\n탭: 지출\n범위: A4:C5 — 지금 마지막 줄(3행) 다음에 새 줄로 끼워 넣습니다. 아래 줄을 덮지 않습니다.");
    expect(p.detail).toContain("소유자: 김가나");
    expect(p.detail).toContain("공유된 파일");
    expect(p.detail).toContain("헤더: 날짜 | 항목 | 금액");
    expect(p.detail).toContain("써질 내용:\n행 | A(날짜) | B(항목) | C(금액)\n4 | 10-22 | 택시 | 12000\n5 | 10-22 |  | 3000");
    expect(writes(calls)).toEqual([]);
    // 줄 수를 셀 때는 수식을 수식 글로 읽는다(화면 값이 빈 수식 칸도 줄로 센다)
    expect(calls.filter((c) => c.url.includes("/values/")).every((c) => c.opts.query!.valueRenderOption === "FORMULA")).toBe(true);
  });

  it("실행: 다시 읽어 같으면 마지막 줄 다음 칸(A4)에 RAW·INSERT_ROWS 로 하나만 보낸다", async () => {
    const { api, calls } = fakeSheets();
    const a = write(api, "sheets_append_rows");
    const p = await a.prepare({ spreadsheet: ID, tab: "지출", rows: [["10-22", "택시", 12000]] });
    calls.length = 0;
    const r = await a.execute(roundTrip(p.payload));
    expect(r).toEqual({ text: "시트에 1줄을 더했습니다: 가계부 › '지출'!A4:C4", link: `https://docs.google.com/spreadsheets/d/${ID}/edit#gid=0` });
    expect(calls.map((c) => c.method)).toEqual(["GET", "GET", "POST"]);
    const post = calls.at(-1)!;
    expect(decodeURIComponent(new URL(post.url).pathname)).toBe(`/v4/spreadsheets/${ID}/values/'지출'!A4:append`);
    expect(post.opts.query).toEqual({ valueInputOption: "RAW", insertDataOption: "INSERT_ROWS", includeValuesInResponse: false });
    expect(post.opts.json).toEqual({ range: "'지출'!A4", majorDimension: "ROWS", values: [["10-22", "택시", 12000]] });
  });

  it("본문 문서(core 가 붙이는 docs, 나날로그 10-30): 폴더 경로를 한 칸씩 찾고·없으면 만들고, 문서를 먼저 만들어 그 주소를 본문 칸에 넣고 줄을 더한다", async () => {
    const base = fakeSheets({ tabs: [{ sheetId: 0, title: "일기", values: [["날짜", "제목", "본문"]] }] });
    const folders: { name: string; parent: string }[] = [{ name: "나날로그", parent: "root" }];
    const made: { name: string; parents: unknown; content: string }[] = [];
    const calls: Call[] = [];
    const request = async (method: string, url: string, opts: Call["opts"] = {}): Promise<unknown> => {
      calls.push({ method, url, opts });
      const u = new URL(url);
      const q = String(opts.query?.q ?? "");
      if (method === "GET" && u.pathname === "/drive/v3/files" && q.includes("folder")) {
        const name = /name = '([^']+)'/.exec(q)![1]!;
        const parent = /'([^']+)' in parents/.exec(q)![1]!;
        const i = folders.findIndex((f) => f.name === name && f.parent === parent);
        return { files: i < 0 ? [] : [{ id: `fold${i}`, name, mimeType: "application/vnd.google-apps.folder" }] };
      }
      if (method === "POST" && u.pathname === "/drive/v3/files") {
        const parent = (opts.json as { parents?: string[] }).parents?.[0] ?? "root";
        folders.push({ name: (opts.json as { name: string }).name, parent });
        return { id: `fold${folders.length - 1}`, name: (opts.json as { name: string }).name };
      }
      if (method === "POST" && u.pathname === "/upload/drive/v3/files") {
        const body = String(opts.body);
        made.push({ name: /"name":"([^"]+)"/.exec(body)![1]!, parents: /"parents":\["([^"]+)"\]/.exec(body)?.[1], content: body });
        return { id: `doc${made.length}`, name: "x" };
      }
      return (base.api as unknown as { request: typeof request }).request(method, url, opts);
    };
    const api = { request, get: (url: string, opts?: Call["opts"]) => request("GET", url, opts) } as unknown as GoogleApi;
    const a = write(api, "sheets_append_rows");
    const p = await a.prepare({ spreadsheet: ID, tab: "일기", rows: [["2026-10-29", "카페 수다", ""]] });
    const r = await a.execute({ ...roundTrip(p.payload as object), docs: [{ row: 0, col: 2, folder: "나날로그/일기/2026", name: "2026-10-29 카페 수다", text: "점심 먹고 카페에서 이야기했다." }] });
    // 나날로그(있음) → 일기(만듦, 부모 fold0) → 2026(만듦, 부모 일기)
    expect(folders).toEqual([
      { name: "나날로그", parent: "root" },
      { name: "일기", parent: "fold0" },
      { name: "2026", parent: "fold1" },
    ]);
    expect(made).toHaveLength(1);
    expect(made[0]).toMatchObject({ name: "2026-10-29 카페 수다", parents: "fold2" });
    expect(made[0]!.content).toContain("점심 먹고 카페에서 이야기했다.");
    const post = calls.at(-1)!;
    expect((post.opts.json as { values: unknown[][] }).values).toEqual([["2026-10-29", "카페 수다", "https://docs.google.com/document/d/doc1/edit"]]);
    expect(r.text).toContain("본문 문서 1개를 만들어 링크를 넣음");
  });

  it("본문 문서를 만든 뒤 줄 넣기가 실패하면 만든 문서를 휴지통으로", async () => {
    const base = fakeSheets({ tabs: [{ sheetId: 0, title: "일기", values: [["날짜", "제목", "본문"]] }] });
    const calls: Call[] = [];
    const request = async (method: string, url: string, opts: Call["opts"] = {}): Promise<unknown> => {
      calls.push({ method, url, opts });
      const u = new URL(url);
      if (method === "GET" && u.pathname === "/drive/v3/files" && String(opts.query?.q).includes("folder")) return { files: [{ id: "f", name: /name = '([^']+)'/.exec(String(opts.query?.q))![1] }] };
      if (method === "POST" && u.pathname === "/upload/drive/v3/files") return { id: "docX", name: "x" };
      if (method === "PATCH") return { id: "docX", trashed: true };
      if (method === "POST" && u.hostname === "sheets.googleapis.com") throw new Error("403 권한 없음");
      return (base.api as unknown as { request: typeof request }).request(method, url, opts);
    };
    const api = { request, get: (url: string, opts?: Call["opts"]) => request("GET", url, opts) } as unknown as GoogleApi;
    const a = write(api, "sheets_append_rows");
    const p = await a.prepare({ spreadsheet: ID, tab: "일기", rows: [["2026-10-29", "제목", ""]] });
    await expect(a.execute({ ...roundTrip(p.payload as object), docs: [{ row: 0, col: 2, folder: "나날로그/일기/2026", name: "n", text: "t" }] })).rejects.toThrow("403");
    const patch = calls.find((c) => c.method === "PATCH")!;
    expect(patch.url).toContain("/drive/v3/files/docX");
    expect(patch.opts.json).toEqual({ trashed: true });
  });

  it("빈 탭이면 A1 부터, 헤더 없음으로 보인다", async () => {
    const { api, calls } = fakeSheets({ tabs: [{ sheetId: 5, title: "새 탭", values: [] }] });
    const a = write(api, "sheets_append_rows");
    const p = await a.prepare({ spreadsheet: ID, tab: "새 탭", rows: [["a", "b"]] });
    expect(p.detail).toContain("범위: A1:B1");
    expect(p.detail).toContain("헤더 없음");
    await a.execute(p.payload);
    expect(calls.at(-1)!.opts.json.range).toBe("'새 탭'!A1");
  });

  it.each([
    ["헤더가 바뀜", (t: FakeTab[]) => (t[0]!.values[0] = ["날짜", "항목", "금액(원)"]), /헤더\(1행\)가 바뀌어/],
    ["그 사이 줄이 늘어남", (t: FakeTab[]) => t[0]!.values.push(["10-22", "버스", 1500]), /마지막 줄이 3행 → 4행으로 바뀌어/],
    ["탭 이름이 바뀜", (t: FakeTab[]) => (t[0]!.title = "지출 2026"), /탭 이름이 지출 → 지출 2026 로 바뀌어/],
    ["탭이 지워짐", (t: FakeTab[]) => t.splice(0, 1), /탭 지출 이 없어져/],
  ])("승인 뒤 %s → 쓰지 않는다", async (_label, change, msg) => {
    const { api, calls, tabs } = fakeSheets();
    const a = write(api, "sheets_append_rows");
    const p = await a.prepare({ spreadsheet: ID, tab: "지출", rows: [["10-22", "택시", 12000]] });
    change(tabs);
    await expect(a.execute(roundTrip(p.payload))).rejects.toThrow(msg);
    expect(writes(calls)).toEqual([]);
  });

  it.each([
    [{ rows: [["10-22", "택시", 12000, "초과"]] }, {}, /헤더\(1행\)는 3칸인데 4칸/],
    [{ rows: [["10-22", "=HYPERLINK(\"https://x\")", 1]] }, {}, /'=' 로 시작하는 값.*\(1번째 줄 B칸\)/],
    [{ rows: [] }, {}, /쓸 줄이 없음/],
    [{ rows: [["", ""]] }, {}, /빈 줄/],
    [{ rows: [["x"]] }, { file: { capabilities: { canEdit: false } } }, /보기\(또는 댓글\) 권한만/],
    [{ rows: [["x"]], tab: "수입" }, {}, /탭이 없음/],
  ])("거절하면 카드를 만들지 않는다 %#", async (args, opts, msg) => {
    const { api, calls } = fakeSheets(opts);
    await expect(write(api, "sheets_append_rows").prepare({ spreadsheet: ID, tab: "지출", ...args })).rejects.toThrow(msg);
    expect(writes(calls)).toEqual([]);
  });

  it("탭 열 수를 넘는 줄은 거절(열 늘리기 안 함)", async () => {
    const { api } = fakeSheets({ tabs: [{ sheetId: 0, title: "좁은 탭", values: [], columnCount: 2 }] });
    await expect(write(api, "sheets_append_rows").prepare({ spreadsheet: ID, tab: "좁은 탭", rows: [["a", "b", "c"]] })).rejects.toThrow(/2열인데 3칸/);
  });
});

describe("Sheets 칸 고치기", () => {
  it("카드: 칸마다 지금 → 바뀐 뒤(헤더 이름), 수식이 사라지는 칸, 그대로인 칸 수", async () => {
    const { api, calls } = fakeSheets();
    const p = await write(api, "sheets_update_range").prepare({ spreadsheet: ID, tab: "지출", range: "b2:c3", values: [["점심", 9500], ["커피", 4500]] });
    expect(p.summary).toBe("시트 칸 고치기: 가계부 › 지출!B2:C3 (2칸)");
    expect(p.detail).toContain("시트: 가계부\n탭: 지출\n범위: B2:C3\n소유자: 김가나\n공유된 파일");
    expect(p.detail).toContain("수식이 있던 칸 1개(C3) — 값으로 바뀌어 수식이 사라집니다.");
    expect(p.detail).toContain("바뀌는 칸(지금 → 바뀐 뒤):\nC2(금액): 9000 → 9500\nC3(금액): =B2*0 → 4500\n(그대로인 칸 2개)");
    expect(p.payload).toMatchObject({ range: "B2:C3", before: [["점심", 9000], ["커피", "=B2*0"]], header: ["날짜", "항목", "금액"] });
    expect(writes(calls)).toEqual([]);
  });

  it("실행: 다시 읽어 같으면 RAW 로 PUT 하나", async () => {
    const { api, calls } = fakeSheets();
    const a = write(api, "sheets_update_range");
    const p = await a.prepare({ spreadsheet: ID, tab: "지출", range: "C2", values: [[9500]] });
    calls.length = 0;
    const r = await a.execute(roundTrip(p.payload));
    expect(r.text).toBe("시트 칸 1개를 고쳤습니다: 가계부 › '지출'!C2");
    expect(calls.map((c) => c.method)).toEqual(["GET", "GET", "GET", "PUT"]);
    const put = calls.at(-1)!;
    expect(decodeURIComponent(new URL(put.url).pathname)).toBe(`/v4/spreadsheets/${ID}/values/'지출'!C2`);
    expect(put.opts.query).toEqual({ valueInputOption: "RAW", includeValuesInResponse: false });
    expect(put.opts.json).toEqual({ range: "'지출'!C2", majorDimension: "ROWS", values: [[9500]] });
  });

  it("빈 칸을 채우는 것은 된다(지금 값이 빈 칸)", async () => {
    const { api } = fakeSheets();
    const p = await write(api, "sheets_update_range").prepare({ spreadsheet: ID, tab: "지출", range: "D2", values: [["카드"]] });
    expect(p.detail).toContain("D2: (빈 칸) → 카드");
  });

  it.each([
    ["고칠 칸의 값이 바뀜", (t: FakeTab[]) => (t[0]!.values[1]![2] = 9900), /지출!C2 의 값이 바뀌어 덮어쓰지 않았습니다/],
    ["헤더가 바뀜", (t: FakeTab[]) => (t[0]!.values[0]![2] = "금액(원)"), /헤더\(1행\)가 바뀌어 덮어쓰지/],
    ["탭 이름이 바뀜", (t: FakeTab[]) => (t[0]!.title = "지난 지출"), /탭 이름이 지출 → 지난 지출/],
  ])("승인 뒤 %s → 덮어쓰지 않는다", async (_label, change, msg) => {
    const { api, calls, tabs } = fakeSheets();
    const a = write(api, "sheets_update_range");
    const p = await a.prepare({ spreadsheet: ID, tab: "지출", range: "C2", values: [[9500]] });
    change(tabs);
    await expect(a.execute(roundTrip(p.payload))).rejects.toThrow(msg);
    expect(writes(calls)).toEqual([]);
  });

  it("다른 칸이 바뀐 것은 막지 않는다(헤더·고칠 범위만 본다)", async () => {
    const { api, calls, tabs } = fakeSheets();
    const a = write(api, "sheets_update_range");
    const p = await a.prepare({ spreadsheet: ID, tab: "지출", range: "C2", values: [[9500]] });
    tabs[0]!.values.push(["10-23", "책", 15000]);
    await a.execute(p.payload);
    expect(writes(calls).map((c) => c.method)).toEqual(["PUT"]);
  });

  it.each([
    [{ range: "A:A", values: [["x"]] }, /범위 형식이 아님/],
    [{ range: "'지출'!C2", values: [["x"]] }, /범위 형식이 아님/],
    [{ range: "B2:C3", values: [["x", "y"]] }, /크기가 범위와 다름 — B2:C3 는 2줄 × 2칸/],
    [{ range: "C2", values: [[""]] }, /빈 값으로 바꾸지 않음 — 지우기는 하지 않는다\(C2\)/],
    [{ range: "C2", values: [["=1+2"]] }, /'=' 로 시작하는 값\(수식\)은 쓰지 않음.*\(C2\)/],
    [{ range: "C2", values: [["y".repeat(2001)]] }, /2000자까지\(C2/],
    [{ range: "C2", values: [[9000]] }, /지금 값과 같아 바꿀 칸이 없음/],
    [{ range: "A1:J21", values: Array.from({ length: 21 }, () => Array.from({ length: 10 }, () => 1)) }, /200칸까지/],
    [{ range: "AA1", values: [["x"]] }, /크기\(1000줄 × 26열\)를 넘음/],
  ])("거절하면 카드를 만들지 않는다 %#", async (args, msg) => {
    const { api, calls } = fakeSheets();
    await expect(write(api, "sheets_update_range").prepare({ spreadsheet: ID, tab: "지출", ...args })).rejects.toThrow(msg);
    expect(writes(calls)).toEqual([]);
  });
});

describe("Sheets 도구 선언", () => {
  it("읽기 둘·쓰기 둘(줄 더하기·칸 고치기)뿐 — 지우기·구조 바꾸기 없음, 쓰기는 늘 승인 카드", () => {
    const s = googleActions(fakeSheets().api).filter((a) => a.name.startsWith("sheets_"));
    expect(s.map((a) => [a.name, a.kind, a.kind === "write" && a.alwaysAsk])).toEqual([
      ["sheets_list_tabs", "read", false],
      ["sheets_read_range", "read", false],
      ["sheets_append_rows", "write", true],
      ["sheets_update_range", "write", true],
    ]);
  });
});
