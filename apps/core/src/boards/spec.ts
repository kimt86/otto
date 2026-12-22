// 대시보드 정의 검사와 자료 읽기(O-81). i18n-ignore-file — 도구 결과·오류(모델이 읽는 글)
// 정의에는 숫자를 담는 칸이 없다 — 모델은 「무엇을 어떻게」만 정하고 숫자는 늘 코드가 기록 표에서 센다(pages/records.ts).
import { BOARD_OPS, BOARD_SPLITS, BOARD_UNITS, buckets, bucketOf, byKey, fold, foldIn, prevRange, shiftBucket, splitPair, thresholdOf, within, type BoardPart, type BoardQuery, type BoardSpec, type BoardSplit, type BoardUnit, type PartData, type Series, type ValueUnit } from "@otto/shared/board";
import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import { APP_LABEL, recordDaily, recordLines } from "../pages/records.ts";

/** 기간마다 고를 수 있는 가장 긴 수 */
export const SPAN_MAX: Record<BoardUnit, number> = { day: 180, week: 104, month: 60, year: 15 };

const short = (n: number) => z.string().trim().min(1).max(n);
const Query = z.object({
  app: short(40).describe("ledger(가계부) workout(운동) meal(식사) travel reading diary memo custom:<앱 id>"),
  field: short(40).optional().describe("셀 칸: count(기본) · ledger amount · workout distance_km duration_min volume_kg reps set_weight_kg weight_kg fat_pct muscle_kg hr · meal kcal protein_g · custom 은 그 기록의 숫자 칸 key"),
  op: z.enum(BOARD_OPS).optional().describe("기본: field 가 있으면 sum, 없으면 count. 몸무게 같은 잰 값은 avg"),
  kind: short(40).optional().describe("ledger: expense(기본) income transfer · workout: run weight body other. 여럿이면 쉼표"),
  category: short(40).optional().describe("가계부 갈래"),
  slot: z.enum(["breakfast", "lunch", "dinner", "snack"]).optional().describe("식사 끼니"),
  terms: z.array(short(40)).max(12).optional().describe("메모·글에 든 낱말(OR)"),
  label: short(20).optional().describe("화면에 보일 짧은 이름(「달린 거리」)"),
});
const Split = z.enum(BOARD_SPLITS);
const Part = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("number"), q: Query, compare: z.boolean().optional() }),
  z.object({ kind: z.literal("bars"), q: Query, split: Split.optional() }),
  z.object({ kind: z.literal("pair"), a: Query, b: Query, at: z.number().finite().min(0).optional(), step: z.number().positive().optional() }),
  z.object({ kind: z.literal("rank"), q: Query, by: Split }),
  z.object({ kind: z.literal("days"), q: Query }),
  z.object({ kind: z.literal("list"), q: Query, limit: z.number().int().min(1).max(30).optional() }),
  z.object({ kind: z.literal("checks"), label: short(40).optional(), items: z.array(short(80)).min(1).max(40) }),
  z.object({ kind: z.literal("add"), hint: short(40).optional() }),
  z.object({ kind: z.literal("text"), text: short(400) }),
]);
/** 도구 입력 꼴(검사는 checkSpec 이 한 번 더) */
export const SpecIn = z.object({
  unit: z.enum(BOARD_UNITS).describe("막대 하나의 기간"),
  spans: z.array(z.number().int().min(1)).min(1).max(4).describe("고를 수 있는 기간 수(예: [4, 8, 12])"),
  span: z.number().int().min(1).describe("처음에 고른 것(spans 중 하나)"),
  parts: z.array(Part).min(1).max(8),
});

export class SpecError extends Error {}

/** 갈래가 되는 앱(records.ts groupCols 와 같은 규칙) */
const SPLIT_OF: Record<string, readonly BoardSplit[]> = { ledger: ["category", "method", "kind"], workout: ["kind", "exercise"], meal: ["slot", "place"] };

export function checkSpec(raw: unknown): BoardSpec {
  const r = SpecIn.safeParse(raw);
  if (!r.success) throw new SpecError(r.error.issues.slice(0, 4).map((i) => `${i.path.join(".")}: ${i.message}`).join(" / "));
  const s = r.data;
  const spans = [...new Set(s.spans)].sort((a, b) => a - b);
  if (spans.at(-1)! > SPAN_MAX[s.unit]) throw new SpecError(`${s.unit} 은 ${SPAN_MAX[s.unit]}까지만`);
  if (!spans.includes(s.span)) throw new SpecError("span 은 spans 중 하나여야 한다");
  for (const p of s.parts) {
    const split = p.kind === "bars" ? p.split : p.kind === "rank" ? p.by : undefined;
    if (split && "q" in p && !SPLIT_OF[p.q.app]?.includes(split)) throw new SpecError(`${p.q.app} 은 ${split} 로 나눌 수 없다(${SPLIT_OF[p.q.app]?.join("·") ?? "나눌 갈래 없음"})`);
    if (split && "q" in p && p.q.op && p.q.op !== "sum" && p.q.op !== "count" && p.kind === "bars") throw new SpecError("쌓는 막대는 sum·count 만");
  }
  return { ...s, spans } as BoardSpec;
}

const UNIT_OF: Record<string, ValueUnit> = { amount: "won", distance_km: "km", duration_min: "min", volume_kg: "kg", set_weight_kg: "kg", weight_kg: "kg", muscle_kg: "kg", fat_pct: "pct", hr: "bpm", reps: "reps", kcal: "kcal", protein_g: "g" };

