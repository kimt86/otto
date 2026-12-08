// 나날로그 → OTTO 바꾸기(U47) — 순수 함수(구글·DB 모름). 시트 줄 읽기는 복사한 nanalog-read 가, 여기는 그 결과를 OTTO 칸으로.
import { createHash } from "node:crypto";
import type { Block } from "../nanalog-read/doc/blocks.ts";
import type { Account, Tx } from "../nanalog-read/ledger/ledger.ts";
import type { Row, Value } from "../nanalog-read/store/schema.ts";

// ── ext_id ─────────────────────────────
// 형식(U47b 가 기록을 찾을 때도 이 함수로): `nanalog:<앱>[:<탭>]:<시트 행 ID>`.
// 시트에서 직접 넣어 ID 가 없는 줄·ID 가 겹치는 줄은 값의 해시를 붙인다(`…:h:<16자>`) — 값이 그대로면 다시 돌려도 같은 열쇠.

export const EXT_PREFIX = "nanalog";

export function extIdOf(scope: string, row: { id: string; values: unknown; problems: string[] }): string {
  const dup = row.problems.some((p) => p.includes("ID 가 다른 줄과 겹쳐요"));
  if (row.id && !dup) return `${EXT_PREFIX}:${scope}:${row.id}`;
  const h = createHash("sha256").update(JSON.stringify(row.values)).digest("hex").slice(0, 16);
  return `${EXT_PREFIX}:${scope}:${row.id ? `${row.id}:` : ""}h:${h}`;
}

/** 가계부 거래 한 줄의 ext_id(U47 가 넣을 때와 U47b 가 사진을 붙일 기록을 찾을 때 같은 값) */
export function ledgerExtId(tx: Tx): string {
  return extIdOf("ledger", { id: tx.id, values: [tx.date, tx.memo, tx.amount, tx.to, tx.from, tx.note], problems: tx.problems });
}

// ── 가계부: 복식 → 단식 ─────────────────────────────
// 규칙은 apps/core/src/records/registry.ts 머리 주석 그대로:
//  지출(어디로가 「비용」 계정): 범주 = 어디로, 결제 수단 = 어디서 / 수입(어디서가 「수입」 계정): 범주 = 어디서, 결제 수단 = 어디로 /
//  나머지(자산·부채·자본 사이, 비용 환불·계정 탭에 없는 이름)는 이체: 범주 = 어디로, 결제 수단 = 어디서.

export interface LedgerInput {
  date: string;
  kind: "expense" | "income" | "transfer";
  amount: number;
  category: string | null;
  method: string | null;
  memo: string | null;
  note: string | null;
}

/** 거래 한 줄 → OTTO 가계부 칸. 날짜·금액을 못 읽으면 { skip: 까닭 } */
export function ledgerOf(tx: Tx, accounts: Account[]): { input: LedgerInput; warn: string[] } | { skip: string } {
  if (!tx.date) return { skip: "날짜를 못 읽음" };
  if (tx.amount == null || !(tx.amount > 0)) return { skip: "금액이 없거나 0 이하" };
  const type = new Map(accounts.map((a) => [a.name, a.type]));
  const warn: string[] = [];
  for (const n of [tx.to, tx.from]) if (n && !type.has(n)) warn.push(`계정 탭에 없는 이름 「${n}」`);
  const nz = (s: string) => (s.trim() ? s.trim() : null);
  let kind: LedgerInput["kind"];
  let category: string | null;
  let method: string | null;
  if (type.get(tx.to) === "비용") [kind, category, method] = ["expense", nz(tx.to), nz(tx.from)];
  else if (type.get(tx.from) === "수입") [kind, category, method] = ["income", nz(tx.from), nz(tx.to)];
  else [kind, category, method] = ["transfer", nz(tx.to), nz(tx.from)];
  return { input: { date: tx.date, kind, amount: tx.amount, category, method, memo: nz(tx.memo), note: nz(tx.note) }, warn };
}

// ── 본문 문서 → 마크다운 ─────────────────────────────

const HEADINGS: Record<string, string> = { TITLE: "#", HEADING_1: "#", SUBTITLE: "##", HEADING_2: "##", HEADING_3: "###", HEADING_4: "####", HEADING_5: "#####", HEADING_6: "######" };

