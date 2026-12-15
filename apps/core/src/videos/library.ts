// 글 폴더(~/video-blog) 읽기: <채널 폴더>/<게시일>_<제목>.md + assets/<영상 id>/*.jpg (아카디브가 만든 136편 + 모모가 만드는 글).
// 점으로 시작하는 폴더(.trash 등)는 읽지 않는다(아카디브 library 와 같게). 파일마다 mtime 으로 머리말을 담아 둔다.
import fs from "node:fs";
import path from "node:path";
import YAML from "yaml";

export interface PostMeta {
  /** 채널 폴더 이름 */
  folder: string;
  /** .md 파일 이름 */
  file: string;
  title: string;
  sourceTitle: string;
  videoId: string | null;
  url: string | null;
  group: string;
  published: string;
  created: string;
  summary: string;
  analysis: string | null;
  duration: number | null;
  /** 머리말 source(youtube·video — O-61). 옛 글은 youtube */
  source: string;
  /** 유튜브 밖 영상의 사이트 이름(Instagram·TikTok…) */
  site: string | null;
  /** 썸네일 주소(머리말 그대로 — 링크 영상 썸네일 받기에 쓴다) */
  thumbnail: string | null;
}

/** 머리말(--- … ---)과 본문을 가른다 */
export function splitFront(text: string): { front: Record<string, unknown>; body: string } {
  const m = /^---\n([\s\S]*?)\n---\n?/.exec(text);
  if (!m) return { front: {}, body: text };
  let front: Record<string, unknown> = {};
  try {
    const v = YAML.parse(m[1]!) as unknown;
    if (v && typeof v === "object" && !Array.isArray(v)) front = v as Record<string, unknown>;
  } catch {
    /* 머리말이 깨졌으면 빈 값 */
  }
  return { front, body: text.slice(m[0].length) };
}

const str = (v: unknown): string => (v === null || v === undefined ? "" : v instanceof Date ? v.toISOString().slice(0, 10) : String(v));

function metaOf(folder: string, file: string, text: string): PostMeta {
  const { front: f } = splitFront(text);
  const dateFromName = /^(\d{4}-\d{2}-\d{2})_/.exec(file)?.[1] ?? "";
  return {
    folder,
    file,
    title: str(f.title) || file.replace(/\.md$/, ""),
    sourceTitle: str(f.source_title),
    videoId: f.id ? str(f.id) : null,
    url: f.url ? str(f.url) : null,
    group: str(f.group) || folder,
    published: str(f.published) || dateFromName,
    created: str(f.created),
    summary: str(f.summary),
    analysis: f.analysis ? str(f.analysis) : null,
    duration: typeof f.duration === "number" ? f.duration : null,
    source: str(f.source) || "youtube",
    site: f.site ? str(f.site) : null,
    thumbnail: f.thumbnail ? str(f.thumbnail) : null,
  };
}

/** 이름 조각이 폴더를 벗어나지 못하게 */
const safePart = (s: string) => !!s && s !== "." && s !== ".." && !s.includes("/") && !s.includes("\\") && !s.startsWith(".") && !s.includes("\0");

export class PostLibrary {
  private cache = new Map<string, { mtimeMs: number; meta: PostMeta }>();
  readonly root: string;
  constructor(root: string) {
    this.root = root;
  }

  /** 모든 글(게시일 최신부터, 같으면 만든 때 최신부터) */
  list(): PostMeta[] {
    const out: PostMeta[] = [];
    const seen = new Set<string>();
    let folders: fs.Dirent[] = [];
    try {
      folders = fs.readdirSync(this.root, { withFileTypes: true });
    } catch {
      return [];
    }
    for (const d of folders) {
      if (!d.isDirectory() || d.name.startsWith(".")) continue;
      const dir = path.join(this.root, d.name);
      for (const file of fs.readdirSync(dir)) {
        if (!file.endsWith(".md") || file.startsWith(".")) continue;
        const p = path.join(dir, file);
        seen.add(p);
        let st: fs.Stats;
        try {
          st = fs.statSync(p);
        } catch {
          continue;
        }
        const hit = this.cache.get(p);
        if (hit && hit.mtimeMs === st.mtimeMs) {
          out.push(hit.meta);
          continue;
        }
        const meta = metaOf(d.name, file, fs.readFileSync(p, "utf8"));
        this.cache.set(p, { mtimeMs: st.mtimeMs, meta });
        out.push(meta);
      }
    }
    for (const k of this.cache.keys()) if (!seen.has(k)) this.cache.delete(k);
    return out.sort((a, b) => (b.published + b.created).localeCompare(a.published + a.created));
  }

  /** 영상 id → 글(가장 최근 것) */
  byVideo(): Map<string, PostMeta> {
    const m = new Map<string, PostMeta>();
    for (const p of this.list()) if (p.videoId && !m.has(p.videoId)) m.set(p.videoId, p);
    return m;
  }

  /** 글 하나: 머리말 값 + 본문(머리말 뺀 마크다운). 없으면 null */
  read(folder: string, file: string): { meta: PostMeta; body: string } | null {
    if (!safePart(folder) || !safePart(file) || !file.endsWith(".md")) return null;
    const p = path.join(this.root, folder, file);
    let text: string;
    try {
      text = fs.readFileSync(p, "utf8");
    } catch {
      return null;
    }
    return { meta: metaOf(folder, file, text), body: splitFront(text).body };
  }

  /** 장면 그림 파일 경로(<폴더>/assets/<id>/<파일>) — 밖으로 나가면 null */
  asset(folder: string, id: string, file: string): string | null {
    if (![folder, id, file].every(safePart) || !/\.(jpe?g|png|webp)$/i.test(file)) return null;
    const p = path.join(this.root, folder, "assets", id, file);
    return fs.existsSync(p) ? p : null;
  }
}
