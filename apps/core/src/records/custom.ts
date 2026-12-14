// 직접 만드는 앱(U23): 앱 정의(custom_apps.spec_json — 칸 이름·종류)와 그 앱의 줄(custom_rows.data_json).
// 칸 종류·검사 규칙은 나날로그 custom lib(모모 apps/web/src/nanalog/lib/custom/spec.ts checkCol·CUSTOM_KINDS)을 따른다:
//   key 는 영어 소문자로 시작하는 소문자·숫자·_ 31자까지, header(화면 이름) 30자까지, select 는 options 1~30개, rating 은 max 1~10,
//   unit 은 숫자 칸만, 숨긴 칸(hidden)은 꼭 채울 칸이 될 수 없다, 칸은 20개까지.
// 나날로그와 다른 점: 탭은 하나(여러 탭 앱은 가져오기 U47 이 탭마다 앱 하나로), 사진(files) 칸은 받지 않음(사진은 rec_photos — U24),
//   본문(doc) 칸은 구글 문서 대신 마크다운 글. 보기(views)·ai 힌트는 화면 단위(U39)가 정의에 더한다 — 여기서는 모르는 열쇠를 그대로 둔다.
// 줄 쓰기는 정의에 없는 칸을 거절한다. 줄 공통 칸(source_line_id·ext_id)은 U22 기록과 같은 규칙(ext_id 는 앱마다 UNIQUE).
import type { Repo } from "../db/repo.ts";
import type { EventBus } from "../events/bus.ts";
import { t } from "../i18n.ts";
import { isIsoDate, normExtId, parseDuration, RecordError } from "./store.ts";

export const CUSTOM_FORMAT = 1;
/** 나날로그 CUSTOM_KINDS 에서 files 를 뺀 것 */
export const CUSTOM_KINDS = ["date", "time", "text", "longtext", "number", "duration", "select", "list", "rating", "check", "url", "doc"] as const;
export type CustomKind = (typeof CUSTOM_KINDS)[number];
export const CUSTOM_LIMITS = { cols: 20, options: 30, name: 20, header: 30, unit: 10, template: 80 } as const;

export interface CustomCol {
  key: string;
  header: string;
  kind: CustomKind;
  options?: string[];
  unit?: string;
  max?: number;
  required?: boolean;
  /** 지운 칸 — 줄에 값은 남고 화면에서만 빠진다(칸은 지우지 않는다 — 나날로그와 같은 규칙) */
  hidden?: boolean;
}

export interface CustomSpec {
  format: number;
  cols: CustomCol[];
  /** 날짜로 묶고 범위로 고를 때 쓰는 칸(date 칸 key) */
  date?: string;
  /** 줄 하나를 부를 모양 — `{칸 key}` 를 값으로 */
  record?: { title: string; sub?: string };
  /** 그 밖 열쇠(icon·hue·desc·views·ai …)는 화면이 쓰고 여기서는 그대로 둔다 */
  [extra: string]: unknown;
}

