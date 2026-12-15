// 공유로 온 파일(O-60 더함) → 대화 첨부(otto/attachments.ts AttachmentIn). 이름·MIME 은 믿지 않고 바이트 머리로 가린다.
// - 사진: jpg·png·gif·webp 는 그대로, HEIC·TIFF·BMP 나 1.5MB 넘는 것은 sips 로 긴 변 2400 JPEG.
// - PDF 는 그대로. 워드(doc·docx)·rtf·odt 는 textutil, 엑셀(xlsx)·파워포인트(pptx)·한글(hwpx)은 zip.ts 로 글만 뽑는다.
// - 글 파일은 UTF-8(안 되면 EUC-KR). 폴더·압축 파일은 안의 파일을 하나씩 같은 길로. 영상·소리는 media 로 따로 넘긴다. 옛 한글(hwp) 등은 못 읽는다 → skipped 에 이름과 까닭.
// 변환은 임시 폴더에서 하고 바로 지운다.
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { MAX_IMAGE_BYTES, MAX_PDF_BYTES, MAX_TEXT_CHARS, type AttachmentIn, type AttachLimits } from "../otto/attachments.ts";
import { sniffPhoto } from "../photos/store.ts";
import { isMedia } from "./media.ts";
import { zipEntries, type ZipEntry } from "./zip.ts";

/** 한 번에 받는 몸 전체 */
export const MAX_SHARE_BYTES = 100 * 1024 * 1024;
/** 공유 한도 — 사진 여러 장을 한 번에 공유하는 일이 잦아 대화 첨부(4장)보다 넉넉히 */
export const SHARE_LIMITS: AttachLimits = { total: 24, images: 18, pdfs: 4, texts: 10 };
/** 공유한 사진 수(나머지 자리는 영상 장면) */
const MAX_PHOTOS = 10;
const MAX_MEDIA = 3;
/** 글 파일 합계(글자) */
const MAX_ALL_TEXT = 300_000;
/** 폴더·압축: 푸는 파일 수·푼 크기 합계, 문서 조각 하나 */
const MAX_ENTRIES = 40;
const MAX_UNPACKED = 200 * 1024 * 1024;
const MAX_PART = 30 * 1024 * 1024;
/** 모델에 넘기는 사진·PDF 합계(요청 하나 32MB 한도, base64 로 4/3 배) */
const MAX_BLOCK_BYTES = 20 * 1024 * 1024;
const SHRINK_OVER = 1.5 * 1024 * 1024;
const LONG_EDGE = "2400";

export interface SharedFile {
  name: string;
  bytes: Buffer;
}
export interface SharedFiles {
  attachments: AttachmentIn[];
  /** 영상·소리(뒤에서 받아쓰기·장면 뽑기 — media.ts) */
  media: SharedFile[];
  /** 못 읽은 파일 — 「이름(까닭)」 */
  skipped: string[];
}

const run = (bin: string, args: string[]): Promise<Buffer> =>
  new Promise((resolve, reject) => execFile(bin, args, { encoding: "buffer", timeout: 30_000, maxBuffer: 30 * 1024 * 1024 }, (e, out) => (e ? reject(e) : resolve(out))));

async function withTemp<T>(bytes: Buffer, ext: string, fn: (file: string, dir: string) => Promise<T>): Promise<T> {
  const dir = await mkdtemp(path.join(tmpdir(), "otto-share-"));
  try {
    const file = path.join(dir, `in.${ext}`);
    await writeFile(file, bytes, { mode: 0o600 });
    return await fn(file, dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

const toJpeg = (bytes: Buffer, ext: string) =>
  withTemp(bytes, ext, async (file, dir) => {
    const out = path.join(dir, "out.jpg");
    await run("/usr/bin/sips", ["-s", "format", "jpeg", "-s", "formatOptions", "85", "-Z", LONG_EDGE, file, "--out", out]);
    return readFile(out);
  });

const unxml = (s: string) =>
  s.replace(/&#(x?)([0-9a-f]+);/gi, (m, x: string, n: string) => {
    const code = Number.parseInt(n, x ? 16 : 10);
    return code <= 0x10ffff ? String.fromCodePoint(code) : m;
  })
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");
/** <tag>글</tag> 들의 글(이름 공간 앞머리는 무시) */
const tagText = (xml: string, tag: string) => [...xml.matchAll(new RegExp(`<(?:\\w+:)?${tag}(?:\\s[^>]*)?>([^<]*)</(?:\\w+:)?${tag}>`, "g"))].map((m) => unxml(m[1]!)).join("");
const paragraphs = (xml: string) => xml.split(/<\/(?:\w+:)?p>/).map((p) => tagText(p, "t")).filter((l) => l.trim()).join("\n");

/** xlsx 시트 XML 하나 → 탭으로 나눈 줄 */
export function sheetText(xml: string, shared: string[]): string {
  return [...xml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)]
    .map((r) =>
      [...r[1]!.matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)]
        .map((c) => {
          const inner = c[2] ?? "";
          const v = tagText(inner, "v");
          if (/\bt="s"/.test(c[1]!)) return shared[Number(v)] ?? "";
          return /\bt="inlineStr"/.test(c[1]!) ? tagText(inner, "t") : v;
        })
        .join("\t"),
    )
    .filter((l) => l.trim())
    .join("\n");
}

