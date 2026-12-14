// 기록 저장소(U22): 레지스트리 칸 정의로 rec_* 표를 읽고 쓴다(목록·날짜 범위·만들기·고치기·지우기·ext_id 로 넣거나 고치기),
// 들어온 한 줄(record_lines)과 그 줄로 만든 기록 찾기, 날짜별 「기록 빈 곳」, 가계부 월 합계, 계획 셈용 집계.
// SQL 에 들어가는 표·칸 이름은 레지스트리 상수뿐이고 사용자 값은 모두 바인드 값이다.
// 쓰기는 모두 감사 로그(records.* — 값은 남기지 않고 칸 이름만: 일기 본문 같은 글이 로그에 남지 않게)와 이벤트 records.changed.
import type { Repo } from "../db/repo.ts";
import type { EventBus } from "../events/bus.ts";
import { t } from "../i18n.ts";
import { type FieldDef, koLabelOf, type RecordAppDef, type RecordRegistry } from "./registry.ts";

export type RecordValue = string | number | boolean | string[] | null;
export type RecordInput = Record<string, unknown>;

export interface RecordRow {
  id: number;
  sourceLineId: number | null;
  extId: string | null;
  createdAt: string;
  updatedAt: string;
  [key: string]: RecordValue;
}

export type LineVia = "text" | "voice" | "command";
export type LineStatus = "pending" | "applied" | "undone" | "failed";
export const LINE_VIAS: LineVia[] = ["text", "voice", "command"];
export const LINE_STATUSES: LineStatus[] = ["pending", "applied", "undone", "failed"];

export interface RecordLine {
  id: number;
  text: string;
  via: LineVia;
  receivedAt: string;
  parsed: unknown;
  status: LineStatus;
}

export interface ListQuery {
  /** 날짜 범위(양 끝 포함, YYYY-MM-DD). 끝 칸이 있는 앱(캘린더·여행)은 겹치는 것 */
  from?: string;
  to?: string;
  sourceLineId?: number;
  limit?: number;
  offset?: number;
}

export interface Gap {
  app: string;
  label: string;
  icon: string;
}

export interface LedgerMonthSummary {
  month: string;
  currency: string;
  /** 지출 합(kind=expense) */
  expense: number;
  /** 수입 합(kind=income) */
  income: number;
  net: number;
  /** 그 달 줄 수(이체 포함) */
  count: number;
}

export interface AggregateQuery {
  from?: string;
  to?: string;
  agg: "count" | "sum";
  /** sum 할 칸(summable) */
  field?: string;
  /** 칸 = 값 같음 조건(여러 개면 모두) */
  where?: Record<string, string | number | boolean>;
}

/** 검사 실패(API 는 400) */
export class RecordError extends Error {
  readonly code: "unknown_app" | "not_found" | "invalid";
  readonly problems: string[];
  constructor(code: RecordError["code"], message: string, problems: string[] = []) {
    super(message);
    this.code = code;
    this.problems = problems;
  }
}

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
export function isIsoDate(s: string): boolean {
  const m = ISO_DATE.exec(s);
  if (!m) return false;
  return new Date(Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!)).toISOString().slice(0, 10) === s;
}
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

const TEXT_MAX: Partial<Record<FieldDef["type"], number>> = { text: 1_000, url: 2_000, longtext: 20_000, markdown: 1_000_000 };
const TEXTISH = new Set<FieldDef["type"]>(["text", "longtext", "markdown", "url"]);

/**
 * 시간 글자 → 초(나날로그 workout parseDurationText 와 같은 뜻): `mm:ss` · `h:mm:ss` · 분만(`45` = 45분).
 * 숫자(number)로 주면 초 그대로. 빈칸은 null, 못 읽으면 false.
 */