/** 표 잠긴 블록의 sig(`t["a | b","c | d"]`) → 마크다운 표. 못 읽으면 null */
function tableOf(sig: string): string | null {
  if (!sig.startsWith("t")) return null;
  let rows: unknown;
  try {
    rows = JSON.parse(sig.slice(1));
  } catch {
    return null;
  }
  if (!Array.isArray(rows) || !rows.length) return null;
  const cells = rows.map((r) => String(r).split(" | ").map((c) => c.replace(/\n/g, "<br>").replace(/\|/g, "\\|")));
  const width = Math.max(...cells.map((r) => r.length));
  const line = (r: string[]) => `| ${[...r, ...Array(width - r.length).fill("")].join(" | ")} |`;
  return [line(cells[0]!), `|${" --- |".repeat(width)}`, ...cells.slice(1).map(line)].join("\n");
}

/**
 * 블록들 → 마크다운. 제목 문단은 #, 글머리는 -, 문단 안 줄바꿈은 줄바꿈 그대로, 링크 문단은 [글](주소).
 * 사진은 `![사진](drive:<드라이브 파일 id>)`(U47b 가 rec_photos 로 바꿀 자리), 파일을 모르는 사진은 빈 자리 주석, 표는 마크다운 표, 그 밖 잠긴 블록은 보이는 글.
 */
