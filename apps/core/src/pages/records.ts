// 기록 숫자(O-72) — 쪽의 「기록」 칸과 비서 도구 records_stats 가 쓰는 셈. 숫자는 늘 코드가 기록 표에서 센다(모델이 쓰지 않는다).
// i18n-ignore-file — 도구 결과(모델이 읽는 글)·개발자 오류. 화면 글은 web 이 숫자만 받아 단다.
//   - 앱: ledger(가계부)·workout(운동, 세트는 rec_workout_sets)·meal·travel·reading·diary·memo·custom:<앱 id>(사용자 앱 — 회의록 포함).
//   - 보관함(vault_items)은 앱 목록에 없다 — 셀 수 없다.
//   - 묶음 거르기(page_records.filter): kind·category·terms(메모·글에 든 낱말 — "@aliases" 면 그 쪽의 이름·별칭)·from·to·id.
import { localDay } from "@otto/shared/tz";
import type { DatabaseSync } from "node:sqlite";

type Row = Record<string, unknown>;

export const RECORD_APPS = ["ledger", "workout", "meal", "travel", "reading", "diary", "memo"] as const;
export const APP_LABEL: Record<string, string> = { ledger: "가계부", workout: "운동", meal: "식사", travel: "여행", reading: "독서", diary: "일기", memo: "메모" };

interface AppDef {
  table: string;
  date: string;
  /** 낱말을 찾는 글 칸 */
  text: string[];
  /** 한 줄 글(최근 줄) */
  line: (r: Row) => string;
}

const s = (v: unknown) => (v === null || v === undefined ? "" : String(v));
const won = (n: number) => `${Math.round(n).toLocaleString("en-US")}원`;

const APPS: Record<string, AppDef> = {
  ledger: { table: "rec_ledger", date: "date", text: ["memo", "note", "category", "method"], line: (r) => `${s(r.kind) === "income" ? "수입" : s(r.kind) === "transfer" ? "이체" : "지출"} ${won(Number(r.amount))} · ${[s(r.category), s(r.memo)].filter(Boolean).join(" · ")}` },
  workout: {
    table: "rec_workout",
    date: "date",
    text: ["title", "note", "tags"],
    line: (r) => [s(r.title) || s(r.kind), r.distance_m ? `${(Number(r.distance_m) / 1000).toFixed(2)}km` : "", r.duration_s ? `${Math.round(Number(r.duration_s) / 60)}분` : ""].filter(Boolean).join(" · "),
  },
  meal: { table: "rec_meal", date: "date", text: ["food", "place", "note"], line: (r) => [s(r.food), s(r.place)].filter(Boolean).join(" · ") },
  travel: { table: "rec_travel", date: "start_date", text: ["title", "place", "note", "tags"], line: (r) => `${s(r.title)} · ${s(r.start_date)}${s(r.end_date) ? `~${s(r.end_date)}` : ""}` },
  reading: { table: "rec_reading", date: "COALESCE(started, finished, substr(created_at, 1, 10))", text: ["title", "author", "note"], line: (r) => [s(r.title), s(r.author), READING[s(r.status)] ?? ""].filter(Boolean).join(" · ") },
  diary: { table: "rec_diary", date: "date", text: ["title", "body_md", "place", "people", "tags"], line: (r) => s(r.title) || s(r.body_md).slice(0, 40) },
  memo: { table: "rec_memo", date: "COALESCE(date, substr(created_at, 1, 10))", text: ["title", "body_md", "tags"], line: (r) => s(r.title) || s(r.body_md).slice(0, 40) },
};

/** 독서 상태 낱말(줄에 보이는 글) */
const READING: Record<string, string> = { reading: "읽는 중", want: "읽고 싶음", done: "다 읽음", paused: "쉬는 중", dropped: "그만둠" }; // i18n-ignore — 줄 글