export function parseDuration(v: unknown): number | null | false {
  if (typeof v === "number") return Number.isFinite(v) && v >= 0 ? v : false;
  if (typeof v !== "string") return false;
  const s = v.trim();
  if (!s) return null;
  if (/^\d+$/.test(s)) return Number(s) * 60;
  const m = /^(?:(\d+):)?(\d+):(\d{1,2})$/.exec(s);
  if (!m) return false;
  const [h, mm, ss] = [Number(m[1] ?? 0), Number(m[2]), Number(m[3])];
  if (ss >= 60 || (m[1] != null && mm >= 60)) return false;
  return h * 3600 + mm * 60 + ss;
}

const now = () => new Date().toISOString();
const empty = (v: unknown) => v === undefined || v === null || (typeof v === "string" && v.trim() === "");

/** ext_id: 앞뒤 빈칸을 떼고 비었으면 NULL(UNIQUE 에서 빠짐) */
export function normExtId(v: unknown): string | null {
  if (v === undefined || v === null) return null;
  const s = String(v).trim();
  return s === "" ? null : s.slice(0, 500);
}

type SqlValue = string | number | null;

interface Values {
  /** 제 DB 칸 → 값 */
  cols: Map<string, SqlValue>;
  /** JSON DB 칸 → (열쇠 → 값, null 은 지움) */
  json: Map<string, Map<string, SqlValue>>;
  /** 들어온 칸 이름(key) — 감사 로그용 */
  keys: string[];
}

export class RecordStore {
  private readonly repo: Repo;
  private readonly registry: RecordRegistry;
  private readonly bus: EventBus | undefined;

  constructor(repo: Repo, registry: RecordRegistry, bus?: EventBus) {
    this.repo = repo;
    this.registry = registry;
    this.bus = bus;
  }

  private get db() {
    return this.repo.db;
  }

  /** 표가 있는 앱만(없으면 unknown_app) */
  app(app: string): RecordAppDef & { table: string } {
    const def = this.registry.get(app);
    if (!def?.table) throw new RecordError("unknown_app", t("coreWork.recordsErrNoApp", { app }));
    return def as RecordAppDef & { table: string };
  }

  private tableApps(): (RecordAppDef & { table: string })[] {
    return this.registry.list().filter((d): d is RecordAppDef & { table: string } => !!d.table);
  }

  // ── 값 검사·바꾸기 ─────────────────────────────