/** zip 꼴 문서(xlsx·pptx·hwpx) → 글. 그런 문서가 아니면 null */
function zipText(entries: ZipEntry[]): string | null {
  const byName = new Map(entries.map((e) => [e.name, e]));
  const part = (n: string) => byName.get(n)!.read(MAX_PART).toString("utf8");
  const pick = (re: RegExp) =>
    [...byName.keys()].filter((n) => re.test(n)).sort((a, b) => a.localeCompare(b, "en", { numeric: true })).slice(0, 100);
  const each = (list: string[], label: string, read: (xml: string) => string) => {
    const out: string[] = [];
    let size = 0;
    for (const [i, n] of list.entries()) {
      if (size > MAX_TEXT_CHARS) break;
      const text = read(part(n));
      size += text.length;
      out.push(`[${label} ${i + 1}]\n${text}`);
    }
    return out.join("\n\n");
  };
  // i18n-ignore-start — 모델이 읽는 글
  if (byName.has("xl/workbook.xml")) {
    const shared = byName.has("xl/sharedStrings.xml") ? part("xl/sharedStrings.xml").split("</si>").map((s) => tagText(s, "t")) : [];
    return each(pick(/^xl\/worksheets\/sheet\d+\.xml$/), "시트", (x) => sheetText(x, shared));
  }
  if (byName.has("ppt/presentation.xml")) return each(pick(/^ppt\/slides\/slide\d+\.xml$/), "슬라이드", paragraphs);
  const hwpx = pick(/^Contents\/section\d+\.xml$/);
  return hwpx.length ? each(hwpx, "구역", paragraphs) : null;
  // i18n-ignore-end
}

/** 공유한 폴더·압축 파일 → 안의 파일들(숨김 파일·맥 꼬리표 빼고). 문서이거나 zip 이 아니면 null */
function expandArchive(f: SharedFile): { files: SharedFile[]; skipped: string[] } | null {
  if (head(f.bytes, 4) !== "PK\x03\x04" || ["docx", "odt", "xlsx", "pptx", "hwpx"].includes(extOf(f.name))) return null;
  let entries: ZipEntry[];
  try {
    entries = zipEntries(f.bytes);
    if (entries.some((e) => /^(xl\/workbook\.xml|ppt\/presentation\.xml|word\/document\.xml|Contents\/section0\.xml)$/.test(e.name))) return null;
  } catch {
    return null;
  }
  const list = entries.filter((e) => !e.name.split("/").some((p) => p.startsWith(".") || p === "__MACOSX")).sort((a, b) => a.name.localeCompare(b.name, "ko", { numeric: true }));
  const files: SharedFile[] = [];
  const skipped: string[] = [];
  let left = MAX_UNPACKED;
  for (const e of list) {
    // i18n-ignore-start — 까닭은 모델·기계 입구 답이 읽는다
    if (files.length >= MAX_ENTRIES) {
      skipped.push(`${e.name}(한 번에 받는 수를 넘음)`);
      continue;
    }
    try {
      const bytes = e.read(left);
      left -= bytes.length;
      files.push({ name: e.name, bytes });
    } catch {
      skipped.push(`${e.name}(풀지 못함)`);
    }
    // i18n-ignore-end
  }
  return { files, skipped };
}

const docText = (bytes: Buffer, ext: string) =>
  withTemp(bytes, ext, async (file) => (await run("/usr/bin/textutil", ["-convert", "txt", "-encoding", "UTF-8", "-stdout", file])).toString("utf8"));