export function blocksToMarkdown(blocks: Block[]): string {
  const parts: { text: string; bullet: boolean }[] = [];
  for (const b of blocks) {
    if (b.kind === "text") {
      if (!b.text.trim()) {
        parts.push({ text: "", bullet: false });
        continue;
      }
      let t = b.text;
      if (b.link && !/https?:\/\//.test(t)) t = `[${t}](${b.link})`;
      const h = HEADINGS[b.style];
      if (h) t = `${h} ${t.replace(/\n/g, " ")}`;
      else if (b.bullet) t = `- ${t.replace(/\n/g, "\n  ")}`;
      parts.push({ text: t, bullet: !h && b.bullet });
    } else if (b.kind === "image") {
      parts.push({ text: b.file ? `![사진](drive:${b.file})` : "<!-- 사진(드라이브 파일을 몰라 옮기지 못함) -->", bullet: false });
    } else {
      const table = tableOf(b.sig);
      parts.push({ text: table ?? (b.preview?.trim() ? b.preview : `<!-- ${b.label} -->`), bullet: false });
    }
  }
  // 빈 문단은 문단 사이 간격일 뿐 — 글 사이를 빈 줄 하나로, 이어진 글머리는 붙여 쓴다
  let out = "";
  let prev: { text: string; bullet: boolean } | null = null;
  for (const p of parts) {
    if (!p.text) continue;
    out += prev ? (prev.bullet && p.bullet ? "\n" : "\n\n") : "";
    out += p.text;
    prev = p;
  }
  return out;
}

/** 블록 → 글 줄(웨이트 본문 읽기). 사진·잠긴 블록은 빠지고 그 수를 센다 */
export function textLines(blocks: Block[]): { lines: string[]; other: number } {
  const lines: string[] = [];
  let other = 0;
  for (const b of blocks) {
    if (b.kind === "text") lines.push(...b.text.split("\n").filter((l) => l.trim()));
    else other++;
  }
  return { lines, other };
}

// ── 웨이트 본문 → 세트 ─────────────────────────────
// 나날로그 웨이트 본문은 정해진 꼴이 없는 글이다. 줄마다 아래 꼴을 읽고, 못 읽는 줄은 그대로 돌려준다(운동 note 에 남김).
//  · 단위 꼴: `스쿼트 60kg 5회 3세트`(무게 kg·킬로, 횟수 회·reps·개, 세트 세트·sets — 어느 것이든 빠져도 됨, 무게나 횟수 하나는 있어야)
//  · 곱하기 꼴: `벤치프레스 60x5x3`·`60kg × 5 × 3` = 무게 × 횟수 × 세트(세트 없으면 1)
//  · 한 줄에 쉼표로 여러 개: `데드리프트 100kg 5회, 110kg 3회` — 숫자로 시작하는 조각은 앞 종목을 잇는다
//  · 줄 앞 글머리(-·•·1.)는 뗀다. 숫자 뒤에 남은 글은 세트 메모로.

export interface ParsedSet {
  exercise: string;
  weightKg: number | null;
  reps: number | null;
  note?: string;
}

const MAX_SETS_PER_LINE = 50;

function parseSegment(seg: string, prevExercise: string | null): { exercise: string; sets: ParsedSet[] } | null {
  const s = seg
    .replace(/[×＊*]/g, "x")
    .replace(/㎏/g, "kg")
    .trim();
  const at = s.search(/\d/);
  if (at < 0) return null;
  const exercise = s.slice(0, at).replace(/[:：\-–—]\s*$/, "").trim() || prevExercise;
  if (!exercise || !/[\p{L}]/u.test(exercise)) return null;
  let rest = ` ${s.slice(at)} `;
  let weight: number | null = null;
  let reps: number | null = null;
  let sets: number | null = null;
  const take = (re: RegExp): RegExpExecArray | null => {
    const m = re.exec(rest);
    if (m) rest = rest.slice(0, m.index) + " " + rest.slice(m.index + m[0].length);
    return m;
  };
  const mul = take(/(\d+(?:\.\d+)?)\s*(kg|킬로)?\s*x\s*(\d+)\s*(?:회|reps?|개)?(?:\s*x\s*(\d+)\s*(?:세트|sets?)?)?/i);
  if (mul) {
    weight = Number(mul[1]);
    reps = Number(mul[3]);
    sets = mul[4] ? Number(mul[4]) : null;
  } else {
    const w = take(/(\d+(?:\.\d+)?)\s*(?:kg|킬로)/i);
    if (w) weight = Number(w[1]);
    const r = take(/(\d+)\s*(?:회|reps?|개)(?![\p{L}])/iu);
    if (r) reps = Number(r[1]);
  }
  const st = take(/(\d+)\s*(?:세트|sets?)(?![\p{L}])/iu);
  if (st) sets = Number(st[1]);
  if (weight == null && reps == null) return null;
  // 단위 없는 숫자가 남으면 뜻을 모른다 — 그 줄은 읽지 않는다
  if (/\d/.test(rest)) return null;
  const leftover = rest.replace(/^[\s,.;:()（）/]+|[\s,.;:()（）/]+$/g, "").trim();
  const n = sets ?? 1;
  if (n < 1 || n > MAX_SETS_PER_LINE) return null;
  const one: ParsedSet = { exercise, weightKg: weight, reps, ...(leftover ? { note: leftover } : {}) };
  return { exercise, sets: Array.from({ length: n }, () => ({ ...one })) };
}

export function parseWeightBody(lines: string[]): { sets: ParsedSet[]; read: string[]; unread: string[] } {
  const sets: ParsedSet[] = [];
  const read: string[] = [];
  const unread: string[] = [];
  for (const raw of lines) {
    const line = raw.trim().replace(/^(?:[-*•·▪◦]|\d+[.)])\s+/, "");
    if (!line) continue;
    const segs = line.split(/\s*[,，;]\s*|\s+\/\s+/).filter(Boolean);
    let prev: string | null = null;
    const got: ParsedSet[] = [];
    let ok = segs.length > 0;
    for (const seg of segs) {
      const p = parseSegment(seg, prev);
      if (!p) {
        ok = false;
        break;
      }
      prev = p.exercise;
      got.push(...p.sets);
    }
    if (ok) {
      sets.push(...got);
      read.push(raw.trim());
    } else unread.push(raw.trim());
  }
  return { sets, read, unread };
}

/** 웨이트 운동 note: 시트 비고 + 본문에서 세트로 못 읽은 줄 */
export function weightNote(note: string, unread: string[]): string | null {
  const parts = [note.trim(), unread.length ? `본문에서 세트로 못 읽은 줄:\n${unread.join("\n")}` : ""].filter(Boolean);
  return parts.length ? parts.join("\n\n") : null;
}

// ── 시트 값 ─────────────────────────────

export const str = (v: Value | undefined): string | null => (typeof v === "string" && v.trim() ? v : typeof v === "number" ? String(v) : null);
export const num = (v: Value | undefined): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
/** 나날로그 별점은 0..max(0 = 안 매김), OTTO 는 1~5 — 0 은 빈 값 */
export const rating = (v: Value | undefined): number | null => {
  const n = num(v);
  return n != null && n >= 1 ? Math.min(5, Math.round(n)) : null;
};
export const list = (v: Value | undefined): string[] => (Array.isArray(v) ? v : []);
export const docOf = (r: Row, key: string): string | null => (typeof r.values[key] === "string" && r.values[key] ? (r.values[key] as string) : null);