  /** 한 칸 값 → DB 값. 틀리면 문제 글을 problems 에 더하고 undefined */
  private cell(f: FieldDef, v: unknown, problems: string[]): SqlValue | undefined {
    const bad = (why: string) => {
      problems.push(`${f.label}(${f.key}): ${why}`);
      return undefined;
    };
    if (TEXTISH.has(f.type)) {
      if (v === null || v === undefined) return "";
      if (typeof v !== "string" && typeof v !== "number") return bad(t("coreWork.recordsErrNotText"));
      const s = f.type === "markdown" || f.type === "longtext" ? String(v) : String(v).trim();
      if (s.length > (TEXT_MAX[f.type] ?? 1_000)) return bad(t("coreWork.recordsErrTooLong"));
      return s;
    }
    if (empty(v)) return f.type === "bool" ? 0 : f.type === "list" ? "[]" : null;
    switch (f.type) {
      case "date":
        return typeof v === "string" && isIsoDate(v.trim()) ? v.trim() : bad(t("coreWork.recordsErrDate"));
      case "time":
        return typeof v === "string" && TIME.test(v.trim()) ? v.trim() : bad(t("coreWork.recordsErrTime"));
      case "duration": {
        const d = parseDuration(v);
        if (d === false || d === null) return bad(t("coreWork.recordsErrDuration"));
        if (f.positive && d <= 0) return bad(t("coreWork.recordsErrPositive"));
        return d;
      }
      case "number":
      case "int":
      case "rating": {
        const n = typeof v === "number" ? v : typeof v === "string" ? Number(v.replace(/[,\s원₩]/g, "")) : NaN;
        if (!Number.isFinite(n)) return bad(t("coreWork.recordsErrNotNumber"));
        if (f.type !== "number" && !Number.isInteger(n)) return bad(t("coreWork.recordsErrNotInt"));
        if (f.type === "rating" && (n < 1 || n > 5)) return bad("1~5");
        if (f.positive && n <= 0) return bad(t("coreWork.recordsErrPositive"));
        return n;
      }
      case "bool":
        if (typeof v === "boolean") return v ? 1 : 0;
        if (v === 0 || v === 1) return v;
        return bad(t("coreWork.recordsErrNotBool"));
      case "select": {
        if (typeof v !== "string") return bad(t("coreWork.recordsErrNotText"));
        const s = v.trim();
        // 이름으로 고른 값은 지금 언어 이름과 한국어 이름 둘 다 받는다(한국어 한 줄·옛 입력)
        const o = f.options?.find((x) => x.value === s) ?? f.options?.find((x) => x.label === s || koLabelOf(x) === s);
        return o ? o.value : bad(t("coreWork.recordsErrChoices", { list: (f.options ?? []).map((x) => x.label).join("·") }));
      }
      case "list": {
        const arr = Array.isArray(v) ? v : typeof v === "string" ? v.split(",") : null;
        if (!arr || !arr.every((x) => typeof x === "string")) return bad(t("coreWork.recordsErrNotList"));
        const clean = [...new Set((arr as string[]).map((x) => x.trim()).filter(Boolean))];
        if (clean.length > 100) return bad(t("coreWork.recordsErrTooMany"));
        return JSON.stringify(clean);
      }
      case "ref": {
        const n = typeof v === "number" ? v : typeof v === "string" ? Number(v) : NaN;
        if (!Number.isInteger(n) || n <= 0) return bad(t("coreWork.recordsErrNotRecordId"));
        const target = f.ref ? this.registry.get(f.ref) : undefined;
        if (!target?.table) return bad(t("coreWork.recordsErrNoRefApp"));
        if (!this.db.prepare(`SELECT 1 FROM ${target.table} WHERE id = ?`).get(n)) return bad(t("coreWork.recordsErrRefMissing", { label: target.label, n }));
        return n;
      }
      default:
        return bad(t("coreWork.recordsErrUnknownType", { type: String(f.type) }));
    }
  }

  /** 입력 → 칸별 DB 값(제 칸은 cols, JSON 칸 안 값은 json[DB 칸][열쇠]). create 면 기본값·필수 검사까지 */
  private values(def: RecordAppDef, input: RecordInput, mode: "create" | "patch"): Values {
    const problems: string[] = [];
    const out: Values = { cols: new Map(), json: new Map(), keys: [] };
    const byKey = new Map(def.fields.map((f) => [f.key, f]));
    for (const k of Object.keys(input)) if (!byKey.has(k)) problems.push(t("coreWork.recordsErrUnknownField", { k }));
    for (const f of def.fields) {
      const has = Object.prototype.hasOwnProperty.call(input, f.key);
      let v = has ? input[f.key] : undefined;
      if (mode === "create" && empty(v) && f.default !== undefined) v = f.default;
      if (mode === "patch" && !has) continue;
      if (f.required && empty(v)) {
        problems.push(t("coreWork.recordsErrRequired", { label: f.label, key: f.key }));
        continue;
      }
      const c = this.cell(f, v, problems);
      if (c === undefined) continue;
      out.keys.push(f.key);
      if (f.json) {
        const bag = out.json.get(f.json) ?? new Map<string, SqlValue>();
        bag.set(f.col, c === "" ? null : c);
        out.json.set(f.json, bag);
      } else out.cols.set(f.col, c);
    }
    if (problems.length) throw new RecordError("invalid", problems.join(" / "), problems);
    return out;
  }