const appName = (db: DatabaseSync, app: string): string => {
  const m = /^custom:(\d+)$/.exec(app);
  return m ? ((db.prepare("SELECT name FROM custom_apps WHERE id = ?").get(Number(m[1])) as { name: string } | undefined)?.name ?? app) : (APP_LABEL[app] ?? app);
};
const strip = (q: BoardQuery) => {
  const { label: _l, ...rest } = q;
  return Object.fromEntries(Object.entries(rest).filter(([, v]) => v !== undefined)) as unknown as Parameters<typeof recordDaily>[1];
};

export function series(db: DatabaseSync, q: BoardQuery, o: { from: string; to: string; split?: BoardSplit | undefined }): Series {
  const r = recordDaily(db, { ...strip(q), from: o.from, to: o.to }, o.split);
  return { op: r.op, unit: r.op === "count" ? "count" : (UNIT_OF[r.field] ?? ""), app: appName(db, q.app), rows: r.rows, last: r.last };
}

/** 부품 하나의 자료: 가장 긴 기간 + 견줄 앞 한 칸 */
export function partData(db: DatabaseSync, spec: BoardSpec, p: BoardPart, today: string): PartData {
  const from = shiftBucket(bucketOf(today, spec.unit), spec.unit, -Math.max(...spec.spans));
  const at = { from, to: today };
  switch (p.kind) {
    case "pair":
      return { kind: "pair", a: series(db, p.a, at), b: series(db, p.b, at) };
    case "list": {
      const lines = recordLines(db, { ...strip(p.q), to: today }, 200);
      return { kind: "list", app: appName(db, p.q.app), lines, last: lines[0]?.date ?? null };
    }
    case "number":
    case "days":
      return { kind: "series", s: series(db, p.q, at) };
    case "bars":
      return { kind: "series", s: series(db, p.q, { ...at, split: p.split }) };
    case "rank":
      return { kind: "series", s: series(db, p.q, { ...at, split: p.by }) };
    default:
      return { kind: "none" };
  }
}
/** 저장해 둔 대시보드 읽기 — 그사이 지운 기록이면 그 부품만 못 그린다 */
export function boardData(db: DatabaseSync, spec: BoardSpec, today: string): PartData[] {
  return spec.parts.map((p) => {
    try {
      return partData(db, spec, p, today);
    } catch {
      return { kind: "error" };
    }
  });
}

const n1 = (v: number | null) => (v === null ? "없음" : (Math.round(v * 10) / 10).toLocaleString("en-US"));
const name = (q: BoardQuery) => q.label ?? `${APP_LABEL[q.app] ?? q.app} ${q.field ?? "count"}`;

/** 모델에게 돌려주는 숫자 — 답 글의 결론은 이 숫자로만 쓴다. at: 사용자가 바꿔 둔 기준 */
export function boardText(spec: BoardSpec, data: readonly PartData[], today: string, picked: { span?: number | undefined; at?: Record<string, number> | undefined } = {}): string {
  const span = picked.span && spec.spans.includes(picked.span) ? picked.span : spec.span;
  const bs = buckets(today, spec.unit, span);
  const now = bs.at(-1)!;
  const out = [`기간: ${spec.unit} ${span}개(${bs[0]} ~ ${today}), 지금 기간은 ${now} 부터`];
  spec.parts.forEach((p, i) => {
    const d = data[i]!;
    if (d.kind === "error") return void out.push(`- ${p.kind}: 읽지 못함`);
    if (d.kind === "series") {
      const rows = within(d.s.rows, bs[0]!, today);
      if (!rows.length) return void out.push(`- ${p.kind} ${"q" in p ? name(p.q) : ""}: 이 기간 기록 없음${d.s.last ? `(마지막 ${d.s.last})` : ""}`);
      const label = `- ${p.kind} ${"q" in p ? name(p.q) : ""}(${d.s.op}${d.s.unit ? `, ${d.s.unit}` : ""})`;
      if (p.kind === "rank") return void out.push(`${label}: 지금 기간 ${byKey(within(rows, now, today), d.s.op).slice(0, 8).map((x) => `${x.key} ${n1(x.value)}`).join(", ") || "없음"}`);
      if (p.kind === "days") return void out.push(`${label}: 기록한 날 ${new Set(rows.map((r) => r[0])).size}일`);
      const prev = prevRange(now, spec.unit, today);
      const before = within(d.s.rows, prev.from, prev.to);
      out.push(`${label}: ${bs.slice(-14).map((b) => `${b} ${n1(foldIn(d.s, b, spec.unit))}`).join(" · ")} | 지금 기간 ${n1(fold(within(rows, now, today), d.s.op))}, 앞 기간 같은 날수(${prev.from}~${prev.to}) ${before.length ? n1(fold(before, d.s.op)) : "기록 없음"}`);
    } else if (d.kind === "pair" && p.kind === "pair") {
      const at = picked.at?.[String(i)] ?? thresholdOf(p, bs.map((b) => foldIn(d.a, b, spec.unit) ?? 0)).at;
      const s = splitPair(bs, spec.unit, d.a, d.b, at);
      out.push(
        s.over.n + s.under.n
          ? `- pair ${name(p.a)} × ${name(p.b)}: 둘 다 기록이 있는 기간만. 기준 ${at} 이상 ${s.over.n}개 기간의 ${name(p.b)} 평균 ${n1(s.over.avg)}, 아닌 ${s.under.n}개 기간 ${n1(s.under.avg)}. 같이 움직이는지까지만 말할 수 있다(원인은 모름)`
          : `- pair ${name(p.a)} × ${name(p.b)}: 둘 다 기록이 있는 기간이 없어 견줄 수 없다(마지막 ${d.a.last ?? "없음"} · ${d.b.last ?? "없음"})`,
      );
    } else if (d.kind === "list") out.push(`- list ${d.app}: ${d.lines.slice(0, 5).map((l) => `${l.date} ${l.line.slice(0, 40)}`).join(" / ") || "없음"}`);
  });
  return out.join("\n");
}
