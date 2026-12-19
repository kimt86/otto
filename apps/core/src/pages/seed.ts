// 주제 쪽 씨앗 뿌리기(O-72) — 모델 없이 규칙으로. 다시 돌려도 늘지 않는다(pages.seed_key · 붙임 중복 검사).
// i18n-ignore-file — 쪽 제목(사용자 자료에서 옴)·로그
//   1) 받은 함(inbox) 하나 — 붙일 곳 없는 공유 자료.
//   2) 프로젝트: projects 중 보관 안 한 workspace·manual(자동으로 잡힌 repo 칸은 worktree·시험 폴더가 대부분이라 뺀다 — 운영 사본 21개 모두).
//   3) 사람: 이름이 있는 목소리(voices.name, 버리지 않은 것). 별칭 = 이름 + 세 글자 한국 이름이면 뒤 두 글자.
//   4)(기록·여행 쪽 뒤에) 기억 사실(memory_facts, 닫히지 않은 것): 대상(subject)의 첫 낱말로 묶어, 같은 이름 쪽이 있으면 거기 붙이고
//      없으면 사실이 FACT_MIN(3)개 넘는 묶음만 쪽으로 — 운영 사본: 대상 198개 중 171개가 사실 1개. 2개로 하면 쪽 39개(대부분 한 일의 두 줄),
//      3개면 18개, 4개면 13개. 3개가 「한 번 나온 일」과 「되풀이되는 주제」를 가르는 가장 낮은 값이다.
//   5) 기록 앱: 운동·돈·식사·여행·독서 + 사용자 앱(회의록 등) — 줄이 있는 것만, 기록 묶음(page_records)과 함께.
//   6) 여행 기록마다 곳(place) 쪽 — 그 여행 줄 + 그 기간 가계부를 묶는다.
//   7) 사람 쪽: 가계부 메모에 이름이 3줄 넘게 나오면 가계부 묶음(@aliases).
//   새로 만든 쪽에만: 이름이 든 자료를 최근 BACKFILL_PER_PAGE 개 붙인다(규칙 — 밤 다시 쓰기의 첫 재료).
import type { DatabaseSync } from "node:sqlite";
import { aliasMatches } from "./attach.ts";
import { factKey, norm, PageStore, type PageKind } from "./store.ts";

export { factKey };

export const FACT_MIN = 3;
export const BACKFILL_PER_PAGE = 24;
/** 처음 붙일 때 쓰는 자료 종류(알림·대화 말·기록 묶음은 빼고) */
export const BACKFILL_KINDS = ["heard", "talk", "meeting", "diary", "memo", "reading", "share", "video"];

type Row = Record<string, unknown>;
const s = (v: unknown) => (v === null || v === undefined ? "" : String(v));
const hasTable = (db: DatabaseSync, name: string) => !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(name);

export interface SeedReport {
  created: Record<string, number>;
  facts: number;
  backfill: number;
  bindings: number;
  pages: number;
}


const KIND_OF_FACT: Record<string, PageKind> = { person: "person", place: "place", project: "project", plan: "project" };

