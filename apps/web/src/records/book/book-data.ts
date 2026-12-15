// 장부의 셈(순수) — 렌즈 load 합치기, 날마다 묶기, 날 머리 요약, 빈 자리, 대표 자리 리드 문장, 방금 넣은 줄 찾기.
import { josa } from "../delete-queue.ts";
import { koCount, mergeEntries, type DateRange, type Entry, type LensDef } from "../lens-types.ts";
import { APP_LENS, entryId, isSpend } from "./base-lenses.ts";
import { lineRaw, won } from "./line.tsx";
import { language, t } from "../../i18n.ts";
import type { PeriodItem } from "../period/period-api.ts";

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

/** 기본 렌즈(lineRaw)·렌즈 폴더(Row — values.slot) 어느 꼴이든 끼니 낱말(「아침」). 끼니가 아니면 undefined */
export const SLOT_WORD: Record<string, string> = {
  get breakfast() {
    return t("records.slotBreakfast");
  },
  get lunch() {
    return t("records.slotLunch");
  },
  get dinner() {
    return t("records.slotDinner");
  },
  get snack() {
    return t("records.slotSnack");
  },
};
export function mealWord(e: Entry): string | undefined {
  const v = (e.raw as { values?: Record<string, unknown> } | null)?.values;
  if (v && typeof v === "object" && typeof v["slot"] === "string") return SLOT_WORD[v["slot"]] ?? SLOT_WORD.snack;
  return lineRaw(e).word;
}

/** 렌즈 요약이 없는 렌즈의 낱말(기본 렌즈 raw 꼴) */
function fallbackSummary(id: string, list: Entry[], lens: LensDef | undefined): string {
  if (id === "money") {
    const spend = list.filter(isSpend).reduce((a, e) => a + (e.amount ?? 0), 0);
    return spend ? t("records.bookSpendAmount", { amount: won(spend) }) : t("records.lensMoney");
  }
  if (id === "food") {
    const main = [SLOT_WORD.breakfast, SLOT_WORD.lunch, SLOT_WORD.dinner];
    const meals = new Set(list.map(mealWord).filter((w) => !!w && main.includes(w))).size;
    return meals >= 2 ? t("records.bookMeals", { n: koCount(meals) }) : meals === 1 ? list.map(mealWord).find((w) => w !== SLOT_WORD.snack)! : SLOT_WORD.snack!;
  }
  const words = [...new Set(list.map((e) => lineRaw(e).word ?? lens?.label ?? t("records.bookRecord")))];
  return words.slice(0, 2).join(" · ");
}

/** 날 머리 요약: 「지출 34,500 · 달리기 7.7km · 세 끼 · 일기」 — 렌즈 순서대로, 렌즈가 summary 를 주면 그것 */
export function daySummary(es: Entry[], lenses: LensDef[]): string {
  const by = new Map<string, Entry[]>();
  for (const e of es) by.set(e.lens, [...(by.get(e.lens) ?? []), e]);
  const order = [...by.keys()].sort((a, b) => (lenses.find((l) => l.id === a)?.order ?? 999) - (lenses.find((l) => l.id === b)?.order ?? 999));
  return order
    .map((id) => {
      const list = by.get(id)!;
      const lens = lenses.find((l) => l.id === id);
      return lens?.summary ? lens.summary(list) : fallbackSummary(id, list, lens);
    })
    .filter(Boolean)
    .join(" · ");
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
  const have = new Set(todayEntries.filter((e) => e.lens === "food").map(mealWord));
  const out: Slot[] = [];
  for (const [w, h] of [[SLOT_WORD.breakfast!, 9], [SLOT_WORD.lunch!, 13], [SLOT_WORD.dinner!, 19]] as const) if (hour >= h && !have.has(w)) out.push({ label: w, fill: `${w} `, grain: "food" });
  for (const g of gaps) {
    if (g.app === "diary") out.push({ label: t("records.writingDiary"), fill: t("records.bookDiaryFill"), grain: "words" });
    else if (g.app === "ledger") out.push({ label: t("records.bookSpend"), fill: "", grain: "money" });
  }
  return out;
}

/** 「A와 B가」 「A, B와 C가」 · en 「A and B」 「A, B and C」 */
export function joinKo(words: string[]): string {
  if (!words.length) return "";
  if (words.length === 1) return words[0]!;
  const head = words.slice(0, -1).join(", ");
  if (language() === "en") return `${head} and ${words.at(-1)!}`;
  return `${head}${josa(head, "과", "와")} ${words.at(-1)!}`; // i18n-ignore — 한국어 조사
}

/** 빈 자리 중 묻는 것(지출은 「없을 수도 있는 날」이라 묻지 않는다) — 리드 문장과 목차 단 요약이 같이 쓴다 */
export const askWords = (slots: Slot[]): string[] => slots.filter((s) => s.grain !== "money").map((s) => s.label);

/** 전부 렌즈 대표 자리의 OTTO 한 문장 */
export function leadSentence(slots: Slot[], todayCount: number): string {
  const ask = askWords(slots);
  if (ask.length) {
    const j = joinKo(ask);
    return t("records.bookLeadAsk", { what: `${j}${josa(j, "이", "가")}` }); // i18n-ignore — 한국어 조사(영어는 빈 글)
  }
  if (!todayCount) return t("records.bookLeadEmpty");
  return t("records.bookLeadGood");
}

/** 줄 뒤의 core 기록 번호 — 기본 렌즈(raw.record.id)·렌즈 폴더 Row·다닌 곳(raw.id)·글 렌즈(raw.record.id) */
function recordIdOf(e: Entry): string | undefined {
  const r = e.raw as { id?: unknown; record?: { id?: unknown } } | null;
  if (!r || typeof r !== "object" || Array.isArray(r)) return undefined;
  const id = r.record && typeof r.record === "object" ? r.record.id : r.id;
  return typeof id === "number" || typeof id === "string" ? String(id) : undefined;
}

