// 세션에 보낼 사진 준비(세션 상세·Claude Code 화면 입력창이 같이 씀).
import type { PromptImage } from "./api.ts";
import { t } from "./i18n.ts";

/** 한 번에 보낼 수 있는 사진 수 */
export const MAX_IMAGES = 4;

const SUPPORTED = ["image/jpeg", "image/png", "image/gif", "image/webp"];
/** 이 크기 이하의 지원 형식은 그대로, 아니면(아이폰 HEIC·큰 사진) 긴 변 2000px JPEG 로 줄인다 */
const KEEP_BYTES = 3_500_000;
const MAX_SIDE = 2000;

function blobToBase64(b: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(",")[1] ?? "");
    r.onerror = () => reject(new Error(t("session.promptImageReadFailed")));
    r.readAsDataURL(b);
  });
}

export async function prepareImage(file: File): Promise<PromptImage> {
  if (SUPPORTED.includes(file.type) && file.size <= KEEP_BYTES) {
    return { mime: file.type as PromptImage["mime"], data: await blobToBase64(file) };
  }
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error(t("session.promptImageUnsupported")));
      el.src = url;
    });
    const scale = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(img.naturalWidth * scale);
    canvas.height = Math.round(img.naturalHeight * scale);
    canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.85));
    if (!blob) throw new Error(t("session.promptImageShrinkFailed"));
    return { mime: "image/jpeg", data: await blobToBase64(blob) };
  } finally {
    URL.revokeObjectURL(url);
  }
}
