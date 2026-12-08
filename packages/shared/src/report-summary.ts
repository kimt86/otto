// OTTO 보고·브리핑의 제목 한 줄과 요점(2026-11-01 앱 틀 다시 A6 — research/2026-11-01-앱-틀-다시/지시문-구현.md).
// 모델을 부르지 않고 본문에서 코드로 뽑는다. core 는 저장할 때 title 을 meta.title 에 넣고(runtime.ts),
// 웹은 소식 카드에서 meta.title 이 없으면(옛 메시지) 같은 함수로 본문 첫 줄을 제목으로 쓴다.
//   - 제목: 첫 줄(마크다운 기호를 뺀 글). 길면 첫 문장까지, 그래도 길면 TITLE_MAX 자에서 자르고 「…」.
//   - 요점: 제목 줄 다음 첫 덩어리가 목록이면 앞 3줄, 아니면 그 문단 한 덩어리. 브리핑 줄(`**라벨** 한 줄`)은 「라벨 · 글」 목록으로.

/** 제목 최대 글자 수(넘으면 첫 문장, 그래도 넘으면 자름) */
export const TITLE_MAX = 80;
/** 요점 목록 최대 줄 수 */
export const POINTS_MAX = 3;

const BRIEF_ROW = /^\s*\*\*([^*]+)\*\*\s*(.*)$/;
const LIST_ROW = /^\s{0,3}(?:[-*+]|\d+[.)])\s+(.*)$/;

/** 한 줄 마크다운 → 보이는 글(코드·링크·강조·머리 기호를 뺌, 공백 하나로) */
export function plainLine(md: string): string {
  return md
    .replace(/`([^`]*)`/g, "$1")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/^\s{0,3}(#{1,6}|>)\s*/, "")
    .replace(/(\*\*|__|~~)/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** 브리핑 줄이면 「라벨 · 글」, 아니면 null */
function briefRow(line: string): string | null {
  const m = line.match(BRIEF_ROW);
  if (!m) return null;
  const label = m[1]!.trim();
  const text = plainLine(m[2]!);
  return text ? `${label} · ${text}` : label;
}

/** 긴 줄은 첫 문장까지(그래도 길면 잘라 「…」) */
function shorten(s: string): string {
  if (s.length <= TITLE_MAX) return s;
  const m = s.match(/^(.{8,}?[.!?。])(?=\s|$)/);
  if (m && m[1]!.length <= TITLE_MAX) return m[1]!;
  return `${s.slice(0, TITLE_MAX - 1).trimEnd()}…`;
}

export interface ReportSummary {
  /** 제목 한 줄. 본문이 비었으면 null */
  title: string | null;
  /** 요점: 목록이면 앞 3줄(브리핑 줄 포함), 문단이면 그 문단 하나. 없으면 [] */
  points: string[];
  /** 요점이 목록인가(아니면 문단 하나) */
  list: boolean;
}

/** 본문 → 제목·요점. 코드 블록 안은 요점으로 쓰지 않는다 */
export function reportSummary(content: string): ReportSummary {
  const lines = content.replace(/\r\n?/g, "\n").split("\n");
  let i = 0;
  while (i < lines.length && !lines[i]!.trim()) i++;
  if (i >= lines.length) return { title: null, points: [], list: false };
  const first = lines[i]!;
  // 첫 줄이 목록 줄이면 목록 기호를 떼고 제목으로(요점은 그다음 줄부터)
  const firstText = briefRow(first) ?? plainLine(first.match(LIST_ROW)?.[1] ?? first);
  const title = firstText ? shorten(firstText) : null;
  i++;
  // 다음 덩어리(빈 줄 건너뜀). 코드 블록이면 요점 없음
  while (i < lines.length && !lines[i]!.trim()) i++;
  if (i >= lines.length || /^\s*```/.test(lines[i]!)) return { title, points: [], list: false };
  const block: string[] = [];
  while (i < lines.length && lines[i]!.trim() && !/^\s*```/.test(lines[i]!)) block.push(lines[i++]!);
  const rows = block.map((l) => briefRow(l) ?? (LIST_ROW.test(l) ? plainLine(l.match(LIST_ROW)![1]!) : null));
  if (rows.length && rows.every((r) => r !== null)) {
    const points = (rows as string[]).filter(Boolean).slice(0, POINTS_MAX);
    return { title, points, list: true };
  }
  // 「요약:」처럼 콜론으로 끝나는 머리 글 뒤에 목록이 오면 그 목록. 목록이 섞인 덩어리는 앞의 글 줄들만 문단으로
  const para: string[] = [];
  let k = 0;
  for (; k < block.length && rows[k] === null; k++) para.push(plainLine(block[k]!));
  const text = para.filter(Boolean).join(" ");
  const after = rows.slice(k).filter((r): r is string => !!r);
  if (k < block.length && /[:：]$/.test(text) && after.length) return { title, points: after.slice(0, POINTS_MAX), list: true };
  return { title, points: text ? [text] : [], list: false };
}