export interface CustomApp {
  id: number;
  name: string;
  spec: CustomSpec;
  extId: string | null;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export type CustomValue = string | number | boolean | string[];

export interface CustomRow {
  id: number;
  appId: number;
  date: string | null;
  data: Record<string, CustomValue>;
  sourceLineId: number | null;
  extId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CustomRowQuery {
  from?: string;
  to?: string;
  sourceLineId?: number;
  limit?: number;
  offset?: number;
}

const KEY_RE = /^[a-z][a-z0-9_]{0,30}$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const TEMPLATE_RE = /\{([^{}]*)\}/g;
const TEXT_MAX: Record<string, number> = { text: 1_000, url: 2_000, longtext: 20_000, doc: 1_000_000 };
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const now = () => new Date().toISOString();
const empty = (v: unknown) => v === undefined || v === null || (typeof v === "string" && v.trim() === "") || (Array.isArray(v) && v.length === 0);

/** 정의 검사. 통과하면 정리한 정의, 아니면 RecordError(invalid, problems) */
export function checkCustomSpec(raw: unknown): CustomSpec {
  const errors: string[] = [];
  const err = (s: string) => errors.push(s);
  if (!isObj(raw)) throw new RecordError("invalid", t("coreWork.recordsCErrSpecObj"));
  const format = raw.format ?? CUSTOM_FORMAT;
  if (format !== CUSTOM_FORMAT) err(t("coreWork.recordsCErrFormat", { format: CUSTOM_FORMAT }));
  const cols: CustomCol[] = [];
  if (!Array.isArray(raw.cols) || !raw.cols.length) err(t("coreWork.recordsCErrNoCols"));
  else if (raw.cols.length > CUSTOM_LIMITS.cols) err(t("coreWork.recordsCErrColsMax", { max: CUSTOM_LIMITS.cols }));
  else raw.cols.forEach((c, j) => cols.push(checkCol(c, t("coreWork.recordsCColAt", { n: j + 1 }), err)));
  const keys = cols.map((c) => c.key);
  keys.forEach((k, j) => k && keys.indexOf(k) !== j && err(t("coreWork.recordsCErrKeyDup", { k })));
  const heads = cols.map((c) => c.header);
  heads.forEach((h, j) => h && heads.indexOf(h) !== j && err(t("coreWork.recordsCErrHeaderDup", { h })));
  if (cols.length && cols.every((c) => c.hidden)) err(t("coreWork.recordsCErrNoVisible"));
  if (cols.filter((c) => c.kind === "doc").length > 1) err(t("coreWork.recordsCErrOneDoc"));
  const date = text(raw.date);
  if (date && cols.find((c) => c.key === date)?.kind !== "date") err(t("coreWork.recordsCErrDateKey"));
  let record: CustomSpec["record"];
  if (raw.record !== undefined) {
    const rec = isObj(raw.record) ? raw.record : {};
    record = { title: text(rec.title), ...(text(rec.sub) ? { sub: text(rec.sub) } : {}) };
    if (!record.title) err(t("coreWork.recordsCErrRecordTitle", { name: "{name}", amount: "{amount}" }));
    for (const s of [record.title, record.sub ?? ""]) {
      if (s.length > CUSTOM_LIMITS.template) err(t("coreWork.recordsCErrTemplateMax", { max: CUSTOM_LIMITS.template }));
      for (const m of s.matchAll(TEMPLATE_RE)) {
        const c = cols.find((x) => x.key === m[1]);
        if (!c) err(t("coreWork.recordsCErrTemplateNoCol", { key: `{${m[1]}}` }));
        else if (c.kind === "doc") err(t("coreWork.recordsCErrTemplateDoc", { key: `{${m[1]}}` }));
      }
    }
  }
  if (errors.length) throw new RecordError("invalid", errors.join(" / "), errors);
  const { format: _f, cols: _c, date: _d, record: _r, ...extra } = raw;
  return { ...extra, format: CUSTOM_FORMAT, cols, ...(date ? { date } : {}), ...(record ? { record } : {}) };
}

function checkCol(raw: unknown, at: string, err: (s: string) => void): CustomCol {
  const c = isObj(raw) ? raw : {};
  const key = text(c.key);
  if (!KEY_RE.test(key)) err(t("coreWork.recordsCErrKeyRe", { at }));
  const header = text(c.header);
  if (!header) err(t("coreWork.recordsCErrHeaderEmpty", { at }));
  else if (header.length > CUSTOM_LIMITS.header) err(t("coreWork.recordsCErrHeaderMax", { at, max: CUSTOM_LIMITS.header }));
  const kind = c.kind as CustomKind;
  if (!(CUSTOM_KINDS as readonly string[]).includes(kind)) err(t("coreWork.recordsCErrKind", { at, list: CUSTOM_KINDS.join(", ") }));
  const out: CustomCol = { key, header, kind };
  if (kind === "select") {
    const options = Array.isArray(c.options) ? c.options.map(text).filter(Boolean) : [];
    if (!options.length) err(t("coreWork.recordsCErrNoOptions", { at }));
    else if (options.length > CUSTOM_LIMITS.options) err(t("coreWork.recordsCErrOptionsMax", { at, max: CUSTOM_LIMITS.options }));
    if (new Set(options).size !== options.length) err(t("coreWork.recordsCErrOptionsDup", { at }));
    out.options = options;
  }
  if (kind === "rating") {
    const max = c.max ?? 5;
    if (typeof max !== "number" || !Number.isInteger(max) || max < 1 || max > 10) err(t("coreWork.recordsCErrRatingMax", { at }));
    else out.max = max;
  }
  const unit = text(c.unit);
  if (unit) {
    if (kind !== "number") err(t("coreWork.recordsCErrUnitKind", { at }));
    else if (unit.length > CUSTOM_LIMITS.unit) err(t("coreWork.recordsCErrUnitMax", { at, max: CUSTOM_LIMITS.unit }));
    else out.unit = unit;
  }
  if (c.hidden === true) out.hidden = true;
  else if (c.required === true) out.required = true;
  return out;
}

/** 칸 하나 값 검사 → 저장 값(빈 값은 undefined — 줄에서 뺀다) */
function cellOf(c: CustomCol, v: unknown, problems: string[]): CustomValue | undefined {
  const bad = (why: string) => {
    problems.push(`${c.header}(${c.key}): ${why}`);
    return undefined;
  };
  if (empty(v)) return undefined;
  switch (c.kind) {
    case "text":
    case "url":
    case "longtext":
    case "doc": {
      if (typeof v !== "string" && typeof v !== "number") return bad(t("coreWork.recordsErrNotText"));
      const s = c.kind === "doc" || c.kind === "longtext" ? String(v) : String(v).trim();
      return s.length > TEXT_MAX[c.kind]! ? bad(t("coreWork.recordsErrTooLong")) : s;
    }
    case "date":
      return typeof v === "string" && isIsoDate(v.trim()) ? v.trim() : bad(t("coreWork.recordsErrDate"));
    case "time":
      return typeof v === "string" && TIME.test(v.trim()) ? v.trim() : bad(t("coreWork.recordsErrTime"));
    case "number": {
      const n = typeof v === "number" ? v : typeof v === "string" ? Number(v.replace(/[,\s]/g, "")) : NaN;
      return Number.isFinite(n) ? n : bad(t("coreWork.recordsErrNotNumber"));
    }
    case "duration": {
      const d = parseDuration(v);
      return d === false || d === null ? bad(t("coreWork.recordsErrDuration")) : d;
    }
    case "rating": {
      const n = typeof v === "number" ? v : typeof v === "string" ? Number(v) : NaN;
      const max = c.max ?? 5;
      return Number.isInteger(n) && n >= 1 && n <= max ? n : bad(t("coreWork.recordsCErrRatingRange", { max }));
    }
    case "check":
      return typeof v === "boolean" ? v : bad(t("coreWork.recordsErrNotBool"));
    case "select": {
      const s = typeof v === "string" ? v.trim() : "";
      return c.options?.includes(s) ? s : bad(t("coreWork.recordsErrChoices", { list: (c.options ?? []).join("·") }));
    }
    case "list": {
      const arr = Array.isArray(v) ? v : typeof v === "string" ? v.split(",") : null;
      if (!arr || !arr.every((x) => typeof x === "string")) return bad(t("coreWork.recordsErrNotList"));
      const clean = [...new Set((arr as string[]).map((x) => x.trim()).filter(Boolean))];
      return clean.length > 100 ? bad(t("coreWork.recordsErrTooMany")) : clean;
    }
  }
}

/** 직접 만드는 앱 저장소: 앱 정의 + 줄 */
export class CustomStore {
  private readonly repo: Repo;
  private readonly bus: EventBus | undefined;

