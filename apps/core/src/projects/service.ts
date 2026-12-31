// 프로젝트 1급(U20, docs/decisions.md O-11·O-19, docs/frame.md 「작업실」, O-30 「내 차례」 없앰).
// 모모는 프로젝트를 부를 때마다 세션에서 계산했다(모모 projects.ts). OTTO 는 DB(projects·project_repos·project_goal_tags, v27)에 둔다:
//   - 세션이 보이면(cc.session_updated) herdr 워크스페이스 또는 저장소 폴더로 프로젝트를 저절로 만든다. 같은 저장소는 같은 프로젝트.
//   - 직접 만들기(manual)·저장소 여러 개 붙이기·목표 태그(goal_id 는 goals.id — v32 U26 이 잇는다)·보관·되살리기(새 세션이 뜨면 되살림).
//   - 요약 = 대표 저장소 상태 문서(CURRENT.md, 없으면 HANDOFF.md)의 「## 요약」 칸, 없으면 비움(OTTO 한 줄은 U42a·U42b).
//     문서를 못 읽으면(relay 끊김 등) DB 에 남은 마지막 요약 그대로.
//   - 저장소 맨 위 폴더(F2-4): relay 가 git 맨 위 폴더(repoRoot)를 알려 주면 새 프로젝트는 그 폴더로 만들고, 이미 아래 폴더로 갈린
//     저절로 만든 프로젝트는 그 폴더가 알려질 때 맨 위 프로젝트로 합친다(joinSplit — 딸린 줄을 옮기고 빈 쪽은 보관, 지우지 않음).
//   - 기기를 넘는 묶음: 저장소의 git 원격 주소(remotes.ts)가 같으면 한 프로젝트다 — 처음 보는 폴더는 다른 기기의 프로젝트에 붙이고(adoptRemote),
//     이미 갈린 저절로 만든 둘은 합친다(joinRemote). 이름만 같은 것은 방에서 사용자가 눌러 묶는다(joinable·join). 폴더를 옮기거나 clone 하지 않는다.
//   - 얕은 폴더(홈 등)로는 프로젝트를 만들지 않는다(홈 바로 아래에 clone 한 저장소는 만든다). 예전에 생긴 것은 보관한다(retireShallow).
//   - 보고판: 최근 활동 순, 24시간 조용하면 folded, 30일 넘게 조용하면 quietOver30d 로 따로. 「내 차례」 판단은 없다(O-30) —
//     사실만: 승인 기다림(needs_attention) 세션 수 approvals.
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { folderName, sessionDisplayName } from "@otto/shared";
import { docSummaryLines } from "../cc/assist.ts";
import type { StatusDocReply } from "../cc/hub.ts";
import type { Repo } from "../db/repo.ts";
import type { EventBus } from "../events/bus.ts";
import { t as tr } from "../i18n.ts";
import { goalExists } from "../plan/ref.ts";
import { activityAt, clipDoing, DONE_MS, doingFromDoc, inProjects, isShallowDir, ms, projectRoot, QUIET_LONG_MS, QUIET_MS, repoTop, underHome, underPath, type ProjSession } from "./rules.ts";
import { localIsRepo, RepoRemotes } from "./remotes.ts";

export type ProjectKind = "repo" | "workspace" | "manual";
export type ProjectBy = "auto" | "user" | "otto";

export interface ProjectRow {
  id: string;
  name: string;
  kind: ProjectKind;
  summary: string | null;
  summary_at: string | null;
  created_by: ProjectBy;
  created_at: string;
  last_active_at: string | null;
  archived_at: string | null;
}

export interface ProjectRepoRef {
  host: string;
  path: string;
  workspace: string | null;
}

interface RepoRow extends ProjectRepoRef {
  project_id: string;
  added_at: string;
}

export interface GoalTag {
  goalId: string;
  /** OTTO 가 권한 것(사용자 확인 전) */
  suggested: boolean;
}

export interface ProjectCounts {
  /** 작업 중 */
  working: number;
  /** 입력 대기(쉬는 중) */
  waiting: number;
  /** 응답 필요·권한 대기·오류 */
  needsYou: number;
  /** 24시간 안에 끝남(완료·끝남) */
  done: number;
}

export interface ProjectSessionLine {
  host: string;
  sessionId: string;
  name: string;
  state: string;
  cwd: string | null;
  /** ACP 세션(O-58)의 에이전트 id — Claude 세션은 없다(웹 서비스 표지) */
  agent?: string;
}

export interface ProjectSummary {
  /** 「## 요약」 칸 줄(3줄까지) */
  lines: string[];
  /** 문서를 고친 때 */
  at: string | null;
}

/** 다른 기기의 같은 프로젝트로 보이는 것(사용자가 한 번 눌러 묶는다 — join) */
export interface JoinCandidate {
  id: string;
  name: string;
  hosts: string[];
  /** repo 원격 주소가 같음 · name 이름이나 폴더 이름만 같음 */
  same: "repo" | "name";
}

export interface ProjectView {
  id: string;
  /** 모모 계약 이름(웹 띠 키) — OTTO 는 id 와 같다 */
  key: string;
  name: string;
  kind: ProjectKind;
  createdBy: ProjectBy;
  createdAt: string;
  lastActiveAt: string | null;
  /** 마지막 활동 ms(지금 세션 활동과 DB last_active_at 중 늦은 것) */
  lastAt: number | null;
  archivedAt: string | null;
  repos: ProjectRepoRef[];
  goalTags: GoalTag[];
  summary: ProjectSummary | null;
  /** 대표 폴더(가장 최근 세션, 없으면 첫 저장소) */
  cwd: string | null;
  /** 진행 한 줄: CURRENT.md 「## 진행 중」 첫 항목, 없으면 가장 최근 요청 */
  doing: string | null;
  doingFrom: "current" | "request" | null;
  /** 「지금 상황」 첫 문장(받아 둔 모델 글만 — 없으면 null, O-30) */
  brief: string | null;
  counts: ProjectCounts;
  /** 승인·질문 카드를 기다리는 세션 수(needs_attention — 사실만, O-30) */
  approvals: number;
  /** 세션 줄(최근 활동 순) */
  sessions: ProjectSessionLine[];
  /** 보고판에서 접어 보임(승인 기다림 없이 24시간 조용) */
  folded: boolean;
  /** 묶을 만한 다른 기기의 프로젝트(방에서만, 있을 때만) */
  joinable?: JoinCandidate[];
}

export interface ProjectBoard {
  now: number;
  /** 보관 안 한, 30일 안에 움직인 프로젝트(최근 활동 순) */
  projects: ProjectView[];
  /** 30일 넘게 조용한 프로젝트(보관은 안 함) */
  quietOver30d: ProjectView[];
  /** 보관한 프로젝트(archived=true 로 물을 때만) */
  archived?: ProjectView[];
}

export interface ProjectsDeps {
  repo: Repo;
  /** CcService.sessions() — 워크스페이스 포함 */
  sessions: () => ProjSession[];
  /** 폴더의 상태 문서(relay status.doc + 로컬 대신 읽기). 없으면 요약·진행 한 줄을 읽지 않는다 */
  statusDoc?: (host: string, dir: string) => Promise<StatusDocReply>;
  /** 세션 이름(CcService.displayName). 없으면 shared sessionDisplayName */
  displayName?: (s: ProjSession) => string;
  bus?: EventBus;
  now?: () => number;
  /** core 가 도는 이 맥의 호스트인가(그 폴더만 여기서 읽는다). 없으면 어느 폴더도 읽지 않는다 */
  isLocal?: (host: string) => boolean;
  /** 이 맥 폴더의 원격 주소 읽기(기본 remotes.ts readLocalRemote) */
  readLocalRemote?: (dir: string) => string | null;
  /** 이 맥의 폴더가 저장소인가(기본 remotes.ts localIsRepo). 모르면 undefined */
  localIsRepo?: (dir: string) => boolean | undefined;
  /** 그 기기의 relay 가 세션의 저장소 폴더(repoRoot)를 알려 주는가 — 그러면 repoRoot 가 없는 세션의 폴더는 저장소가 아니다 */
  tellsRepo?: (host: string) => boolean;
  /** 그 기기의 relay 가 붙어 있는가(세션이 없는 프로젝트의 대표 폴더 고르기). 없으면 첫 폴더 */
  connected?: (host: string) => boolean;
  /** 문서 하나를 기다리는 최대 시간(기본 4초 — 늦으면 이번엔 DB 요약·요청으로, 뒤에서 마저 받아 캐시) */
  docTimeoutMs?: number;
}

/**
 * project_id 로 프로젝트를 가리키는 표 중 합칠 때(joinSplit) project_id 만 바꾸면 되는 것 — 할 일·맡긴 일(대화·대본)·회의록(정리·회의)·후보.
 * PROJECT_SPECIAL_TABLES 는 따로 다룬다. 새 표에 project_id 칸을 더하면 둘 중 하나에 한 줄(service.test 가 DB 의 칸과 대조한다).
 */
export const PROJECT_REF_TABLES = ["todos", "aside_chats", "aside_scripts", "listen_talk_summaries", "listen_meetings", "candidates"] as const;
export const PROJECT_SPECIAL_TABLES = ["project_repos", "project_goal_tags", "plan_tag_seen"] as const;

