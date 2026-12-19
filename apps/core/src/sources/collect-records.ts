// 기록 앱 → 자료(O-72). 숫자 기록은 줄마다 자료를 만들지 않고 코드가 쓴 묶음 글(모델 없음, 늘 같은 글)로 넣는다.
// i18n-ignore-file — 자료 글(찾기·모델이 읽는 글)
//   - ledger: 가계부 하루 = 자료 하나(ref rec_ledger:day:<날짜>) — 「지출 n건 합계 · 갈래별 · 줄마다 금액·갈래·곳·메모」.
//     하루의 지문(줄 수·합계·마지막 고친 때)을 kv sources.sig.ledger 에 두고 바뀐 날만 다시 쓴다(줄을 지워도 알아챈다). 줄이 다 사라진 날은 gone.
//   - workout: 운동 한 번 = 자료 하나(ref rec_workout:<id>) — 거리·시간·페이스·심박·세트·볼륨·몸 재기. 지문 = 고친 때 + 세트 수·볼륨.
//   - meal·travel: 줄마다(몇 개 안 되고 글이 많다). updated_at 이후만, 지운 줄은 gone.
//   - record: 회의록이 아닌 사용자 앱(custom_rows) 줄마다 — 앱 이름을 머리에. 보관한 앱은 gone(collect.ts 의 custom_rows: 검사).
//   - 사진(rec_photos)은 설명이 비어 있어 넣지 않는다(OCR 은 하지 않음). 보관함은 읽지 않는다.
import type { DatabaseSync } from "node:sqlite";
import type { SourceInput, SourceStore } from "./store.ts";

type Row = Record<string, unknown>;
const s = (v: unknown): string => (v === null || v === undefined ? "" : String(v));
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : v === null || v === undefined || v === "" ? null : Number.isFinite(Number(v)) ? Number(v) : null);
const hasTable = (db: DatabaseSync, name: string) => !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(name);

/** 12345 → 「12,345원」 */
export const wonText = (n: number): string => `${Math.round(n).toLocaleString("en-US")}원`;

const LEDGER_KIND: Record<string, string> = { expense: "지출", income: "수입", transfer: "이체" };

/** 가계부 하루 묶음 글(순수) */
export function ledgerDayText(date: string, rows: Row[]): string {
  const out: string[] = [`${date} 가계부`];
  const head: string[] = [];
  for (const k of ["expense", "income", "transfer"]) {
    const xs = rows.filter((r) => r.kind === k);
    if (xs.length) head.push(`${LEDGER_KIND[k]} ${xs.length}건 ${wonText(xs.reduce((a, r) => a + (num(r.amount) ?? 0), 0))}`);
  }
  out.push(head.join(" · "));
  const cats = new Map<string, { n: number; sum: number }>();
  for (const r of rows.filter((x) => x.kind === "expense")) {
    const c = s(r.category) || "갈래 없음";
    const cur = cats.get(c) ?? { n: 0, sum: 0 };
    cur.n++;
    cur.sum += num(r.amount) ?? 0;
    cats.set(c, cur);
  }
  if (cats.size)
    out.push(
      `지출 갈래 — ${[...cats]
        .sort((a, b) => b[1].sum - a[1].sum)
        .map(([c, v]) => `${c} ${v.n}건 ${wonText(v.sum)}`)
        .join(", ")}`,
    );
  for (const r of rows) {
    const bits = [`${LEDGER_KIND[s(r.kind)] ?? s(r.kind)} ${wonText(num(r.amount) ?? 0)}${s(r.currency) && s(r.currency) !== "KRW" ? ` ${s(r.currency)}` : ""}`, s(r.category), s(r.memo), s(r.method), s(r.note)].filter(Boolean);
    out.push(`- ${bits.join(" · ")}`);
  }
  return out.join("\n");
}

const WORKOUT_KIND: Record<string, string> = { run: "러닝", weight: "근력", body: "몸 재기", other: "운동" };
const fmtDur = (sec: number) => {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const ss = Math.round(sec % 60);
  return h ? `${h}시간 ${m}분` : `${m}분 ${ss}초`;
};