  /** JSON 칸 하나: 옛 글자 + 새 값(null 은 열쇠 지움) → 글자 */
  private mergeJson(old: unknown, bag: Map<string, SqlValue>): string {
    let o: Record<string, unknown> = {};
    try {
      const p = typeof old === "string" ? JSON.parse(old) : {};
      if (p && typeof p === "object" && !Array.isArray(p)) o = p as Record<string, unknown>;
    } catch {
      o = {};
    }
    for (const [k, v] of bag) if (v === null) delete o[k];
    else o[k] = v;
    return JSON.stringify(o);
  }

  /** SQL 안 칸 식(JSON 칸이면 json_extract). 이름은 레지스트리 상수뿐 */
  private expr(f: FieldDef): string {
    return f.json ? `json_extract(${f.json}, '$.${f.col}')` : f.col;
  }

  private decode(def: RecordAppDef, r: Record<string, unknown>): RecordRow {
    const row: RecordRow = {
      id: r.id as number,
      sourceLineId: (r.source_line_id as number | null) ?? null,
      extId: (r.ext_id as string | null) ?? null,
      createdAt: r.created_at as string,
      updatedAt: r.updated_at as string,
    };
    const bags = new Map<string, Record<string, unknown>>();
    const bag = (name: string): Record<string, unknown> => {
      let b = bags.get(name);
      if (!b) {
        try {
          const p = JSON.parse(String(r[name] ?? "{}"));
          b = p && typeof p === "object" && !Array.isArray(p) ? (p as Record<string, unknown>) : {};
        } catch {
          b = {};
        }
        bags.set(name, b);
      }
      return b;
    };
    for (const f of def.fields) {
      const v = f.json ? bag(f.json)[f.col] : r[f.col];
      if (f.type === "list") {
        try {
          const a = JSON.parse(String(v ?? "[]"));
          row[f.key] = Array.isArray(a) ? a.map(String) : [];
        } catch {
          row[f.key] = [];
        }
      } else if (f.type === "bool") row[f.key] = v === 1 || v === true;
      else if (f.json && TEXTISH.has(f.type)) row[f.key] = typeof v === "string" ? v : "";
      else row[f.key] = (v as RecordValue) ?? null;
    }
    if (def.derive) Object.assign(row, def.derive(row));
    return row;
  }

  private col(def: RecordAppDef, key: string | undefined): string | undefined {
    return key ? def.fields.find((f) => f.key === key)?.col : undefined;
  }

  private changed(actor: string, op: "created" | "updated" | "deleted", def: RecordAppDef, id: number, detail: Record<string, unknown>): void {
    this.repo.audit(actor, `records.${op}`, `${def.app}:${id}`, { app: def.app, id, ...detail });
    this.bus?.publish("records.changed", { app: def.app, id, op });
  }

  private lineCheck(v: unknown): number | null {
    if (v === undefined || v === null) return null;
    if (typeof v !== "number" || !Number.isInteger(v) || v <= 0) throw new RecordError("invalid", t("coreWork.recordsErrSourceLineId"));
    if (!this.getLine(v)) throw new RecordError("invalid", t("coreWork.recordsErrNoLine", { n: v }));
    return v;
  }

  // ── 읽기 ─────────────────────────────

  get(app: string, id: number): RecordRow | undefined {
    const def = this.app(app);
    const r = this.db.prepare(`SELECT * FROM ${def.table} WHERE id = ?`).get(id) as Record<string, unknown> | undefined;
    return r && this.decode(def, r);
  }

  getByExtId(app: string, extId: string): RecordRow | undefined {
    const def = this.app(app);
    const e = normExtId(extId);
    if (!e) return undefined;
    const r = this.db.prepare(`SELECT * FROM ${def.table} WHERE ext_id = ?`).get(e) as Record<string, unknown> | undefined;
    return r && this.decode(def, r);
  }