  constructor(repo: Repo, bus?: EventBus) {
    this.repo = repo;
    this.bus = bus;
  }

  private get db() {
    return this.repo.db;
  }

  // ── 앱 ─────────────────────────────

  private toApp(r: Record<string, unknown>): CustomApp {
    let spec: CustomSpec;
    try {
      spec = JSON.parse(String(r.spec_json)) as CustomSpec;
    } catch {
      spec = { format: CUSTOM_FORMAT, cols: [] };
    }
    return {
      id: r.id as number,
      name: r.name as string,
      spec,
      extId: (r.ext_id as string | null) ?? null,
      archivedAt: (r.archived_at as string | null) ?? null,
      createdAt: r.created_at as string,
      updatedAt: r.updated_at as string,
    };
  }

  private checkName(raw: unknown, exceptId?: number): string {
    const name = text(raw);
    if (!name) throw new RecordError("invalid", t("coreWork.recordsCErrNameEmpty"));
    if (name.length > CUSTOM_LIMITS.name) throw new RecordError("invalid", t("coreWork.recordsCErrNameMax", { max: CUSTOM_LIMITS.name }));
    const dup = this.db.prepare("SELECT id FROM custom_apps WHERE name = ? AND archived_at IS NULL").get(name) as { id: number } | undefined;
    if (dup && dup.id !== exceptId) throw new RecordError("invalid", t("coreWork.recordsCErrNameDup", { name }));
    return name;
  }

