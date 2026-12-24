// 본문 마크다운 ↔ 편집기 블록(U37a). 모모 나날로그 공간은 구글 문서 JSON ↔ 블록(lib doc/blocks.ts parseDoc)이었다.
// OTTO 는 본문이 DB 마크다운(body_md — U22, U47 가 구글 문서를 마크다운으로 옮김)이라 같은 블록 모양을 마크다운에서 만든다. 편집기·보기 화면은 블록만 안다.
// 문단 하나 = 블록 하나: 글 문단(제목 #·##·###, 목록 줄 「- 」), 사진 한 장짜리 줄(![](주소)), 앱이 고치지 않는 것(표 「| … |」·코드 「```」)은 잠긴 블록으로 원문 그대로 둔다.
// 다시 마크다운으로: 문단 사이 빈 줄 하나, 이어진 목록 줄은 줄바꿈 하나, 빈 문단은 버린다, 잠긴 블록은 원문 그대로.
// 함정(가설 — 써 보며 확인): 문단 글이 「# 」·「- 」로 시작하면 다시 읽을 때 제목·목록이 된다(마크다운 규칙 그대로라 고치지 않음).
import { t } from "../i18n.ts";

export const NORMAL = "NORMAL_TEXT";
/** 제목 단계 → 문단 서식 이름(나날로그 블록과 같은 이름 — 편집기·보기 CSS 가 쓴다) */
const HEADINGS = ["HEADING_1", "HEADING_2", "HEADING_3"] as const;

export type Block =
  /** link — 문단에 걸린 첫 링크(보기 화면이 쓴다) */
  | { kind: "text"; text: string; style: string; bullet: boolean; link?: string }
  /** src — 사진 주소(같은 출처 /api/photos/<번호>/file 또는 https). upload — 앱에서 방금 올린 사진 번호 */
  | { kind: "image"; src: string; alt: string; upload?: number }
  /** 잠긴 블록 — raw 는 마크다운 원문(그대로 다시 쓴다), rows 는 표 칸들, preview 는 보일 글 */
  | { kind: "locked"; label: string; raw: string; rows?: string[][]; preview?: string };

export const textBlock = (text = "", style = NORMAL, bullet = false): Block => ({ kind: "text", text, style, bullet });

/** 같은 블록인가(바뀌었나 볼 때) */
export const keyOf = (b: Block): string => (b.kind === "text" ? `t\u0001${b.style}\u0001${b.bullet ? 1 : 0}\u0001${b.text}` : b.kind === "image" ? `i\u0001${b.src}` : `l\u0001${b.raw}`);
export const sameBlocks = (a: Block[], b: Block[]) => a.length === b.length && a.every((x, i) => keyOf(x) === keyOf(b[i]!));

