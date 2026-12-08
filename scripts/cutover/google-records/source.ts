// 나날로그 Google 읽기 입구(U47). 가져오기는 이 좁은 인터페이스로만 Google 을 읽는다 — 쓰기 함수는 없다.
// 실제 구현(googleSource)은 OTTO Google 커넥터(U05)의 GoogleApi 위에 얹는다. GoogleApi 는 auth·fetch 를 주입받으므로
// 시험은 가짜 auth·가짜 fetch 로 만든 GoogleApi 를 넣는다(실제 Google·Keychain 호출 0 — import-google-records.test.ts).
// 읽는 모양은 나날로그 원본과 같다: 파일은 appProperties nanalog=<표시>, 시트 값은 UNFORMATTED_VALUE + SERIAL_NUMBER(날짜는 일련번호),
// 본문 문서는 documents.get 의 body(탭 없는 꼴 — nanalog-read/doc/blocks.ts parseDoc 이 읽는 모양).

export type Cell = string | number | boolean | null;

export interface DriveFile {
  id: string;
  name: string;
}

export interface NanalogSource {
  /** `nanalog=<prop>` 표시가 붙은 파일(휴지통 제외), 먼저 만든 것부터 */
  findByProp(prop: string): Promise<DriveFile[]>;
  /** 시트 여러 범위를 한 번에 — 범위마다 값 줄들(빈 범위는 []) */
  batchGet(fileId: string, ranges: string[]): Promise<Cell[][][]>;
  /** 드라이브 파일 내용(JSON) — 직접 만드는 앱 정의서 */
  readJson(fileId: string): Promise<unknown>;
  /** 구글 문서(body 꼴) */
  readDoc(docId: string): Promise<unknown>;
}

/** GoogleApi(connectors/google/src/http.ts) 중 쓰는 것만 — 시험이 가짜를 넣기 쉽게 */
export interface GoogleGetter {
  get<T = unknown>(url: string, opts?: { query?: Record<string, string | number | boolean | undefined>; as?: "json" | "text" | "bytes" }): Promise<T>;
}

export const DRIVE = "https://www.googleapis.com/drive/v3";
export const SHEETS = "https://sheets.googleapis.com/v4/spreadsheets";
export const DOCS = "https://docs.googleapis.com/v1/documents";

/** 드라이브 찾기 한 쪽 크기와 따라갈 쪽 수 상한(1만 개 — 고장 난 토큰 되풀이 막기) */
export const PAGE_SIZE = 100;
const MAX_PAGES = 100;

const esc = (s: string) => s.replace(/\\/g, "\\\\").replace(/'/g, "\\'");
const enc = encodeURIComponent;

export function googleSource(api: GoogleGetter): NanalogSource {
  return {
    async findByProp(prop) {
      const q = `appProperties has { key='nanalog' and value='${esc(prop)}' } and trashed = false`;
      // 한 쪽 100개 — 넘으면(직접 만드는 앱 정의서가 많을 때) nextPageToken 을 따라 끝까지 읽는다. 말없이 잘리지 않게.
      const out: DriveFile[] = [];
      let pageToken: string | undefined;
      for (let page = 0; ; page++) {
        if (page >= MAX_PAGES) throw new Error(`드라이브 찾기(nanalog=${prop})가 ${MAX_PAGES}쪽을 넘음 — 멈춤`);
        const r = await api.get<{ files?: DriveFile[]; nextPageToken?: string }>(`${DRIVE}/files`, {
          query: { q, fields: "nextPageToken,files(id,name)", orderBy: "createdTime", pageSize: PAGE_SIZE, pageToken },
        });
        out.push(...(r?.files ?? []));
        pageToken = r?.nextPageToken || undefined;
        if (!pageToken) return out;
      }
    },
    async batchGet(fileId, ranges) {
      if (!ranges.length) return [];
      // ranges 는 여러 번 — GoogleApi 의 query 는 열쇠 하나에 값 하나라 주소에 직접 붙인다
      const url = `${SHEETS}/${enc(fileId)}/values:batchGet?${ranges.map((r) => `ranges=${enc(r)}`).join("&")}`;
      const r = await api.get<{ valueRanges?: { values?: Cell[][] }[] }>(url, {
        query: { majorDimension: "ROWS", valueRenderOption: "UNFORMATTED_VALUE", dateTimeRenderOption: "SERIAL_NUMBER" },
      });
      return ranges.map((_, i) => r?.valueRanges?.[i]?.values ?? []);
    },
    async readJson(fileId) {
      const text = await api.get<string>(`${DRIVE}/files/${enc(fileId)}`, { query: { alt: "media" }, as: "text" });
      return JSON.parse(text);
    },
    async readDoc(docId) {
      return api.get(`${DOCS}/${enc(docId)}`);
    },
  };
}
