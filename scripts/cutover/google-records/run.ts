// 나날로그 Google 시트·문서 → OTTO 기록 가져오기(U47) 본체. CLI 는 ../import-google-records.mjs.
// 읽기: NanalogSource(주입 — 실제는 Google 커넥터, 시험은 가짜). 시트 줄 해석: 복사한 nanalog-read(모모 web nanalog/lib 읽기 쪽).
// 쓰기: OTTO 저장소(RecordStore·WorkoutStore·CustomStore)의 ext_id 넣거나 고치기 — 같은 원본 행은 몇 번을 돌려도 한 줄(U22·U23).
// 보관함·사진은 U47b, 할 일은 U48(import-tasks) — 여기서는 그 파일이 있다고만 알리고 값은 읽지 않는다.
import type { DatabaseSync } from "node:sqlite";
import { Repo } from "../../../apps/core/src/db/repo.ts";
import { CustomStore, type CustomCol, type CustomSpec } from "../../../apps/core/src/records/custom.ts";
import { RecordRegistry, type RecordAppDef } from "../../../apps/core/src/records/registry.ts";
import { RecordError, RecordStore, type RecordInput } from "../../../apps/core/src/records/store.ts";
import { WORKOUT_APP, WorkoutStore } from "../../../apps/core/src/records/workout.ts";
import { EVENTS } from "../nanalog-read/calendar/spec.ts";
import { checkSpec, type AppSpec, type CustomTab } from "../nanalog-read/custom/spec.ts";
import { ENTRIES } from "../nanalog-read/diary/diary.ts";
import { parseDoc } from "../nanalog-read/doc/blocks.ts";
import { ACCOUNT_SHEET, parseAccounts, parseTransactions, TX_SHEET } from "../nanalog-read/ledger/ledger.ts";
import { MEALS } from "../nanalog-read/meal/spec.ts";
import { MEMOS } from "../nanalog-read/memo/spec.ts";
import { BOOKS } from "../nanalog-read/reading/spec.ts";
import { idAtOf, parseRows, rangeOf, readRanges, type Row, type TabSpec, type Value } from "../nanalog-read/store/schema.ts";
import { TRIPS } from "../nanalog-read/travel/spec.ts";
import { BODY, RUNS, WEIGHTS } from "../nanalog-read/workout/spec.ts";
import { blocksToMarkdown, docOf, extIdOf, ledgerOf, list, num, parseWeightBody, rating, str, textLines, weightNote } from "./convert.ts";
import type { Cell, NanalogSource } from "./source.ts";

export const ACTOR = "import";

/** 가져오는 기록 앱(보고 순서) */
export const IMPORT_APPS = ["ledger", "diary", "calendar", "workout", "meal", "reading", "travel", "memo", "custom"] as const;
export type ImportApp = (typeof IMPORT_APPS)[number];

/** 앱마다 찾는 나날로그 표시(appProperties nanalog=…) — 직접 만드는 앱은 정의서 표시 */
export const APP_PROPS: Record<ImportApp, string> = {
  ledger: "ledger",
  diary: "diary",
  calendar: "calendar",
  workout: "workout",
  meal: "meal",
  reading: "reading",
  travel: "travel",
  memo: "memo",
  custom: "app-spec",
};

/** 가져올 파일이 하나도 안 보일 때 안내 — 모모 함정(nanalog.ts 머리): 표시는 그것을 붙인 OAuth 클라이언트로만 보인다 */
export const NO_FILES_HINT =
  "나날로그 파일 표시(appProperties)는 그것을 붙인 나날로그 OAuth 클라이언트(나날로그 GCP 프로젝트)로만 보여요 — " +
  "Keychain otto-nanalog-oauth-client·otto-nanalog-oauth-grant 열쇠가 나날로그 클라이언트의 것인지 확인하세요" +
  "(넣는 법: node scripts/cutover/copy-nanalog-keys.mjs, docs/open-items.md U47).";

export class NoNanalogFilesError extends Error {
  override name = "NoNanalogFilesError";
}

/**
 * 쓰기 전 확인: 고른 앱의 나날로그 파일이 하나라도 보이는가. 하나도 없으면 NoNanalogFilesError —
 * 열쇠가 다른 GCP 프로젝트 것이면 모든 찾기가 빈 목록이라, 조용히 「0건」으로 끝내지 않는다.
 */
