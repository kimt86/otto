// 미리 보기 가짜 데이터의 영어판(seed.ts --lang en). build.ts 가 한국어로 다 만든 뒤 여기 사전으로 글을 바꾼다 —
// 데이터를 만드는 셈(날짜·개수·목표 측정)은 하나로 두고 글만 바꾸려고 사전 방식을 골랐다.
//   - DB 의 모든 글 칸(JSON 글이면 안의 글·열쇠까지)과 데이터 폴더의 JSON·md 몇 개를 바꾼다. 한글이 든 글만 건드린다.
//   - 먼저 글 전체가 EN 에 있으면 그 값, 없으면 EN_PARTS 조각을 긴 것부터 바꾼다. 그래도 한글이 남으면 missed 로 알린다.
//   - 사람·가게·장소 이름은 모두 지어낸 것이다(Alex·Sam·Jordan…). 돈은 앱이 원(₩)만 셈하므로 금액은 그대로 둔다.
import fs from "node:fs";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { dirsOf } from "./demo-relay.ts";
import { EN, EN_PARTS } from "./en-dict.ts";

const HANGUL = /[ㄱ-ㆎ가-힣]/;
const PARTS = [...EN_PARTS].sort((a, b) => b[0].length - a[0].length);

/** 글 하나를 영어로(한글이 없으면 그대로) */
export function toEn(s: string): string {
  if (!HANGUL.test(s)) return s;
  const hit = EN[s];
  if (hit !== undefined) return hit;
  let out = s;
  for (const [ko, en] of PARTS) if (out.includes(ko)) out = out.split(ko).join(en);
  return out;
}

function walk(v: unknown, missed: Set<string>): unknown {
  if (typeof v === "string") {
    const r = toEn(v);
    if (HANGUL.test(r)) missed.add(v);
    return r;
  }
  if (Array.isArray(v)) return v.map((x) => walk(x, missed));
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [walk(k, missed) as string, walk(x, missed)]));
  return v;
}

/** 칸 값 하나: JSON 이면 안을, 아니면 글 그대로 */
function cell(s: string, missed: Set<string>): string {
  const t = s.trimStart();
  if (t.startsWith("{") || t.startsWith("[")) {
    try {
      return JSON.stringify(walk(JSON.parse(s), missed));
    } catch {
      /* JSON 이 아닌 글 */
    }
  }
  return walk(s, missed) as string;
}

export function localizePreview(db: DatabaseSync, dataDir: string): { changed: number; missed: string[] } {
  const missed = new Set<string>();
  let changed = 0;
  // 보통 표만 — FTS5 가상 표·그림자 표(v51 chunks_fts·_config 는 rowid 가 없다)는 뺀다
  const tables = (db.prepare("SELECT name FROM pragma_table_list WHERE schema = 'main' AND type = 'table' AND name NOT LIKE 'sqlite_%'").all() as { name: string }[]).map((r) => r.name);
  for (const t of tables) {
    const cols = (db.prepare(`PRAGMA table_info("${t}")`).all() as { name: string }[]).map((c) => c.name);
    const rows = db.prepare(`SELECT rowid AS _rid, * FROM "${t}"`).all() as Record<string, unknown>[];
    for (const row of rows) {
      const set: [string, string][] = [];
      for (const c of cols) {
        const v = row[c];
        if (typeof v !== "string" || !HANGUL.test(v)) continue;
        const nv = cell(v, missed);
        if (nv !== v) set.push([c, nv]);
      }
      if (!set.length) continue;
      db.prepare(`UPDATE "${t}" SET ${set.map(([c]) => `"${c}" = ?`).join(", ")} WHERE rowid = ?`).run(...set.map(([, v]) => v), row._rid as number);
      changed += set.length;
    }
  }
  // 들은 것 받아쓰기 줄의 언어 표지
  db.exec("UPDATE listen_segments SET lang = 'en' WHERE lang = 'ko'");

  // 데이터 폴더 파일
  const jsonFile = (rel: string, fix?: (v: Record<string, unknown>) => void) => {
    const p = path.join(dataDir, rel);
    if (!fs.existsSync(p)) return;
    const v = walk(JSON.parse(fs.readFileSync(p, "utf8")), missed) as Record<string, unknown>;
    fix?.(v);
    fs.writeFileSync(p, JSON.stringify(v, null, 1));
  };
  // 가짜 relay: 글을 바꾸면 파일 크기·폴더 목록도 다시 엮는다(「모든 파일」에서 열리게)
  jsonFile("demo-relay.json", (v) => {
    type Docs = Record<string, { items: { path: string; size: number }[]; texts: Record<string, string> }>;
    const docs = v.docs as Docs;
    const dirs = (v.dirs ?? {}) as Record<string, unknown>;
    for (const [root, d] of Object.entries(docs)) {
      for (const it of d.items) it.size = Buffer.byteLength(d.texts[it.path] ?? "");
      if (dirs[root]) dirs[root] = dirsOf(d.texts);
    }
  });
  for (const f of ["voice/samples.json", "voice/labels.json", "videos/latest.json", "videos/jobs.json", "videos/channels.json"]) jsonFile(f);
  for (const f of ["memory/profile.md", "memory/style.md"]) {
    const p = path.join(dataDir, f);
    if (fs.existsSync(p)) fs.writeFileSync(p, walk(fs.readFileSync(p, "utf8"), missed) as string);
  }
  // 영상 글(md)은 파일 이름·본문 모두 — 글 안 줄마다 바꾼다
  const blog = path.join(dataDir, "blog");
  if (fs.existsSync(blog)) {
    for (const ch of fs.readdirSync(blog)) {
      const dir = path.join(blog, ch);
      const to = path.join(blog, toEn(ch));
      for (const f of fs.readdirSync(dir)) {
        const body = fs
          .readFileSync(path.join(dir, f), "utf8")
          .split("\n")
          .map((l) => {
            const m = /^(\w+: "?)(.*?)("?)$/.exec(l);
            if (m && HANGUL.test(m[2]!)) return `${m[1]}${walk(m[2]!, missed)}${m[3]}`;
            const h = /^(#+ |- )(.*)$/.exec(l);
            if (h) return `${h[1]}${walk(h[2]!, missed)}`;
            return walk(l, missed) as string;
          })
          .join("\n");
        fs.rmSync(path.join(dir, f));
        fs.mkdirSync(to, { recursive: true });
        fs.writeFileSync(path.join(to, f.replace(/^(\d{4}-\d{2}-\d{2}_)(.*)(\.md)$/, (_, d: string, t: string, e: string) => d + toEn(t).replace(/[\\/:*?"<>|]/g, "") + e)), body);
      }
      if (to !== dir) fs.rmSync(dir, { recursive: true, force: true });
    }
  }
  return { changed, missed: [...missed] };
}