/** 상태 문서 캐시 */
export const DOC_TTL_MS = 2 * 60_000;
export const NAME_MAX = 80;
/** 저장소로 알려진 홈 바로 아래 폴더(「기기\n경로」 목록) */
const HOME_REPOS_KEY = "projects.homeRepos";

type DocText = { name: string; text: string; mtime: string | null } | null;
type DocInfo = { doing: string | null; read: boolean; text?: DocText };
type DocEntry = { at: number; doing: string | null; text: DocText; inflight: Promise<DocInfo> | null };

export class ProjectError extends Error {
  readonly status: 400 | 404 | 409;
  constructor(message: string, status: 400 | 404 | 409 = 400) {
    super(message);
    this.status = status;
  }
}

const iso = (t: number) => new Date(t).toISOString();

/** 그 프로젝트에 다른 기기의 폴더도 있는가 */
const spans = (rows: RepoRow[], id: string, host: string): boolean => rows.some((r) => r.project_id === id && r.host !== host);

/** 로컬 폴더의 상태 문서(CURRENT.md, 없으면 HANDOFF.md) — 이 맥의 relay 가 못 읽을 때만. 부르는 쪽이 이 맥의 폴더인지 먼저 본다(다른 기기의 경로를 여기서 읽으면 남의 글이 섞인다) */
export function readLocalStatusDoc(dir: string): StatusDocReply {
  try {
    if (!path.isAbsolute(dir) || !existsSync(dir) || !statSync(dir).isDirectory()) return { ok: false, error: tr("coreWork.workProjectNoLocalFolder") };
    for (const name of ["CURRENT.md", "HANDOFF.md"]) {
      const f = path.join(dir, name);
      if (!existsSync(f)) continue;
      const st = statSync(f);
      if (!st.isFile()) continue;
      const text = readFileSync(f, "utf8").slice(0, 200_000);
      return { ok: true, doc: { path: f, text, mtime: st.mtime.toISOString() } };
    }
    return { ok: true, doc: null };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

export class ProjectsService {
  private readonly d: ProjectsDeps;
  private readonly now: () => number;
  private readonly docs = new Map<string, DocEntry>();
  private briefPeek: ((id: string) => string | null) | null = null;
  private readonly remotes: RepoRemotes;
  /** 홈 바로 아래 폴더(「기기\n경로」) 가운데 세션이 알려 준 것: 저장소(kv 에 남긴다) · 저장소 아님(켜져 있는 동안만) */
  private homeRepos: Set<string> | null = null;
  private readonly plainDirs = new Set<string>();
  private readonly startedAt: number;

  constructor(d: ProjectsDeps) {
    this.d = d;
    this.now = d.now ?? Date.now;
    this.startedAt = this.now();
    this.remotes = new RepoRemotes({ getKv: (k) => d.repo.getKv(k), setKv: (k, v) => d.repo.setKv(k, v), now: this.now, isLocal: d.isLocal, readLocal: d.readLocalRemote });
  }

  private get db() {
    return this.d.repo.db;
  }

  // ── 읽기 ─────────────────────────────

  get(id: string): ProjectRow | null {
    return (this.db.prepare("SELECT * FROM projects WHERE id = ?").get(id) as ProjectRow | undefined) ?? null;
  }

  /** id 또는 이름(대소문자 무시 — 보관 안 한 것 먼저)으로 찾기 */
  find(idOrName: string): ProjectRow | null {
    const byId = this.get(idOrName);
    if (byId) return byId;
    const want = idOrName.trim().toLowerCase();
    if (!want) return null;
    const rows = this.db.prepare("SELECT * FROM projects WHERE lower(name) = ? ORDER BY archived_at IS NOT NULL, last_active_at DESC").all(want) as unknown as ProjectRow[];
    return rows[0] ?? null;
  }

  repos(id: string): ProjectRepoRef[] {
    return (this.db.prepare("SELECT host, path, workspace FROM project_repos WHERE project_id = ? ORDER BY added_at, rowid").all(id) as unknown as ProjectRepoRef[]).map((r) => ({ ...r }));
  }

  goalTags(id: string): GoalTag[] {
    return (this.db.prepare("SELECT goal_id, suggested FROM project_goal_tags WHERE project_id = ? ORDER BY created_at, goal_id").all(id) as { goal_id: string; suggested: number }[]).map((r) => ({
      goalId: r.goal_id,
      suggested: r.suggested === 1,
    }));
  }

  private allRepos(): RepoRow[] {
    return this.db.prepare("SELECT * FROM project_repos").all() as unknown as RepoRow[];
  }

  /**
   * 세션이 속할 저장소 줄(같은 호스트의 워크스페이스 먼저 — 이름이 같아도 다른 기기의 워크스페이스는 남의 것이다. 기기를 넘는 묶음은 joinRemote 가 원격 주소로만 한다. 그다음 같은 호스트의 가장 깊은 저장소 폴더) — 만들지 않는다.
   * 다만 폴더가 기기를 넘어 묶인 프로젝트의 줄이고 그 줄에 워크스페이스가 없으면 폴더가 먼저다(한 기기의 여러 저장소를 담은 워크스페이스가 그 저장소를 끌어가지 않게).
   * 워크스페이스 세션의 폴더가 얕으면(홈 등 — 새 pane 의 기본 폴더) 폴더로는 잇지 않고 워크스페이스 이름으로만 잇는다.
   */
  private match(host: string, root: string | null, ws: string | null, rows = this.allRepos(), top: string | null = null): { row: RepoRow; via: "workspace" | "path" } | null {
    if (ws) {
      const w = rows.find((r) => r.host === host && r.workspace === ws);
      if (w) {
        const own = (root ? this.pathRow(host, root, rows) : null) ?? (top ? this.pathRow(host, top, rows) : null);
        return own && !own.workspace && own.project_id !== w.project_id && spans(rows, own.project_id, host) ? { row: own, via: "path" } : { row: w, via: "workspace" };
      }
      if (root && isShallowDir(root) && !top) return null;
    }
    // 세션 폴더를 품은 줄 먼저(직접 붙인 아래 폴더 줄을 살림), 없으면 저장소 맨 위 폴더를 품은 줄(저장소 밖 worktree 세션)
    const p = (root ? this.pathRow(host, root, rows) : null) ?? (top ? this.pathRow(host, top, rows) : null);
    return p ? { row: p, via: "path" } : null;
  }

  /**
   * 세션 폴더(root)를 잇는 저장소 줄: 같은 호스트에서 root 가 그 폴더와 같거나 그 아래인 가장 깊은 줄.
   * 얕은 줄(rules isShallowDir — 홈·홈 바로 아래)은 아래 폴더를 잇지 않고 정확히 같은 폴더만, 워크스페이스가 붙은 얕은 줄은 폴더로 잇지 않는다
   * (윗폴더 세션이 먼저 보여도 아래 저장소를 삼키지 않게 — U20 고침).
   */
  private pathRow(host: string, root: string, rows = this.allRepos()): RepoRow | null {
    let best: RepoRow | null = null;
    for (const r of rows) {
      if (r.host !== host || !underPath(root, r.path)) continue;
      if (isShallowDir(r.path) && (r.workspace || root !== r.path)) continue;
      if (!best || r.path.length > best.path.length) best = r;
    }
    return best;
  }

  /** 이름이 같고(대소문자 무시) 저장소 줄이 없는, 보관 안 한 직접 만든 프로젝트 id — 여럿이면 가장 최근 것 */
  private emptyManual(name: string): string | null {
    const r = this.db
      .prepare(
        "SELECT id FROM projects p WHERE p.created_by != 'auto' AND p.archived_at IS NULL AND lower(trim(p.name)) = lower(trim(?)) AND NOT EXISTS (SELECT 1 FROM project_repos r WHERE r.project_id = p.id) ORDER BY p.created_at DESC LIMIT 1",
      )
      .get(name) as { id: string } | undefined;
    return r?.id ?? null;
  }

  /** 세션이 속한 프로젝트 id(만들지 않음). 프로젝트에 넣지 않는 세션이면 null */
  projectOf(s: ProjSession): string | null {
    if (!inProjects(s)) return null;
    const root = projectRoot(s.cwd);
    const ws = s.workspace?.trim() || null;
    const top = root ? repoTop(s) : null;
    return this.match(s.host, root, ws, this.allRepos(), top)?.row.project_id ?? null;
  }

  // ── 세션에서 저절로 ─────────────────────────────

  /**
   * 세션 하나를 본다: 프로젝트가 없으면 만들고(워크스페이스면 kind=workspace, 아니면 저장소 폴더로 kind=repo),
   * last_active_at 을 올리고, 보관한 프로젝트에 보관 뒤 시작한 세션이 오면 되살린다. 프로젝트 id(넣지 않는 세션이면 null).
   */
  observe(s: ProjSession, all?: readonly ProjSession[]): string | null {
    if (!inProjects(s)) return null;
    const ws = s.workspace?.trim() || null;
    const root = projectRoot(s.cwd);
    if (!ws && !root) return null;
    // git 맨 위 폴더(relay 가 알려 준 것 — 없으면 예전처럼 세션 폴더). 홈 바로 아래에 clone 한 저장소면 얕다(shallowTop) — 그 줄은 정확히 그 폴더(와 그것을 맨 위로 알려 준 세션)만 잇는다
    const top = root ? repoTop(s) : null;
    const shallowTop = !!top && isShallowDir(top);
    const now = this.now();
    if (root && underHome(top ?? root)) this.noteHomeDir(s, top ?? root, !!top);
    if (top && s.remote !== undefined) this.remotes.learn(s.host, top, s.remote, ms(s.updatedAt) ?? 0);
    const merged = top ? /* 얕은 맨 위 폴더로는 아래 줄을 합치지 않는다 — 아래의 다른 저장소를 삼킬 수 있다 */ [...(shallowTop ? [] : this.joinSplit(s.host, top, now, all)), ...this.joinRemote(s.host, top, now)] : [];
    const rows = this.allRepos();
    const hit = this.match(s.host, root, ws, rows, top);
    let id: string;
    let changed = merged.length > 0;
    if (!hit) {
      // 처음 보는 폴더: 워크스페이스가 있으면 그 이름, 없으면 폴더 이름. 폴더를 모르는 워크스페이스 세션은 묶을 줄이 없어 만들지 않는다.
      // 얕은 폴더(홈·홈 바로 아래 등)는 프로젝트로 만들지 않는다(홈 바로 아래라도 저장소면 만든다) — 세션은 세션 목록에 그대로 있다. 워크스페이스 세션이면 그 워크스페이스의 다른 pane 이 저장소 폴더에서 보일 때 만든다
      // 저장소 맨 위 폴더를 알면(F2-4) 그 폴더로 — 아래 폴더 세션이 먼저 보여도 프로젝트가 갈리지 않게
      if (!root) return null;
      const twin = top ? this.adoptRemote(s.host, top) : null;
      if (!top && isShallowDir(root)) return null;
      const dir = top ?? root;
      // 홈 바로 아래 저장소의 줄에는 워크스페이스를 달지 않는다(pathRow) — 이름도 폴더 이름으로
      const own = shallowTop ? null : ws;
      const name = own ?? (folderName(dir) || dir);
      // 같은 이름으로 직접 만든 빈 프로젝트(폴더 없이 만들고 그 폴더에서 세션을 띄움)가 있으면 거기에 붙인다 — 같은 이름 프로젝트가 둘 생기지 않게(2026-12-17)
      // 그보다 먼저: 다른 기기의 프로젝트에 같은 저장소(원격 주소)가 있으면 그 프로젝트에 붙인다
      const waiting = twin ?? this.emptyManual(name);
      id = waiting ?? this.insert({ name, kind: own ? "workspace" : "repo", by: "auto", at: iso(now) });
      // 워크스페이스는 그 프로젝트의 것일 때만 남긴다 — 다른 이름의 워크스페이스를 달면 그 안의 다른 저장소까지 이 프로젝트로 온다
      this.attach(id, s.host, dir, twin && !this.ownWorkspace(twin, own) ? null : own, now);
      changed = true;
    } else {
      id = hit.row.project_id;
      if (hit.via === "workspace" && root && (top || !isShallowDir(root)) && !this.pathRow(s.host, root, rows) && !(top && this.pathRow(s.host, top, rows)) && !this.userRemoved(id, s.host, top ?? root)) {
        // 같은 워크스페이스의 다른 저장소 — 붙여 둔다(그 저장소의 워크스페이스 없는 세션도 이쪽으로). 얕은 폴더(홈 등)는 붙이지 않는다
        this.attach(id, s.host, top ?? root, shallowTop ? null : ws, now);
        changed = true;
      } else if (hit.via === "path" && isShallowDir(hit.row.path)) {
        // 얕은 줄에는 워크스페이스를 달지 않는다(달면 폴더로 이어지지 않는다 — pathRow)
      } else if (hit.via === "path" && ws && !hit.row.workspace && spans(rows, id, s.host)) {
        // 다른 기기와 함께 묶인 프로젝트: 이 기기의 워크스페이스 이름으로 이름을 바꾸지 않는다. 같은 이름의 워크스페이스만 잇는다
        if (this.ownWorkspace(id, ws) && !rows.some((r) => r.host === s.host && r.workspace === ws)) {
          this.db.prepare("UPDATE project_repos SET workspace = ? WHERE host = ? AND path = ?").run(ws, hit.row.host, hit.row.path);
          changed = true;
        }
      } else if (hit.via === "path" && ws && !hit.row.workspace) {
        // 저장소로 먼저 만든 프로젝트가 워크스페이스 안에서 보임 — 그 워크스페이스로 묶는다(저절로 만든 저장소 프로젝트면 이름·종류도)
        this.db.prepare("UPDATE project_repos SET workspace = ? WHERE host = ? AND path = ?").run(ws, hit.row.host, hit.row.path);
        const p = this.get(id);
        // 사용자가 이름을 고친 프로젝트(이름이 폴더 이름과 다름)는 종류만 바꾼다
        if (p && p.kind === "repo" && p.created_by === "auto") this.db.prepare("UPDATE projects SET kind = 'workspace', name = ? WHERE id = ?").run(p.name === folderName(hit.row.path).slice(0, NAME_MAX) ? ws : p.name, id);
        changed = true;
      }
    }
    if (this.touch(id, s)) changed = true;
    for (const m of merged) if (m !== id) this.d.bus?.publish("projects.updated", { id: m, why: "merge" });
    if (changed) this.d.bus?.publish("projects.updated", { id, why: "session" });
    return id;
  }

  /**
   * 갈린 프로젝트 합치기(F2-4): 같은 호스트에서 저장소 맨 위 폴더(top) 아래 폴더 줄을 가진 「저절로 만든」 프로젝트를 맨 위 프로젝트로.
   *   - 맨 위 줄(host, top)이 있으면 그 프로젝트가 받는 쪽 — 단 저절로 만든 것일 때만(직접 만든 프로젝트는 건드리지 않음).
   *   - 없으면 아래 폴더 프로젝트 중 하나(보관 안 한 것 → 맨 위에 가까운 줄 → 먼저 만든 것)에 맨 위 줄을 붙여 받는 쪽으로
   *     (저절로 만든 저장소 프로젝트의 이름이 아래 폴더 이름 그대로면 맨 위 폴더 이름으로).
   *   - 아래 폴더 줄은 받는 쪽으로 옮긴다(지우지 않음 — 옛 relay 세션도 같은 프로젝트로). 사용자·OTTO 가 손으로 붙인 줄(감사 project.repo.add)은 그대로.
   *     다른 저장소 줄이 남는 프로젝트에서 옮기는 줄은 워크스페이스 칸을 비운다(한 워크스페이스 이름이 두 프로젝트에 걸치지 않게).
   *   - 지금 보이는 세션이 맨 위 폴더 안쪽 폴더를 자기 맨 위 폴더로 알려 주면(안쪽에 따로 clone 한 저장소·submodule) 그 아래 줄은 합치지 않는다.
   *   - 줄이 다 빠진 쪽은 딸린 줄(목표 태그·할 일·맡긴 일·대본·회의록·후보)을 받는 쪽으로 옮기고 보관(지우지 않음).
   * 한 덩이(SAVEPOINT — 이어받기처럼 바깥 트랜잭션 안에서 불려도 된다). 바뀐 프로젝트 id(받는 쪽 먼저), 바뀐 것이 없으면 빈 목록.
   */
  private joinSplit(host: string, top: string, now: number, all?: readonly ProjSession[]): string[] {
    const rows = this.allRepos().filter((r) => r.host === host);
    // 맨 위 폴더 안쪽의 독립 저장소(따로 clone·submodule): 지금 보이는 세션이 그 폴더를 자기 맨 위 폴더로 알려 주면 그 아래 줄은 갈린 것이 아니다
    const inner = new Set<string>();
    // all: 부른 쪽(syncAll·members)이 이미 읽은 세션 목록 — 세션마다 다시 읽으면 cc.sessions()(cc_tokens 모델 집계)가 세션 수만큼 돈다(C1-2)
    for (const o of all ?? this.d.sessions()) {
      if (o.host !== host) continue;
      const t = repoTop(o);
      if (t && t !== top && underPath(t, top)) inner.add(t);
    }
    const subs = rows.filter((r) => r.path !== top && underPath(r.path, top) && ![...inner].some((t) => underPath(r.path, t)));
    if (!subs.length) return [];
    const topRow = rows.find((r) => r.path === top);
    const auto = (id: string) => this.get(id)?.created_by === "auto";
    let target: string;
    let pick: RepoRow | undefined;
    if (topRow) {
      if (!auto(topRow.project_id)) return [];
      target = topRow.project_id;
    } else {
      const key = (r: RepoRow) => {
        const p = this.get(r.project_id)!;
        return { archived: p.archived_at ? 1 : 0, depth: r.path.length, created: p.created_at };
      };
      pick = subs
        .filter((r) => auto(r.project_id) && !this.userAdded(r))
        .map((r) => ({ r, k: key(r) }))
        .sort((a, b) => a.k.archived - b.k.archived || a.k.depth - b.k.depth || a.k.created.localeCompare(b.k.created))[0]?.r;
      if (!pick) return [];
      target = pick.project_id;
    }
    const moving = subs.filter((r) => r.project_id !== target && auto(r.project_id) && !this.userAdded(r));
    if (!moving.length && !pick) return [];
    const sources = [...new Set(moving.map((r) => r.project_id))];
    this.db.exec("SAVEPOINT project_join");
    try {
      if (pick) {
        this.attach(target, host, top, null, now);
        const p = this.get(target)!;
        if (p.kind === "repo" && p.name === folderName(pick.path).slice(0, NAME_MAX)) this.db.prepare("UPDATE projects SET name = ? WHERE id = ?").run((folderName(top) || top).slice(0, NAME_MAX), target);
        this.d.repo.audit("core", "project.repo.top", target, { host, path: top, from: pick.path });
      }
      // 다른 저장소 줄이 남는 프로젝트에서 옮기는 줄은 워크스페이스를 비운다 — 같은 워크스페이스 이름이 두 프로젝트에 걸치면
      // match() 가 옮긴 줄을 먼저 골라 그 워크스페이스의 다른 저장소 세션까지 받는 쪽으로 보낸다(advisor F2-4 고칠 점 1)
      const movingPaths = new Set(moving.map((r) => r.path));
      const keeps = new Set(sources.filter((src) => this.repos(src).some((r) => r.host !== host || !movingPaths.has(r.path))));
      const move = this.db.prepare("UPDATE project_repos SET project_id = ?, added_at = ?, workspace = ? WHERE host = ? AND path = ?");
      for (const r of moving) move.run(target, iso(now), keeps.has(r.project_id) ? null : r.workspace, host, r.path);
      for (const src of sources) {
        if (this.repos(src).length) continue; // 다른 저장소가 남은 프로젝트는 딸린 줄을 그대로 둔다
        const moved = this.moveDependents(src, target);
        const from = this.get(src)!;
        if (!from.archived_at) this.db.prepare("UPDATE projects SET archived_at = ? WHERE id = ?").run(iso(now), src);
        const into = this.get(target)!;
        if ((ms(from.last_active_at) ?? -Infinity) > (ms(into.last_active_at) ?? -Infinity)) this.db.prepare("UPDATE projects SET last_active_at = ? WHERE id = ?").run(from.last_active_at, target);
        this.d.repo.audit("core", "project.merge", src, { into: target, host, path: top, moved });
      }
      this.db.exec("RELEASE project_join");
    } catch (e) {
      this.db.exec("ROLLBACK TO project_join");
      this.db.exec("RELEASE project_join");
      throw e;
    }
    return [target, ...sources];
  }

  // ── 기기를 넘는 묶음(원격 주소) ─────────────────────────────

  /** 이 워크스페이스 이름이 그 프로젝트의 것인가(프로젝트 이름이거나 이미 든 줄의 워크스페이스) */
  private ownWorkspace(id: string, ws: string | null): boolean {
    if (!ws) return false;
    const w = ws.toLowerCase();
    return this.get(id)?.name.trim().toLowerCase() === w || this.repos(id).some((r) => r.workspace?.toLowerCase() === w);
  }

  /**
   * 원격 주소가 같은 다른 기기의 프로젝트 하나. 여럿이면(한 기기에 따로 clone 한 것들) 폴더 이름이 같은 것이 하나일 때만 — 어느 것인지 모르면 null.
   * sameName: 폴더 이름까지 같아야 한다(이 기기에도 같은 주소의 폴더가 이미 있을 때).
   */
  private twin(dir: string, twins: RepoRow[], sameName = false): string | null {
    const one = (rows: RepoRow[]) => {
      const ids = [...new Set(rows.map((r) => r.project_id))];
      return ids.length === 1 ? ids[0]! : null;
    };
    const live = twins.filter((r) => !this.get(r.project_id)?.archived_at);
    const from = live.length ? live : twins;
    return (sameName ? null : one(from)) ?? one(from.filter((r) => folderName(r.path) === folderName(dir)));
  }

  /** 처음 보는 폴더가 붙을 다른 기기의 프로젝트(직접 만든 것도). 이 기기의 같은 주소 폴더가 이미 든 프로젝트·사용자가 뗀 프로젝트는 뺀다 */
  private adoptRemote(host: string, top: string): string | null {
    const others = this.allRepos();
    if (!others.some((r) => r.host !== host)) return null;
    const remote = this.remotes.get(host, top);
    if (!remote) return null;
    const same = others.filter((r) => this.remotes.get(r.host, r.path) === remote);
    const here = new Set(same.filter((r) => r.host === host).map((r) => r.project_id));
    return this.twin(top, same.filter((r) => r.host !== host && !here.has(r.project_id) && !this.userRemoved(r.project_id, host, top)), here.size > 0);
  }

  /**
   * 이미 갈린 프로젝트 합치기: 이 폴더(host, top)와 원격 주소가 같은 다른 기기의 프로젝트가 있으면 하나로. 둘 다 저절로 만든 것이고 보관하지 않은 때만.
   *   - 없어지는 쪽의 폴더가 모두 받는 쪽과 같은 저장소(또는 그 아래)일 때만. 받는 쪽에 다른 저장소가 더 있으면 두 이름이 같을 때만
   *     (이것저것 담은 워크스페이스가 다른 기기의 프로젝트를 삼키지 않게). 아니면 방에서 묶기를 권하기만 한다(joinable).
   *   - 사용자가 손으로 붙인 줄·뗀 폴더·이름을 고친 프로젝트는 없애지 않는다. 합치면 한 기기에 같은 주소의 폴더가 둘이 되는 것(따로 clone)도 합치지 않는다.
   *   - 이름을 고친 쪽, 없으면 먼저 만든 쪽이 받는다. 딸린 줄은 joinSplit 과 같이 옮기고 빈 쪽은 보관.
   */
  private joinRemote(host: string, top: string, now: number): string[] {
    const rows = this.allRepos();
    const mine = rows.find((r) => r.host === host && r.path === top);
    if (!mine || !rows.some((r) => r.host !== host && r.project_id !== mine.project_id)) return [];
    const remote = this.remotes.get(host, top);
    if (!remote) return [];
    const mates = new Set(rows.filter((r) => r.project_id === mine.project_id).map((r) => r.host));
    const other = this.twin(top, rows.filter((r) => !mates.has(r.host) && r.project_id !== mine.project_id && this.remotes.get(r.host, r.path) === remote));
    if (!other) return [];
    const [a, b] = [this.get(mine.project_id)!, this.get(other)!];
    if ([a, b].some((p) => p.created_by !== "auto" || p.archived_at)) return [];
    const of = (id: string) => rows.filter((r) => r.project_id === id);
    // 사용자가 어느 한쪽에서 뗀 폴더가 다른 쪽에 있으면 일부러 가른 것
    if (of(a.id).some((r) => this.userRemoved(b.id, r.host, r.path)) || of(b.id).some((r) => this.userRemoved(a.id, r.host, r.path))) return [];
    const known = (id: string) => of(id).flatMap((r) => { const v = this.remotes.get(r.host, r.path); return v ? [{ ...r, remote: v }] : []; });
    const [ka, kb] = [known(a.id), known(b.id)];
    if (ka.some((x) => kb.some((y) => x.host === y.host && x.remote === y.remote))) return [];
    const order = [a, b].sort((x, y) => Number(this.renamed(y.id)) - Number(this.renamed(x.id)) || x.created_at.localeCompare(y.created_at));
    const gone = (src: ProjectRow, into: ProjectRow) => {
      const [ks, kt] = src === a ? [ka, kb] : [kb, ka];
      const shared = ks.filter((x) => kt.some((y) => y.remote === x.remote));
      const within = (l: typeof ks) => (r: RepoRow) => l.some((x) => x.host === r.host && (isShallowDir(x.path) ? r.path === x.path : underPath(r.path, x.path)));
      const sameName = src.name.trim().toLowerCase() === into.name.trim().toLowerCase();
      const wide = !of(into.id).every(within(kt.filter((y) => ks.some((x) => x.remote === y.remote))));
      return !this.renamed(src.id) && of(src.id).every((r) => !this.userAdded(r) && within(shared)(r)) && (!wide || sameName);
    };
    const [first, second] = [order[0]!, order[1]!];
    const pair = gone(second, first) ? { src: second, into: first } : gone(first, second) ? { src: first, into: second } : null;
    if (!pair) return [];
    this.absorb(pair.src.id, pair.into.id, now, "core", { host, path: top, why: "remote" });
    return [pair.into.id, pair.src.id];
  }

  /** src 의 저장소 줄·딸린 줄을 into 로 옮기고 src 는 보관(지우지 않음). 한 덩이(SAVEPOINT) */
  private absorb(src: string, into: string, now: number, actor: "core" | "me", detail: Record<string, unknown>): void {
    this.db.exec("SAVEPOINT project_absorb");
    try {
      const rows = this.repos(src);
      this.db.prepare("UPDATE project_repos SET project_id = ?, added_at = ? WHERE project_id = ?").run(into, iso(now), src);
      const moved = this.moveDependents(src, into);
      const from = this.get(src)!;
      if (!from.archived_at) this.db.prepare("UPDATE projects SET archived_at = ? WHERE id = ?").run(iso(now), src);
      if ((ms(from.last_active_at) ?? -Infinity) > (ms(this.get(into)!.last_active_at) ?? -Infinity)) this.db.prepare("UPDATE projects SET last_active_at = ? WHERE id = ?").run(from.last_active_at, into);
      // 사용자가 묶은 줄은 손으로 붙인 줄이다 — 저절로 다른 데로 옮기지 않게
      if (actor === "me") for (const r of rows) this.d.repo.audit("me", "project.repo.add", into, { host: r.host, path: r.path, movedFrom: src });
      this.d.repo.audit(actor, "project.merge", src, { into, ...detail, repos: rows.map((r) => ({ host: r.host, path: r.path })), moved });
      this.db.exec("RELEASE project_absorb");
    } catch (e) {
      this.db.exec("ROLLBACK TO project_absorb");
      this.db.exec("RELEASE project_absorb");
      throw e;
    }
  }

  /** 묶을 만한 다른 기기의 프로젝트: 원격 주소가 같거나 이름(프로젝트 이름·폴더 이름)이 같고 기기가 겹치지 않는 것. 두 쪽의 주소를 다 아는데 다르면(fork) 뺀다 */
  joinable(id: string): JoinCandidate[] {
    const rows = this.allRepos();
    const of = (x: string) => rows.filter((r) => r.project_id === x);
    const mine = of(id);
    const p = this.get(id);
    if (!p || p.archived_at || !mine.length || !rows.some((r) => r.host !== mine[0]!.host)) return [];
    const hosts = new Set(mine.map((r) => r.host));
    const remotes = (l: RepoRow[]) => new Set(l.map((r) => this.remotes.get(r.host, r.path)).filter((v): v is string => !!v));
    const mineRemotes = remotes(mine);
    const names = (x: ProjectRow, l: RepoRow[]) => new Set([x.name, ...l.map((r) => folderName(r.path))].map((v) => v.trim().toLowerCase()).filter(Boolean));
    const mineNames = names(p, mine);
    const out: JoinCandidate[] = [];
    for (const o of this.db.prepare("SELECT * FROM projects WHERE archived_at IS NULL AND id != ? ORDER BY last_active_at DESC").all(id) as unknown as ProjectRow[]) {
      const theirs = of(o.id);
      if (!theirs.length || theirs.some((r) => hosts.has(r.host))) continue;
      const rs = remotes(theirs);
      const same = [...rs].some((r) => mineRemotes.has(r));
      if (!same && (![...names(o, theirs)].some((x) => mineNames.has(x)) || (rs.size > 0 && mineRemotes.size > 0))) continue;
      if (theirs.some((r) => this.userRemoved(id, r.host, r.path)) || mine.some((r) => this.userRemoved(o.id, r.host, r.path))) continue;
      out.push({ id: o.id, name: o.name, hosts: [...new Set(theirs.map((r) => r.host))], same: same ? "repo" : "name" });
    }
    return out;
  }

  /** 다른 기기의 프로젝트를 이 프로젝트로 묶기(사용자가 누름 — joinable 에 있는 것만). 되돌리려면 프로젝트 고치기에서 그 폴더를 뗀다 */
  join(id: string, from: string): ProjectRow {
    this.must(id);
    this.must(from);
    if (!this.joinable(id).some((c) => c.id === from)) throw new ProjectError(tr("coreWork.workProjectCannotJoin"), 409);
    this.absorb(from, id, this.now(), "me", { why: "user" });
    this.d.bus?.publish("projects.updated", { id: from, why: "merge" });
    this.d.bus?.publish("projects.updated", { id, why: "merge" });
    return this.get(id)!;
  }

  private audited(id: string, action: string): boolean {
    return !!this.db.prepare("SELECT 1 FROM audit_log WHERE action = ? AND target = ? AND actor = 'me' LIMIT 1").get(action, id);
  }
  /** 사용자가 이름을 고친 프로젝트인가 */
  private renamed(id: string): boolean {
    return this.audited(id, "project.rename");
  }

  private homes(): Set<string> {
    if (this.homeRepos) return this.homeRepos;
    try {
      this.homeRepos = new Set(JSON.parse(this.d.repo.getKv(HOME_REPOS_KEY) || "[]") as string[]);
    } catch {
      this.homeRepos = new Set();
    }
    return this.homeRepos;
  }

  /** 홈 바로 아래 폴더의 세션을 보고 저장소인지 적어 둔다. repoRoot 가 없는 것은 그것을 알려 주는 relay 의 새 소식일 때만 「저장소 아님」 */
  private noteHomeDir(s: ProjSession, dir: string, repo: boolean): void {
    const k = `${s.host}\n${dir}`;
    if (repo) {
      this.plainDirs.delete(k);
      if (this.homes().has(k)) return;
      this.homes().add(k);
      this.d.repo.setKv(HOME_REPOS_KEY, JSON.stringify([...this.homes()]));
    } else if (!s.repoRoot && s.state !== "ended" && (ms(s.updatedAt) ?? 0) >= this.startedAt && this.d.tellsRepo?.(s.host)) this.plainDirs.add(k);
  }

  /** 저장소가 아닌 것이 확실한 얕은 줄인가. 홈 자체와 그 위는 늘 그렇고, 홈 바로 아래는 세션이 알려 준 것 → 이 맥이면 .git 으로 본다. 모르면 false */
  private plainShallow(r: RepoRow): boolean {
    if (!isShallowDir(r.path)) return false;
    if (!underHome(r.path)) return true;
    const k = `${r.host}\n${r.path}`;
    if (this.plainDirs.has(k)) return true;
    if (this.homes().has(k)) return false;
    return !!this.d.isLocal?.(r.host) && (this.d.localIsRepo ?? localIsRepo)(r.path) === false;
  }

  /** 저장소가 아닌 얕은 폴더(홈 등)만 든, 저절로 만든 프로젝트인가. 사용자가 이름을 고쳤거나 되살렸거나 손으로 붙인 폴더가 있으면 아니다 */
  private autoShallow(id: string, all = this.allRepos()): boolean {
    const rows = all.filter((r) => r.project_id === id);
    return rows.length > 0 && this.get(id)?.created_by === "auto" && rows.every((r) => this.plainShallow(r) && !this.userAdded(r)) && !this.renamed(id) && !this.audited(id, "project.unarchive");
  }

  /** 예전에 저절로 생긴 얕은 폴더의 프로젝트를 보관한다(목록에서만 빠진다 — 지우지 않고, 사용자가 되살리면 다시 보관하지 않는다). 홈 바로 아래 폴더는 저장소인지 알게 된 뒤에 정하므로 볼 때마다 살핀다 */
  private retireShallow(): void {
    const all = this.allRepos();
    if (!all.some((r) => isShallowDir(r.path))) return;
    for (const p of this.db.prepare("SELECT id FROM projects WHERE created_by = 'auto' AND archived_at IS NULL").all() as { id: string }[]) {
      if (!this.autoShallow(p.id, all)) continue;
      this.db.prepare("UPDATE projects SET archived_at = ? WHERE id = ?").run(iso(this.now()), p.id);
      this.d.repo.audit("core", "project.archive", p.id, { why: "shallow" });
      this.d.bus?.publish("projects.updated", { id: p.id, why: "archive" });
    }
  }

  /** 사용자·OTTO 가 손으로 붙인 저장소 줄인가(감사 project.repo.add — 저절로 붙은 줄은 감사가 없다) */
  private userAdded(r: RepoRow): boolean {
    return !!this.db
      .prepare("SELECT 1 FROM audit_log WHERE action = 'project.repo.add' AND target = ? AND json_extract(detail, '$.host') = ? AND json_extract(detail, '$.path') = ? LIMIT 1")
      .get(r.project_id, r.host, r.path);
  }

  /** 사용자가 이 프로젝트에서 뗀 폴더인가(그 폴더의 마지막 감사가 떼기) — 같은 워크스페이스 세션이 보여도 도로 붙이지 않는다 */
  private userRemoved(id: string, host: string, dir: string): boolean {
    const a = this.db
      .prepare("SELECT action FROM audit_log WHERE action IN ('project.repo.add', 'project.repo.remove') AND target = ? AND json_extract(detail, '$.host') = ? AND json_extract(detail, '$.path') = ? ORDER BY id DESC LIMIT 1")
      .get(id, host, dir) as { action: string } | undefined;
    return a?.action === "project.repo.remove";
  }

  /**
   * 합칠 때 딸린 줄 옮기기(src → target). 목표 태그는 겹치면 확인한 쪽(suggested=0)을 남기고, 본 표시(plan_tag_seen)는 겹치면 받는 쪽 것.
   * 나머지는 project_id 만 바꾼다(PROJECT_REF_TABLES). 표별 옮긴 줄 수(0 은 뺌)
   */
  private moveDependents(src: string, target: string): Record<string, number> {
    const out: Record<string, number> = {};
    const tags = Number(
      this.db
        .prepare(
          `INSERT INTO project_goal_tags (project_id, goal_id, suggested, created_at) SELECT ?, goal_id, suggested, created_at FROM project_goal_tags WHERE project_id = ?
           ON CONFLICT (project_id, goal_id) DO UPDATE SET suggested = min(project_goal_tags.suggested, excluded.suggested)`,
        )
        .run(target, src).changes,
    );
    if (tags) out.project_goal_tags = tags;
    this.db.prepare("DELETE FROM project_goal_tags WHERE project_id = ?").run(src);
    this.db.prepare("INSERT OR IGNORE INTO plan_tag_seen (project_id, goal_id, at) SELECT ?, goal_id, at FROM plan_tag_seen WHERE project_id = ?").run(target, src);
    this.db.prepare("DELETE FROM plan_tag_seen WHERE project_id = ?").run(src);
    for (const t of PROJECT_REF_TABLES) {
      const n = Number(this.db.prepare(`UPDATE ${t} SET project_id = ? WHERE project_id = ?`).run(target, src).changes);
      if (n) out[t] = n;
    }
    return out;
  }

  /** 지금 보이는 세션 전부를 본다(시작할 때·목록 전에). 세션 키 → 프로젝트 id. all 을 주면 세션 목록을 다시 읽지 않는다 */
  syncAll(all: readonly ProjSession[] = this.d.sessions()): Map<string, string> {
    const out = new Map<string, string>();
    for (const s of all) {
      const id = this.observe(s, all);
      if (id) out.set(`${s.host}/${s.sessionId}`, id);
    }
    this.retireShallow();
    return out;
  }

  /** 버스에 붙는다: cc.session_updated 마다 그 세션을 본다. 떼는 함수를 돌려준다 */
  attachBus(bus: EventBus, lookup: (host: string, sessionId: string) => ProjSession | undefined, log?: (m: string) => void): () => void {
    return bus.subscribe((e) => {
      if (e.type !== "cc.session_updated") return;
      const d = e.data as { host?: string; sessionId?: string };
      if (!d?.host || !d.sessionId) return;
      try {
        const s = lookup(d.host, d.sessionId);
        if (s) this.observe(s);
      } catch (err) {
        log?.(`프로젝트 잇기 실패: ${err instanceof Error ? err.message : String(err)}`);
      }
    });
  }

  /** last_active_at 올리기 + 보관 뒤 시작한 세션이면 되살리기. 되살렸으면 true */
  private touch(id: string, s: ProjSession): boolean {
    const p = this.get(id);
    if (!p) return false;
    const act = activityAt(s);
    if (act !== null && (ms(p.last_active_at) ?? -Infinity) < act) this.db.prepare("UPDATE projects SET last_active_at = ? WHERE id = ?").run(iso(act), id);
    const archived = ms(p.archived_at);
    const started = ms(s.startedAt) ?? act;
    if (archived !== null && started !== null && started > archived && !this.autoShallow(id)) {
      this.db.prepare("UPDATE projects SET archived_at = NULL WHERE id = ?").run(id);
      this.d.repo.audit("core", "project.unarchive", id, { why: "new_session", host: s.host, sessionId: s.sessionId });
      return true;
    }
    return false;
  }

  private insert(o: { name: string; kind: ProjectKind; by: ProjectBy; at: string }): string {
    const id = randomUUID();
    this.db.prepare("INSERT INTO projects (id, name, kind, created_by, created_at) VALUES (?, ?, ?, ?, ?)").run(id, o.name.slice(0, NAME_MAX), o.kind, o.by, o.at);
    return id;
  }

  private attach(id: string, host: string, dir: string, ws: string | null, now: number): void {
    this.db.prepare("INSERT INTO project_repos (project_id, host, path, workspace, added_at) VALUES (?, ?, ?, ?, ?)").run(id, host, dir, ws, iso(now));
  }

  // ── 사용자·OTTO 가 고치기 ─────────────────────────────

  /**
   * 직접 만들기(kind=manual). repos 는 붙일 저장소 — 다른 프로젝트에 붙어 있으면 옮긴다(keepOwned 면 옮기지 않고 건너뛴다).
   * 저장소·목표를 먼저 다 검사하고, 만들기·붙이기는 한 트랜잭션(중간에 실패하면 아무것도 남지 않는다).
   */
  create(o: { name: string; repos?: { host: string; path: string }[]; goalIds?: string[]; by: "user" | "otto"; keepOwned?: boolean }): ProjectRow {
    const name = o.name.trim();
    if (!name) throw new ProjectError(tr("coreWork.workProjectNoName"));
    const repos = (o.repos ?? []).map((r) => this.normRepo(r));
    const goals = (o.goalIds ?? []).map((g) => g.trim());
    if (goals.some((g) => !g)) throw new ProjectError(tr("coreWork.workProjectNoGoalId"));
    for (const g of goals) if (!goalExists(this.db, g)) throw new ProjectError(tr("coreWork.workProjectUnknownGoal", { goal: g }));
    const now = this.now();
    const moved: string[] = [];
    let id: string;
    this.db.exec("BEGIN");
    try {
      id = this.insert({ name, kind: "manual", by: o.by, at: iso(now) });
      for (const r of repos) {
        if (o.keepOwned && this.repoOwner(r.host, r.dir)) continue;
        const m = this.placeRepo(id, r.host, r.dir, null, now);
        if (m) moved.push(m);
      }
      for (const g of goals) this.setGoalTag(id, g, false);
      this.d.repo.audit(o.by === "user" ? "me" : "agent", "project.create", id, { name, repos: repos.length, goals: goals.length, movedFrom: moved });
      this.db.exec("COMMIT");
    } catch (e) {
      this.db.exec("ROLLBACK");
      throw e;
    }
    for (const m of moved) this.d.bus?.publish("projects.updated", { id: m, why: "repo" });
    this.d.bus?.publish("projects.updated", { id, why: "create" });
    return this.get(id)!;
  }

  /** 저장소 줄이 붙은 프로젝트(경로는 저장소 폴더로 다듬어 찾는다). 없거나 경로가 틀리면 null */
  repoOwner(host: string, dir: string): ProjectRow | null {
    const p = projectRoot(dir.trim());
    if (!p) return null;
    const r = this.db.prepare("SELECT project_id FROM project_repos WHERE host = ? AND path = ?").get(host.trim(), p) as { project_id: string } | undefined;
    return r ? this.get(r.project_id) : null;
  }

  /** 붙일 저장소 검사·다듬기(작업 폴더 꼬리 뗌) */
  private normRepo(r: { host: string; path: string }): { host: string; dir: string } {
    const host = r.host.trim();
    const dir = projectRoot(r.path.trim());
    if (!host) throw new ProjectError(tr("coreWork.workProjectNoHost"));
    if (!dir || !path.isAbsolute(dir)) throw new ProjectError(tr("coreWork.workProjectDirNotAbsolute"));
    return { host, dir };
  }

  /** 저장소 줄을 이 프로젝트로(없으면 붙이고, 다른 프로젝트 것이면 옮긴다 — 비게 된 저절로 만든 프로젝트는 보관). 옮겨 온 프로젝트 id */
  private placeRepo(id: string, host: string, dir: string, ws: string | null, now: number): string | null {
    const cur = this.db.prepare("SELECT * FROM project_repos WHERE host = ? AND path = ?").get(host, dir) as RepoRow | undefined;
    if (cur?.project_id === id) return null;
    if (!cur) {
      this.attach(id, host, dir, ws, now);
      return null;
    }
    this.db.prepare("UPDATE project_repos SET project_id = ?, added_at = ? WHERE host = ? AND path = ?").run(id, iso(now), host, dir);
    const from = this.get(cur.project_id);
    if (from && from.created_by === "auto" && !from.archived_at && this.repos(cur.project_id).length === 0) this.db.prepare("UPDATE projects SET archived_at = ? WHERE id = ?").run(iso(now), cur.project_id);
    return cur.project_id;
  }

  private must(id: string): ProjectRow {
    const p = this.get(id);
    if (!p) throw new ProjectError(tr("coreWork.workProjectNotFound"), 404);
    return p;
  }

  rename(id: string, name: string): ProjectRow {
    this.must(id);
    const n = name.trim();
    if (!n) throw new ProjectError(tr("coreWork.workProjectNoName"));
    this.db.prepare("UPDATE projects SET name = ? WHERE id = ?").run(n.slice(0, NAME_MAX), id);
    this.d.repo.audit("me", "project.rename", id, { chars: n.length });
    this.d.bus?.publish("projects.updated", { id, why: "rename" });
    return this.get(id)!;
  }

  /**
   * 저장소 붙이기. 경로는 저장소 폴더로 다듬는다(작업 폴더 꼬리 뗌). 다른 프로젝트에 붙어 있던 저장소는 이 프로젝트로 옮긴다
   * (같은 저장소는 한 프로젝트 — 옮겨 와서 비게 된 저절로 만든 프로젝트는 보관). 옮겨 온 프로젝트 id(없으면 null).
   */
  addRepo(id: string, r: { host: string; path: string; workspace?: string | null }, by: "user" | "otto" = "user"): { movedFrom: string | null } {
    this.must(id);
    const { host, dir } = this.normRepo(r);
    if (this.repoOwner(host, dir)?.id === id) return { movedFrom: null };
    const movedFrom = this.placeRepo(id, host, dir, r.workspace?.trim() || null, this.now());
    this.d.repo.audit(by === "user" ? "me" : "agent", "project.repo.add", id, { host, path: dir, movedFrom });
    this.d.bus?.publish("projects.updated", { id, why: "repo" });
    return { movedFrom };
  }

  /**
   * 프로젝트 수정(방의 「수정」 시트): 이름·폴더를 한 트랜잭션으로 — 하나라도 틀리면 아무것도 바뀌지 않는다.
   * 폴더 바꾸기는 remove + add. 뗀 줄에 워크스페이스가 있으면 새 줄이 이어받는다(그 워크스페이스의 세션이 다른 프로젝트로 갈리지 않게).
   * 다른 프로젝트에 붙어 있던 폴더는 옮겨 온다. 옮겨 온 프로젝트 이름들을 돌려준다.
   */
  edit(id: string, o: { name?: string | undefined; add?: { host: string; path: string }[] | undefined; remove?: { host: string; path: string }[] | undefined }): { movedFrom: string[] } {
    const p = this.must(id);
    const name = o.name?.trim().slice(0, NAME_MAX);
    if (o.name !== undefined && !name) throw new ProjectError(tr("coreWork.workProjectNoName"));
    const add = (o.add ?? []).map((r) => this.normRepo(r));
    const remove = (o.remove ?? []).map((r) => ({ host: r.host.trim(), dir: projectRoot(r.path.trim()) ?? r.path.trim() }));
    const now = this.now();
    const moved: string[] = [];
    this.db.exec("BEGIN");
    try {
      if (name && name !== p.name) {
        this.db.prepare("UPDATE projects SET name = ? WHERE id = ?").run(name, id);
        this.d.repo.audit("me", "project.rename", id, { chars: name.length });
      }
      const mine = this.allRepos().filter((r) => r.project_id === id);
      let ws: string | null = null;
      for (const r of remove) {
        // 다듬으면 같은 폴더면(끝 빗금 등) 떼지 않는다
        if (add.some((a) => a.host === r.host && a.dir === r.dir)) continue;
        const row = mine.find((m) => m.host === r.host && m.path === r.dir);
        if (!row) continue;
        ws ??= row.workspace;
        this.db.prepare("DELETE FROM project_repos WHERE project_id = ? AND host = ? AND path = ?").run(id, r.host, r.dir);
        this.d.repo.audit("me", "project.repo.remove", id, { host: r.host, path: r.dir });
      }
      for (const a of add) {
        if (this.repoOwner(a.host, a.dir)?.id === id) continue;
        const from = this.placeRepo(id, a.host, a.dir, ws, now);
        if (from) moved.push(from);
        this.d.repo.audit("me", "project.repo.add", id, { host: a.host, path: a.dir, movedFrom: from });
      }
      this.db.exec("COMMIT");
    } catch (e) {
      this.db.exec("ROLLBACK");
      throw e;
    }
    for (const m of new Set(moved)) this.d.bus?.publish("projects.updated", { id: m, why: "repo" });
    this.d.bus?.publish("projects.updated", { id, why: "edit" });
    return { movedFrom: [...new Set(moved)].map((m) => this.get(m)?.name ?? m) };
  }

  removeRepo(id: string, host: string, dir: string): boolean {
    this.must(id);
    const p = projectRoot(dir) ?? dir;
    const n = Number(this.db.prepare("DELETE FROM project_repos WHERE project_id = ? AND host = ? AND path = ?").run(id, host, p).changes);
    if (n) {
      this.d.repo.audit("me", "project.repo.remove", id, { host, path: p });
      this.d.bus?.publish("projects.updated", { id, why: "repo" });
    }
    return n > 0;
  }

  /** 목표 태그 넣기·고치기(suggested=false 면 확인한 태그). goal_id 는 goals 표의 것만(v32 — U26) */
  setGoalTag(id: string, goalId: string, suggested: boolean): void {
    this.must(id);
    const g = goalId.trim();
    if (!g) throw new ProjectError(tr("coreWork.workProjectNoGoalId"));
    if (!goalExists(this.db, g)) throw new ProjectError(tr("coreWork.workProjectUnknownGoal", { goal: g }));
    this.db
      .prepare("INSERT INTO project_goal_tags (project_id, goal_id, suggested, created_at) VALUES (?, ?, ?, ?) ON CONFLICT (project_id, goal_id) DO UPDATE SET suggested = excluded.suggested")
      .run(id, g, suggested ? 1 : 0, iso(this.now()));
  }

  /**
   * OTTO 권함 태그(suggested=1)를 넣는다 — 이미 있는 태그(확인한 것 포함)는 건드리지 않는다(U26 권하기).
   * 넣었으면 true. 보관한 프로젝트·없는 목표면 넣지 않는다.
   */
  suggestGoalTag(id: string, goalId: string): boolean {
    const p = this.get(id);
    if (!p || p.archived_at || !goalExists(this.db, goalId)) return false;
    const n = Number(
      this.db.prepare("INSERT INTO project_goal_tags (project_id, goal_id, suggested, created_at) VALUES (?, ?, 1, ?) ON CONFLICT (project_id, goal_id) DO NOTHING").run(id, goalId, iso(this.now())).changes,
    );
    if (n > 0) this.d.bus?.publish("projects.updated", { id, why: "goal_suggested" });
    return n > 0;
  }

  removeGoalTag(id: string, goalId: string): boolean {
    this.must(id);
    return Number(this.db.prepare("DELETE FROM project_goal_tags WHERE project_id = ? AND goal_id = ?").run(id, goalId).changes) > 0;
  }

  archive(id: string, actor: "me" | "agent" = "me"): ProjectRow {
    const p = this.must(id);
    if (!p.archived_at) {
      this.db.prepare("UPDATE projects SET archived_at = ? WHERE id = ?").run(iso(this.now()), id);
      this.d.repo.audit(actor, "project.archive", id, {});
      this.d.bus?.publish("projects.updated", { id, why: "archive" });
    }
    return this.get(id)!;
  }

  unarchive(id: string, actor: "me" | "agent" = "me"): ProjectRow {
    const p = this.must(id);
    if (p.archived_at) {
      this.db.prepare("UPDATE projects SET archived_at = NULL WHERE id = ?").run(id);
      this.d.repo.audit(actor, "project.unarchive", id, { why: "user" });
      this.d.bus?.publish("projects.updated", { id, why: "unarchive" });
    }
    return this.get(id)!;
  }

  // ── 보고판·방 ─────────────────────────────

  /** 프로젝트별 세션(지금 보이는 것 — 저절로 만들기·되살리기를 먼저 돈다) */
  private members(): Map<string, ProjSession[]> {
    // 세션 목록은 한 번만 읽는다(C1-2 — 세션마다 다시 읽어 /api/projects 가 2.4초 걸렸다)
    const all = this.d.sessions();
    const map = this.syncAll(all);
    const out = new Map<string, ProjSession[]>();
    for (const s of all) {
      const id = map.get(`${s.host}/${s.sessionId}`);
      if (!id) continue;
      let l = out.get(id);
      if (!l) out.set(id, (l = []));
      l.push(s);
    }
    return out;
  }

  /** 프로젝트에 속한 지금 세션들(프로젝트에 시키기 — api/projects route) */
  sessionsOf(id: string): ProjSession[] {
    return this.members().get(id) ?? [];
  }

  /** 승인·질문 카드를 기다리는 세션(needs_attention)을 프로젝트별로(아침 브리핑 재료). 없는 프로젝트는 없다 */
  approvalsByProject(): Map<string, ProjSession[]> {
    const out = new Map<string, ProjSession[]>();
    for (const [id, ss] of this.members()) {
      const mine = ss.filter((s) => s.state === "needs_attention");
      if (mine.length) out.set(id, mine);
    }
    return out;
  }

  private peekBrief(id: string): string | null {
    try {
      return this.briefPeek?.(id) ?? null;
    } catch {
      return null;
    }
  }

  private name(s: ProjSession): string {
    return this.d.displayName ? this.d.displayName(s) : sessionDisplayName(s);
  }

  /** DB 줄 + 지금 세션 → 보일 모양(문서는 아직 안 읽음) */
  private view(p: ProjectRow, members: ProjSession[], now: number): ProjectView & { rep: { host: string; dir: string } | null; members: ProjSession[] } {
    const counts: ProjectCounts = { working: 0, waiting: 0, needsYou: 0, done: 0 };
    let approvals = 0;
    let lastAt = ms(p.last_active_at);
    for (const s of members) {
      if (s.state === "working") counts.working++;
      else if (s.state === "waiting_input") counts.waiting++;
      else if (s.state === "needs_attention" || s.state === "error") counts.needsYou++;
      else if ((s.state === "done" || s.state === "ended") && now - (activityAt(s) ?? 0) <= DONE_MS) counts.done++;
      if (s.state === "needs_attention") approvals++;
      const a = activityAt(s);
      if (a !== null && (lastAt === null || a > lastAt)) lastAt = a;
    }
    const byActivity = [...members].sort((a, b) => (activityAt(b) ?? 0) - (activityAt(a) ?? 0));
    const repos = this.repos(p.id);
    const top = byActivity[0];
    const topRoot = top ? projectRoot(top.cwd) : null;
    // 대표 폴더: 가장 최근 세션이 속한 저장소 폴더(상태 문서는 저장소 맨 위에 있다), 없으면 첫 저장소
    const topRepo = top && topRoot ? repos.filter((r) => r.host === top.host && underPath(topRoot, r.path)).sort((a, b) => b.path.length - a.path.length)[0] : undefined;
    // 세션이 없으면 켜진 기기의 폴더 먼저(꺼진 기기의 문서는 읽을 수 없다)
    const first = repos.find((r) => this.d.connected?.(r.host)) ?? repos[0];
    const rep = top && topRoot ? { host: top.host, dir: topRepo?.path ?? topRoot } : first ? { host: first.host, dir: first.path } : null;
    const quietFrom = lastAt ?? ms(p.created_at);
    const folded = approvals === 0 && (quietFrom === null || now - quietFrom > QUIET_MS);
    return {
      id: p.id,
      key: p.id,
      name: p.name,
      kind: p.kind,
      createdBy: p.created_by,
      createdAt: p.created_at,
      lastActiveAt: p.last_active_at,
      lastAt,
      archivedAt: p.archived_at,
      repos,
      goalTags: this.goalTags(p.id),
      summary: p.summary ? { lines: p.summary.split("\n"), at: p.summary_at } : null,
      cwd: top?.cwd ?? rep?.dir ?? null,
      doing: null,
      doingFrom: null,
      brief: this.peekBrief(p.id),
      counts,
      approvals,
      sessions: byActivity.map((s) => ({ host: s.host, sessionId: s.sessionId, name: this.name(s), state: s.state, cwd: s.cwd, ...(s.agent ? { agent: s.agent } : {}) })),
      folded,
      rep,
      members: byActivity,
    };
  }

  /** 문서를 읽어 진행 한 줄·요약(DB)을 채운다 */
  private async fill(v: ReturnType<ProjectsService["view"]>): Promise<ProjectView> {
    const { rep, members, ...out } = v;
    const info = rep && rep.dir.startsWith("/") ? await this.doc(v.id, rep.host, rep.dir) : { doing: null, read: false };
    if (info.read) {
      const p = this.get(v.id);
      out.summary = p?.summary ? { lines: p.summary.split("\n"), at: p.summary_at } : null;
    }
    if (info.doing) return { ...out, doing: info.doing, doingFrom: "current" };
    const withPrompt = members.filter((s) => !!s.lastPrompt?.trim()).sort((a, b) => (ms(b.lastPromptAt) ?? 0) - (ms(a.lastPromptAt) ?? 0))[0];
    return withPrompt ? { ...out, doing: clipDoing(withPrompt.lastPrompt!), doingFrom: "request" } : out;
  }

  /**
   * 보고판: 보관 안 한 프로젝트 — 최근 활동 순. 30일 넘게 조용하면(승인 기다림 없이) quietOver30d 로 뺀다.
   * archived=true 면 보관한 것도 따로 준다(문서는 안 읽음).
   */
  async list(o: { archived?: boolean } = {}): Promise<ProjectBoard> {
    const now = this.now();
    const members = this.members();
    const rows = this.db.prepare("SELECT * FROM projects ORDER BY created_at").all() as unknown as ProjectRow[];
    const live: ReturnType<ProjectsService["view"]>[] = [];
    const quiet: ProjectView[] = [];
    const archived: ProjectView[] = [];
    for (const p of rows) {
      const v = this.view(p, members.get(p.id) ?? [], now);
      if (p.archived_at) {
        if (o.archived) archived.push(strip(v));
        continue;
      }
      const quietFrom = v.lastAt ?? ms(p.created_at);
      if (v.approvals === 0 && quietFrom !== null && now - quietFrom > QUIET_LONG_MS) quiet.push(strip(v));
      else live.push(v);
    }
    const projects = await Promise.all(live.map((v) => this.fill(v)));
    projects.sort((a, b) => (b.lastAt ?? 0) - (a.lastAt ?? 0));
    quiet.sort((a, b) => (b.lastAt ?? 0) - (a.lastAt ?? 0));
    return { now, projects, quietOver30d: quiet, ...(o.archived ? { archived } : {}) };
  }

  /** 프로젝트 대표 폴더의 상태 문서 전체(「지금 상황」 재료 — O-30). 못 읽거나 없으면 null */
  async statusDocText(id: string): Promise<DocText> {
    const p = this.get(id);
    if (!p) return null;
    const v = this.view(p, this.members().get(id) ?? [], this.now());
    if (!v.rep || !v.rep.dir.startsWith("/")) return null;
    const info = await this.doc(id, v.rep.host, v.rep.dir);
    return info.text ?? null;
  }

  /** 목록 한 문장(「지금 상황」 첫 문장, 받아 둔 것만)을 주는 곳 — dispatch 모듈이 붙인다 */
  setBriefPeek(f: ((id: string) => string | null) | null): void {
    this.briefPeek = f;
  }

  /** 프로젝트 방 하나(보관한 것도). 없으면 null */
  async room(idOrName: string): Promise<ProjectView | null> {
    const p0 = this.find(idOrName);
    if (!p0) return null;
    const members = this.members();
    const p = this.get(p0.id)!; // members() 가 되살렸을 수 있다
    const v = await this.fill(this.view(p, members.get(p.id) ?? [], this.now()));
    const joinable = this.joinable(p.id);
    return joinable.length ? { ...v, joinable } : v;
  }

  /**
   * 폴더의 진행 한 줄 + 요약을 DB 에(2분 캐시, 같은 폴더 동시 요청은 한 번만). 문서를 못 읽으면(끊김·실패) DB 요약을 그대로 둔다,
   * 문서가 없다고 답하거나 「## 요약」 칸이 없으면 요약을 비운다.
   */
  private async doc(id: string, host: string, dir: string): Promise<DocInfo> {
    if (!this.d.statusDoc) return { doing: null, read: false };
    const k = `${id}\n${host}\n${dir}`;
    const e = this.docs.get(k);
    if (e && !e.inflight && this.now() - e.at < DOC_TTL_MS) return { doing: e.doing, read: true, text: e.text };
    const entry: DocEntry = e ?? { at: -Infinity, doing: null, text: null, inflight: null };
    entry.inflight ??= this.d
      .statusDoc(host, dir)
      .then((r): DocInfo => {
        if (!r.ok) return { doing: null, read: false };
        const lines = r.doc ? docSummaryLines(r.doc.text) : null;
        this.db.prepare("UPDATE projects SET summary = ?, summary_at = ? WHERE id = ?").run(lines ? lines.join("\n") : null, lines ? r.doc!.mtime : null, id);
        return { doing: r.doc ? doingFromDoc(r.doc.text) : null, read: true, text: r.doc ? { name: path.basename(r.doc.path), text: r.doc.text, mtime: r.doc.mtime } : null };
      })
      .catch((): DocInfo => ({ doing: null, read: false }))
      .then((v) => {
        entry.doing = v.doing;
        entry.text = v.text ?? null;
        entry.at = v.read ? this.now() : -Infinity;
        entry.inflight = null;
        return v;
      });
    this.docs.set(k, entry);
    if (this.docs.size > 200) this.docs.delete(this.docs.keys().next().value!);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<undefined>((r) => (timer = setTimeout(() => r(undefined), this.d.docTimeoutMs ?? 4000)));
    const v = await Promise.race([entry.inflight, late]);
    clearTimeout(timer);
    // 늦으면 이번엔 진행 한 줄 없이(요청으로), 요약은 DB 의 지난 것
    return v ?? { doing: null, read: false };
  }
}

function strip(v: ProjectView & { rep?: unknown; members?: unknown }): ProjectView {
  const { rep: _r, members: _m, ...out } = v;
  return out;
}

const STATE_KO: Record<string, string> = { working: "작업 중", waiting_input: "입력 대기", needs_attention: "승인 기다림", done: "완료", error: "오류", ended: "끝남", unknown: "알 수 없음" }; // i18n-ignore — 모델이 읽는 도구 글(cc_projects)

/** cc_projects 도구 글(모모 formatProjects — 상태는 사실 낱말만, O-30). 24시간 넘게 조용한 프로젝트는 뺀다 */
export function formatProjects(ps: ProjectView[]): string {
  const shown = ps.filter((p) => !p.folded);
  if (!shown.length) return "(최근 24시간 안에 움직인 프로젝트 없음)"; // i18n-ignore — 모델이 읽는 도구 글(cc_projects)
  return shown
    .map((p) => {
      const c = p.counts;
      const counts = [p.approvals && `승인 기다림 ${p.approvals}`, c.working && `작업 중 ${c.working}`, c.waiting && `입력 대기 ${c.waiting}`, c.done && `끝남 ${c.done}`].filter(Boolean).join(" · ") || "세션 없음"; // i18n-ignore — 모델이 읽는 도구 글(cc_projects)
      const doing = p.doing ? `${p.doingFrom === "current" ? "CURRENT.md 진행 중" : "마지막 요청"}: ${p.doing}` : "진행 한 줄 없음"; // i18n-ignore — 모델이 읽는 도구 글(cc_projects)
      const sessions = p.sessions.slice(0, 6).map((s) => `  - ${s.name} [${STATE_KO[s.state] ?? s.state}] — host: ${s.host}, session_id: ${s.sessionId}`);
      const many = new Set(p.repos.map((r) => r.host)).size > 1;
      return [`- ${p.name} (${counts})${many ? ` · 폴더: ${p.repos.map((r) => `${r.host}:${r.path}`).join(", ")}` : p.cwd ? ` · 폴더: ${p.cwd}` : ""}`, `  ${doing}`, ...sessions, ...(p.sessions.length > 6 ? [`  - …외 ${p.sessions.length - 6}개`] : [])].join("\n"); // i18n-ignore — 모델이 읽는 도구 글(cc_projects)
    })
    .join("\n");
}
