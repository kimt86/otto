// OTTO 대화 첨부(모모 momo/attachments.ts → U04): 사진 · PDF · 글 파일을 글과 함께 OTTO 에게 보낸다.
// - 사진·PDF 는 Messages API 내용 블록(image · document)으로 그 턴의 사용자 메시지에 넣는다(Agent SDK SDKUserMessage.message 는 MessageParam —
//   「content blocks (text, image, document, …)」, sdk.d.ts). 글 파일은 글로 풀어 보낼 글 뒤에 붙인다.
// - 파일은 <자료 폴더>/momo-uploads/<대화 id>/<묶음 id>/<번호>-<이름> 에 두고, 사용자 메시지 meta.attachments 에 목록(이름·종류·크기)만 적는다.
//   내용(base64)은 DB·감사 로그·이벤트에 넣지 않는다. 대화를 지우면 그 대화 폴더도 지운다.
// - 한도: 사진 4장(각 5MB) · PDF 2개(각 10MB) · 글 파일 3개(각 200KB 글자). 한 번에 6개까지.
import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { z } from "zod";
import { t } from "../i18n.ts";

export const MAX_ATTACH = 6;
export const MAX_IMAGES = 4;
export const MAX_PDFS = 2;
export const MAX_TEXTS = 3;
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
export const MAX_PDF_BYTES = 10 * 1024 * 1024;
export const MAX_TEXT_CHARS = 200_000;
/** 한 번에 받는 수(폰 공유는 따로 — share/files.ts SHARE_LIMITS) */
export interface AttachLimits {
  total: number;
  images: number;
  pdfs: number;
  texts: number;
}
const CHAT_LIMITS: AttachLimits = { total: MAX_ATTACH, images: MAX_IMAGES, pdfs: MAX_PDFS, texts: MAX_TEXTS };

const IMAGE_MIMES = ["image/jpeg", "image/png", "image/gif", "image/webp"] as const;
const Name = z.string().trim().min(1).max(200);
// base64 는 3바이트 → 4글자
const b64 = (bytes: number) => z.string().min(1).max(Math.ceil(bytes / 3) * 4 + 4);

export const AttachmentIn = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("image"), name: Name, mime: z.enum(IMAGE_MIMES), data: b64(MAX_IMAGE_BYTES) }),
  z.object({ kind: z.literal("pdf"), name: Name, data: b64(MAX_PDF_BYTES) }),
  z.object({ kind: z.literal("text"), name: Name, text: z.string().max(MAX_TEXT_CHARS) }),
]);
export type AttachmentIn = z.infer<typeof AttachmentIn>;

/** 메시지 meta.attachments — 내용 없이 목록만 */
export interface AttachmentMeta {
  group: string;
  items: { kind: "image" | "pdf" | "text"; name: string; mime: string; bytes: number }[];
}

/** 그 턴 사용자 메시지에 더할 내용 블록(사진·PDF) */
export type AttachBlock =
  | { type: "image"; source: { type: "base64"; media_type: (typeof IMAGE_MIMES)[number]; data: string } }
  | { type: "document"; source: { type: "base64"; media_type: "application/pdf"; data: string }; title: string };

export class AttachError extends Error {}

/** 저장할 파일 이름: 경로 조각·제어 글자를 빼고 80자 */
export function safeName(name: string): string {
  const base = name.replace(/[\\/]/g, "_").replace(/[\u0000-\u001f\u007f]/g, "").replace(/^\.+/, "").trim();
  return (base || "file").slice(0, 80);
}

function decode(data: string, what: string): Buffer {
  if (!/^[A-Za-z0-9+/]+=*$/.test(data)) throw new AttachError(t("coreAgent.attachUnreadable", { what }));
  return Buffer.from(data, "base64");
}

export interface Prepared {
  meta: AttachmentMeta;
  blocks: AttachBlock[];
  /** 보낼 글 뒤에 붙일 글(글 파일 내용 + 붙인 파일 목록) — 없으면 "" */
  promptTail: string;
}

/**
 * 받은 첨부를 살펴 파일로 저장하고, 모델에 넘길 블록·글과 메시지 meta 를 만든다. 한도·형식이 어긋나면 AttachError(아무것도 저장 안 함).
 */
