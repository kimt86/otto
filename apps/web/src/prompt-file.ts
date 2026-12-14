// Claude Code 화면 입력창의 첨부(사진 + 아무 파일) 규칙. 한도는 core·relay 의 것(packages/shared relay.ts)과 같게 둔다.
// 리디자인 S2b(서버 계약 6): 파일은 종류를 가리지 않는다(.md·.png·.zip 등). relay 가 원래 확장자를 살린 이름으로 저장하고
// 보낼 글 끝에 「첨부 파일: <절대 경로>」 줄을 붙인다 — Claude Code 가 Read 로 읽는다. PDF 는 내용이 %PDF- 로 시작해야 한다.
// 사진(image/*)은 예전처럼 줄여서 사진으로 보낸다(Claude 가 바로 본다).
import type { PromptFile, PromptImage } from "./api.ts";
import { MAX_IMAGES } from "./prompt-image.ts";
import { t } from "./i18n.ts";

/** shared MAX_PROMPT_FILES · MAX_FILE_BYTES · MAX_FILES_TOTAL_BYTES 와 같은 값 */
export const MAX_FILES = 3;
export const MAX_FILE_BYTES = 25 * 1024 * 1024;
export const MAX_FILES_TOTAL_BYTES = 30 * 1024 * 1024;

/** 첨부 버튼: 아무 파일(사진도) */
export const ATTACH_ACCEPT = "";

type FileLike = Pick<File, "name" | "type" | "size">;

/** PDF 인가: mime 이 application/pdf 이거나, 이름이 .pdf(shared isPdfFile 과 같은 규칙) */
export function isPdfFile(f: Pick<File, "name" | "type">): boolean {
  return f.type === "application/pdf" || /\.pdf$/i.test(f.name.trim());
}

export const isImageFile = (f: Pick<File, "type">) => f.type.startsWith("image/");

/** 크기 글자: 2.3MB · 340KB · 512B */
export function formatSize(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1).replace(/\.0$/, "")}MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)}KB`;
  return `${bytes}B`;
}

/** 긴 파일 이름은 가운데를 줄인다(확장자가 보이게): 「아주긴설계…서v2.pdf」 */
export function middleEllipsis(name: string, max = 28): string {
  const chars = Array.from(name);
  if (chars.length <= max) return name;
  const tail = Math.floor((max - 1) / 2);
  const head = max - 1 - tail;
  return `${chars.slice(0, head).join("")}…${chars.slice(chars.length - tail).join("")}`;
}

/** 파일 칩의 확장자 꼬리표(대문자, 없으면 "파일") */
export function extOf(name: string): string {
  const m = name.trim().match(/\.([A-Za-z0-9]{1,8})$/);
  return m ? m[1]!.toUpperCase() : t("session.promptFileExtFallback");
}

/** 고른·붙여넣은·끌어다 놓은 파일을 나눈다. 한도를 넘거나 빈 파일이면 빼고 까닭 한 줄(error) */
export interface AttachPlan<F extends FileLike> {
  images: F[];
  files: F[];
  error: string | null;
}

export function planAttach<F extends FileLike>(files: F[], have: { images: number; fileBytes: number[] }): AttachPlan<F> {
  const images: F[] = [];
  const picked: F[] = [];
  const errors: string[] = [];
  let count = have.fileBytes.length;
  let total = have.fileBytes.reduce((a, b) => a + b, 0);
  for (const f of files) {
    if (f.size === 0) errors.push(t("session.promptFileEmpty", { name: f.name || t("session.promptFileThisFile") }));
    else if (isImageFile(f)) {
      if (have.images + images.length >= MAX_IMAGES) errors.push(t("session.promptFileMaxImages", { count: MAX_IMAGES }));
      else images.push(f);
    } else if (f.size > MAX_FILE_BYTES) errors.push(`${f.name}: ${t("session.promptFileTooBig")}`);
    else if (count >= MAX_FILES) errors.push(t("session.promptFileMaxFiles", { count: MAX_FILES }));
    else if (total + f.size > MAX_FILES_TOTAL_BYTES) errors.push(t("session.promptFileTotalTooBig"));
    else {
      picked.push(f);
      count++;
      total += f.size;
    }
  }
  return { images, files: picked, error: errors[0] ?? null };
}

/** 보내기 직전 한 번 더: 한도를 넘으면 까닭, 아니면 null */
export function attachError(images: number, fileBytes: number[]): string | null {
  if (images > MAX_IMAGES) return t("session.promptFileMaxImages", { count: MAX_IMAGES });
  if (fileBytes.length > MAX_FILES) return t("session.promptFileMaxFiles", { count: MAX_FILES });
  if (fileBytes.some((b) => b > MAX_FILE_BYTES)) return t("session.promptFileTooBig");
  if (fileBytes.reduce((a, b) => a + b, 0) > MAX_FILES_TOTAL_BYTES) return t("session.promptFileTotalTooBig");
  return null;
}

/** 프롬프트 요청 본문. 파일이 없으면 files 필드를 빼서 예전 모양 그대로 */
export function promptBody(text: string, images: PromptImage[], files: PromptFile[]): { text: string; images: PromptImage[]; files?: PromptFile[] } {
  return { text, images, ...(files.length ? { files } : {}) };
}

/** base64 가 PDF 머리(%PDF-)로 시작하나 — "%PDF-" 의 base64 는 "JVBERi0" */
export const looksLikePdf = (b64: string) => b64.startsWith("JVBERi0");

/** 파일을 보낼 모양(base64)으로 읽는다. mime 은 브라우저가 준 것 그대로(모르면 ""), PDF 는 내용도 확인 */
export function readAttachment(file: File): Promise<PromptFile> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => {
      const data = String(r.result).split(",")[1] ?? "";
      const name = file.name.trim() || "file";
      if (isPdfFile(file) && !looksLikePdf(data)) reject(new Error(t("session.promptFileNotPdf", { name })));
      else resolve({ mime: isPdfFile(file) ? "application/pdf" : file.type, name, data });
    };
    r.onerror = () => reject(new Error(t("session.promptFileReadFailed", { name: file.name })));
    r.readAsDataURL(file);
  });
}
