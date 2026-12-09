// 장부의 셈(순수) — 렌즈 load 합치기, 날마다 묶기, 날 머리 요약, 빈 자리, 대표 자리 리드 문장, 방금 넣은 줄 찾기.
import { josa } from "../delete-queue.ts";
import { mergeEntries, type DateRange, type Entry, type LensDef } from "../lens-types.ts";
import { APP_LENS, entryId, isSpend } from "./base-lenses.ts";
import { lineRaw, won } from "./line.tsx";

export interface Loaded {
  entries: Entry[];
  /** 못 읽은 렌즈 낱말 */
  failed: string[];
  /** 모든 렌즈 load 가 끝나기까지(ms) */
  ms: number;
}

/**
 * 렌즈들의 load 를 함께 불러 합친다. only 를 주면 그 렌즈만(보관함처럼 hidden 이어도).
 * 하나가 실패해도 나머지는 그린다 — 실패는 낱말로 모아 caption 한 줄로.
 */
export async function loadEntries(lenses: LensDef[], range: DateRange, only?: string, clock: () => number = () => performance.now()): Promise<Loaded> {
  const t0 = clock();
  const pick = only ? lenses.filter((l) => l.id === only) : lenses.filter((l) => !l.hidden);
  const got = await Promise.allSettled(pick.map((l) => l.load(range)));
  const byLens: { lens: LensDef; entries: Entry[] }[] = [];
  const failed: string[] = [];
  got.forEach((g, i) => {
    const lens = pick[i]!;
    if (g.status === "fulfilled") byLens.push({ lens, entries: g.value.filter((e) => e.date >= range.from && e.date <= range.to) });
    else failed.push(lens.label);
  });
  return { entries: mergeEntries(byLens, !only), failed, ms: Math.round(clock() - t0) };
}

/** 날마다 묶기(새 날 먼저). 한 날 안은 방금 넣은 줄 → 시각 늦은 것 → 시각 없는 것. 한 입력에서 갈린 줄(pairId)은 붙여 둔다 */
export function groupByDay(entries: Entry[], fresh: ReadonlySet<string> = new Set()): { date: string; entries: Entry[] }[] {
  const map = new Map<string, Entry[]>();
  for (const e of entries) {
    const l = map.get(e.date);
    if (l) l.push(e);
    else map.set(e.date, [e]);
  }
  return [...map.entries()]
    .sort((a, b) => b[0].localeCompare(a[0]))
    .map(([date, es]) => ({ date, entries: orderDay(es, fresh) }));
}

function orderDay(es: Entry[], fresh: ReadonlySet<string>): Entry[] {
  const key = (e: Entry) => [fresh.has(e.id) ? 1 : 0, e.time ?? ""] as const;
  const sorted = [...es].sort((a, b) => {
    const [fa, ta] = key(a);
    const [fb, tb] = key(b);
    return fb - fa || tb.localeCompare(ta);
  });
  // 짝(pairId)이 떨어져 있으면 앞 줄 바로 뒤로 당긴다
  const out: Entry[] = [];
  const used = new Set<string>();
  for (const e of sorted) {
    if (used.has(e.id)) continue;
    out.push(e);
    used.add(e.id);
    if (e.pairId) for (const p of sorted) if (p.pairId === e.pairId && !used.has(p.id)) (out.push(p), used.add(p.id));
  }
  return out;
}

/** 줄의 짝 자리: 위 줄과 이어지나·아래 줄과 이어지나 */
export function pairEdges(es: Entry[], i: number): { up: boolean; down: boolean } {
  const e = es[i]!;
  if (!e.pairId) return { up: false, down: false };
  return { up: es[i - 1]?.pairId === e.pairId, down: es[i + 1]?.pairId === e.pairId };
}

const COUNT_WORD = ["", "한", "두", "세", "네", "다섯"];

/** 날 머리 요약: 「지출 34,500 · 달리기 · 세 끼 · 일기」 */
export function daySummary(es: Entry[], lenses: LensDef[]): string {
  const parts: string[] = [];
  const by = new Map<string, Entry[]>();
  for (const e of es) by.set(e.lens, [...(by.get(e.lens) ?? []), e]);
  const order = [...by.keys()].sort((a, b) => (lenses.find((l) => l.id === a)?.order ?? 999) - (lenses.find((l) => l.id === b)?.order ?? 999));
  for (const id of order) {
    const list = by.get(id)!;
    const lens = lenses.find((l) => l.id === id);
    if (id === "money") {
      const spend = list.filter(isSpend).reduce((a, e) => a + (e.amount ?? 0), 0);
      parts.push(spend ? `지출 ${won(spend)}` : "돈");
      continue;
    }
    if (id === "food") {
      const meals = list.filter((e) => ["아침", "점심", "저녁"].includes(lineRaw(e).word ?? "")).length;
      parts.push(meals ? `${COUNT_WORD[Math.min(meals, 5)]} 끼` : "간식");
      continue;
    }
    const words = [...new Set(list.map((e) => lineRaw(e).word ?? lens?.label ?? "기록"))];
    parts.push(words.slice(0, 2).join(" · "));
  }
  return parts.filter(Boolean).join(" · ");
}

