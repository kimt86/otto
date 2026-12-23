// 파일 탭 마크다운·뷰어의 순수 계산(옛 docs-model.ts 에서 옮겨 다듬음 — O-24).
// 주소 바꾸기는 레포 안 상대 경로만(relPathShape), `.git` 안·비밀 이름 파일은 링크로 만들지 않는다.
import { extOf, FILES_CSV_COLS, FILES_CSV_ROWS, homeBlocked, homePathShape, inGitDir, isHomePath, isSecretFile, relPathShape, scratchPathShape, scratchSecret } from "@otto/shared/files";

export const baseOf = (p: string) => p.slice(p.lastIndexOf("/") + 1);

/** 문서 안 상대 주소 → 레포 기준 경로. 레포 밖으로 넘치거나 주소 꼴(http:·data:·//·/·#)이면 null */
export function resolveRelative(src: string, docPath: string): string | null {
  const s = src.trim();
  if (!s || /^[a-z][a-z0-9+.-]*:/i.test(s) || s.startsWith("//") || s.startsWith("/") || s.startsWith("#") || s.includes("\\")) return null;
  let rel = s.split("#")[0]!.split("?")[0]!;
  try {
    rel = decodeURI(rel);
  } catch {
    return null;
  }
  const base = docPath.includes("/") ? docPath.slice(0, docPath.lastIndexOf("/")).split("/") : [];
  const out = [...base];
  for (const seg of rel.split("/")) {
    if (seg === "" || seg === ".") continue;
    if (seg === "..") {
      if (!out.length) return null;
      out.pop();
    } else out.push(seg);
  }
  // 홈 문서(`~/…`, O-97)의 상대 주소가 홈 위로 넘치면 레포 경로로 잘못 풀리지 않게 버린다
  if (isHomePath(docPath) && out[0] !== "~") return null;
  return out.length ? out.join("/") : null;
}

/**
 * 파일 탭으로 열어도 되는 레포 경로(모양·.git 밖·비밀 이름 아님).
 * 스크래치 문서(/tmp/claude-<uid>/…, O-50) 안 상대 주소는 절대 경로로 풀리므로 같은 스크래치 폴더 안이고 비밀 이름이 아니면 그대로 받는다.
 */
export function repoTarget(p: string | null): string | null {
  if (!p) return null;
  if (p.startsWith("/")) {
    const sc = scratchPathShape(p);
    return sc.ok && !scratchSecret(sc.parts) ? p : null;
  }
  if (isHomePath(p)) {
    const h = homePathShape(p);
    return h.ok && h.parts.length > 0 && !homeBlocked(h.parts) ? p : null;
  }
  const sh = relPathShape(p);
  if (!sh.ok || inGitDir(sh.parts) || isSecretFile(p)) return null;
  return p;
}

const IMG = new Set(["png", "jpg", "jpeg", "gif", "webp", "avif", "bmp"]);
/** 마크다운 그림 주소 → 원본으로 받을 레포 경로(그림 형식만). 아니면 null */
export function imageTarget(src: string, docPath: string): string | null {
  const p = repoTarget(resolveRelative(src, docPath));
  return p && IMG.has(extOf(p)) ? p : null;
}

/** 마크다운 링크 → 파일 탭 안 경로. 아니면 null */
export const linkTarget = (href: string, docPath: string): string | null => repoTarget(resolveRelative(href, docPath));

/** 바깥 링크로 열어도 되는 주소(http·https·mailto 만) */
export const isExternal = (href: string) => /^(https?:|mailto:)/i.test(href.trim());

// ── CSV·TSV(RFC 4180 따옴표) ──
export interface CsvTable {
  rows: string[][];
  /** 5,000행 × 100열을 넘어 잘림 */
  cut: boolean;
}
export function parseCsv(text: string, sep: string, maxRows = FILES_CSV_ROWS, maxCols = FILES_CSV_COLS): CsvTable {
  const rows: string[][] = [];
  let cut = false;
  let row: string[] = [];
  let cell = "";
  let q = false;
  let i = text.charCodeAt(0) === 0xfeff ? 1 : 0;
  const n = text.length;
  const endCell = () => {
    if (row.length < maxCols) row.push(cell);
    else cut = true;
    cell = "";
  };
  const endRow = (): boolean => {
    endCell();
    if (rows.length >= maxRows) {
      cut = true;
      return false;
    }
    rows.push(row);
    row = [];
    return true;
  };
  for (; i < n; i++) {
    const ch = text[i]!;
    if (q) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else q = false;
      } else cell += ch;
    } else if (ch === '"' && cell === "") q = true;
    else if (ch === sep) endCell();
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      if (!endRow()) return { rows, cut };
    } else cell += ch;
  }
  if (cell !== "" || row.length) endRow();
  return { rows, cut };
}

/** ANSI 색 글자 걷기(노트북 오류 흔적) */
// eslint-disable-next-line no-control-regex
export const stripAnsi = (s: string) => s.replace(/\u001b\[[0-9;?]*[ -/]*[@-~]/g, "");

/** 글 줄 수(끝 줄바꿈 하나는 줄로 치지 않음) */
export function lineCountOf(text: string): number {
  if (!text) return 0;
  const n = text.split("\n").length;
  return text.endsWith("\n") ? n - 1 : n;
}