  /** 목록: 날짜 칸 최신 먼저(날짜 없는 것은 뒤), 같으면 나중에 만든 것 먼저 */
  list(app: string, q: ListQuery = {}): RecordRow[] {
    const def = this.app(app);
    const where: string[] = [];
    const args: SqlValue[] = [];
    const dcol = this.col(def, def.dateField);
    const ecol = this.col(def, def.endDateField);
    for (const [k, v] of [["from", q.from], ["to", q.to]] as const) if (v !== undefined && !isIsoDate(v)) throw new RecordError("invalid", t("coreWork.recordsErrRangeDate", { k }));
    if ((q.from || q.to) && !dcol) throw new RecordError("invalid", t("coreWork.recordsErrNoRangeList", { label: def.label }));
    if (dcol && q.to) {
      where.push(`${dcol} <= ?`);
      args.push(q.to);
    }
    if (dcol && q.from) {
      where.push(ecol ? `COALESCE(${ecol}, ${dcol}) >= ?` : `${dcol} >= ?`);
      args.push(q.from);
    }
    if (q.sourceLineId !== undefined) {
      where.push("source_line_id = ?");
      args.push(q.sourceLineId);
    }
    const limit = Math.min(Math.max(1, Math.floor(q.limit ?? 500)), 5_000);
    const offset = Math.max(0, Math.floor(q.offset ?? 0));
    const order = dcol ? `${dcol} IS NULL, ${dcol} DESC, id DESC` : "id DESC";
    const sql = `SELECT * FROM ${def.table}${where.length ? ` WHERE ${where.join(" AND ")}` : ""} ORDER BY ${order} LIMIT ? OFFSET ?`;
    return (this.db.prepare(sql).all(...args, limit, offset) as Record<string, unknown>[]).map((r) => this.decode(def, r));
  }

  // ── 쓰기 ─────────────────────────────

  /** 만들기. opts.extId 가 이미 있으면 invalid(겹침 — 다시 돌리기는 upsertByExtId) */
  create(app: string, input: RecordInput, opts: { actor?: string; extId?: unknown; sourceLineId?: unknown } = {}): RecordRow {
    const def = this.app(app);
    const vals = this.values(def, input, "create");
    const extId = normExtId(opts.extId);
    const line = this.lineCheck(opts.sourceLineId);
    if (extId && this.getByExtId(app, extId)) throw new RecordError("invalid", t("coreWork.recordsErrExtIdDup", { extId }));
    const ts = now();
    const json = [...vals.json].map(([c, b]) => [c, this.mergeJson("{}", b)] as const);
    const cols = [...vals.cols.keys(), ...json.map(([c]) => c), "source_line_id", "ext_id", "created_at", "updated_at"];
    const r = this.db
      .prepare(`INSERT INTO ${def.table} (${cols.join(", ")}) VALUES (${cols.map(() => "?").join(", ")})`)
      .run(...vals.cols.values(), ...json.map(([, v]) => v), line, extId, ts, ts);
    const id = Number(r.lastInsertRowid);
    this.changed(opts.actor ?? "me", "created", def, id, { fields: vals.keys, extId, sourceLineId: line });
    return this.get(app, id)!;
  }

  /** 고치기(준 칸만). 없으면 undefined */
  update(app: string, id: number, patch: RecordInput, opts: { actor?: string } = {}): RecordRow | undefined {
    const def = this.app(app);
    const raw = this.db.prepare(`SELECT * FROM ${def.table} WHERE id = ?`).get(id) as Record<string, unknown> | undefined;
    if (!raw) return undefined;
    const vals = this.values(def, patch, "patch");
    const json = [...vals.json].map(([c, b]) => [c, this.mergeJson(raw[c], b)] as const);
    if (vals.cols.size || json.length) {
      const sets = [...vals.cols.keys(), ...json.map(([c]) => c)].map((c) => `${c} = ?`);
      this.db.prepare(`UPDATE ${def.table} SET ${sets.join(", ")}, updated_at = ? WHERE id = ?`).run(...vals.cols.values(), ...json.map(([, v]) => v), now(), id);
    }
    this.changed(opts.actor ?? "me", "updated", def, id, { fields: vals.keys });
    return this.get(app, id);
  }