  getApp(id: number): CustomApp | undefined {
    const r = this.db.prepare("SELECT * FROM custom_apps WHERE id = ?").get(id) as Record<string, unknown> | undefined;
    return r && this.toApp(r);
  }

  /** 없으면 not_found */
  app(id: number): CustomApp {
    const a = this.getApp(id);
    if (!a) throw new RecordError("not_found", t("coreWork.recordsCErrNoApp", { id }));
    return a;
  }

  listApps(o: { archived?: boolean } = {}): CustomApp[] {
    const sql = `SELECT * FROM custom_apps WHERE archived_at IS ${o.archived ? "NOT NULL" : "NULL"} ORDER BY id`;
    return (this.db.prepare(sql).all() as Record<string, unknown>[]).map((r) => this.toApp(r));
  }

  createApp(input: { name: unknown; spec: unknown; extId?: unknown }, actor = "me"): CustomApp {
    const name = this.checkName(input.name);
    const spec = checkCustomSpec(input.spec);
    const extId = normExtId(input.extId);
    if (extId && this.db.prepare("SELECT 1 FROM custom_apps WHERE ext_id = ?").get(extId)) throw new RecordError("invalid", t("coreWork.recordsCErrAppExtIdDup", { extId }));
    const ts = now();
    const r = this.db.prepare("INSERT INTO custom_apps (name, spec_json, ext_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?)").run(name, JSON.stringify(spec), extId, ts, ts);
    const id = Number(r.lastInsertRowid);
    this.repo.audit(actor, "custom.app.created", `custom:${id}`, { id, cols: spec.cols.map((c) => c.key), extId });
    this.bus?.publish("records.changed", { app: `custom:${id}`, op: "app.created" });
    return this.getApp(id)!;
  }