export async function assertFilesVisible(source: NanalogSource, only?: readonly ImportApp[]): Promise<number> {
  const apps = only?.length ? only : IMPORT_APPS;
  let n = 0;
  for (const app of apps) n += (await source.findByProp(APP_PROPS[app])).length;
  if (!n) throw new NoNanalogFilesError(`가져올 나날로그 파일이 하나도 안 보여요(앱: ${apps.map((a) => LABEL[a]).join("·")}). ${NO_FILES_HINT}`);
  return n;
}

/** 이 스크립트가 건너뛰는 나날로그 파일 — 있으면 알리기만(값을 읽지 않는다) */
export const SKIPPED_FILES: { prop: string; label: string; why: string }[] = [
  { prop: "todo", label: "할 일", why: "할 일은 U48 import-tasks.mjs 가 옮김" },
  { prop: "vault", label: "비밀 보관함", why: "U47b(보관함·사진)가 암호화해 옮김" },
];

export interface AppReport {
  app: string;
  label: string;
  /** 읽은 시트 줄 수 */
  read: number;
  created: number;
  updated: number;
  /** 넣지 못한 줄(까닭) */
  skipped: { ref: string; why: string }[];
  /** 넣었지만 손본 것(값을 몰라 비운 칸, 못 읽은 본문 등) */
  warnings: string[];
}

export interface ImportReport {
  apply: boolean;
  apps: AppReport[];
  /** 웨이트 본문: 세트로 읽은 줄·만든 세트·못 읽은 줄(운동 note 에 남김) */
  weight: { docs: number; readLines: number; sets: number; unreadLines: number };
  /** 건너뛴 파일(할 일·보관함 …)과 못 찾은 파일 */
  files: { label: string; note: string }[];
  /** 사진 칸·본문 사진 수(U47b 가 옮김) */
  photos: number;
}

export interface ImportOptions {
  apply: boolean;
  /** 이 앱만(없으면 모두) */
  only?: readonly ImportApp[];
  log?: (line: string) => void;
}

type Stores = { records: RecordStore; workouts: WorkoutStore; custom: CustomStore; registry: RecordRegistry; repo: Repo };

const LABEL: Record<ImportApp, string> = {
  ledger: "가계부",
  diary: "일기",
  calendar: "캘린더",
  workout: "운동",
  meal: "식사",
  reading: "독서",
  travel: "여행",
  memo: "메모",
  custom: "직접 만드는 앱",
};

const errText = (e: unknown) => (e instanceof RecordError ? (e.problems.length ? e.problems.join(" / ") : e.message) : e instanceof Error ? e.message : String(e));

/**
 * 가져오기. db 는 OTTO 표가 다 있는 DB(마이그레이션 끝) — dry-run 이면 부르는 쪽이 사본을 준다(../import-google-records.mjs).
 * opts.apply 는 보고에만 쓴다(쓰기는 늘 db 에 — 원본을 지키는 것은 사본을 주는 쪽의 일).
 */
export async function importGoogleRecords(source: NanalogSource, db: DatabaseSync, opts: ImportOptions): Promise<ImportReport> {
  const repo = new Repo(db);
  const registry = new RecordRegistry();
  registry.register(WORKOUT_APP);
  const records = new RecordStore(repo, registry);
  const stores: Stores = { records, workouts: new WorkoutStore(repo, records), custom: new CustomStore(repo), registry, repo };
  const report: ImportReport = { apply: opts.apply, apps: [], weight: { docs: 0, readLines: 0, sets: 0, unreadLines: 0 }, files: [], photos: 0 };
  const want = new Set(opts.only?.length ? opts.only : IMPORT_APPS);
  const ctx = new Ctx(source, stores, report);

  for (const f of SKIPPED_FILES) {
    const found = await source.findByProp(f.prop);
    if (found.length) report.files.push({ label: f.label, note: `건너뜀 — ${f.why}` });
  }
  for (const app of IMPORT_APPS) {
    if (!want.has(app)) continue;
    const r: AppReport = { app, label: LABEL[app], read: 0, created: 0, updated: 0, skipped: [], warnings: [] };
    report.apps.push(r);
    if (app === "ledger") await ctx.ledger(r);
    else if (app === "workout") await ctx.workout(r);
    else if (app === "custom") await ctx.customApps(r);
    else await ctx.simple(app, r);
  }
  for (const line of formatReport(report)) opts.log?.(line);
  return report;
}

