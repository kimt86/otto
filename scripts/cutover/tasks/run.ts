// Google 할 일·나날로그 할 일 → OTTO 할 일(todos) 가져오기(U48) 본체. CLI 는 ../import-tasks.mjs.
// 읽기: TasksSource(Google 할 일, 주입)·NanalogSource(나날로그 할 일 시트, 주입 — U47 것 그대로). 쓰기: TodoStore.create 의 (source, source_ref) 중복 막기 —
// 이미 있는 줄은 새로 만들지도 고치지도 않는다(사용자가 OTTO 에서 고친 것을 다시 돌려도 덮지 않게, U21).
// 옮기는 칸: 제목 · 마감(due_date, 한국 날짜) · 시각(나날로그 due_time) · 메모(앞머리에 「[목록 이름]」) · 끝난 것(--include-done: status done, done_at).
import type { DatabaseSync } from "node:sqlite";
import { Repo } from "../../../apps/core/src/db/repo.ts";
import { TodoStore, type TodoSource } from "../../../apps/core/src/todos/store.ts";
import { rangeOf, parseRows, type Row } from "../nanalog-read/store/schema.ts";
import { TASKS } from "../nanalog-read/todo/spec.ts";
import type { NanalogSource } from "../google-records/source.ts";
import type { GTask, TasksSource } from "./source.ts";

export const ACTOR = "import";
export const IMPORT_SOURCES = ["google", "nanalog"] as const;
export type ImportSource = (typeof IMPORT_SOURCES)[number];

export interface SourceReport {
  source: ImportSource;
  /** 읽은 할 일 수(끝난 것을 안 가져오면 뺀 것은 skipped 에) */
  read: number;
  created: number;
  /** 이미 있어서 그대로 둔 것 */
  existing: number;
  skipped: { ref: string; why: string }[];
  warnings: string[];
}

export interface TasksReport {
  apply: boolean;
  includeDone: boolean;
  sources: SourceReport[];
}