  /**
   * 이름·정의 고치기. 정의는 있던 칸을 지우거나 종류를 바꿀 수 없다(이미 적힌 값의 뜻이 바뀌므로) — 지우려면 hidden: true.
   */
  updateApp(id: number, patch: { name?: unknown; spec?: unknown }, actor = "me"): CustomApp {
    const had = this.app(id);
    const name = patch.name === undefined ? had.name : this.checkName(patch.name, id);
    let spec = had.spec;
    if (patch.spec !== undefined) {
      spec = checkCustomSpec(patch.spec);
      const problems: string[] = [];
      for (const old of had.spec.cols) {
        const next = spec.cols.find((c) => c.key === old.key);
        if (!next) problems.push(t("coreWork.recordsCErrColRemove", { key: old.key }));
        else if (next.kind !== old.kind) problems.push(t("coreWork.recordsCErrColKind", { key: old.key, from: old.kind, to: next.kind }));
      }
      if (problems.length) throw new RecordError("invalid", problems.join(" / "), problems);
    }
    this.db.prepare("UPDATE custom_apps SET name = ?, spec_json = ?, updated_at = ? WHERE id = ?").run(name, JSON.stringify(spec), now(), id);
    if (spec.date !== had.spec.date) this.reindexDates(id, spec);
    this.repo.audit(actor, "custom.app.updated", `custom:${id}`, { id, fields: Object.keys(patch) });
    this.bus?.publish("records.changed", { app: `custom:${id}`, op: "app.updated" });
    return this.getApp(id)!;
  }

  /** 보관(목록에서 빠짐, 줄은 그대로) / 되살리기 */
  setArchived(id: number, archived: boolean, actor = "me"): CustomApp {
    const had = this.app(id);
    if (!archived) this.checkName(had.name, id);
    this.db.prepare("UPDATE custom_apps SET archived_at = ?, updated_at = ? WHERE id = ?").run(archived ? now() : null, now(), id);
    this.repo.audit(actor, archived ? "custom.app.archived" : "custom.app.unarchived", `custom:${id}`, { id });
    return this.getApp(id)!;
  }

  /** 앱과 그 줄을 모두 지운다 */
  deleteApp(id: number, actor = "me"): boolean {
    const r = this.db.prepare("DELETE FROM custom_apps WHERE id = ?").run(id);
    if (!r.changes) return false;
    this.repo.audit(actor, "custom.app.deleted", `custom:${id}`, { id });
    this.bus?.publish("records.changed", { app: `custom:${id}`, op: "app.deleted" });
    return true;
  }

  private reindexDates(appId: number, spec: CustomSpec): void {
    const rows = this.db.prepare("SELECT id, data_json FROM custom_rows WHERE app_id = ?").all(appId) as { id: number; data_json: string }[];
    const upd = this.db.prepare("UPDATE custom_rows SET date = ? WHERE id = ?");
    for (const r of rows) upd.run(this.dateOf(spec, this.parseData(r.data_json)), r.id);
  }

  // ── 줄 ─────────────────────────────

  private parseData(s: unknown): Record<string, CustomValue> {
    try {
      const o = JSON.parse(String(s ?? "{}"));
      return isObj(o) ? (o as Record<string, CustomValue>) : {};
    } catch {
      return {};
    }
  }

  private dateOf(spec: CustomSpec, data: Record<string, CustomValue>): string | null {
    const v = spec.date ? data[spec.date] : undefined;
    return typeof v === "string" && isIsoDate(v) ? v : null;
  }

  private toRow(r: Record<string, unknown>): CustomRow {
    return {
      id: r.id as number,
      appId: r.app_id as number,
      date: (r.date as string | null) ?? null,
      data: this.parseData(r.data_json),
      sourceLineId: (r.source_line_id as number | null) ?? null,
      extId: (r.ext_id as string | null) ?? null,
      createdAt: r.created_at as string,
      updatedAt: r.updated_at as string,
    };
  }