export function prepareAttachments(dir: string, threadId: string, list: AttachmentIn[], limits: AttachLimits = CHAT_LIMITS): Prepared {
  if (list.length > limits.total) throw new AttachError(t("coreAgent.attachMax", { max: limits.total }));
  const count = (k: AttachmentIn["kind"]) => list.filter((a) => a.kind === k).length;
  if (count("image") > limits.images) throw new AttachError(t("coreAgent.attachMaxImages", { max: limits.images }));
  if (count("pdf") > limits.pdfs) throw new AttachError(t("coreAgent.attachMaxPdfs", { max: limits.pdfs }));
  if (count("text") > limits.texts) throw new AttachError(t("coreAgent.attachMaxTexts", { max: limits.texts }));

  const files: { name: string; body: Buffer }[] = [];
  const items: AttachmentMeta["items"] = [];
  const blocks: AttachBlock[] = [];
  const tail: string[] = [];
  for (const a of list) {
    const name = safeName(a.name);
    if (a.kind === "image") {
      const body = decode(a.data, name);
      if (body.length > MAX_IMAGE_BYTES) throw new AttachError(t("coreAgent.attachImageTooBig", { name }));
      files.push({ name, body });
      items.push({ kind: "image", name, mime: a.mime, bytes: body.length });
      blocks.push({ type: "image", source: { type: "base64", media_type: a.mime, data: a.data } });
    } else if (a.kind === "pdf") {
      const body = decode(a.data, name);
      if (body.length > MAX_PDF_BYTES) throw new AttachError(t("coreAgent.attachPdfTooBig", { name }));
      if (body.subarray(0, 5).toString("latin1") !== "%PDF-") throw new AttachError(t("coreAgent.attachNotPdf", { name }));
      files.push({ name, body });
      items.push({ kind: "pdf", name, mime: "application/pdf", bytes: body.length });
      blocks.push({ type: "document", source: { type: "base64", media_type: "application/pdf", data: a.data }, title: name });
    } else {
      if (a.text.includes("\u0000")) throw new AttachError(t("coreAgent.attachNotText", { name }));
      const body = Buffer.from(a.text, "utf8");
      files.push({ name, body });
      items.push({ kind: "text", name, mime: "text/plain; charset=utf-8", bytes: body.length });
      tail.push(`[첨부 파일: ${name}]\n${a.text}\n[첨부 파일 끝: ${name}]`); // i18n-ignore — 모델이 읽는 글
    }
  }
  const group = randomUUID();
  const base = path.join(dir, threadId, group);
  mkdirSync(base, { recursive: true });
  files.forEach((f, i) => writeFileSync(path.join(base, `${i}-${f.name}`), f.body, { mode: 0o600 }));
  // i18n-ignore — 아래 두 줄은 모델이 읽는 글
  const seen = items.filter((x) => x.kind !== "text").map((x) => `${x.kind === "image" ? "사진" : "PDF"} ${x.name}`);
  if (seen.length) tail.unshift(`(사용자가 이 글에 붙인 파일: ${seen.join(", ")})`); // i18n-ignore — 모델이 읽는 글
  return { meta: { group, items }, blocks, promptTail: tail.join("\n\n") };
}

/** 저장된 첨부 하나(없거나 주소가 이상하면 null) */
export function readAttachment(dir: string, threadId: string, meta: AttachmentMeta | null, index: number): { body: Buffer; mime: string; name: string } | null {
  const item = meta?.items[index];
  if (!meta || !item || !/^[0-9a-f-]{36}$/.test(meta.group) || !/^[\w-]+$/.test(threadId)) return null;
  const file = path.join(dir, threadId, meta.group, `${index}-${item.name}`);
  try {
    if (!statSync(file).isFile()) return null;
    return { body: readFileSync(file), mime: item.mime, name: item.name };
  } catch {
    return null;
  }
}

/** 메시지 meta 에서 첨부 목록(모양이 맞을 때만) */
export function attachmentsOf(meta: unknown): AttachmentMeta | null {
  const a = (meta as { attachments?: unknown } | null)?.attachments as AttachmentMeta | undefined;
  return a && typeof a.group === "string" && Array.isArray(a.items) ? a : null;
}

/** 대화를 지울 때 그 대화의 첨부 폴더도 지운다 */
export function removeThreadAttachments(dir: string, threadId: string): void {
  if (!/^[\w-]+$/.test(threadId)) return;
  rmSync(path.join(dir, threadId), { recursive: true, force: true });
}