export interface RunOptions {
  apply: boolean;
  includeDone: boolean;
  only: readonly ImportSource[];
  log: (line: string) => void;
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const KST = "+09:00";

interface Item {
  ref: string;
  title: string;
  notes: string;
  dueDate: string | null;
  dueTime: string | null;
  done: boolean;
  doneAt: string | null;
}

/** 메모 앞머리: 「[목록 이름] 메모」(메모가 없으면 「[목록 이름]」) */
export const withList = (list: string, notes: string) => {
  const tag = list ? `[${list}]` : "";
  return [tag, notes.trim()].filter(Boolean).join(" ");
};

/** Google 마감(RFC3339, 날짜만 의미) → 한국 날짜. 날짜 부분을 그대로 쓴다(시각 00:00Z 를 한국 시각으로 바꾸면 하루 어긋나지 않지만 의미도 없다) */
export function googleDue(due: string | undefined): string | null {
  const d = due?.slice(0, 10);
  return d && DATE.test(d) ? d : null;
}

function fromGoogle(list: { id: string; title: string }, t: GTask): Item {
  const done = t.status === "completed";
  return {
    ref: `${list.id}:${t.id}`,
    title: (t.title ?? "").trim(),
    notes: withList(list.title, t.notes ?? ""),
    dueDate: googleDue(t.due),
    dueTime: null,
    done,
    doneAt: done && t.completed && !Number.isNaN(Date.parse(t.completed)) ? new Date(t.completed).toISOString() : null,
  };
}

function fromNanalog(r: Row): Item {
  const v = r.values;
  const s = (k: string) => (typeof v[k] === "string" ? (v[k] as string) : "");
  const done = v.done === true;
  const doneOn = s("doneOn");
  const star = v.star === true ? " ★" : "";
  return {
    ref: r.id,
    title: s("title").trim(),
    // 중요 표시는 전용 칸이 없어 목록 이름 옆에 ★ 로 남긴다(「[개인 ★]」)
    notes: withList(`${s("list")}${star}`.trim(), s("note")),
    dueDate: s("due") || null,
    dueTime: s("time") || null,
    done,
    doneAt: done && DATE.test(doneOn) ? new Date(`${doneOn}T12:00:00${KST}`).toISOString() : null,
  };
}

/** 한 출처의 할 일들을 todos 에 넣는다 */
function write(store: TodoStore, db: DatabaseSync, source: TodoSource, items: Item[], rep: SourceReport, o: RunOptions): void {
  for (const it of items) {
    if (it.done && !o.includeDone) {
      rep.skipped.push({ ref: it.ref, why: "끝난 할 일(--include-done 으로 가져옴)" });
      continue;
    }
    if (!it.title) {
      rep.skipped.push({ ref: it.ref, why: "제목이 비었어요" });
      continue;
    }
    try {
      const { todo, created } = store.create({ title: it.title, notes: it.notes, dueDate: it.dueDate, dueTime: it.dueTime, remindAt: null }, { actor: ACTOR, source, sourceRef: it.ref });
      if (!created) {
        rep.existing++;
        continue;
      }
      rep.created++;
      if (it.done) db.prepare("UPDATE todos SET status = 'done', done_at = ? WHERE id = ?").run(it.doneAt ?? new Date().toISOString(), todo.id);
    } catch (e) {
      rep.skipped.push({ ref: it.ref, why: e instanceof Error ? e.message : String(e) });
    }
  }
}

async function readGoogle(src: TasksSource, o: RunOptions, rep: SourceReport): Promise<Item[]> {
  const items: Item[] = [];
  for (const list of await src.lists()) {
    for (const t of await src.tasks(list.id, { includeDone: o.includeDone })) {
      if (t.deleted) continue;
      items.push(fromGoogle(list, t));
    }
  }
  rep.read = items.length;
  return items;
}

async function readNanalog(src: NanalogSource, rep: SourceReport): Promise<Item[]> {
  const files = await src.findByProp("todo");
  if (!files.length) rep.warnings.push("나날로그 할 일 파일이 안 보여요 — 나날로그 열쇠(otto-nanalog-oauth-*)가 나날로그 클라이언트의 것인지 확인하세요(docs/open-items.md U47)");
  const items: Item[] = [];
  for (const f of files) {
    const [rows] = await src.batchGet(f.id, [rangeOf(TASKS)]);
    for (const r of parseRows(TASKS, rows ?? [])) {
      if (!r.id) {
        rep.skipped.push({ ref: `${f.name} ${r.row}행`, why: "ID 가 없어요(시트에서 직접 넣은 줄) — 같은 줄을 다시 구별할 수 없어 건너뜀" });
        continue;
      }
      const it = fromNanalog(r);
      // 날짜·시각을 못 읽은 줄은 그 칸만 비우고 넣는다
      for (const p of r.problems) if (!/^ID 가 없어요/.test(p) && !/비었/.test(p)) rep.warnings.push(`${it.ref}: ${p}`);
      items.push(it);
    }
  }
  rep.read = items.length;
  return items;
}

export interface Sources {
  /** only 에 google 이 있을 때만 부른다 */
  tasks?: () => Promise<TasksSource>;
  nanalog?: () => Promise<NanalogSource>;
}

/** db 는 --apply 면 OTTO DB, 아니면 사본(openTarget) — 어느 쪽이든 같은 길로 써서 보고 수가 실제와 같다 */
export async function importTasks(sources: Sources, db: DatabaseSync, o: RunOptions): Promise<TasksReport> {
  const store = new TodoStore({ repo: new Repo(db) });
  const report: TasksReport = { apply: o.apply, includeDone: o.includeDone, sources: [] };
  for (const source of IMPORT_SOURCES) {
    if (!o.only.includes(source)) continue;
    const rep: SourceReport = { source, read: 0, created: 0, existing: 0, skipped: [], warnings: [] };
    let items: Item[];
    if (source === "google") {
      if (!sources.tasks) throw new Error("Google 할 일 커넥터가 없어요");
      items = await readGoogle(await sources.tasks(), o, rep);
    } else {
      if (!sources.nanalog) throw new Error("나날로그 커넥터가 없어요");
      items = await readNanalog(await sources.nanalog(), rep);
    }
    write(store, db, source, items, rep, o);
    report.sources.push(rep);
  }
  o.log(`${o.apply ? "적용(--apply)" : "dry-run — DB 는 안 바뀜"}${o.includeDone ? ", 끝난 것 포함" : ""}`);
  for (const r of report.sources) {
    o.log(`${r.source}: 읽음 ${r.read}, ${o.apply ? "넣음" : "넣을 것"} ${r.created}, 이미 있음 ${r.existing}, 건너뜀 ${r.skipped.length}`);
    for (const s of r.skipped) o.log(`  건너뜀 ${s.ref}: ${s.why}`);
    for (const w of r.warnings) o.log(`  주의 ${w}`);
  }
  return report;
}