// ── 앱마다 ─────────────────────────────

/** 나날로그 시트 하나 = OTTO 표 하나인 앱: 탭·줄 → OTTO 칸 */
const SIMPLE: Record<"diary" | "calendar" | "meal" | "reading" | "travel" | "memo", { prop: string; tab: TabSpec; doc?: string; photos?: string; map: (v: Row["values"]) => RecordInput }> = {
  diary: {
    prop: "diary",
    tab: ENTRIES,
    doc: "body",
    map: (v) => ({ date: str(v.date), title: str(v.title), mood: str(v.mood), weather: str(v.weather), place: str(v.place), people: list(v.people), tags: list(v.tags) }),
  },
  calendar: {
    prop: "calendar",
    tab: EVENTS,
    map: (v) => ({
      title: str(v.title),
      date: str(v.start),
      startTime: str(v.startTime),
      endDate: str(v.end),
      endTime: str(v.endTime),
      place: str(v.place),
      repeat: str(v.repeat),
      note: str(v.note),
    }),
  },
  meal: {
    prop: "meal",
    tab: MEALS,
    photos: "photos",
    map: (v) => ({
      date: str(v.date),
      slot: str(v.meal),
      food: str(v.menu),
      kcal: num(v.kcal),
      proteinG: num(v.protein),
      nutri: str(v.nutri),
      place: str(v.place),
      rating: rating(v.rating),
      note: str(v.note),
    }),
  },
  reading: {
    prop: "reading",
    tab: BOOKS,
    map: (v) => ({
      title: str(v.title),
      author: str(v.author),
      status: str(v.status),
      rating: rating(v.rating),
      started: str(v.started),
      finished: str(v.finished),
      link: str(v.link),
      note: str(v.note),
    }),
  },
  travel: {
    prop: "travel",
    tab: TRIPS,
    doc: "body",
    map: (v) => ({ title: str(v.title), startDate: str(v.start), endDate: str(v.end), tags: list(v.tags), note: str(v.note) }),
  },
  memo: {
    prop: "memo",
    tab: MEMOS,
    doc: "body",
    // 나날로그 색 「기본」 = OTTO NULL
    map: (v) => ({ title: str(v.title), tags: list(v.labels), color: str(v.color) === "기본" ? null : str(v.color), pinned: v.pinned === true, date: str(v.date) }),
  },
};

const RECORD_KEY: Record<string, string> = { diary: "bodyMd", travel: "bodyMd", memo: "bodyMd" };

class Ctx {
  readonly source: NanalogSource;
  readonly s: Stores;
  readonly report: ImportReport;

  constructor(source: NanalogSource, s: Stores, report: ImportReport) {
    this.source = source;
    this.s = s;
    this.report = report;
  }

  /** 표시로 파일 하나(먼저 만든 것). 없으면 null + 보고 */
  private async file(prop: string, label: string): Promise<string | null> {
    const files = await this.source.findByProp(prop);
    if (!files.length) {
      this.report.files.push({ label, note: "나날로그 시트가 없음 — 건너뜀" });
      return null;
    }
    if (files.length > 1) this.report.files.push({ label, note: `같은 표시의 시트가 ${files.length}개 — 먼저 만든 것(나날로그가 쓰던 것)만 읽음` });
    return files[0]!.id;
  }

  /** 본문 문서 → 블록. 못 읽으면 null + 경고 */
  private async blocks(docId: string, r: AppReport, ref: string) {
    try {
      return parseDoc(await this.source.readDoc(docId)).blocks.map((p) => p.block);
    } catch (e) {
      r.warnings.push(`${ref}: 본문 문서를 못 읽음(${errText(e).slice(0, 120)}) — 본문 없이 넣음`);
      return null;
    }
  }

  private async markdown(docId: string | null, r: AppReport, ref: string): Promise<string | null> {
    if (!docId) return null;
    const blocks = await this.blocks(docId, r, ref);
    if (!blocks) return null;
    this.report.photos += blocks.filter((b) => b.kind === "image").length;
    return blocksToMarkdown(blocks);
  }

