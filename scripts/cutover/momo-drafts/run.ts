// 모모 나날로그 초안(kv 'nanalog.draft:YYYY-MM-DD') → OTTO 일기(rec_diary) 가져오기 본체. CLI 는 ../import-momo-drafts.mjs.
// 초안에 '일기' 앱 행이 있는 날은 이미 옮겨진 날이다 — 쓰지 않고 초안 일기 본문과 rec_diary 본문을 대 보기만 한다.
// 일기 행이 없는 날은 초안의 회의록·액션 아이템·일정 후보·확인 필요 메모를 마크다운 절로 묶어 일기 한 줄로 넣는다.
// 본문은 초안 글을 그대로 옮긴다(지어내지 않음). 사용자가 지운 것(status 'removed')은 뺀다.
// 2단계: status 'new'(아직 어디에도 안 쓰임)인 사용자 앱 행(회의록·액션 아이템)은 같은 이름의 직접 만드는 앱(custom_rows)에도 넣는다
// — ext_id 'momo-draft:<날짜>:<초안 앱 id>:<초안 행 id>'.
// ext_id 'momo-draft:<날짜>' — 이미 있으면 고치지 않고 건너뛴다(다시 돌려도 한 줄). 행은 지우지 않는다.
import type { DatabaseSync } from "node:sqlite";
import { Repo } from "../../../apps/core/src/db/repo.ts";
import { RecordRegistry } from "../../../apps/core/src/records/registry.ts";
import { CustomStore, type CustomApp } from "../../../apps/core/src/records/custom.ts";
import { RecordError, RecordStore } from "../../../apps/core/src/records/store.ts";

export const DRAFT_PREFIX = "nanalog.draft:";
export const DRAFT_TAG = "모모 초안";
export const ACTOR = "import:momo-drafts";
export const extIdOf = (date: string) => `momo-draft:${date}`;

type Cell = string | number | boolean | null | undefined;

export interface DraftRow {
  id?: string;
  values?: Cell[];
  status?: string;
  body?: { docName?: string; text?: string } | null;
}
export interface DraftApp {
  id?: string;
  app?: string;
  tab?: string;
  header?: string[];
  body?: { column?: number; columnName?: string } | null;
  rows?: DraftRow[];
}
export interface DraftEvent {
  title?: string;
  date?: string;
  time?: string | null;
  endTime?: string | null;
  place?: string | null;
  note?: string | null;
  uncertain?: boolean;
  status?: string;
}
export interface Draft {
  date: string;
  createdAt?: string;
  events?: DraftEvent[];
  notes?: string[];
  written?: string[];
  apps?: DraftApp[];
}

const str = (v: Cell): string => (v === null || v === undefined ? "" : String(v)).trim();
const live = <T extends { status?: string }>(xs: T[] | undefined): T[] => (xs ?? []).filter((x) => x.status !== "removed");

/** 행을 머리 이름 → 값으로 */
function cellsOf(app: DraftApp, row: DraftRow): Map<string, Cell> {
  const m = new Map<string, Cell>();
  (app.header ?? []).forEach((h, i) => m.set(h, row.values?.[i]));
  return m;
}

/** 본문 칸 글: 문서 본문(body.text)이 먼저, 없으면 시트 칸 값 */
function bodyTextOf(app: DraftApp, row: DraftRow): string {
  const t = row.body?.text;
  if (typeof t === "string" && t.trim()) return t.trim();
  const col = app.body?.column;
  return typeof col === "number" ? str(row.values?.[col]) : "";
}

const appsOf = (d: Draft, app: string, tab: string) => (d.apps ?? []).filter((a) => a.app === app && a.tab === tab);

/** 초안의 일기 행(이미 옮긴 날의 표시) */
export function diaryRowsOf(d: Draft): { title: string; body: string; status: string }[] {
  return appsOf(d, "일기", "일기").flatMap((a) =>
    (a.rows ?? []).map((r) => ({ title: str(cellsOf(a, r).get("제목")), body: bodyTextOf(a, r), status: r.status ?? "" })),
  );
}

/** 여러 줄 값은 들여 쓴 덩이로, 한 줄 값은 「- 이름: 값」 */
function field(name: string, v: string): string[] {
  if (!v) return [];
  if (!v.includes("\n")) return [`- ${name}: ${v}`];
  return [`- ${name}:`, ...v.split("\n").map((l) => (l.trim() ? `  ${l}` : ""))];
}

