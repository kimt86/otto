// 시험용 가짜 Google(U47) — 진짜 GoogleApi(connectors/google) 에 가짜 auth·가짜 fetch 를 넣는다.
// 가짜 fetch 는 받은 요청을 모두 적어 두고(calls) 드라이브 찾기·시트 batchGet·드라이브 파일 내용·파일 정보(U47b)·문서 읽기만 답한다. 그 밖은 404.
// 시험 자료는 모두 가짜(실제 계정·사람·가게 이름 없음).
import { GoogleApi } from "../../../connectors/google/src/http.ts";
import { colLetter } from "../nanalog-read/store/schema.ts";
import type { Cell } from "./source.ts";

export interface FakeFile {
  id: string;
  name: string;
  prop: string;
  /** 시트: 범위 글자(`'탭'!A2:I`·`'탭'!1:1`) → 줄들 */
  ranges?: Record<string, Cell[][]>;
  /** 드라이브 파일 내용(JSON 정의서) */
  json?: unknown;
  /** 드라이브 파일 바이트(사진 — U47b). 있으면 alt=media 가 이 바이트, 파일 정보(files.get)의 size 도 이 길이 */
  bytes?: Uint8Array;
  mimeType?: string;
  /** 사진 메타의 찍은 때(EXIF 꼴 「2026:11:01 12:30:00」) */
  imageTime?: string;
  /** 파일 정보의 size 를 바이트 길이 대신 이 값으로(디스크 여유 시험) */
  size?: number;
}

export interface FakeGoogle {
  api: GoogleApi;
  calls: { method: string; url: string }[];
  tokenCalls: () => number;
  files: FakeFile[];
  docs: Map<string, unknown>;
}

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

/** opts.drivePageSize: 드라이브 찾기 한 쪽 크기를 더 작게(쪽 나누기 시험) */
export function fakeGoogle(files: FakeFile[], docs: Record<string, unknown> = {}, opts: { drivePageSize?: number } = {}): FakeGoogle {
  const calls: { method: string; url: string }[] = [];
  const docMap = new Map(Object.entries(docs));
  let tokens = 0;
  const auth = {
    accessToken: async () => {
      tokens++;
      return "fake-access-token";
    },
    markOk: () => {},
  };
  const fetchFn = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const u = new URL(input instanceof Request ? input.url : String(input));
    const method = init?.method ?? "GET";
    calls.push({ method, url: u.toString() });
    if (method !== "GET") return json(405, { error: { message: "가짜 Google 은 읽기만" } });
    if (u.host === "www.googleapis.com" && u.pathname === "/drive/v3/files") {
      const m = /value='((?:[^'\\]|\\.)*)'/.exec(u.searchParams.get("q") ?? "");
      const prop = m?.[1]?.replace(/\\(.)/g, "$1");
      const all = files.filter((f) => f.prop === prop).map((f) => ({ id: f.id, name: f.name }));
      // 쪽 나누기: pageSize 만큼씩, 다음 쪽은 nextPageToken(=시작 자리)
      const size = Math.min(Number(u.searchParams.get("pageSize") ?? 100) || 100, opts.drivePageSize ?? Infinity);
      const start = Number(u.searchParams.get("pageToken") ?? 0);
      const next = start + size < all.length ? String(start + size) : undefined;
      return json(200, { files: all.slice(start, start + size), ...(next ? { nextPageToken: next } : {}) });
    }
    const media = /^\/drive\/v3\/files\/([^/]+)$/.exec(u.pathname);
    if (u.host === "www.googleapis.com" && media && u.searchParams.get("alt") === "media") {
      const f = files.find((x) => x.id === decodeURIComponent(media[1]!));
      if (f?.bytes) return new Response(new Uint8Array(f.bytes), { status: 200, headers: { "content-type": f.mimeType ?? "application/octet-stream" } });
      return f?.json !== undefined ? new Response(JSON.stringify(f.json), { status: 200 }) : json(404, { error: { message: "없는 파일" } });
    }
    // 파일 정보(files.get, alt 없음) — 사진 크기·형식·찍은 때
    if (u.host === "www.googleapis.com" && media && !u.searchParams.has("alt")) {
      const f = files.find((x) => x.id === decodeURIComponent(media[1]!));
      if (!f) return json(404, { error: { message: "없는 파일" } });
      const size = f.size ?? f.bytes?.length;
      return json(200, {
        id: f.id,
        name: f.name,
        mimeType: f.mimeType ?? (f.json !== undefined ? "application/json" : "application/vnd.google-apps.spreadsheet"),
        ...(size != null ? { size: String(size) } : {}),
        createdTime: "2026-11-01T00:00:00.000Z",
        ...(f.imageTime ? { imageMediaMetadata: { time: f.imageTime } } : {}),
      });
    }
    const batch = /^\/v4\/spreadsheets\/([^/]+)\/values:batchGet$/.exec(u.pathname);
    if (u.host === "sheets.googleapis.com" && batch) {
      const f = files.find((x) => x.id === decodeURIComponent(batch[1]!));
      if (!f) return json(404, { error: { message: "없는 시트" } });
      const ranges = u.searchParams.getAll("ranges");
      return json(200, { valueRanges: ranges.map((r) => ({ range: r, ...(f.ranges?.[r]?.length ? { values: f.ranges[r] } : {}) })) });
    }
    const doc = /^\/v1\/documents\/([^/]+)$/.exec(u.pathname);
    if (u.host === "docs.googleapis.com" && doc) {
      const d = docMap.get(decodeURIComponent(doc[1]!));
      return d ? json(200, d) : json(404, { error: { message: "없는 문서" } });
    }
    return json(404, { error: { message: `가짜 Google 이 모르는 주소: ${u.pathname}` } });
  }) as typeof fetch;
  return { api: new GoogleApi(auth, fetchFn), calls, tokenCalls: () => tokens, files, docs: docMap };
}

/** 구글 문서 body 꼴 — 문단마다 { text, style?, bullet? } 또는 { image: 드라이브 파일 id } */
export function fakeDoc(paras: ({ text: string; style?: string; bullet?: boolean } | { image: string })[]): unknown {
  let at = 1;
  const content: unknown[] = [{ sectionBreak: {}, endIndex: 1 }];
  const inlineObjects: Record<string, unknown> = {};
  paras.forEach((p, i) => {
    if ("image" in p) {
      const id = `kix.img${i}`;
      inlineObjects[id] = { inlineObjectProperties: { embeddedObject: { imageProperties: { contentUri: "https://example.invalid/x", sourceUri: `https://drive.google.com/uc?export=download&id=${p.image}` } } } };
      content.push({ startIndex: at, endIndex: at + 2, paragraph: { elements: [{ inlineObjectElement: { inlineObjectId: id } }, { textRun: { content: "\n" } }] } });
      at += 2;
      return;
    }
    const text = `${p.text}\n`;
    content.push({
      startIndex: at,
      endIndex: at + text.length,
      paragraph: { elements: [{ textRun: { content: text } }], paragraphStyle: { namedStyleType: p.style ?? "NORMAL_TEXT" }, ...(p.bullet ? { bullet: { listId: "l1" } } : {}) },
    });
    at += text.length;
  });
  return { documentId: "fake", title: "가짜 문서", revisionId: "r1", body: { content }, inlineObjects };
}

/** 머리글 줄(직접 만드는 앱 idCheck — 칸 머리글들 + ID) */
export const headerRow = (headers: string[]): Cell[][] => [[...headers, "ID"]];
export const rangeFor = (title: string, cols: number) => `'${title}'!A2:${colLetter(cols)}`;