  /** 지우기. 지웠으면 true. 식사의 ledger_id 처럼 이 기록을 가리키던 칸은 NULL 이 된다(ON DELETE SET NULL) */
  delete(app: string, id: number, opts: { actor?: string } = {}): boolean {
    const def = this.app(app);
    const r = this.db.prepare(`DELETE FROM ${def.table} WHERE id = ?`).run(id);
    if (!r.changes) return false;
    this.changed(opts.actor ?? "me", "deleted", def, id, {});
    return true;
  }

  /**
   * ext_id 로 넣거나 고치기(가져오기 다시 돌리기 — U47). 있으면 준 칸을 고치고, 없으면 만든다. 같은 ext_id 로 몇 번을 돌려도 한 줄.
   * 고칠 때 sourceLineId 는 건드리지 않는다.
   */
  upsertByExtId(app: string, extId: unknown, input: RecordInput, opts: { actor?: string; sourceLineId?: unknown } = {}): { record: RecordRow; created: boolean } {
    const e = normExtId(extId);
    if (!e) throw new RecordError("invalid", t("coreWork.recordsErrExtIdEmpty"));
    const had = this.getByExtId(app, e);
    if (had) return { record: this.update(app, had.id, input, opts)!, created: false };
    return { record: this.create(app, input, { ...opts, extId: e }), created: true };
  }

  /** 입력을 만들 때처럼 검사·바꿔서 칸(key) → 값으로 돌려준다(쓰지 않음 — 같은 운동 찾기용). 틀리면 RecordError */
  normalize(app: string, input: RecordInput): Record<string, SqlValue> {
    const def = this.app(app);
    const vals = this.values(def, input, "create");
    const out: Record<string, SqlValue> = {};
    for (const f of def.fields) {
      if (!vals.keys.includes(f.key)) continue;
      out[f.key] = f.json ? (vals.json.get(f.json)?.get(f.col) ?? null) : (vals.cols.get(f.col) ?? null);
    }
    return out;
  }

  /**
   * 빈 칸만 채우기(H1-1 같은 운동 맞추기): 줄에서 비어 있는(null·빈 글·빈 목록) 칸 중 input 에 값이 있는 것만 고친다 — 이미 적힌 값은 덮지 않는다.
   * opts.extId 를 주면 그 줄에 ext_id 도 붙인다(다른 줄이 이미 쓰면 invalid). 없으면 undefined.
   */
  fillEmpty(app: string, id: number, input: RecordInput, opts: { actor?: string; extId?: unknown } = {}): { record: RecordRow; filled: string[] } | undefined {
    const def = this.app(app);
    const had = this.get(app, id);
    if (!had) return undefined;
    const isEmpty = (v: unknown) => empty(v) || (Array.isArray(v) && v.length === 0);
    const patch: RecordInput = {};
    for (const f of def.fields) {
      if (f.type === "bool" || !Object.prototype.hasOwnProperty.call(input, f.key)) continue;
      if (isEmpty(had[f.key]) && !isEmpty(input[f.key])) patch[f.key] = input[f.key];
    }
    const vals = this.values(def, patch, "patch");
    const extId = normExtId(opts.extId);
    if (extId) {
      const other = this.getByExtId(app, extId);
      if (other && other.id !== id) throw new RecordError("invalid", t("coreWork.recordsErrExtIdDup", { extId }));
    }
    const raw = this.db.prepare(`SELECT * FROM ${def.table} WHERE id = ?`).get(id) as Record<string, unknown>;
    const json = [...vals.json].map(([c, b]) => [c, this.mergeJson(raw[c], b)] as const);
    const sets = [...vals.cols.keys(), ...json.map(([c]) => c), ...(extId ? ["ext_id"] : [])].map((c) => `${c} = ?`);
    if (sets.length) {
      this.db
        .prepare(`UPDATE ${def.table} SET ${sets.join(", ")}, updated_at = ? WHERE id = ?`)
        .run(...vals.cols.values(), ...json.map(([, v]) => v), ...(extId ? [extId] : []), now(), id);
      this.changed(opts.actor ?? "me", "updated", def, id, { fields: vals.keys, ...(extId ? { extId } : {}) });
    }
    return { record: this.get(app, id)!, filled: vals.keys };
  }