/** 렌즈 → core 기록 앱(렌즈 하나가 앱 하나인 것만 — 글은 raw.app 으로 안다. 읽은 것 줄은 책의 사건이라 밀어 지우지 않는다) */
const LENS_APP: Record<string, string> = { money: "ledger", body: "workout", food: "meal", place: "travel" };

/** 줄 뒤의 core 기록 {앱, 번호} — 지우기·방금 넣은 줄 찾기. 모르면 null */
export function sourceOf(e: Entry): { app: string; id: string } | null {
  const id = recordIdOf(e);
  const app = lineRaw(e).app ?? LENS_APP[e.lens];
  return id !== undefined && app ? { app, id } : null;
}

/**
 * 방금 넣은 기록(records.line 의 made {app,id}) → 장부 줄 id 집합.
 * 줄 id 꼴은 렌즈마다 다르다: 기본 렌즈 「ledger:7」, 렌즈 폴더 「money:7」(APP_LENS), 글 「diary-7」. 그 밖은 렌즈가 맞고 원본 번호가 같으면.
 */
export function freshIds(made: { app: string; id: number }[], entries: Entry[]): Set<string> {
  const out = new Set<string>();
  for (const m of made) {
    const lens = APP_LENS[m.app];
    const want = new Set([entryId(m.app, m.id), ...(lens ? [entryId(lens, m.id)] : []), `${m.app}-${m.id}`]);
    for (const e of entries) {
      if (want.has(e.id)) out.add(e.id);
      else if (lens === e.lens && recordIdOf(e) === String(m.id) && (lineRaw(e).app ?? m.app) === m.app) out.add(e.id);
    }
  }
  return out;
}

/** 줄 묶음 하나: 줄 하나 또는 접은 줄(같은 렌즈 한 줄짜리 셋 이상) */
export type DayPiece = { kind: "row"; entry: Entry } | { kind: "fold"; key: string; lens: string; text: string; entries: Entry[]; open: boolean };

/**
 * 한 날의 줄을 접는다 — 렌즈가 fold 를 주고, 그날 그 렌즈의 짝 없는 줄에 대해 글을 내면 그 줄들을 첫 자리에 한 줄로(design.md §5.3 추천값).
 * open 에 든 열쇠(「날짜|렌즈」)는 펼친 묶음 — 접은 줄(open) 바로 아래 그 줄들을 잇달아 둔다. 방금 넣은 줄이 든 묶음은 접지 않는다.
 */
export function foldDay(date: string, es: Entry[], lenses: LensDef[], open: ReadonlySet<string> = new Set(), fresh: ReadonlySet<string> = new Set()): DayPiece[] {
  const by = new Map<string, Entry[]>();
  for (const e of es) if (!e.pairId) by.set(e.lens, [...(by.get(e.lens) ?? []), e]);
  const folds = new Map<string, { key: string; text: string; entries: Entry[]; open: boolean }>();
  for (const [id, list] of by) {
    const key = `${date}|${id}`;
    const fold = lenses.find((l) => l.id === id)?.fold;
    if (!fold || list.some((e) => fresh.has(e.id))) continue;
    const text = fold(list);
    if (text) folds.set(id, { key, text, entries: list, open: open.has(key) });
  }
  const out: DayPiece[] = [];
  const placed = new Set<string>();
  for (const e of es) {
    const f = !e.pairId ? folds.get(e.lens) : undefined;
    if (!f) out.push({ kind: "row", entry: e });
    else if (!placed.has(e.lens)) {
      placed.add(e.lens);
      out.push({ kind: "fold", key: f.key, lens: e.lens, text: f.text, entries: f.entries, open: f.open });
      if (f.open) for (const x of f.entries) out.push({ kind: "row", entry: x });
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

/** 하루 지면의 한 줄 — 기록 줄(렌즈) 또는 core 가 준 들은 대화·끝낸 할 일 */
export type DayThing = { kind: "entry"; entry: Entry; time: string } | { kind: "extra"; item: PeriodItem; time: string };

/**
 * 하루 지면 차례(O-64): 방금 넣은 줄이 맨 위, 그다음 시각 이른 것부터(하루를 아침 → 밤으로 읽는다), 시각 없는 줄은 끝.
 * 한 입력에서 갈린 줄(pairId)은 붙여 둔다.
 */
export function dayThings(entries: Entry[], extras: PeriodItem[], fresh: ReadonlySet<string> = new Set()): DayThing[] {
  const all: DayThing[] = [...entries.map((e): DayThing => ({ kind: "entry", entry: e, time: e.time ?? "" })), ...extras.map((x): DayThing => ({ kind: "extra", item: x, time: x.time ?? "" }))];
  const isFresh = (d: DayThing) => (d.kind === "entry" && fresh.has(d.entry.id) ? 1 : 0);
  const sorted = all.sort((a, b) => isFresh(b) - isFresh(a) || (a.time ? 0 : 1) - (b.time ? 0 : 1) || a.time.localeCompare(b.time));
  const out: DayThing[] = [];
  const used = new Set<DayThing>();
  for (const d of sorted) {
    if (used.has(d)) continue;
    out.push(d);
    used.add(d);
    const pair = d.kind === "entry" ? d.entry.pairId : undefined;
    if (pair) for (const p of sorted) if (!used.has(p) && p.kind === "entry" && p.entry.pairId === pair) (out.push(p), used.add(p));
  }
  return out;
}