  /** 레지스트리 select 칸에 없는 값은 비우고 경고(나날로그 드롭다운은 목록 밖 값도 받는다) */
  private fit(def: RecordAppDef, input: RecordInput, r: AppReport, ref: string): RecordInput {
    const out = { ...input };
    for (const f of def.fields) {
      const v = out[f.key];
      if (f.type !== "select" || v == null || v === "") continue;
      if (!f.options?.some((o) => o.value === v || o.label === v)) {
        r.warnings.push(`${ref}: ${f.label} 값 「${String(v)}」 을 몰라 비움`);
        out[f.key] = null;
      }
    }
    return out;
  }

  private put(app: string, extId: string, input: RecordInput, r: AppReport, ref: string): number | null {
    const def = this.s.registry.get(app)!;
    try {
      const { record, created } = this.s.records.upsertByExtId(app, extId, this.fit(def, input, r, ref), { actor: ACTOR });
      if (created) r.created++;
      else r.updated++;
      return record.id;
    } catch (e) {
      r.skipped.push({ ref, why: errText(e) });
      return null;
    }
  }

  private photoCells(v: Value | undefined): void {
    if (Array.isArray(v)) this.report.photos += v.length;
  }

  async simple(app: keyof typeof SIMPLE, r: AppReport): Promise<void> {
    const def = SIMPLE[app];
    const id = await this.file(def.prop, r.label);
    if (!id) return;
    const [values] = await this.source.batchGet(id, [rangeOf(def.tab)]);
    const rows = parseRows(def.tab, (values ?? []) as Cell[][]);
    for (const row of rows) {
      r.read++;
      const ref = `${def.tab.title} ${row.row}행`;
      const input = def.map(row.values);
      if (def.doc) input[RECORD_KEY[app]!] = await this.markdown(docOf(row, def.doc), r, ref);
      if (def.photos) this.photoCells(row.values[def.photos]);
      this.put(app, extIdOf(app, row), input, r, ref);
    }
  }

  async ledger(r: AppReport): Promise<void> {
    const id = await this.file(APP_PROPS.ledger, r.label);
    if (!id) return;
    const [txRows, accRows] = await this.source.batchGet(id, [`'${TX_SHEET}'!A2:G`, `'${ACCOUNT_SHEET}'!A2:D`]);
    const accounts = parseAccounts((accRows ?? []) as Cell[][]);
    for (const tx of parseTransactions((txRows ?? []) as Cell[][], accounts)) {
      r.read++;
      const ref = `${TX_SHEET} ${tx.row}행`;
      const got = ledgerOf(tx, accounts);
      if ("skip" in got) {
        r.skipped.push({ ref, why: got.skip });
        continue;
      }
      for (const w of got.warn) r.warnings.push(`${ref}: ${w}`);
      this.put("ledger", extIdOf("ledger", { id: tx.id, values: [tx.date, tx.memo, tx.amount, tx.to, tx.from, tx.note], problems: tx.problems }), { ...got.input }, r, ref);
    }
  }