const MEETING_SKIP = new Set(["날짜", "제목", "ID"]);

/** 초안 → 일기 한 줄(제목·본문). 쓸 것이 없으면 null */
export function composeDiary(d: Draft): { title: string; bodyMd: string } | null {
  const parts: string[] = [];
  const titles: string[] = [];

  for (const a of appsOf(d, "회의록", "회의록")) {
    const bodyCol = a.body?.columnName;
    for (const r of live(a.rows)) {
      const c = cellsOf(a, r);
      const title = str(c.get("제목")) || "회의";
      titles.push(title);
      const lines = [`## 회의록 · ${title}`, ""];
      const meta: string[] = [];
      for (const h of a.header ?? []) {
        if (MEETING_SKIP.has(h) || h === bodyCol) continue;
        meta.push(...field(h, str(c.get(h))));
      }
      if (meta.length) lines.push(...meta, "");
      const body = bodyTextOf(a, r);
      if (body) lines.push(`### ${bodyCol || "회의 전문"}`, "", body, "");
      parts.push(lines.join("\n").trimEnd());
    }
  }

  const actions = appsOf(d, "회의록", "액션 아이템").flatMap((a) =>
    live(a.rows).map((r) => {
      const c = cellsOf(a, r);
      const done = c.get("완료") === true || str(c.get("완료")).toLowerCase() === "true";
      const extra = [["담당", str(c.get("담당"))], ["마감", str(c.get("마감"))], ["상태", str(c.get("상태"))]]
        .filter(([, v]) => v)
        .map(([k, v]) => `${k} ${v}`);
      return `- [${done ? "x" : " "}] ${str(c.get("할 일"))}${extra.length ? ` (${extra.join(", ")})` : ""}`;
    }),
  );
  if (actions.length) parts.push(["## 액션 아이템", "", ...actions].join("\n"));

  const events = live(d.events).map((e) => {
    const when = [str(e.date), [str(e.time), str(e.endTime)].filter(Boolean).join("~")].filter(Boolean).join(" ");
    const head = [when, str(e.title)].filter(Boolean).join(" ");
    const tail = [str(e.place) && `장소 ${str(e.place)}`, str(e.note), e.uncertain ? "확실하지 않음" : ""].filter(Boolean);
    return `- ${head}${tail.length ? ` — ${tail.join(" · ")}` : ""}`;
  });
  if (events.length) parts.push(["## 일정 후보", "", ...events].join("\n"));

  const notes = (d.notes ?? []).map((n) => str(n)).filter(Boolean);
  if (notes.length) parts.push(["## 확인 필요 메모", "", ...notes.map((n) => `- ${n}`)].join("\n"));

  if (!parts.length) return null;
  const first = titles[0] ?? live(d.events).map((e) => str(e.title)).find(Boolean) ?? notes[0] ?? "모모 초안";
  const title = first.length > 60 ? `${first.slice(0, 59)}…` : first;
  return { title, bodyMd: parts.join("\n\n") + "\n" };
}

export interface DayReport {
  date: string;
  action: "same" | "differs" | "created" | "exists" | "empty";
  title?: string;
  bodyLength?: number;
  note?: string | undefined;
}
export interface CustomRowReport {
  date: string;
  /** 직접 만드는 앱 이름(「회의록 · 회의록」) */
  app: string;
  extId: string;
  action: "created" | "exists" | "failed" | "no-app";
  note?: string | undefined;
}
export interface DraftsReport {
  apply: boolean;
  drafts: number;
  days: DayReport[];
  /** 2단계: status 'new' 인 사용자 앱 행 → custom_rows */
  rows: CustomRowReport[];
}

/** 이미 옮긴 날의 대조: 초안 일기 행 본문 ⊂ 그날 rec_diary 본문(앞뒤 빈칸·줄 끝 빈칸 무시) */
const norm = (s: string) => s.replace(/\r\n/g, "\n").split("\n").map((l) => l.trimEnd()).join("\n").trim();

export function readDrafts(db: DatabaseSync): Draft[] {
  const rows = db.prepare("SELECT key, value FROM kv WHERE key LIKE ? ORDER BY key").all(`${DRAFT_PREFIX}%`) as { key: string; value: string }[];
  return rows.map((r) => {
    const d = JSON.parse(r.value) as Draft;
    return { ...d, date: d.date || r.key.slice(DRAFT_PREFIX.length) };
  });
}