/** 글 파일이면 글, 아니면 null */
function plainText(b: Buffer): string | null {
  if (b.includes(0)) return null;
  for (const enc of ["utf-8", "euc-kr"]) {
    try {
      return new TextDecoder(enc, { fatal: true }).decode(b);
    } catch {
      /* 다음 */
    }
  }
  return null;
}

const extOf = (name: string) => path.extname(name).slice(1).toLowerCase();
const head = (b: Buffer, n: number) => b.subarray(0, n).toString("latin1");

async function readOne(f: SharedFile): Promise<AttachmentIn | string> {
  const { bytes } = f;
  const name = f.name.trim().slice(0, 200) || "file";
  const ext = extOf(name);
  // i18n-ignore-start — 까닭은 모델·기계 입구 답이 읽는다
  if (!bytes.length) return "빈 파일";
  const img = sniffPhoto(bytes);
  const other = /^(II\*\0|MM\0\*)/.test(head(bytes, 4)) ? "tiff" : head(bytes, 2) === "BM" && ext === "bmp" ? "bmp" : null;
  if (img || other) {
    const mime = img === "jpg" ? "image/jpeg" : img === "png" ? "image/png" : img === "gif" ? "image/gif" : img === "webp" ? "image/webp" : null;
    if (mime && bytes.length <= SHRINK_OVER) return { kind: "image", name, mime, data: bytes.toString("base64") };
    const jpg = await toJpeg(bytes, img ?? other!);
    if (jpg.length > MAX_IMAGE_BYTES) return "사진이 너무 큼";
    return { kind: "image", name: `${name.replace(/\.[^.]*$/, "")}.jpg`, mime: "image/jpeg", data: jpg.toString("base64") };
  }
  if (head(bytes, 5) === "%PDF-") return bytes.length > MAX_PDF_BYTES ? "PDF 가 10MB 를 넘음" : { kind: "pdf", name, data: bytes.toString("base64") };
  let text: string | null;
  if (head(bytes, 5) === "{\\rtf") text = await docText(bytes, "rtf");
  else if (head(bytes, 4) === "PK\x03\x04") text = ext === "docx" || ext === "odt" ? await docText(bytes, ext) : zipText(zipEntries(bytes));
  else if (head(bytes, 4) === "\xd0\xcf\x11\xe0") text = ext === "doc" ? await docText(bytes, "doc") : null;
  else text = plainText(bytes);
  if (text === null) return "읽을 수 없는 형식";
  if (!text.trim()) return "글이 없음";
  const cut = text.replaceAll("\0", "");
  return { kind: "text", name, text: cut.length > MAX_TEXT_CHARS ? `${cut.slice(0, MAX_TEXT_CHARS - 10)}\n(잘림)` : cut };
  // i18n-ignore-end
}

export async function readSharedFiles(files: SharedFile[]): Promise<SharedFiles> {
  const attachments: AttachmentIn[] = [];
  const skipped: string[] = [];
  const media: SharedFile[] = [];
  const flat = files.flatMap((f) => {
    const a = expandArchive(f);
    if (!a) return [f];
    skipped.push(...a.skipped);
    return a.files;
  });
  let chars = 0;
  const left = { image: MAX_PHOTOS, pdf: SHARE_LIMITS.pdfs, text: SHARE_LIMITS.texts };
  let blockBytes = 0;
  for (const f of flat) {
    const skip = (why: string) => skipped.push(`${f.name || "file"}(${why})`);
    if (!sniffPhoto(f.bytes) && isMedia(f)) {
      if (media.length < MAX_MEDIA) media.push(f);
      else skip("영상·소리는 한 번에 3개까지"); // i18n-ignore
      continue;
    }
    const r = attachments.length >= SHARE_LIMITS.total ? "한 번에 받는 수를 넘음" : await readOne(f).catch(() => "열지 못함"); // i18n-ignore
    if (typeof r === "string") {
      skip(r);
      continue;
    }
    const size = r.kind === "text" ? 0 : Math.floor((r.data.length * 3) / 4);
    if (left[r.kind] <= 0 || blockBytes + size > MAX_BLOCK_BYTES || (r.kind === "text" && chars + r.text.length > MAX_ALL_TEXT)) {
      skip("한 번에 받는 양을 넘음"); // i18n-ignore
      continue;
    }
    left[r.kind]--;
    blockBytes += size;
    if (r.kind === "text") chars += r.text.length;
    attachments.push(r);
  }
  return { attachments, media, skipped };
}