export function seedPages(store: PageStore, o: { backfill?: boolean } = {}): SeedReport {
  const db = store.db;
  const rep: SeedReport = { created: {}, facts: 0, backfill: 0, bindings: 0, pages: 0 };
  const fresh: number[] = [];
  const make = (key: string, p: { kind: PageKind; title: string; summary?: string; aliases?: string[] }): { id: number; created: boolean } => {
    const had = store.bySeed(key);
    if (had) return { id: had.id, created: false };
    const page = store.create({ ...p, seedKey: key, by: "seed" });
    rep.created[p.kind] = (rep.created[p.kind] ?? 0) + 1;
    fresh.push(page.id);
    return { id: page.id, created: true };
  };
  const bind = (pageId: number, app: string, filter: Record<string, unknown>) => {
    const before = store.bindings(pageId).length;
    store.bindRecords(pageId, app, filter, "seed");
    if (store.bindings(pageId).length > before) rep.bindings++;
  };
  db.exec("SAVEPOINT pages_seed");
  try {
    make("inbox", { kind: "inbox", title: "받은 함", summary: "붙일 쪽을 못 찾은 공유 자료" });

    if (hasTable(db, "projects"))
      for (const r of db.prepare("SELECT id, name, summary FROM projects WHERE archived_at IS NULL AND kind IN ('workspace', 'manual') ORDER BY created_at").all() as Row[])
        make(`project:${s(r.id)}`, { kind: "project", title: s(r.name), summary: s(r.summary).split("\n")[0]?.slice(0, 200) ?? "" });

    if (hasTable(db, "voices"))
      for (const r of db.prepare("SELECT id, name FROM voices WHERE name IS NOT NULL AND trim(name) <> '' AND dismissed = 0 ORDER BY id").all() as Row[]) {
        const name = s(r.name).trim();
        const given = /^[가-힣]{3}$/.test(name) ? [name.slice(1)] : [];
        const { id } = make(`voice:${s(r.id)}`, { kind: "person", title: name, aliases: given });
        for (const g of given) store.addAlias(id, g, "seed");
      }

    // 기록 앱 쪽
    const appPages: { app: string; table: string; title: string; kind: PageKind; summary: string }[] = [
      { app: "workout", table: "rec_workout", title: "운동", kind: "topic", summary: "운동 기록(러닝·근력·몸 재기)" },
      { app: "ledger", table: "rec_ledger", title: "돈·가계부", kind: "topic", summary: "가계부(지출·수입·이체)" },
      { app: "meal", table: "rec_meal", title: "식사", kind: "topic", summary: "식사 기록" },
      { app: "travel", table: "rec_travel", title: "여행", kind: "topic", summary: "여행 기록" },
      { app: "reading", table: "rec_reading", title: "독서", kind: "topic", summary: "읽은 책·읽을 책" },
    ];
    for (const a of appPages) {
      if (!hasTable(db, a.table) || !db.prepare(`SELECT 1 FROM ${a.table} LIMIT 1`).get()) continue;
      const { id } = make(`record:${a.app}`, { kind: a.kind, title: a.title, summary: a.summary });
      bind(id, a.app, {});
    }
    if (hasTable(db, "custom_apps"))
      for (const a of db.prepare("SELECT a.id, a.name FROM custom_apps a WHERE a.archived_at IS NULL AND EXISTS (SELECT 1 FROM custom_rows r WHERE r.app_id = a.id)").all() as Row[]) {
        const { id } = make(`record:custom:${s(a.id)}`, { kind: "topic", title: s(a.name) });
        bind(id, `custom:${s(a.id)}`, {});
      }
    // 여행마다 곳 쪽
    if (hasTable(db, "rec_travel"))
      for (const t of db.prepare("SELECT id, title, start_date, end_date, place, (SELECT count(*) FROM rec_travel x WHERE x.title = rec_travel.title) AS same FROM rec_travel ORDER BY start_date").all() as Row[]) {
        // 같은 곳에 두 번 간 여행은 해를 붙여 가른다(「제주도 2023」·「제주도 2025」) — 이름이 같으면 별칭 찾기가 둘 다 잡는다
        const title = Number(t.same) > 1 ? `${s(t.title)} ${s(t.start_date).slice(0, 4)}` : s(t.title);
        const { id, created } = make(`travel:${s(t.id)}`, { kind: "place", title, summary: `여행 ${s(t.start_date)}${s(t.end_date) ? `~${s(t.end_date)}` : ""}`, aliases: s(t.place) ? [s(t.place)] : [] });
        bind(id, "travel", { id: Number(t.id) });
        bind(id, "ledger", { from: s(t.start_date), to: s(t.end_date) || s(t.start_date) });
        if (created) {
          const src = db.prepare("SELECT id FROM sources WHERE ref = ? AND status = 'indexed'").get(`rec_travel:${s(t.id)}`) as Row | undefined;
          if (src && store.attach(id, { sourceId: Number(src.id), by: "seed", why: "여행 기록" })) rep.backfill++;
        }
      }
    // 기억 사실 묶음
    if (hasTable(db, "memory_facts")) {
      const facts = db.prepare("SELECT id, kind, subject FROM memory_facts WHERE valid_to IS NULL AND trim(subject) <> '' ORDER BY id").all() as Row[];
      const groups = new Map<string, { ids: number[]; kinds: Record<string, number>; titles: Record<string, number> }>();
      for (const f of facts) {
        const k = factKey(s(f.subject));
        if (k.length < 2) continue;
        const g = groups.get(k) ?? { ids: [], kinds: {}, titles: {} };
        g.ids.push(Number(f.id));
        g.kinds[s(f.kind)] = (g.kinds[s(f.kind)] ?? 0) + 1;
        const first = s(f.subject).trim().split(/\s+/)[0]!;
        g.titles[first] = (g.titles[first] ?? 0) + 1;
        groups.set(k, g);
      }
      for (const [k, g] of groups) {
        let page = store.byName(k);
        if (!page && g.ids.length < FACT_MIN) continue;
        if (!page) {
          const top = (o: Record<string, number>) => Object.entries(o).sort((a, b) => b[1] - a[1])[0]![0];
          const kind = KIND_OF_FACT[top(g.kinds)] ?? "topic";
          page = store.get(make(`facts:${k}`, { kind, title: top(g.titles) }).id)!;
        }
        for (const id of g.ids) if (store.attach(page.id, { factId: id, by: "seed", why: "기억 사실" })) rep.facts++;
      }
    }

    // 사람 쪽 ↔ 가계부 메모(이체·모임 — 프로젝트 이름은 흔한 낱말과 겹쳐서 빼다: 운영 사본에서 「안경」 쪽이 안경 산 줄에 묶였다)
    if (hasTable(db, "rec_ledger"))
      for (const p of store.list({ kind: "person" })) {
        const names = p.aliases.filter((a) => norm(a).length >= 2);
        if (!names.length) continue;
        const n = Number((db.prepare(`SELECT count(*) AS n FROM rec_ledger WHERE ${names.map(() => "(memo LIKE ? OR note LIKE ?)").join(" OR ")}`).get(...names.flatMap((a) => [`%${a}%`, `%${a}%`])) as Row).n);
        if (n >= 3) bind(p.id, "ledger", { terms: "@aliases" });
      }

    // 새 쪽에만 이름이 든 자료 붙이기(규칙)
    if (o.backfill !== false && hasTable(db, "sources")) {
      const table = store.aliasTable();
      for (const pageId of fresh) {
        const p = store.get(pageId)!;
        if (p.kind === "inbox" || p.seedKey?.startsWith("record:") || p.seedKey?.startsWith("travel:")) continue;
        const mine = table.filter((a) => a.pageId === pageId);
        if (!mine.length) continue;
        const likes = mine.map((a) => a.alias);
        const rows = db
          .prepare(
            `SELECT id, title, text FROM sources WHERE status = 'indexed' AND kind IN (${BACKFILL_KINDS.map(() => "?").join(", ")}) AND (${likes.map(() => "(title LIKE ? OR text LIKE ?)").join(" OR ")}) ORDER BY captured_at DESC LIMIT 400`,
          )
          .all(...BACKFILL_KINDS, ...likes.flatMap((a) => [`%${a}%`, `%${a}%`])) as Row[];
        let n = 0;
        for (const r of rows) {
          if (n >= BACKFILL_PER_PAGE) break;
          if (!aliasMatches(`${s(r.title)}\n${s(r.text)}`, mine).length) continue;
          if (store.attach(pageId, { sourceId: Number(r.id), by: "seed", why: "이름이 나옴" })) {
            n++;
            rep.backfill++;
          }
        }
      }
    }
    db.exec("RELEASE pages_seed");
  } catch (e) {
    db.exec("ROLLBACK TO pages_seed");
    db.exec("RELEASE pages_seed");
    throw e;
  }
  rep.pages = store.list().length;
  return rep;
}