/** opts.apply 는 보고에만 쓴다(쓰기는 늘 db 에 — 원본을 지키는 것은 사본을 주는 쪽의 일) */
export function importMomoDrafts(db: DatabaseSync, opts: { apply: boolean; log?: (line: string) => void }): DraftsReport {
  const log = opts.log ?? (() => {});
  const records = new RecordStore(new Repo(db), new RecordRegistry());
  const drafts = readDrafts(db);
  const report: DraftsReport = { apply: opts.apply, drafts: drafts.length, days: [], rows: [] };
  const setTimes = db.prepare("UPDATE rec_diary SET created_at = ?, updated_at = ? WHERE id = ?");

  for (const d of drafts) {
    const have = records.list("diary", { from: d.date, to: d.date });
    const diaryRows = diaryRowsOf(d);
    if (diaryRows.length) {
      // 이미 옮긴 날 — 대 보기만
      const diffs: string[] = [];
      const notes: string[] = [];
      for (const r of diaryRows) {
        if (!r.body) {
          // 초안 일기 행에 본문이 없는 날(시트 본문 칸이 비고 문서도 없음) — 제목으로만 대 본다
          if (have.some((h) => str(h.title as string) === r.title)) notes.push("초안 일기 본문이 비어 있어 제목만 대 봄 — 같음");
          else diffs.push(`초안 일기 본문이 비어 있고 제목이 같은 rec_diary 줄 없음(그날 ${have.length}줄)`);
          continue;
        }
        const hit = have.find((h) => norm(String(h.bodyMd ?? "")) === norm(r.body));
        if (!hit) diffs.push(`초안 일기(${r.status}, 본문 ${r.body.length}자)와 같은 본문 없음 — 그날 rec_diary ${have.length}줄(본문 ${have.map((h) => String(h.bodyMd ?? "").length).join("·") || "-"}자)`);
        else if (str(hit.title as string) !== r.title) diffs.push(`본문은 같고 제목이 다름(초안 ${r.title.length}자 · rec_diary #${hit.id} ${String(hit.title ?? "").length}자)`);
      }
      report.days.push({ date: d.date, action: diffs.length ? "differs" : "same", note: [...diffs, ...notes].join(" / ") || undefined });
      continue;
    }
    const ext = extIdOf(d.date);
    const had = records.getByExtId("diary", ext);
    if (had) {
      report.days.push({ date: d.date, action: "exists", title: String(had.title ?? ""), bodyLength: String(had.bodyMd ?? "").length });
      continue;
    }
    const c = composeDiary(d);
    if (!c) {
      report.days.push({ date: d.date, action: "empty" });
      continue;
    }
    const row = records.create("diary", { date: d.date, title: c.title, bodyMd: c.bodyMd, tags: [DRAFT_TAG] }, { actor: ACTOR, extId: ext });
    if (d.createdAt) setTimes.run(d.createdAt, d.createdAt, row.id);
    report.days.push({ date: d.date, action: "created", title: c.title, bodyLength: c.bodyMd.length, note: have.length ? `그날 rec_diary 에 다른 줄 ${have.length}개` : undefined });
  }

  importNewAppRows(db, drafts, report);

  const LABEL: Record<DayReport["action"], string> = { same: "같음", differs: "다름", created: opts.apply ? "넣음" : "넣을 것", exists: "이미 있음", empty: "쓸 것 없음" };
  log(`${opts.apply ? "[적용]" : "[dry-run]"} 초안 ${report.drafts}개`);
  for (const r of report.days) {
    const bits = [r.date, LABEL[r.action], r.title !== undefined ? `「${r.title}」` : "", r.bodyLength !== undefined ? `본문 ${r.bodyLength}자` : "", r.note ?? ""].filter(Boolean);
    log(`  ${bits.join(" · ")}`);
  }
  const RL: Record<CustomRowReport["action"], string> = { created: opts.apply ? "넣음" : "넣을 것", exists: "이미 있음", failed: "실패", "no-app": "앱 없음" };
  log(`사용자 앱 행(status new) ${report.rows.length}개`);
  for (const k of Object.keys(RL) as CustomRowReport["action"][]) {
    const xs = report.rows.filter((r) => r.action === k);
    if (!xs.length) continue;
    const byApp = new Map<string, number>();
    for (const r of xs) byApp.set(r.app, (byApp.get(r.app) ?? 0) + 1);
    log(`  ${RL[k]} ${xs.length}개 — ${[...byApp].map(([a, n]) => `${a} ${n}`).join(", ")}`);
    for (const r of xs) if (r.note) log(`    ${r.date} ${r.app}: ${r.note}`);
  }
  return report;
}