/** 운동 한 번 묶음 글(순수) */
export function workoutText(r: Row, sets: Row[]): { title: string; text: string } {
  let m: Record<string, unknown> = {};
  try {
    m = JSON.parse(s(r.metrics_json) || "{}") as Record<string, unknown>;
  } catch {
    /* 빈 값 */
  }
  const kind = WORKOUT_KIND[s(r.kind)] ?? "운동";
  const title = s(r.title) && s(r.title) !== s(r.date) ? `${kind} · ${s(r.title)}` : kind;
  const lines = [`${s(r.date)} 운동 · ${title}`];
  const facts: string[] = [];
  const dist = num(r.distance_m);
  const dur = num(r.duration_s);
  if (dist) facts.push(`거리 ${(dist / 1000).toFixed(2)}km`);
  if (dur) facts.push(`시간 ${fmtDur(dur)}`);
  const label: Record<string, string> = { pace: "페이스", hr: "평균 심박", cadence: "케이던스", place: "곳", weight_kg: "체중(kg)", muscle_kg: "골격근(kg)", fat_kg: "체지방(kg)", fat_pct: "체지방률(%)", visceral: "내장지방", device: "기기" };
  for (const [k, v] of Object.entries(m)) if (label[k] && v !== null && v !== "") facts.push(`${label[k]} ${s(v)}`);
  if (facts.length) lines.push(facts.join(" · "));
  if (sets.length) {
    const byEx = new Map<string, string[]>();
    let volume = 0;
    for (const x of sets) {
      const w = num(x.weight_kg);
      const reps = num(x.reps);
      if (w && reps) volume += w * reps;
      const one = `${w !== null ? `${w}kg` : ""}${reps !== null ? `×${reps}` : ""}` || "1세트";
      (byEx.get(s(x.exercise)) ?? byEx.set(s(x.exercise), []).get(s(x.exercise))!).push(one);
    }
    lines.push(`세트 ${sets.length}개 · 볼륨 ${Math.round(volume).toLocaleString("en-US")}kg`);
    for (const [ex, xs] of byEx) lines.push(`- ${ex}: ${xs.join(", ")}`);
  }
  if (s(r.note).trim()) lines.push(`메모: ${s(r.note).trim()}`);
  return { title: `${s(r.date)} ${title}`, text: lines.join("\n") };
}

/** 지문 맵 동기화: 지금 지문과 kv 의 지난 지문을 견주어 바뀐 열쇠만 다시 쓰고, 사라진 열쇠는 gone */
function syncBySig(store: SourceStore, name: string, now: Map<string, string>, refOf: (key: string) => string, write: (key: string) => void, gone: (ref: string) => void): void {
  const kvKey = `sources.sig.${name}`;
  let before: Record<string, string> = {};
  try {
    before = JSON.parse(store.getKv(kvKey) ?? "{}") as Record<string, string>;
  } catch {
    before = {};
  }
  let changed = false;
  for (const [k, sig] of now) {
    if (before[k] === sig) continue;
    write(k);
    changed = true;
  }
  for (const k of Object.keys(before)) {
    if (now.has(k)) continue;
    gone(refOf(k));
    changed = true;
  }
  if (changed) store.setKv(kvKey, JSON.stringify(Object.fromEntries(now)));
}

export interface RecordCollectHooks {
  put: (i: SourceInput) => void;
  /** ref 하나가 사라짐 */
  gone: (ref: string) => void;
  cursor: (name: string, run: (since: string) => string | null) => void;
  goneWhere: (prefix: string, missing: (ref: string) => boolean) => void;
}

