// 쪽 본문 글 다루기(O-72) — 인용 표시·검사·내보내기 꼴. 모델 없이(순수).
// i18n-ignore-file — 모델이 쓰는 본문 꼴·검사 이유(로그)
//   본문은 마크다운. 문장(줄) 끝에 근거를 [c:조각 id] 또는 [f:기억 사실 id] 로 단다(여럿이면 [c:1][c:2]).
//   근거가 없는 줄은 OTTO 의 추론으로 보인다(화면이 표시). 바뀐 사실은 지우지 않고 「이전엔 … (날짜, 근거)」 줄로 남긴다.

export const CITE_RE = /\[(c|f):(\d+)\]/g;
const HAS_CITE = /\[(c|f):\d+\]/;

export interface Cite {
  type: "c" | "f";
  id: number;
  /** 본문 줄 번호(1부터) */
  line: number;
}

export function citesOf(body: string): Cite[] {
  const out: Cite[] = [];
  body.split("\n").forEach((l, i) => {
    for (const m of l.matchAll(CITE_RE)) out.push({ type: m[1] as "c" | "f", id: Number(m[2]), line: i + 1 });
  });
  return out;
}

/** 줄의 인용 표시를 걷은 글 */
export const stripCites = (l: string): string => l.replace(CITE_RE, "").replace(/\s+$/, "");

/** 본문의 글 줄(머리·빈 줄 빼고) 중 근거 없는 줄 수 */
export function uncitedLines(body: string): string[] {
  return body
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l && !/^#/.test(l) && !HAS_CITE.test(l));
}

/** 숫자+단위(금액·거리·무게·횟수 …) — 쪽 글의 숫자는 인용한 조각에 그대로 있어야 한다 */
const NUMBER_RE = /(\d[\d,]*(?:\.\d+)?)\s*(원|만\s*원|kg|km|m|회|건|세트|분|시간|%|kcal|번)/g;

export interface CheckInput {
  body: string;
  /** 쓸 수 있는 근거: 조각 id → 조각 글, 사실 id → 사실 글 */
  chunks: Map<number, string>;
  facts: Map<number, string>;
  /** 사용자가 쓴 줄(그대로 있어야 함) */
  userLines: string[];
  maxChars?: number;
}

/** 모델이 쓴 본문 검사. 문제가 없으면 null, 있으면 이유 */
export function checkBody(i: CheckInput): string | null {
  const body = i.body.trim();
  if (!body) return "빈 본문";
  if (body.length > (i.maxChars ?? 16_000)) return "본문이 너무 김";
  for (const c of citesOf(body)) {
    if (c.type === "c" && !i.chunks.has(c.id)) return `모르는 조각 [c:${c.id}]`;
    if (c.type === "f" && !i.facts.has(c.id)) return `모르는 사실 [f:${c.id}]`;
  }
  const lines = new Set(body.split("\n").map((l) => l.trim()));
  for (const u of i.userLines) if (!lines.has(u.trim())) return `사용자 줄이 빠짐: ${u.slice(0, 40)}`;
  // 숫자는 그 줄이 인용한 근거 글에 있어야 한다(모델이 숫자를 지어내지 않게) — 사용자 줄은 빼고
  const userSet = new Set(i.userLines.map((u) => u.trim()));
  for (const raw of body.split("\n")) {
    const l = raw.trim();
    if (!l || userSet.has(l)) continue;
    const nums = [...stripCites(l).matchAll(NUMBER_RE)].map((m) => m[1]!.replace(/,/g, ""));
    if (!nums.length) continue;
    const cited = [...l.matchAll(CITE_RE)].map((m) => (m[1] === "c" ? i.chunks.get(Number(m[2])) : i.facts.get(Number(m[2]))) ?? "").join("\n").replace(/,/g, "");
    for (const n of nums) if (!cited.includes(n)) return `근거에 없는 숫자 ${n}: ${l.slice(0, 50)}`;
  }
  return null;
}

/** 근거 표시 → 각주 번호로(내보내기·도구 글): 「…했다.[1][2]」 + 각주 목록 */
export function footnoted(body: string, label: (type: "c" | "f", id: number) => string): { text: string; notes: string[] } {
  const order = new Map<string, number>();
  const notes: string[] = [];
  const text = body.replace(CITE_RE, (_m, t: "c" | "f", id: string) => {
    const k = `${t}:${id}`;
    let n = order.get(k);
    if (!n) {
      n = order.size + 1;
      order.set(k, n);
      notes.push(label(t, Number(id)));
    }
    return `[${n}]`;
  });
  return { text, notes };
}