/** 시트 날짜 일련번호(1899-12-30 기준 날 수) 또는 글 → YYYY-MM-DD. 모르면 글 그대로 */
export function sheetDate(v: Cell): Cell {
  if (typeof v === "number" && Number.isFinite(v) && v > 0) return new Date(Date.UTC(1899, 11, 30) + Math.round(v) * 86_400_000).toISOString().slice(0, 10);
  return typeof v === "string" ? v.trim() : v;
}

/**
 * 초안 행 → 직접 만드는 앱 줄 data. nanalog 가져오기(U47)로 들어온 'written' 행과 같은 꼴:
 * 칸은 앱 정의 cols 차례, 시트 머리 이름(header)으로 값을 찾는다. doc 칸은 문서 본문(body.text), 빈 칸은 뺀다(저장소가 뺌),
 * list 칸은 쉼표로 나눔(저장소가 나눔), select 칸 값이 고를 수 있는 값 밖이면 비우고 note 로 알림. 날짜가 비면 초안 날짜.
 */
export function rowDataOf(app: CustomApp, a: DraftApp, r: DraftRow, draftDate: string): { data: Record<string, unknown>; notes: string[] } {
  const c = cellsOf(a, r);
  const data: Record<string, unknown> = {};
  const notes: string[] = [];
  for (const col of app.spec.cols) {
    let v: Cell = col.kind === "doc" ? bodyTextOf(a, r) || null : c.get(col.header);
    if (col.kind === "date") v = sheetDate(v);
    if (col.kind === "select" && typeof v === "string" && v.trim() && !(col.options ?? []).includes(v.trim())) {
      notes.push(`${col.header} 값이 고를 수 있는 값 밖이라 비움`);
      v = null;
    }
    if (col.kind === "check" && typeof v === "string") v = v.trim().toLowerCase() === "true" ? true : v.trim() === "" || v.trim().toLowerCase() === "false" ? false : v;
    data[col.key] = v === "" ? null : v;
  }
  const dateKey = app.spec.date;
  if (dateKey && (data[dateKey] === null || data[dateKey] === undefined)) data[dateKey] = draftDate;
  return { data, notes };
}

export const rowExtIdOf = (date: string, a: DraftApp, r: DraftRow) => `momo-draft:${date}:${a.id ?? a.tab}:${r.id}`;

/** 2단계: 아직 어디에도 안 쓰인(status 'new') 사용자 앱 행을 같은 이름의 직접 만드는 앱(「앱 · 탭」)에 넣는다 */
function importNewAppRows(db: DatabaseSync, drafts: Draft[], report: DraftsReport): void {
  const custom = new CustomStore(new Repo(db));
  const apps = new Map(custom.listApps().map((x) => [x.name, x]));
  const setTimes = db.prepare("UPDATE custom_rows SET created_at = ?, updated_at = ? WHERE id = ?");
  for (const d of drafts) {
    for (const a of d.apps ?? []) {
      if (a.app === "일기") continue;
      const name = `${a.app} · ${a.tab}`;
      for (const r of (a.rows ?? []).filter((x) => x.status === "new")) {
        const extId = rowExtIdOf(d.date, a, r);
        const app = apps.get(name);
        if (!app) {
          report.rows.push({ date: d.date, app: name, extId, action: "no-app" });
          continue;
        }
        if (custom.getRowByExtId(app.id, extId)) {
          report.rows.push({ date: d.date, app: name, extId, action: "exists" });
          continue;
        }
        const { data, notes } = rowDataOf(app, a, r, d.date);
        try {
          const row = custom.createRow(app.id, data, { actor: ACTOR, extId });
          if (d.createdAt) setTimes.run(d.createdAt, d.createdAt, row.id);
          report.rows.push({ date: d.date, app: name, extId, action: "created", note: notes.join(" / ") || undefined });
        } catch (e) {
          const why = e instanceof RecordError ? (e.problems.length ? e.problems.join(" / ") : e.message) : e instanceof Error ? e.message : String(e);
          report.rows.push({ date: d.date, app: name, extId, action: "failed", note: why });
        }
      }
    }
  }
}