  // ── 한 줄(record_lines) ─────────────────────────────

  addLine(l: { text: string; via: LineVia; receivedAt?: string; parsed?: unknown; status?: LineStatus }, actor = "me"): RecordLine {
    const text = l.text.trim();
    if (!text) throw new RecordError("invalid", t("coreWork.recordsErrLineEmpty"));
    if (text.length > 5_000) throw new RecordError("invalid", t("coreWork.recordsErrLineLong"));
    if (!LINE_VIAS.includes(l.via)) throw new RecordError("invalid", t("coreWork.recordsErrVia", { list: LINE_VIAS.join("·") }));
    const status = l.status ?? "pending";
    if (!LINE_STATUSES.includes(status)) throw new RecordError("invalid", t("coreWork.recordsErrStatus", { list: LINE_STATUSES.join("·") }));
    const r = this.db
      .prepare("INSERT INTO record_lines (text, via, received_at, parsed_json, status) VALUES (?, ?, ?, ?, ?)")
      .run(text, l.via, l.receivedAt ?? now(), l.parsed === undefined ? null : JSON.stringify(l.parsed), status);
    const id = Number(r.lastInsertRowid);
    this.repo.audit(actor, "records.line.added", `line:${id}`, { id, via: l.via, chars: text.length, status });
    return this.getLine(id)!;
  }

  getLine(id: number): RecordLine | undefined {
    const r = this.db.prepare("SELECT * FROM record_lines WHERE id = ?").get(id) as Record<string, unknown> | undefined;
    if (!r) return undefined;
    let parsed: unknown = null;
    try {
      parsed = r.parsed_json == null ? null : JSON.parse(String(r.parsed_json));
    } catch {
      parsed = null;
    }
    return { id: r.id as number, text: r.text as string, via: r.via as LineVia, receivedAt: r.received_at as string, parsed, status: r.status as LineStatus };
  }

  listLines(limit = 50): RecordLine[] {
    const ids = this.db.prepare("SELECT id FROM record_lines ORDER BY id DESC LIMIT ?").all(Math.min(Math.max(1, limit), 500)) as { id: number }[];
    return ids.map((r) => this.getLine(r.id)!);
  }

  setLineStatus(id: number, status: LineStatus, parsed?: unknown, actor = "me"): RecordLine | undefined {
    if (!LINE_STATUSES.includes(status)) throw new RecordError("invalid", t("coreWork.recordsErrStatus", { list: LINE_STATUSES.join("·") }));
    const r =
      parsed === undefined
        ? this.db.prepare("UPDATE record_lines SET status = ? WHERE id = ?").run(status, id)
        : this.db.prepare("UPDATE record_lines SET status = ?, parsed_json = ? WHERE id = ?").run(status, JSON.stringify(parsed), id);
    if (!r.changes) return undefined;
    this.repo.audit(actor, "records.line.status", `line:${id}`, { id, status });
    return this.getLine(id);
  }

  /** 그 줄로 만든 기록(앱마다). 기록이 없는 앱은 빠진다 */
  recordsByLine(lineId: number): Record<string, RecordRow[]> {
    const out: Record<string, RecordRow[]> = {};
    for (const def of this.tableApps()) {
      const rows = this.list(def.app, { sourceLineId: lineId, limit: 5_000 });
      if (rows.length) out[def.app] = rows;
    }
    return out;
  }

