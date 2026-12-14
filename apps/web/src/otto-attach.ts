// OTTO 대화 첨부(2026-11-12 사용자 「첨부 기능을 만들어」): 사진 · PDF · 글 파일을 글과 함께 OTTO 에게.
// 한도는 core(apps/core/src/otto/attachments.ts)와 같게: 사진 4장(줄여서 보냄 — prompt-image.ts) · PDF 2개(각 10MB) · 글 파일 3개(각 200,000자), 한 번에 6개.
// Claude Code 세션 입력칸의 첨부(prompt-file.ts — 아무 파일, relay 가 경로로 넘김)와는 다른 길이다: OTTO 는 파일을 열 도구가 없어 내용을 직접 받는다.
import type { OttoAttachment } from "./api.ts";
import { isImageFile, isPdfFile } from "./prompt-file.ts";
import { prepareImage } from "./prompt-image.ts";
import { t } from "./i18n.ts";

export const MAX_ATTACH = 6;
export const MAX_IMAGES = 4;
export const MAX_PDFS = 2;
export const MAX_TEXTS = 3;
export const MAX_PDF_BYTES = 10 * 1024 * 1024;
export const MAX_TEXT_CHARS = 200_000;

/** 입력칸이 들고 있는 첨부 하나: 보낼 것 + 칩에 보일 것 */
export interface AttachItem {
  id: string;
  send: OttoAttachment;
  bytes: number;
  /** 사진 미리보기(data: 주소) */
  preview?: string;
}

const TEXT_EXT = /\.(txt|md|markdown|csv|tsv|json|jsonl|ya?ml|toml|ini|log|xml|html?|css|js|mjs|cjs|ts|tsx|jsx|py|rb|go|rs|java|kt|swift|c|h|cpp|sh|zsh|sql|srt|vtt)$/i;
type FileLike = Pick<File, "name" | "type" | "size">;

/** 파일 종류: 사진 · PDF · 글 파일 · 못 붙이는 것(null) */
export function attachKind(f: FileLike): "image" | "pdf" | "text" | null {
  if (isImageFile(f)) return "image";
  if (isPdfFile(f)) return "pdf";
  if (f.type.startsWith("text/") || f.type === "application/json" || TEXT_EXT.test(f.name.trim())) return "text";
  return null;
}

/**
 * 고른·붙여넣은·끌어다 놓은 파일 중 붙일 것과 뺀 까닭(첫 번째 것 한 줄). have: 이미 붙어 있는 것.
 * 종류별 한도·전체 6개·PDF 10MB·빈 파일을 여기서 거른다(글 파일 글자 수는 읽은 뒤 loadAttach 가).
 */
export function planOttoAttach<F extends FileLike>(files: F[], have: Pick<AttachItem, "send">[]): { take: F[]; error: string | null } {
  const n = { image: have.filter((a) => a.send.kind === "image").length, pdf: have.filter((a) => a.send.kind === "pdf").length, text: have.filter((a) => a.send.kind === "text").length };
  const max = { image: MAX_IMAGES, pdf: MAX_PDFS, text: MAX_TEXTS };
  const label = { image: t("otto.attachMaxImages", { count: MAX_IMAGES }), pdf: t("otto.attachMaxPdfs", { count: MAX_PDFS }), text: t("otto.attachMaxTexts", { count: MAX_TEXTS }) };
  let total = have.length;
  const take: F[] = [];
  const errors: string[] = [];
  for (const f of files) {
    const k = attachKind(f);
    if (!k) errors.push(t("otto.attachWrongKind", { name: f.name }));
    else if (f.size === 0) errors.push(t("otto.attachEmpty", { name: f.name }));
    else if (total >= MAX_ATTACH) errors.push(t("otto.attachMax", { count: MAX_ATTACH }));
    else if (n[k] >= max[k]) errors.push(label[k]);
    else if (k === "pdf" && f.size > MAX_PDF_BYTES) errors.push(t("otto.attachPdfBig", { name: f.name }));
    else if (k === "text" && f.size > MAX_TEXT_CHARS * 4) errors.push(t("otto.attachTextBig", { name: f.name }));
    else {
      take.push(f);
      n[k]++;
      total++;
    }
  }
  return { take, error: errors[0] ?? null };
}

function toBase64(b: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(",")[1] ?? "");
    r.onerror = () => reject(new Error(t("otto.attachReadFail")));
    r.readAsDataURL(b);
  });
}

let seq = 0;
/** 파일 하나를 읽어 보낼 모양으로(사진은 줄인다). 못 읽으면 예외(글 한 줄) */
export async function loadAttach(f: File): Promise<AttachItem> {
  const id = `at${++seq}`;
  const kind = attachKind(f);
  const name = f.name || (kind === "image" ? t("otto.attachPhoto") : t("otto.attachFile"));
  if (kind === "image") {
    const img = await prepareImage(f);
    return { id, send: { kind: "image", name, mime: img.mime, data: img.data }, bytes: Math.floor((img.data.length * 3) / 4), preview: `data:${img.mime};base64,${img.data}` };
  }
  if (kind === "pdf") return { id, send: { kind: "pdf", name, data: await toBase64(f) }, bytes: f.size };
  if (kind === "text") {
    const text = await f.text();
    if (text.length > MAX_TEXT_CHARS) throw new Error(t("otto.attachTextBig", { name }));
    if (text.includes("\u0000")) throw new Error(t("otto.attachNotText", { name }));
    return { id, send: { kind: "text", name, text }, bytes: f.size };
  }
  throw new Error(t("otto.attachWrongKind", { name }));
}

/** 메시지 meta.attachments(목록만) — 모양이 맞을 때만 */
export interface SentAttachment {
  kind: "image" | "pdf" | "text";
  name: string;
  bytes: number;
  /** 내려받는 주소 */
  href: string;
}
export function sentAttachments(m: { id: string; threadId: string; meta: Record<string, unknown> | null }): SentAttachment[] {
  const a = m.meta?.attachments as { items?: { kind?: unknown; name?: unknown; bytes?: unknown }[] } | undefined;
  if (!a || !Array.isArray(a.items)) return [];
  return a.items.flatMap((x, i) =>
    (x.kind === "image" || x.kind === "pdf" || x.kind === "text") && typeof x.name === "string"
      ? [{ kind: x.kind, name: x.name, bytes: typeof x.bytes === "number" ? x.bytes : 0, href: `/api/threads/${encodeURIComponent(m.threadId)}/messages/${encodeURIComponent(m.id)}/attachments/${i}` }]
      : [],
  );
}