  /** 입력 → 합친 줄 값. 정의에 없는 칸은 거절, 빈 값은 그 칸을 지움. 꼭 채울 칸은 합친 뒤에 본다 */
  private merge(app: CustomApp, base: Record<string, CustomValue>, input: unknown): { data: Record<string, CustomValue>; keys: string[] } {
    if (!isObj(input)) throw new RecordError("invalid", t("coreWork.recordsCErrDataObj"));
    const problems: string[] = [];
    const data = { ...base };
    const byKey = new Map(app.spec.cols.map((c) => [c.key, c]));
    for (const [k, v] of Object.entries(input)) {
      const c = byKey.get(k);
      if (!c) {
        problems.push(t("coreWork.recordsCErrNotInSpec", { k }));
        continue;
      }
      const got = cellOf(c, v, problems);
      if (got === undefined) delete data[k];
      else data[k] = got;
    }
    for (const c of app.spec.cols) if (c.required && empty(data[c.key])) problems.push(t("coreWork.recordsErrRequired", { label: c.header, key: c.key }));
    if (problems.length) throw new RecordError("invalid", problems.join(" / "), problems);
    return { data, keys: Object.keys(input) };
  }

  private lineCheck(v: unknown): number | null {
    if (v === undefined || v === null) return null;
    if (typeof v !== "number" || !Number.isInteger(v) || v <= 0) throw new RecordError("invalid", t("coreWork.recordsErrSourceLineId"));
    if (!this.db.prepare("SELECT 1 FROM record_lines WHERE id = ?").get(v)) throw new RecordError("invalid", t("coreWork.recordsErrNoLine", { n: v }));
    return v;
  }

  private changed(actor: string, op: "created" | "updated" | "deleted", appId: number, id: number, detail: Record<string, unknown>): void {
    this.repo.audit(actor, `records.${op}`, `custom:${appId}:${id}`, { app: `custom:${appId}`, id, ...detail });
    this.bus?.publish("records.changed", { app: `custom:${appId}`, id, op });
  }

  getRow(appId: number, id: number): CustomRow | undefined {
    const r = this.db.prepare("SELECT * FROM custom_rows WHERE app_id = ? AND id = ?").get(appId, id) as Record<string, unknown> | undefined;
    return r && this.toRow(r);
  }

  getRowByExtId(appId: number, extId: unknown): CustomRow | undefined {
    const e = normExtId(extId);
    if (!e) return undefined;
    const r = this.db.prepare("SELECT * FROM custom_rows WHERE app_id = ? AND ext_id = ?").get(appId, e) as Record<string, unknown> | undefined;
    return r && this.toRow(r);
  }

  /** 줄 목록: 날짜 최신 먼저(날짜 없는 줄은 뒤), 같으면 나중에 만든 것 먼저 */
  listRows(appId: number, q: CustomRowQuery = {}): CustomRow[] {
    this.app(appId);
    const where = ["app_id = ?"];
    const args: (string | number)[] = [appId];
    for (const [k, v] of [["from", q.from], ["to", q.to]] as const) if (v !== undefined && !isIsoDate(v)) throw new RecordError("invalid", t("coreWork.recordsErrRangeDate", { k }));
    if (q.from) {
      where.push("date >= ?");
      args.push(q.from);
    }
    if (q.to) {
      where.push("date <= ?");
      args.push(q.to);
    }
    if (q.sourceLineId !== undefined) {
      where.push("source_line_id = ?");
      args.push(q.sourceLineId);
    }
    const limit = Math.min(Math.max(1, Math.floor(q.limit ?? 500)), 5_000);
    const offset = Math.max(0, Math.floor(q.offset ?? 0));
    return (
      this.db.prepare(`SELECT * FROM custom_rows WHERE ${where.join(" AND ")} ORDER BY date IS NULL, date DESC, id DESC LIMIT ? OFFSET ?`).all(...args, limit, offset) as Record<
        string,
        unknown
      >[]
    ).map((r) => this.toRow(r));
  }