  /** 그 줄로 만든 기록을 모두 지운다(U28 되돌리기의 바탕). 지운 수 */
  deleteByLine(lineId: number, actor = "me"): number {
    let n = 0;
    for (const [app, rows] of Object.entries(this.recordsByLine(lineId))) for (const r of rows) if (this.delete(app, r.id, { actor })) n++;
    return n;
  }

  // ── 셈 ─────────────────────────────

  /** 그날(YYYY-MM-DD) 날마다 쓰기를 기대하는 앱(daily) 중 기록이 하나도 없는 것 — 저녁 정리(U31) */
  gaps(date: string): Gap[] {
    if (!isIsoDate(date)) throw new RecordError("invalid", t("coreWork.recordsErrDate"));
    return this.tableApps()
      .filter((d) => d.daily && d.dateField)
      .filter((d) => !this.db.prepare(`SELECT 1 FROM ${d.table} WHERE ${this.col(d, d.dateField)} = ? LIMIT 1`).get(date))
      .map((d) => ({ app: d.app, label: d.label, icon: d.icon }));
  }

  /** 가계부 한 달 합계. 지출은 kind=expense 만, 수입은 kind=income 만(이체는 빠짐), 통화별 */
  ledgerMonth(month: string, currency = "KRW"): LedgerMonthSummary {
    if (!MONTH.test(month)) throw new RecordError("invalid", t("coreWork.recordsErrMonth"));
    const r = this.db
      .prepare(
        `SELECT COALESCE(SUM(CASE WHEN kind = 'expense' THEN amount END), 0) AS expense,
                COALESCE(SUM(CASE WHEN kind = 'income' THEN amount END), 0) AS income,
                COUNT(*) AS count
           FROM rec_ledger WHERE date >= ? AND date <= ? AND currency = ?`,
      )
      .get(`${month}-01`, `${month}-31`, currency) as { expense: number; income: number; count: number };
    return { month, currency, expense: r.expense, income: r.income, net: r.income - r.expense, count: r.count };
  }

  /** 계획 셈(U26): 기간 안 줄 수 또는 칸 합. where 는 칸 = 값(레지스트리 칸만) */
  aggregate(app: string, q: AggregateQuery): number {
    const def = this.app(app);
    const dcol = this.col(def, def.dateField);
    const where: string[] = [];
    const args: SqlValue[] = [];
    for (const [k, v] of [["from", q.from], ["to", q.to]] as const) if (v !== undefined && !isIsoDate(v)) throw new RecordError("invalid", t("coreWork.recordsErrRangeDate", { k }));
    if ((q.from || q.to) && !dcol) throw new RecordError("invalid", t("coreWork.recordsErrNoRangeCount", { label: def.label }));
    if (q.from) {
      where.push(`${dcol} >= ?`);
      args.push(q.from);
    }
    if (q.to) {
      where.push(`${dcol} <= ?`);
      args.push(q.to);
    }
    for (const [k, v] of Object.entries(q.where ?? {})) {
      const f = def.fields.find((x) => x.key === k);
      if (!f) throw new RecordError("invalid", t("coreWork.recordsErrUnknownField", { k }));
      const problems: string[] = [];
      const c = this.cell(f, v, problems);
      if (c === undefined) throw new RecordError("invalid", problems.join(" / "), problems);
      where.push(c === null ? `${this.expr(f)} IS NULL` : `${this.expr(f)} = ?`);
      if (c !== null) args.push(c);
    }
    let expr = "COUNT(*)";
    if (q.agg === "sum") {
      const f = def.fields.find((x) => x.key === q.field);
      if (!f?.summable) throw new RecordError("invalid", t("coreWork.recordsErrNotSummable", { field: q.field ?? t("coreWork.recordsNone") }));
      expr = `COALESCE(SUM(${this.expr(f)}), 0)`;
    }
    const r = this.db.prepare(`SELECT ${expr} AS v FROM ${def.table}${where.length ? ` WHERE ${where.join(" AND ")}` : ""}`).get(...args) as { v: number };
    return r.v;
  }
}