function defOf(db: DatabaseSync, app: string): AppDef | null {
  if (APPS[app]) return APPS[app]!;
  const m = /^custom:(\d+)$/.exec(app);
  if (!m) return null;
  const a = db.prepare("SELECT id FROM custom_apps WHERE id = ?").get(Number(m[1]));
  if (!a) return null;
  return { table: `custom_rows`, date: "COALESCE(date, substr(created_at, 1, 10))", text: ["data_json"], line: (r) => s(r.data_json).replace(/[{}"[\]]/g, " ").replace(/\s+/g, " ").slice(0, 60) };
}

export interface BindingFilter {
  kind?: string;
  category?: string;
  terms?: string[] | "@aliases";
  from?: string;
  to?: string;
  id?: number;
}

/** 거르기 → SQL(WHERE 뒤) */
function whereOf(db: DatabaseSync, app: string, d: AppDef, f: BindingFilter, aliases: string[]): { sql: string; args: (string | number)[] } {
  const parts: string[] = [];
  const args: (string | number)[] = [];
  const custom = /^custom:(\d+)$/.exec(app);
  if (custom) {
    parts.push("app_id = ?");
    args.push(Number(custom[1]));
  }
  if (f.id !== undefined) {
    parts.push("id = ?");
    args.push(f.id);
  }
  if (f.kind && (app === "ledger" || app === "workout")) {
    parts.push("kind = ?");
    args.push(f.kind);
  }
  if (f.category && app === "ledger") {
    parts.push("category = ?");
    args.push(f.category);
  }
  if (f.from) {
    parts.push(`${d.date} >= ?`);
    args.push(f.from);
  }
  if (f.to) {
    parts.push(`${d.date} <= ?`);
    args.push(f.to);
  }
  const terms = (f.terms === "@aliases" ? aliases : (f.terms ?? [])).map((x) => x.trim()).filter((x) => x.length >= 2);
  if (terms.length) {
    const ors: string[] = [];
    for (const t of terms)
      for (const col of d.text) {
        ors.push(`${col} LIKE ?`);
        args.push(`%${t}%`);
      }
    parts.push(`(${ors.join(" OR ")})`);
  }
  void db;
  return { sql: parts.length ? parts.join(" AND ") : "1", args };
}

const hasTable = (db: DatabaseSync, name: string) => !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(name);

export interface RecordPanel {
  app: string;
  label: string;
  filter: BindingFilter;
  /** 지난 30일 · 그 앞 30일 */
  last30: { count: number; sum: number | null };
  prev30: { count: number; sum: number | null };
  /** 합계 단위(원·km) — 없으면 개수만 */
  unit: "won" | "km" | null;
  total: number;
  recent: { id: number; date: string; line: string }[];
}

const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** 쪽의 기록 묶음 하나 → 「기록」 칸 숫자(코드가 셈) */
export function recordPanel(db: DatabaseSync, app: string, filter: BindingFilter, aliases: string[], now = Date.now(), appName?: string): RecordPanel | null {
  const d = defOf(db, app);
  if (!d || !hasTable(db, d.table)) return null;
  const w = whereOf(db, app, d, filter, aliases);
  const today = localDay(now);
  const from30 = addDays(today, -29);
  const from60 = addDays(today, -59);
  // 가계부는 지출 합(거르기가 kind 를 정하지 않으면 지출만 더함), 운동은 거리
  const sumExpr = app === "ledger" ? (filter.kind ? "sum(amount)" : "sum(CASE WHEN kind = 'expense' THEN amount ELSE 0 END)") : app === "workout" ? "sum(COALESCE(distance_m, 0)) / 1000.0" : null;
  const span = (a: string, b: string) => {
    const r = db.prepare(`SELECT count(*) AS n${sumExpr ? `, ${sumExpr} AS total` : ""} FROM ${d.table} WHERE ${w.sql} AND ${d.date} >= ? AND ${d.date} <= ?`).get(...w.args, a, b) as Row;
    return { count: Number(r.n), sum: sumExpr ? Math.round(Number(r.total ?? 0) * 100) / 100 : null };
  };
  const total = Number((db.prepare(`SELECT count(*) AS n FROM ${d.table} WHERE ${w.sql}`).get(...w.args) as Row).n);
  const recent = (db.prepare(`SELECT *, ${d.date} AS d FROM ${d.table} WHERE ${w.sql} ORDER BY ${d.date} DESC, id DESC LIMIT 5`).all(...w.args) as Row[]).map((r) => ({ id: Number(r.id), date: s(r.d).slice(0, 10), line: d.line(r) }));
  return {
    app,
    label: appName ?? APP_LABEL[app] ?? app,
    filter,
    last30: span(from30, today),
    prev30: span(from60, addDays(from30, -1)),
    unit: app === "ledger" ? "won" : app === "workout" ? "km" : null,
    total,
    recent,
  };
}

/** 기록 한 줄이 이 묶음에 드나(기록 앱 쪽 「이 기록이 붙은 주제」) */
export function bindingHas(db: DatabaseSync, app: string, filter: BindingFilter, aliases: string[], id: number): boolean {
  const d = defOf(db, app);
  if (!d || !hasTable(db, d.table)) return false;
  const w = whereOf(db, app, d, filter, aliases);
  return !!db.prepare(`SELECT 1 FROM ${d.table} WHERE ${w.sql} AND id = ?`).get(...w.args, id);
}

// ── records_stats(비서·MCP 도구) ─────────────────────────────

export const STATS_GROUPS = ["none", "day", "week", "month", "year", "category", "method", "kind", "exercise", "slot", "place"] as const;
export type StatsGroup = (typeof STATS_GROUPS)[number];

export interface StatsQuery {
  app: string;
  /** 무엇을 셀까: count(줄 수) 또는 칸(amount·distance_km·duration_min·volume_kg·weight_kg·fat_pct·muscle_kg·kcal·protein_g·reps) */
  field?: string;
  op?: "sum" | "avg" | "count" | "max" | "min";
  group?: StatsGroup;
  from?: string;
  to?: string;
  /** 여럿이면 쉼표로(run,weight) */
  kind?: string;
  category?: string;
  /** 식사 끼니(breakfast·lunch·dinner·snack) */
  slot?: string;
  terms?: string[];
  limit?: number;
}

export interface StatsResult {
  app: string;
  op: string;
  field: string;
  group: StatsGroup;
  rows: { key: string; value: number; n: number }[];
  note: string;
}

const PERIOD: Record<string, (col: string) => string> = {
  day: (c) => `substr(${c}, 1, 10)`,
  week: (c) => `strftime('%Y-W%W', ${c})`,
  month: (c) => `substr(${c}, 1, 7)`,
  year: (c) => `substr(${c}, 1, 4)`,
};

/** 칸 이름 → SQL 식(앱마다) */
function fieldExpr(app: string, field: string): string | null {
  const m: Record<string, Record<string, string>> = {
    ledger: { amount: "amount" },
    workout: {
      distance_km: "COALESCE(w.distance_m, 0) / 1000.0",
      duration_min: "COALESCE(w.duration_s, 0) / 60.0",
      weight_kg: "CAST(json_extract(w.metrics_json, '$.weight_kg') AS REAL)",
      fat_pct: "CAST(json_extract(w.metrics_json, '$.fat_pct') AS REAL)",
      muscle_kg: "CAST(json_extract(w.metrics_json, '$.muscle_kg') AS REAL)",
      hr: "CAST(json_extract(w.metrics_json, '$.hr') AS REAL)",
      volume_kg: "COALESCE(x.weight_kg, 0) * COALESCE(x.reps, 0)",
      reps: "x.reps",
      set_weight_kg: "x.weight_kg",
    },
    meal: { kcal: "kcal", protein_g: "protein_g" },
  };
  return m[app]?.[field] ?? null;
}

interface Source {
  app: string;
  d: AppDef;
  op: NonNullable<StatsQuery["op"]>;
  field: string;
  from: string;
  where: string;
  args: (string | number)[];
  dateCol: string;
  /** 셈 식(「sum(amount)」) */
  agg: string;
  /** 묶음 기준 → SQL 식. 이 앱에서 안 되면 null */
  key(group: string): string | null;
  note: string;
}

/** 물음 → SQL 조각. 틀린 입력은 던진다 */
function sourceOf(db: DatabaseSync, q: StatsQuery, exercise: boolean): Source {
  const app = q.app;
  const d = defOf(db, app);
  if (!d) throw new Error(`모르는 앱: ${app} (ledger·workout·meal·travel·reading·diary·memo·custom:<id>)`);
  const op = q.op ?? (q.field && q.field !== "count" ? "sum" : "count");
  if (!["sum", "avg", "count", "max", "min"].includes(op)) throw new Error(`모르는 셈: ${op}`);
  const field = q.field ?? "count";
  const setLevel = app === "workout" && (exercise || ["volume_kg", "reps", "set_weight_kg"].includes(field));
  const alias = app === "workout" ? "w" : "t";
  const from = setLevel ? "rec_workout w JOIN rec_workout_sets x ON x.workout_id = w.id" : `${d.table} ${alias}`;
  const dateCol = app === "workout" ? "w.date" : d.date.includes("(") ? d.date : `${alias}.${d.date}`;
  const custom = /^custom:(\d+)$/.exec(app);
  const val = field === "count" ? "1" : custom ? customField(db, Number(custom[1]), field) : app === "workout" ? fieldExpr(app, field) : fieldExpr(app, field) ? `${alias}.${fieldExpr(app, field)}` : null;
  if (!val) throw new Error(`이 앱에서 셀 수 없는 칸: ${field}`);
  const parts: string[] = [];
  const args: (string | number)[] = [];
  if (custom) {
    parts.push(`${alias}.app_id = ?`);
    args.push(Number(custom[1]));
  }
  let note = "";
  const kind = q.kind ?? (app === "ledger" && field === "amount" ? "expense" : undefined);
  if (kind && (app === "ledger" || app === "workout")) {
    const kinds = kind.split(",").map((k) => k.trim()).filter(Boolean);
    parts.push(`${alias}.kind IN (${kinds.map(() => "?").join(", ")})`);
    args.push(...kinds);
    if (!q.kind) note = "kind 를 주지 않아 지출(expense)만 셈. ";
  }
  if (q.category && app === "ledger") {
    parts.push(`${alias}.category = ?`);
    args.push(q.category);
  }
  if (q.slot && app === "meal") {
    parts.push(`${alias}.slot = ?`);
    args.push(q.slot);
  }
  if (q.from) {
    parts.push(`${dateCol} >= ?`);
    args.push(q.from);
  }
  if (q.to) {
    parts.push(`${dateCol} <= ?`);
    args.push(q.to);
  }
  const terms = (q.terms ?? []).filter((t) => t.trim().length >= 2);
  if (terms.length) {
    const ors: string[] = [];
    for (const t of terms)
      for (const col of d.text) {
        ors.push(`${app === "workout" ? "w" : alias}.${col} LIKE ?`);
        args.push(`%${t}%`);
      }
    parts.push(`(${ors.join(" OR ")})`);
  }
  if (op !== "count" && field !== "count") parts.push(`(${val}) IS NOT NULL`);
  const groupCols: Record<string, string | null> = {
    none: "'전체'",
    category: app === "ledger" ? "COALESCE(NULLIF(t.category, ''), '갈래 없음')" : null,
    method: app === "ledger" ? "COALESCE(NULLIF(t.method, ''), '없음')" : null,
    kind: app === "ledger" || app === "workout" ? `${alias}.kind` : null,
    exercise: setLevel ? "x.exercise" : null,
    slot: app === "meal" ? "COALESCE(t.slot, '없음')" : null,
    place: app === "meal" ? "COALESCE(NULLIF(t.place, ''), '없음')" : null,
  };
  return {
    app,
    d,
    op,
    field,
    from,
    where: parts.length ? parts.join(" AND ") : "1",
    args,
    dateCol,
    agg: op === "count" ? "count(*)" : `${op}(${val})`,
    key: (group) => (PERIOD[group] ? PERIOD[group]!(dateCol) : (groupCols[group] ?? null)),
    note,
  };
}

/** 내가 만든 기록의 숫자 칸(정의에 있는 것만) → SQL 식 */
function customField(db: DatabaseSync, id: number, field: string): string | null {
  const row = db.prepare("SELECT spec_json FROM custom_apps WHERE id = ?").get(id) as { spec_json: string } | undefined;
  const cols = ((JSON.parse(row?.spec_json ?? "{}") as { cols?: { key: string; kind: string; header: string; hidden?: boolean }[] }).cols ?? []).filter((c) => !c.hidden && ["number", "duration", "rating"].includes(c.kind));
  if (cols.some((c) => c.key === field) && /^[a-z][a-z0-9_]{0,30}$/.test(field)) return `CAST(json_extract(t.data_json, '$.${field}') AS REAL)`;
  throw new Error(`이 기록에서 셀 수 없는 칸: ${field} (셀 수 있는 칸: count${cols.map((c) => ` ${c.key}(${c.header})`).join("")})`);
}

/** 기록 셈(읽기만). 틀린 입력은 던진다(도구 오류) */
export function recordStats(db: DatabaseSync, q: StatsQuery): StatsResult {
  const group = q.group ?? "month";
  if (!(STATS_GROUPS as readonly string[]).includes(group)) throw new Error(`모르는 묶음: ${group}`);
  const { app, op, field, from, where, args, agg, key: keyOf, note } = sourceOf(db, q, group === "exercise");
  const key = keyOf(group);
  if (!key) throw new Error(`이 앱에서 묶을 수 없는 기준: ${group}`);
  const limit = Math.min(400, Math.max(1, q.limit ?? 60));
  const order = PERIOD[group] ? "k DESC" : "v DESC";
  const rows = db
    .prepare(`SELECT ${key} AS k, ${agg} AS v, count(*) AS n FROM ${from} WHERE ${where} GROUP BY k ORDER BY ${order} LIMIT ?`)
    .all(...args, limit) as Row[];
  return { app, op, field, group, rows: rows.map((r) => ({ key: s(r.k), value: round(r.v), n: Number(r.n) })), note };
}

const round = (v: unknown) => Math.round(Number(v ?? 0) * 100) / 100;

/** 날마다(갈래로 나누면 갈래마다) 한 줄 — 대시보드(O-81)가 기간·갈래를 바꿔 가며 더한다. last 는 기간 밖까지 본 마지막 날 */
export function recordDaily(db: DatabaseSync, q: StatsQuery, split?: string): { op: Source["op"]; field: string; rows: [string, string, number, number][]; last: string | null } {
  const src = sourceOf(db, q, split === "exercise");
  const key = split ? src.key(split) : "''";
  if (!key) throw new Error(`이 앱에서 묶을 수 없는 기준: ${split}`);
  const day = `substr(${src.dateCol}, 1, 10)`;
  const rows = db.prepare(`SELECT ${day} AS d, ${key} AS k, ${src.agg} AS v, count(*) AS n FROM ${src.from} WHERE ${src.where} GROUP BY d, k ORDER BY d`).all(...src.args) as Row[];
  // 마지막 날: 시작 날짜만 떼고 본다(끝 날짜는 남겨 앞날에 적어 둔 것은 뺀다)
  const { from: _from, ...open } = q;
  const all = sourceOf(db, open, split === "exercise");
  const last = (db.prepare(`SELECT max(substr(${all.dateCol}, 1, 10)) AS d FROM ${all.from} WHERE ${all.where}`).get(...all.args) as Row | undefined)?.d;
  return { op: src.op, field: src.field, rows: rows.map((r) => [s(r.d), s(r.k), round(r.v), Number(r.n)]), last: last ? s(last) : null };
}

/** 최근 줄(가계부는 갈래도) — 내가 만든 기록은 정의의 제목 모양으로 */
export function recordLines(db: DatabaseSync, q: StatsQuery, limit: number): { date: string; key: string; line: string }[] {
  const src = sourceOf(db, { ...q, field: "count", op: "count", ...(q.kind || q.app !== "ledger" ? {} : { kind: "expense" }) }, false);
  const alias = q.app === "workout" ? "w" : "t";
  const custom = /^custom:(\d+)$/.exec(q.app);
  const spec = custom ? (JSON.parse((db.prepare("SELECT spec_json FROM custom_apps WHERE id = ?").get(Number(custom[1])) as { spec_json: string }).spec_json) as { record?: { title?: string } }) : null;
  const rows = db.prepare(`SELECT ${alias}.*, substr(${src.dateCol}, 1, 10) AS d FROM ${src.from} WHERE ${src.where} ORDER BY d DESC, ${alias}.id DESC LIMIT ?`).all(...src.args, limit) as Row[];
  return rows.map((r) => {
    let line = src.d.line(r);
    if (spec?.record?.title) {
      const data = JSON.parse(s(r.data_json) || "{}") as Record<string, unknown>;
      line = spec.record.title.replace(/\{([^{}]*)\}/g, (_, k: string) => s(data[k])).trim() || line;
    }
    return { date: s(r.d), key: q.app === "ledger" ? s(r.category) || "갈래 없음" : "", line: line.replace(/\s+/g, " ").slice(0, 160) };
  });
}

/** 셈 결과 → 모델이 읽는 표 글 */
export function statsText(r: StatsResult): string {
  if (!r.rows.length) return `${r.note}(해당 기록 없음)`;
  const head = `${APP_LABEL[r.app] ?? r.app} · ${r.op}(${r.field}) · ${r.group} 별${r.note ? ` — ${r.note}` : ""}`;
  return [head, ...r.rows.map((x) => `${x.key}\t${x.value.toLocaleString("en-US")}\t(${x.n}줄)`)].join("\n");
}