  async workout(r: AppReport): Promise<void> {
    const id = await this.file(APP_PROPS.workout, r.label);
    if (!id) return;
    const ranges = [RUNS, BODY, WEIGHTS].map((t) => rangeOf(t));
    const [runVals, bodyVals, weightVals] = await this.source.batchGet(id, ranges);
    const base = { source: "import" };
    for (const row of parseRows(RUNS, (runVals ?? []) as Cell[][])) {
      r.read++;
      const v = row.values;
      const km = num(v.distance);
      this.put(
        "workout",
        extIdOf("workout:run", row),
        {
          ...base,
          kind: "run",
          date: str(v.date),
          distanceM: km == null ? null : Math.round(km * 1000),
          durationS: num(v.time),
          pace: str(v.pace),
          hr: num(v.hr),
          cadence: num(v.cadence),
          place: str(v.place),
          strideM: num(v.stride),
          vratioPct: num(v.vratio),
          voscCm: num(v.vosc),
          gctMs: num(v.gct),
          note: str(v.memo),
        },
        r,
        `${RUNS.title} ${row.row}행`,
      );
    }
    for (const row of parseRows(BODY, (bodyVals ?? []) as Cell[][])) {
      r.read++;
      const v = row.values;
      this.put(
        "workout",
        extIdOf("workout:body", row),
        { ...base, kind: "body", date: str(v.date), weightKg: num(v.weight), muscleKg: num(v.muscle), fatKg: num(v.fatmass), fatPct: num(v.fatpct), visceral: num(v.visceral), device: str(v.device) },
        r,
        `${BODY.title} ${row.row}행`,
      );
    }
    for (const row of parseRows(WEIGHTS, (weightVals ?? []) as Cell[][])) {
      r.read++;
      const v = row.values;
      const ref = `${WEIGHTS.title} ${row.row}행`;
      const docId = docOf(row, "body");
      let sets: ReturnType<typeof parseWeightBody>["sets"] = [];
      let unread: string[] = [];
      if (docId) {
        const blocks = await this.blocks(docId, r, ref);
        if (blocks) {
          this.report.weight.docs++;
          const { lines, other } = textLines(blocks);
          this.report.photos += blocks.filter((b) => b.kind === "image").length;
          if (other) r.warnings.push(`${ref}: 본문의 사진·표 ${other}개는 세트로 읽지 않음`);
          const got = parseWeightBody(lines);
          sets = got.sets;
          unread = got.unread;
          this.report.weight.readLines += got.read.length;
          this.report.weight.unreadLines += got.unread.length;
          if (got.unread.length) r.warnings.push(`${ref}: 본문 ${got.unread.length}줄을 세트로 못 읽어 메모에 남김`);
        }
      }
      const wid = this.put(
        "workout",
        extIdOf("workout:weight", row),
        { ...base, kind: "weight", date: str(v.date), title: str(v.title), tags: list(v.tags), note: weightNote(str(v.note) ?? "", unread) },
        r,
        ref,
      );
      if (wid == null) continue;
      try {
        this.s.workouts.setSets(wid, sets, ACTOR);
        this.report.weight.sets += sets.length;
      } catch (e) {
        r.warnings.push(`${ref}: 세트를 넣지 못함(${errText(e)})`);
      }
    }
  }

  // ── 직접 만드는 앱 ─────────────────────────────

  async customApps(r: AppReport): Promise<void> {
    const files = await this.source.findByProp(APP_PROPS.custom);
    if (!files.length) {
      this.report.files.push({ label: r.label, note: "만든 앱 정의서가 없음 — 건너뜀" });
      return;
    }
    const seen = new Set<string>();
    for (const f of files) {
      let spec: AppSpec | null;
      try {
        const got = checkSpec(await this.source.readJson(f.id), { lenient: true });
        spec = got.spec;
        if (!spec) {
          r.skipped.push({ ref: `정의서 ${f.name}`, why: got.errors.join(" / ").slice(0, 300) });
          continue;
        }
      } catch (e) {
        r.skipped.push({ ref: `정의서 ${f.name}`, why: `JSON 으로 못 읽음(${errText(e).slice(0, 120)})` });
        continue;
      }
      // 같은 id 의 정의서가 여럿이면 먼저 만든 것만(나날로그 fetchApps 와 같은 규칙)
      if (seen.has(spec.id)) continue;
      seen.add(spec.id);
      await this.customApp(spec, r);
    }
  }

