// 시안 게시판(2026-11-02 모모에서 이어받음 — 「세션의 Claude 아티팩트 시스템을 만들어 달라, 앱에도 그런 메뉴」).
// 이 맥의 Claude 세션이 scripts/draft.mjs 로 data/drafts/<id>/ 에 시안(그림·영상·HTML·PDF·글)을 판(v1, v2 …)마다 쓰면,
// core 는 읽기만 해서 웹 #/workshop/drafts(작업실 아티팩트) 에 보인다(Access 뒤 — 사용자만). 네트워크로 올리는 입구는 없다(같은 맥의 같은 사용자만 쓴다).
//   data/drafts/<id>/meta.json — { id, title, desc, from, project, createdAt, updatedAt, versions: [{ n, at, note, files: [{ name, size, type }] }] }
//   project: 올린 세션의 저장소 이름(11-03 「자료」로 이름 바꾸며 프로젝트별 묶음 — 옛 시안은 없음 → 웹이 「그 밖」)
//   data/drafts/<id>/v<n>/<파일 이름>
// HTML·SVG 는 남이 만든 코드라 OTTO 출처에서 돌면 안 된다 — 응답에 CSP sandbox(불투명 출처)를 붙이고, 웹은 sandbox iframe(allow-same-origin 없음)에 넣는다.
import { existsSync, lstatSync, readdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import path from "node:path";
import { SESSION_ID_RE } from "@otto/shared";

export const DRAFT_ID_RE = /^[a-z0-9]{6,32}$/;
/** 파일 이름: 경로 없이, 점으로 시작하지 않게 */
export const DRAFT_FILE_RE = /^[^/\\\0]{1,200}$/;

export type DraftKind = "image" | "video" | "page" | "pdf" | "text";
/** 확장자 → 형식·종류. 여기 없는 확장자는 내주지 않는다(scripts/draft.mjs 와 같은 표) */
export const DRAFT_TYPES: Record<string, { mime: string; kind: DraftKind }> = {
  jpg: { mime: "image/jpeg", kind: "image" },
  jpeg: { mime: "image/jpeg", kind: "image" },
  png: { mime: "image/png", kind: "image" },
  gif: { mime: "image/gif", kind: "image" },
  webp: { mime: "image/webp", kind: "image" },
  avif: { mime: "image/avif", kind: "image" },
  svg: { mime: "image/svg+xml", kind: "image" },
  mp4: { mime: "video/mp4", kind: "video" },
  m4v: { mime: "video/mp4", kind: "video" },
  webm: { mime: "video/webm", kind: "video" },
  mov: { mime: "video/quicktime", kind: "video" },
  html: { mime: "text/html; charset=utf-8", kind: "page" },
  htm: { mime: "text/html; charset=utf-8", kind: "page" },
  pdf: { mime: "application/pdf", kind: "pdf" },
  txt: { mime: "text/plain; charset=utf-8", kind: "text" },
  md: { mime: "text/plain; charset=utf-8", kind: "text" },
  json: { mime: "application/json; charset=utf-8", kind: "text" },
};
/** 남이 만든 코드가 돌 수 있는 형식 — CSP sandbox 로 내준다 */
export const SANDBOXED = new Set(["image/svg+xml", "text/html; charset=utf-8"]);
/** 시안 HTML·SVG 응답의 CSP: 불투명 출처(sandbox, allow-same-origin 없음)라 OTTO 쿠키·API·저장소를 못 쓴다. 바깥 CDN·인라인은 허용 */
export const DRAFT_SANDBOX_CSP =
  "sandbox allow-scripts allow-popups allow-forms allow-modals allow-downloads; default-src * data: blob: 'unsafe-inline' 'unsafe-eval'; frame-ancestors 'self'";

export const typeOf = (name: string) => DRAFT_TYPES[path.extname(name).slice(1).toLowerCase()] ?? null;

export interface DraftFile {
  name: string;
  size: number;
  type: string;
  kind: DraftKind;
}
export interface DraftVersion {
  n: number;
  at: string;
  note: string | null;
  files: DraftFile[];
}
export interface Draft {
  id: string;
  title: string;
  desc: string | null;
  from: string | null;
  project: string | null;
  /** 올리거나 새 판을 올린 Claude 세션 ID(11-26 — 세션 화면 「아티팩트」 탭). 옛 것은 빈 배열 */
  sessions: string[];
  createdAt: string;
  updatedAt: string;
  versions: DraftVersion[];
}
export type DraftSummary = Omit<Draft, "versions"> & { versions: number; cover: { v: number; name: string; kind: DraftKind } | null };

const str = (v: unknown, max: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);

export class DraftStore {
  readonly dir: string;

  constructor(dir: string) {
    this.dir = dir;
  }

  /** 시안 하나(meta.json 이 없거나 깨졌으면 null). 파일 목록은 실제로 있는 것만 */
  get(id: string): Draft | null {
    if (!DRAFT_ID_RE.test(id)) return null;
    let raw: Record<string, unknown>;
    try {
      raw = JSON.parse(readFileSync(path.join(this.dir, id, "meta.json"), "utf8")) as Record<string, unknown>;
    } catch {
      return null;
    }
    // 깨진 시안 하나가 목록 전체를 막지 않게(JSON 이지만 객체가 아닌 경우)
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
    const versions = (Array.isArray(raw.versions) ? raw.versions : [])
      .map((v: Record<string, unknown>): DraftVersion | null => {
        const n = Number(v?.n);
        if (!Number.isInteger(n) || n < 1) return null;
        const files = (Array.isArray(v.files) ? v.files : [])
          .map((f: Record<string, unknown>) => {
            const name = typeof f?.name === "string" ? f.name : "";
            const t = typeOf(name);
            if (!t || !DRAFT_FILE_RE.test(name) || name.startsWith(".")) return null;
            const p = path.join(this.dir, id, `v${n}`, name);
            let size: number;
            try {
              size = statSync(p).size;
            } catch {
              return null;
            }
            return { name, size, type: t.mime, kind: t.kind };
          })
          .filter((f): f is DraftFile => !!f);
        return { n, at: String(v.at ?? ""), note: str(v.note, 500), files };
      })
      .filter((v): v is DraftVersion => !!v)
      .sort((a, b) => a.n - b.n);
    if (!versions.length) return null;
    return {
      id,
      title: str(raw.title, 200) ?? id,
      desc: str(raw.desc, 1000),
      from: str(raw.from, 100),
      project: str(raw.project, 100),
      sessions: Array.isArray(raw.sessions) ? raw.sessions.filter((x): x is string => typeof x === "string" && SESSION_ID_RE.test(x)).slice(-20) : [],
      createdAt: String(raw.createdAt ?? versions[0]!.at),
      updatedAt: String(raw.updatedAt ?? versions.at(-1)!.at),
      versions,
    };
  }

  /** 시안 목록(새로 고친 것 먼저) */
  list(): DraftSummary[] {
    if (!existsSync(this.dir)) return [];
    const ids = readdirSync(this.dir).filter((d) => DRAFT_ID_RE.test(d));
    return ids
      .map((id) => this.get(id))
      .filter((d): d is Draft => !!d)
      .map(({ versions, ...d }) => {
        const last = versions.at(-1)!;
        const cover = last.files.find((f) => f.kind === "image") ?? last.files.find((f) => f.kind === "video") ?? last.files[0] ?? null;
        return { ...d, versions: versions.length, cover: cover ? { v: last.n, name: cover.name, kind: cover.kind } : null };
      })
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  /** 파일 경로(그 시안·판에 적혀 있고 실제로 있는 것만) */
  file(id: string, n: number, name: string): { path: string; file: DraftFile } | null {
    const d = this.get(id);
    const f = d?.versions.find((v) => v.n === n)?.files.find((x) => x.name === name);
    if (!d || !f) return null;
    const p = path.join(this.dir, id, `v${n}`, name);
    // 링크로 밖을 가리키지 않게: 링크 자체를 받지 않고, 실제 경로가 그 시안 폴더 안이어야
    try {
      if (lstatSync(p).isSymbolicLink()) return null;
      if (!realpathSync(p).startsWith(realpathSync(path.join(this.dir, id)) + path.sep)) return null;
    } catch {
      return null;
    }
    return { path: p, file: f };
  }

  /** 바뀜 알림용 — 시안 폴더들의 마지막 수정 시각 합 */
  stamp(): string {
    if (!existsSync(this.dir)) return "";
    return readdirSync(this.dir)
      .filter((d) => DRAFT_ID_RE.test(d))
      .map((d) => {
        try {
          return `${d}:${statSync(path.join(this.dir, d, "meta.json")).mtimeMs}`;
        } catch {
          return d;
        }
      })
      .sort()
      .join("|");
  }
}