/** 오늘 장의 빈 자리 하나 */
export interface Slot {
  /** 줄에 보이는 낱말(「저녁」「일기」) */
  label: string;
  /** 누르면 OTTO 줄에 채울 글 */
  fill: string;
  grain: string;
}

/**
 * 오늘 장의 빈 자리: 때가 지난 끼니(아침 9시·점심 13시·저녁 19시 넘어 없으면) + core 빈 곳(/api/records/gaps — 그날 기록이 없는 daily 기록).
 * gaps 의 app 은 core 앱 이름(ledger·diary).
 */
export function todaySlots(todayEntries: Entry[], gaps: { app: string }[], hour: number): Slot[] {
  const have = new Set(todayEntries.filter((e) => e.lens === "food").map((e) => lineRaw(e).word));
  const out: Slot[] = [];
  for (const [w, h] of [["아침", 9], ["점심", 13], ["저녁", 19]] as const) if (hour >= h && !have.has(w)) out.push({ label: w, fill: `${w} `, grain: "food" });
  for (const g of gaps) {
    if (g.app === "diary") out.push({ label: "일기", fill: "일기: ", grain: "words" });
    else if (g.app === "ledger") out.push({ label: "지출", fill: "", grain: "money" });
  }
  return out;
}

/** 「A와 B가」 「A, B와 C가」 */
export function joinKo(words: string[]): string {
  if (!words.length) return "";
  if (words.length === 1) return words[0]!;
  const head = words.slice(0, -1).join(", ");
  return `${head}${josa(head, "과", "와")} ${words.at(-1)!}`;
}

/** 전부 렌즈 대표 자리의 OTTO 한 문장 */
export function leadSentence(slots: Slot[], todayCount: number): string {
  const ask = slots.filter((s) => s.label !== "지출").map((s) => s.label);
  if (ask.length) {
    const j = joinKo(ask);
    return `${j}${josa(j, "이", "가")} 아직이에요.`;
  }
  if (!todayCount) return "오늘 첫 줄을 기다리고 있어요.";
  return "오늘 장이 잘 채워지고 있어요.";
}

/** 방금 넣은 기록(records.line 의 made) → 장부 줄 id 집합 */
export function freshIds(made: { app: string; id: number }[], entries: Entry[]): Set<string> {
  const out = new Set<string>();
  for (const m of made) {
    const want = entryId(m.app, m.id);
    for (const e of entries) {
      const rec = lineRaw(e).record as { id?: unknown } | undefined;
      if (e.id === want || (APP_LENS[m.app] === e.lens && rec?.id === m.id && (lineRaw(e).app ?? m.app) === m.app)) out.add(e.id);
    }
  }
  return out;
}

/** 달·해 줌의 날마다 값: 렌즈의 dayValue(없으면 줄 수) */
export function dayValues(entries: Entry[], lens: LensDef | null): Map<string, number> {
  const by = new Map<string, Entry[]>();
  for (const e of entries) by.set(e.date, [...(by.get(e.date) ?? []), e]);
  const out = new Map<string, number>();
  for (const [d, es] of by) out.set(d, lens?.dayValue ? lens.dayValue(es) : es.length);
  return out;
}

/** 값 → 농담 4단(0 은 빈 날) */
export function shade(v: number, max: number): 0 | 1 | 2 | 3 | 4 {
  if (!v || max <= 0) return 0;
  const r = v / max;
  return r > 0.75 ? 4 : r > 0.5 ? 3 : r > 0.25 ? 2 : 1;
}

/** 날마다 나온 종류(결 점 줄) — 렌즈 순서대로, 많아야 n 개 */
export function grainsOfDay(es: Entry[], lenses: LensDef[], n = 4): string[] {
  const ids = [...new Set(es.map((e) => e.lens))];
  return ids
    .map((id) => lenses.find((l) => l.id === id))
    .filter((l): l is LensDef => !!l)
    .sort((a, b) => a.order - b.order)
    .slice(0, n)
    .map((l) => l.grain);
}