  private async customApp(spec: AppSpec, r: AppReport): Promise<void> {
    const sheet = (await this.source.findByProp(`app:${spec.id}`))[0];
    if (!sheet) {
      r.skipped.push({ ref: `앱 「${spec.name}」`, why: "시트가 없음" });
      return;
    }
    const tabs = spec.tabs.map((t, i): TabSpec => ({ sheetId: i, title: t.title, cols: t.cols.map((c) => ({ ...c })), idCheck: true }));
    const got = await this.source.batchGet(sheet.id, readRanges(tabs));
    for (const [i, tab] of spec.tabs.entries()) {
      const ref = `앱 「${spec.name}」 탭 「${tab.title}」`;
      const at = idAtOf(got[tabs.length + i]?.[0] as Cell[] | undefined);
      if (at !== tab.cols.length) {
        r.skipped.push({ ref, why: `시트 ID 열 자리(${at})가 정의서 칸 수(${tab.cols.length})와 안 맞음 — 나날로그에서 앱을 한 번 연 뒤 다시` });
        continue;
      }
      const rows = parseRows(tabs[i]!, (got[i] ?? []) as Cell[][]);
      const appId = this.customTarget(spec, tab, i, rows, r);
      if (appId == null) continue;
      const cols = tab.cols.filter((c) => c.kind !== "files");
      for (const row of rows) {
        r.read++;
        const rref = `${ref} ${row.row}행`;
        const data: Record<string, unknown> = {};
        for (const c of tab.cols) {
          const v = row.values[c.key];
          if (c.kind === "files") this.photoCells(v);
        }
        for (const c of cols) {
          const v = row.values[c.key];
          if (c.kind === "doc") data[c.key] = await this.markdown(typeof v === "string" && v ? v : null, r, rref);
          else if (c.kind === "rating") data[c.key] = typeof v === "number" && v >= 1 ? v : null;
          else data[c.key] = v === "" ? null : v;
        }
        try {
          const { created } = this.s.custom.upsertRowByExtId(appId, extIdOf(`app:${spec.id}:${i}`, row), data, { actor: ACTOR });
          if (created) r.created++;
          else r.updated++;
        } catch (e) {
          r.skipped.push({ ref: rref, why: errText(e) });
        }
      }
    }
  }

  /** 나날로그 앱의 탭 하나 → OTTO 직접 만드는 앱 하나(있으면 정의를 맞추고, 없으면 만든다). 앱 id 또는 null */
  private customTarget(spec: AppSpec, tab: CustomTab, i: number, rows: Row[], r: AppReport): number | null {
    const ref = `앱 「${spec.name}」 탭 「${tab.title}」`;
    const extId = `nanalog:app:${spec.id}:${i}`;
    const dropped = tab.cols.filter((c) => c.kind === "files");
    if (dropped.length) r.warnings.push(`${ref}: 사진 칸 ${dropped.map((c) => c.header).join("·")} 은 U47b 가 옮김(이 앱 정의에서 뺌)`);
    const cols: CustomCol[] = tab.cols
      .filter((c) => c.kind !== "files")
      .map((c) => {
        const out: CustomCol = { key: c.key, header: c.header, kind: c.kind as CustomCol["kind"] };
        if (c.kind === "select") {
          // 나날로그 드롭다운은 목록 밖 값도 받는다 — 시트에 적힌 값을 options 에 더한다(OTTO 는 목록 안 값만 받음)
          const extra = rows.map((row) => row.values[c.key]).filter((v): v is string => typeof v === "string" && !!v.trim() && !c.options?.includes(v.trim()));
          const all = [...new Set([...(c.options ?? []), ...extra.map((v) => v.trim())])];
          if (all.length > (c.options?.length ?? 0)) r.warnings.push(`${ref}: ${c.header} 고를 값에 시트에 적힌 ${all.length - (c.options?.length ?? 0)}개를 더함`);
          out.options = all.slice(0, 30);
        }
        if (c.unit) out.unit = c.unit;
        if (c.max != null) out.max = c.max;
        if (c.hidden) out.hidden = true;
        else if (c.required) out.required = true;
        return out;
      });
    const refsDropped = (s: string) => [...s.matchAll(/\{([^{}]*)\}/g)].some((m) => !cols.some((c) => c.key === m[1]));
    const record = tab.record.title && !refsDropped(tab.record.title) && !refsDropped(tab.record.sub ?? "") ? tab.record : undefined;
    const views = spec.views.filter((v) => v.tab === i).map((v) => ({ ...v, tab: 0 }));
    const next: CustomSpec = {
      format: 1,
      cols,
      ...(tab.date && cols.some((c) => c.key === tab.date) ? { date: tab.date } : {}),
      ...(record ? { record } : {}),
      icon: spec.icon,
      hue: spec.hue,
      desc: spec.desc,
      views,
      ...(i === 0 ? { ai: spec.ai } : {}),
      nanalog: { id: spec.id, tab: i, revision: spec.revision },
    };
    if (!cols.length || cols.every((c) => c.hidden)) {
      r.skipped.push({ ref, why: "옮길 칸이 없음(사진 칸만 있음)" });
      return null;
    }
    const db = this.s.repo.db;
    const had = db.prepare("SELECT id FROM custom_apps WHERE ext_id = ?").get(extId) as { id: number } | undefined;
    try {
      if (had) {
        // 다시 돌리기: 있던 칸은 지울 수 없다 — 나날로그에서 빠진 칸은 숨김으로 남기고, 바뀐 정의만 맞춘다
        const app = this.s.custom.app(had.id);
        const keep = app.spec.cols.filter((c) => !cols.some((x) => x.key === c.key)).map(({ required: _r, ...c }): CustomCol => ({ ...c, hidden: true }));
        const merged: CustomSpec = { ...next, cols: [...cols.map((c) => mergeOptions(c, app.spec.cols)), ...keep] };
        if (JSON.stringify(merged) !== JSON.stringify(app.spec)) this.s.custom.updateApp(had.id, { spec: merged }, ACTOR);
        return had.id;
      }
      const base = spec.tabs.length > 1 ? `${spec.name} · ${tab.title}` : spec.name;
      return this.s.custom.createApp({ name: this.freeName(base), spec: next, extId }, ACTOR).id;
    } catch (e) {
      r.skipped.push({ ref, why: `앱을 만들지 못함(${errText(e)})` });
      return null;
    }
  }

