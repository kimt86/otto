// 주제 쪽 마크다운 내보내기(O-72) — OTTO → 파일 한쪽으로만. 파일을 고쳐도 OTTO 로 돌아오지 않는다.
// i18n-ignore-file — 내보내는 글(사용자 자료 꼴)·로그
//   폴더(기본 ~/Documents/OTTO 위키, OTTO_PAGES_EXPORT_DIR)에 쪽마다 <제목>.md(앞머리 YAML + 본문, 인용은 각주) + index.md(종류별 목록).
//   내보낸 파일 목록은 폴더 안 .otto-export.json 에 — 다음 내보내기에서 사라진 쪽의 파일만 지운다(사용자가 둔 다른 파일은 건드리지 않음).
import fs from "node:fs";
import path from "node:path";
import { KIND_LABEL, type SourceKind } from "../sources/store.ts";
import { footnoted } from "./body.ts";
import type { Page, PageStore } from "./store.ts";

const MANIFEST = ".otto-export.json";
const KIND_HEAD: Record<string, string> = { person: "사람", project: "프로젝트", topic: "주제", place: "곳", inbox: "받은 함" };

/** 파일 이름에 못 쓰는 글자 걷기 */
export const fileName = (title: string, id: number, taken: Set<string>): string => {
  let base = title.replace(/[\\/:*?"<>|\n\r\t]/g, " ").replace(/\s+/g, " ").trim().slice(0, 80) || `page-${id}`;
  if (taken.has(base.toLowerCase())) base = `${base} (${id})`;
  taken.add(base.toLowerCase());
  return `${base}.md`;
};

const yamlStr = (s: string) => JSON.stringify(s);

export function pageMarkdown(store: PageStore, p: Page, names: Map<number, string>): string {
  const targets = store.citeTargets(p.id);
  const db = store.db;
  const srcQ = db.prepare("SELECT kind, title, captured_at, url FROM sources WHERE id = ?");
  const factQ = db.prepare("SELECT subject, valid_from FROM memory_facts WHERE id = ?");
  const { text, notes } = footnoted(p.body, (t, id) => {
    const x = targets.get(`${t}:${id}`);
    if (t === "f") {
      const f = factQ.get(id) as Record<string, unknown> | undefined;
      return f ? `기억 · ${String(f.valid_from).slice(0, 10)} · ${String(f.subject)}` : "기억(지워짐)";
    }
    const s = x?.sourceId ? (srcQ.get(x.sourceId) as Record<string, unknown> | undefined) : undefined;
    return s ? `${KIND_LABEL[String(s.kind) as SourceKind] ?? String(s.kind)} · ${String(s.captured_at).slice(0, 10)} · ${String(s.title)}${s.url ? ` · ${String(s.url)}` : ""}` : "자료(사라짐)";
  });
  const body = text.replace(/\[(\d+)\]/g, "[^$1]");
  const links = store.links(p.id);
  const front = [
    "---",
    `title: ${yamlStr(p.title)}`,
    `kind: ${p.kind}`,
    `aliases: [${p.aliases.filter((a) => a !== p.title).map(yamlStr).join(", ")}]`,
    `summary: ${yamlStr(p.summary)}`,
    `updated: ${p.rewrittenAt ?? p.updatedAt}`,
    `sources: ${store.sourceCount(p.id)}`,
    `otto_id: ${p.id}`,
    "---",
    "",
  ];
  const tail = [
    ...(links.length ? ["", "## 이어진 쪽", ...links.map((l) => `- [[${names.get(l.id) ?? l.title}]]${l.relation ? ` — ${l.relation}` : ""}`)] : []),
    ...(notes.length ? ["", ...notes.map((n, i) => `[^${i + 1}]: ${n}`)] : []),
  ];
  return [...front, `# ${p.title}`, "", p.summary, "", body || "(아직 정리 전)", ...tail, ""].join("\n");
}

export function exportPages(store: PageStore, dir: string): { written: number; removed: number; dir: string } {
  fs.mkdirSync(dir, { recursive: true });
  const pages = store.list();
  const taken = new Set<string>(["index"]);
  const files = new Map<number, string>();
  for (const p of pages) files.set(p.id, fileName(p.title, p.id, taken));
  const names = new Map([...files].map(([id, f]) => [id, f.replace(/\.md$/, "")]));
  let written = 0;
  for (const p of pages) {
    const file = path.join(dir, files.get(p.id)!);
    const md = pageMarkdown(store, p, names);
    if (fs.existsSync(file) && fs.readFileSync(file, "utf8") === md) continue;
    fs.writeFileSync(file, md);
    written++;
  }
  const byKind = new Map<string, Page[]>();
  for (const p of pages) (byKind.get(p.kind) ?? byKind.set(p.kind, []).get(p.kind)!).push(p);
  const index = ["# OTTO 위키", "", "OTTO 가 쓰는 주제 쪽을 내보낸 것. 여기서 고쳐도 OTTO 에는 돌아가지 않는다.", ""];
  for (const k of ["person", "project", "topic", "place", "inbox"]) {
    const xs = byKind.get(k);
    if (!xs?.length) continue;
    index.push(`## ${KIND_HEAD[k]}`, "", ...xs.map((p) => `- [[${names.get(p.id)}]]${p.summary ? ` — ${p.summary}` : ""}`), "");
  }
  fs.writeFileSync(path.join(dir, "index.md"), index.join("\n"));
  let removed = 0;
  const manifestFile = path.join(dir, MANIFEST);
  let before: string[] = [];
  try {
    before = JSON.parse(fs.readFileSync(manifestFile, "utf8")) as string[];
  } catch {
    before = [];
  }
  const now = new Set(files.values());
  for (const f of before)
    if (!now.has(f) && fs.existsSync(path.join(dir, f))) {
      fs.rmSync(path.join(dir, f));
      removed++;
    }
  fs.writeFileSync(manifestFile, JSON.stringify([...now].sort()));
  return { written, removed, dir };
}