  createRow(appId: number, input: unknown, opts: { actor?: string; extId?: unknown; sourceLineId?: unknown } = {}): CustomRow {
    const app = this.app(appId);
    const { data, keys } = this.merge(app, {}, input);
    const extId = normExtId(opts.extId);
    const line = this.lineCheck(opts.sourceLineId);
    if (extId && this.getRowByExtId(appId, extId)) throw new RecordError("invalid", t("coreWork.recordsErrExtIdDup", { extId }));
    const ts = now();
    const r = this.db
      .prepare("INSERT INTO custom_rows (app_id, date, data_json, source_line_id, ext_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
      .run(appId, this.dateOf(app.spec, data), JSON.stringify(data), line, extId, ts, ts);
    const id = Number(r.lastInsertRowid);
    this.changed(opts.actor ?? "me", "created", appId, id, { fields: keys, extId, sourceLineId: line });
    return this.getRow(appId, id)!;
  }

  /** 준 칸만 고침(빈 값은 그 칸 지움). 없으면 undefined */
  updateRow(appId: number, id: number, input: unknown, opts: { actor?: string } = {}): CustomRow | undefined {
    const app = this.app(appId);
    const had = this.getRow(appId, id);
    if (!had) return undefined;
    const { data, keys } = this.merge(app, had.data, input);
    this.db.prepare("UPDATE custom_rows SET date = ?, data_json = ?, updated_at = ? WHERE id = ?").run(this.dateOf(app.spec, data), JSON.stringify(data), now(), id);
    this.changed(opts.actor ?? "me", "updated", appId, id, { fields: keys });
    return this.getRow(appId, id);
  }

  deleteRow(appId: number, id: number, opts: { actor?: string } = {}): boolean {
    this.app(appId);
    const r = this.db.prepare("DELETE FROM custom_rows WHERE app_id = ? AND id = ?").run(appId, id);
    if (!r.changes) return false;
    this.changed(opts.actor ?? "me", "deleted", appId, id, {});
    return true;
  }

  /** ext_id 로 넣거나 고치기(가져오기 다시 돌리기 — U47). 같은 앱·같은 ext_id 는 몇 번을 돌려도 한 줄 */
  upsertRowByExtId(appId: number, extId: unknown, input: unknown, opts: { actor?: string; sourceLineId?: unknown } = {}): { row: CustomRow; created: boolean } {
    const e = normExtId(extId);
    if (!e) throw new RecordError("invalid", t("coreWork.recordsErrExtIdEmpty"));
    const had = this.getRowByExtId(appId, e);
    if (had) return { row: this.updateRow(appId, had.id, input, opts)!, created: false };
    return { row: this.createRow(appId, input, { ...opts, extId: e }), created: true };
  }

  /** 그 한 줄로 만든 줄(모든 앱) — U28 되돌리기 */
  rowsByLine(lineId: number): CustomRow[] {
    return (this.db.prepare("SELECT * FROM custom_rows WHERE source_line_id = ? ORDER BY id").all(lineId) as Record<string, unknown>[]).map((r) => this.toRow(r));
  }

  /** 그 한 줄로 만든 줄을 모두 지운다. 지운 수 */
  deleteByLine(lineId: number, actor = "me"): number {
    let n = 0;
    for (const r of this.rowsByLine(lineId)) if (this.deleteRow(r.appId, r.id, { actor })) n++;
    return n;
  }

  /** 기간 안 줄 수(계획 셈 — 날짜 칸이 있는 앱만) */
  countRows(appId: number, q: { from?: string; to?: string } = {}): number {
    const app = this.app(appId);
    if ((q.from || q.to) && !app.spec.date) throw new RecordError("invalid", t("coreWork.recordsCErrNoDateCount"));
    for (const [k, v] of [["from", q.from], ["to", q.to]] as const) if (v !== undefined && !isIsoDate(v)) throw new RecordError("invalid", t("coreWork.recordsErrRangeDate", { k }));
    const where = ["app_id = ?"];
    const args: (string | number)[] = [appId];
    if (q.from) {
      where.push("date >= ?");
      args.push(q.from);
    }
    if (q.to) {
      where.push("date <= ?");
      args.push(q.to);
    }
    return (this.db.prepare(`SELECT COUNT(*) AS n FROM custom_rows WHERE ${where.join(" AND ")}`).get(...args) as { n: number }).n;
  }
}