  /** 보관 안 한 앱끼리 이름이 겹치지 않게(20자까지) — 겹치면 뒤에 (2)·(3)… */
  private freeName(base: string): string {
    const db = this.s.repo.db;
    const taken = (n: string) => !!db.prepare("SELECT 1 FROM custom_apps WHERE name = ? AND archived_at IS NULL").get(n);
    const cut = (s: string, room: number) => [...s].slice(0, room).join("").trim();
    let name = cut(base, 20);
    for (let k = 2; taken(name); k++) name = `${cut(base, 20 - String(k).length - 2)}(${k})`;
    return name;
  }
}

/** 다시 돌릴 때 select 고를 값은 줄이지 않는다(이미 적힌 값이 목록 밖이 되지 않게) */
function mergeOptions(c: CustomCol, old: CustomCol[]): CustomCol {
  const o = old.find((x) => x.key === c.key);
  if (c.kind !== "select" || !o?.options) return c;
  return { ...c, options: [...new Set([...(c.options ?? []), ...o.options])].slice(0, 30) };
}

// ── 보고 ─────────────────────────────

export function formatReport(rep: ImportReport): string[] {
  const out: string[] = [];
  out.push(rep.apply ? "나날로그 → OTTO 기록 가져오기 (--apply: DB 에 씀)" : "나날로그 → OTTO 기록 가져오기 (--dry-run: 사본에서 셈, 원본 DB 는 그대로)");
  for (const a of rep.apps) {
    out.push(`- ${a.label}: 시트 ${a.read}줄 → 새로 ${a.created} · 고침 ${a.updated} · 건너뜀 ${a.skipped.length}${a.warnings.length ? ` · 확인 ${a.warnings.length}` : ""}`);
    for (const s of a.skipped.slice(0, 20)) out.push(`    건너뜀 ${s.ref}: ${s.why}`);
    if (a.skipped.length > 20) out.push(`    … 건너뜀 ${a.skipped.length - 20}줄 더`);
    for (const w of a.warnings.slice(0, 20)) out.push(`    확인 ${w}`);
    if (a.warnings.length > 20) out.push(`    … 확인 ${a.warnings.length - 20}개 더`);
  }
  const w = rep.weight;
  if (w.docs) out.push(`- 웨이트 본문 ${w.docs}개: 세트로 읽은 줄 ${w.readLines}(세트 ${w.sets}) · 못 읽고 건너뛴 줄 ${w.unreadLines}(운동 메모에 남김)`);
  if (rep.photos) out.push(`- 사진 ${rep.photos}장은 옮기지 않음 — U47b(보관함·사진)가 옮김`);
  for (const f of rep.files) out.push(`- ${f.label}: ${f.note}`);
  const skipped = rep.apps.reduce((n, a) => n + a.skipped.length, 0);
  out.push(`합계: 새로 ${rep.apps.reduce((n, a) => n + a.created, 0)} · 고침 ${rep.apps.reduce((n, a) => n + a.updated, 0)} · 건너뛴 줄 ${skipped} · 웨이트 본문 못 읽은 줄 ${w.unreadLines}`);
  return out;
}