/** 기록 앱 모으기 한 번(collect.ts collectOnce 가 부른다) */
export function collectRecords(db: DatabaseSync, store: SourceStore, h: RecordCollectHooks): void {
  // 가계부 하루 묶음
  if (hasTable(db, "rec_ledger")) {
    const sigs = new Map<string, string>();
    for (const r of db.prepare("SELECT date, count(*) AS n, sum(amount) AS total, max(updated_at) AS u FROM rec_ledger GROUP BY date").all() as Row[]) sigs.set(s(r.date), `${s(r.n)}|${s(r.total)}|${s(r.u)}`);
    const day = db.prepare("SELECT * FROM rec_ledger WHERE date = ? ORDER BY kind, id");
    syncBySig(
      store,
      "ledger",
      sigs,
      (d) => `rec_ledger:day:${d}`,
      (d) => {
        const rows = day.all(d) as Row[];
        if (!rows.length) return;
        h.put({ kind: "ledger", ref: `rec_ledger:day:${d}`, title: `${d} 가계부`, capturedAt: d, via: "records", text: ledgerDayText(d, rows), meta: { app: "ledger", date: d, rows: rows.length } });
      },
      h.gone,
    );
  }
  // 운동 한 번
  if (hasTable(db, "rec_workout")) {
    const sigs = new Map<string, string>();
    const hasSets = hasTable(db, "rec_workout_sets");
    const q = hasSets
      ? "SELECT w.id, w.updated_at, count(x.seq) AS n, sum(COALESCE(x.weight_kg, 0) * COALESCE(x.reps, 0)) AS v FROM rec_workout w LEFT JOIN rec_workout_sets x ON x.workout_id = w.id GROUP BY w.id"
      : "SELECT id, updated_at, 0 AS n, 0 AS v FROM rec_workout";
    for (const r of db.prepare(q).all() as Row[]) sigs.set(s(r.id), `${s(r.updated_at)}|${s(r.n)}|${s(r.v)}`);
    const one = db.prepare("SELECT * FROM rec_workout WHERE id = ?");
    const setsOf = hasSets ? db.prepare("SELECT * FROM rec_workout_sets WHERE workout_id = ? ORDER BY seq") : null;
    syncBySig(
      store,
      "workout",
      sigs,
      (id) => `rec_workout:${id}`,
      (id) => {
        const r = one.get(Number(id)) as Row | undefined;
        if (!r) return;
        const w = workoutText(r, setsOf ? (setsOf.all(Number(id)) as Row[]) : []);
        h.put({ kind: "workout", ref: `rec_workout:${id}`, title: w.title, capturedAt: s(r.date), via: "records", text: w.text, meta: { app: "workout", date: s(r.date), kind: s(r.kind) } });
      },
      h.gone,
    );
  }
  // 식사·여행 — 줄마다
  const plain: { kind: "meal" | "travel"; table: string; build: (r: Row) => Omit<SourceInput, "kind" | "ref" | "via"> }[] = [
    {
      kind: "meal",
      table: "rec_meal",
      build: (r) => {
        const slot: Record<string, string> = { breakfast: "아침", lunch: "점심", dinner: "저녁", snack: "간식" };
        const bits = [s(r.food), s(r.place) && `곳: ${s(r.place)}`, num(r.kcal) !== null ? `${s(r.kcal)}kcal` : "", num(r.protein_g) !== null ? `단백질 ${s(r.protein_g)}g` : "", r.rating ? `별점 ${s(r.rating)}` : "", s(r.note)].filter(Boolean);
        return { title: `${s(r.date)} ${slot[s(r.slot)] ?? "식사"} · ${s(r.food).slice(0, 40)}`, capturedAt: s(r.date), text: `${s(r.date)} ${slot[s(r.slot)] ?? "식사"}\n${bits.join(" · ")}`, meta: { app: "meal", date: s(r.date) } };
      },
    },
    {
      kind: "travel",
      table: "rec_travel",
      build: (r) => {
        let tags: string[] = [];
        try {
          tags = (JSON.parse(s(r.tags) || "[]") as unknown[]).map(s);
        } catch {
          tags = [];
        }
        const span = `${s(r.start_date)}${s(r.end_date) ? ` ~ ${s(r.end_date)}` : ""}`;
        return {
          title: `${s(r.title)} 여행 (${span})`,
          capturedAt: s(r.start_date),
          text: [`${s(r.title)} 여행 · ${span}`, s(r.place) && `곳: ${s(r.place)}`, tags.length ? `태그: ${tags.join(", ")}` : "", s(r.note), s(r.body_md)].filter(Boolean).join("\n"),
          meta: { app: "travel", from: s(r.start_date), to: s(r.end_date) || s(r.start_date) },
        };
      },
    },
  ];
  for (const p of plain) {
    if (!hasTable(db, p.table)) continue;
    h.cursor(p.kind, (since) => {
      const rows = db.prepare(`SELECT * FROM ${p.table} WHERE updated_at > ? ORDER BY updated_at`).all(since) as Row[];
      let last: string | null = null;
      for (const r of rows) {
        last = s(r.updated_at);
        h.put({ kind: p.kind, ref: `${p.table}:${s(r.id)}`, via: "records", ...p.build(r) });
      }
      return last;
    });
    const has = db.prepare(`SELECT 1 FROM ${p.table} WHERE id = ?`);
    h.goneWhere(`${p.table}:`, (ref) => !has.get(Number(ref.slice(ref.indexOf(":") + 1))));
  }
  // 사용자 앱(회의록이 아닌 것) 줄마다
  if (hasTable(db, "custom_rows")) {
    const apps = db.prepare("SELECT id, name, spec_json FROM custom_apps WHERE archived_at IS NULL AND name <> '회의록' AND COALESCE(json_extract(spec_json, '$.meeting'), 0) <> 1").all() as Row[];
    for (const a of apps) {
      let cols: { key: string; header: string }[] = [];
      try {
        cols = (JSON.parse(s(a.spec_json)) as { cols?: { key: string; header: string }[] }).cols ?? [];
      } catch {
        /* 칸 없음 */
      }
      h.cursor(`record.${s(a.id)}`, (since) => {
        const rows = db.prepare("SELECT * FROM custom_rows WHERE app_id = ? AND updated_at > ? ORDER BY updated_at").all(Number(a.id), since) as Row[];
        let last: string | null = null;
        for (const r of rows) {
          last = s(r.updated_at);
          let data: Record<string, unknown> = {};
          try {
            data = JSON.parse(s(r.data_json)) as Record<string, unknown>;
          } catch {
            /* 빈 줄 */
          }
          const val = (v: unknown): string => (Array.isArray(v) ? v.map(val).join(", ") : v && typeof v === "object" ? JSON.stringify(v) : s(v));
          const lines = cols.filter((c) => c.key !== "date" && val(data[c.key]).trim()).map((c) => `${c.header}: ${val(data[c.key]).trim()}`);
          if (!lines.length) continue;
          const first = lines[0]!.replace(/^[^:]+:\s*/, "").slice(0, 50);
          h.put({ kind: "record", ref: `custom_rows:${s(r.id)}`, title: `${s(a.name)} · ${first}`, capturedAt: s(r.date) || s(r.created_at), via: "records", text: `${s(a.name)}\n${lines.join("\n")}`, meta: { app: `custom:${s(a.id)}`, appName: s(a.name) } });
        }
        return last;
      });
    }
  }
}