const HEADING = /^(#{1,6})\s+(.*)$/;
const BULLET = /^\s*[-*+]\s+(.*)$/;
const IMAGE = /^!\[([^\]]*)\]\(([^)\s]+)\)\s*$/;
const FENCE = /^\s*(```|~~~)/;
const TABLE = /^\s*\|/;
const special = (l: string) => HEADING.test(l) || BULLET.test(l) || IMAGE.test(l) || FENCE.test(l) || TABLE.test(l);
const LINK = /\[[^\]]*\]\(([^)\s]+)\)|(https?:\/\/[^\s<>()]+)/;

const tableRow = (l: string) =>
  l
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((c) => c.trim());
const isRule = (cells: string[]) => cells.length > 0 && cells.every((c) => /^:?-{2,}:?$/.test(c));

/** 마크다운 → 블록 */
export function fromMarkdown(md: string | null | undefined): Block[] {
  const lines = (md ?? "").replace(/\r\n?/g, "\n").split("\n");
  const out: Block[] = [];
  let i = 0;
  while (i < lines.length) {
    const l = lines[i]!;
    if (!l.trim()) {
      i++;
      continue;
    }
    const fence = FENCE.exec(l);
    if (fence) {
      const start = i;
      i++;
      while (i < lines.length && !lines[i]!.trim().startsWith(fence[1]!)) i++;
      const end = Math.min(i, lines.length - 1);
      const raw = lines.slice(start, end + 1).join("\n");
      out.push({ kind: "locked", label: t("records.docCode"), raw, preview: lines.slice(start + 1, i).join("\n") });
      i = end + 1;
      continue;
    }
    if (TABLE.test(l)) {
      const start = i;
      while (i < lines.length && TABLE.test(lines[i]!)) i++;
      const raw = lines.slice(start, i).join("\n");
      const rows = lines
        .slice(start, i)
        .map(tableRow)
        .filter((r) => !isRule(r));
      out.push({ kind: "locked", label: t("records.docTable"), raw, rows, preview: rows.map((r) => r.join(" | ")).join(" / ") });
      continue;
    }
    const img = IMAGE.exec(l);
    if (img) {
      out.push({ kind: "image", alt: img[1]!, src: img[2]! });
      i++;
      continue;
    }
    const h = HEADING.exec(l);
    if (h) {
      out.push(withLink(textBlock(h[2]!.trim(), HEADINGS[Math.min(h[1]!.length, 3) - 1]!)));
      i++;
      continue;
    }
    const b = BULLET.exec(l);
    if (b) {
      out.push(withLink(textBlock(b[1]!, NORMAL, true)));
      i++;
      continue;
    }
    // 글 문단 — 빈 줄이나 다른 꼴의 줄이 나올 때까지(문단 안 줄바꿈은 \n 그대로)
    const start = i;
    i++;
    while (i < lines.length && lines[i]!.trim() && !special(lines[i]!)) i++;
    out.push(withLink(textBlock(lines.slice(start, i).join("\n"))));
  }
  return out;
}

function withLink(b: Block): Block {
  if (b.kind !== "text") return b;
  const m = LINK.exec(b.text);
  const link = m?.[1] ?? m?.[2];
  return link ? { ...b, link } : b;
}

/** 블록 → 마크다운 */
export function toMarkdown(blocks: Block[]): string {
  const parts: { s: string; bullet: boolean }[] = [];
  for (const b of blocks) {
    if (b.kind === "text") {
      if (!b.text.trim()) continue;
      const level = (HEADINGS as readonly string[]).indexOf(b.style);
      if (b.bullet) parts.push({ s: `- ${b.text.replace(/\n/g, "\n  ")}`, bullet: true });
      else if (level >= 0 || b.style === "TITLE") parts.push({ s: `${"#".repeat(level >= 0 ? level + 1 : 1)} ${b.text.replace(/\n/g, " ")}`, bullet: false });
      else parts.push({ s: b.text, bullet: false });
    } else if (b.kind === "image") parts.push({ s: `![${b.alt}](${b.src})`, bullet: false });
    else parts.push({ s: b.raw, bullet: false });
  }
  return parts.map((p, i) => (i === 0 ? p.s : `${p.bullet && parts[i - 1]!.bullet ? "\n" : "\n\n"}${p.s}`)).join("");
}

const VIDEO = /\.(mov|mp4|m4v|webm)$/i;
const AUDIO = /\.(m4a|mp3|wav|aac|ogg)$/i;

/**
 * 첨부 동영상·녹음 줄 — 「[🎬 IMG_1.mov](/api/photos/3/file)」처럼 링크 하나뿐인 줄이고 이름이 동영상·소리면. 아니면 null.
 * (나날로그는 드라이브 파일 주소였다 — OTTO 는 같은 출처 주소만 받는다)
 */
export function mediaOf(b: Block): { kind: "video" | "audio"; src: string; name: string } | null {
  if (b.kind !== "text" || b.text.includes("\n")) return null;
  const m = /^\[([^\]]+)\]\((\/api\/[^)\s]+)\)$/.exec(b.text.trim());
  if (!m) return null;
  const name = m[1]!.replace(/^[^\p{L}\p{N}]+/u, "").trim();
  const kind = VIDEO.test(name) ? "video" : AUDIO.test(name) ? "audio" : null;
  return kind ? { kind, src: m[2]!, name } : null;
}

/** 재생할 수 없는 첨부(PDF 등) — 「[📄 표.pdf](/api/attachments/…)」 링크 하나뿐인 줄. 아니면 null */
export function fileOf(b: Block): { src: string; name: string } | null {
  const m = b.kind === "text" && !mediaOf(b) ? /^\[([^\]\n]+)\]\((\/api\/attachments\/[^)\s]+)\)$/.exec(b.text.trim()) : null;
  return m ? { src: m[2]!, name: m[1]! } : null;
}
