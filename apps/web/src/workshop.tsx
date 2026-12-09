// 작업실 탭 조립(U41 — docs/migration.md §7): 주소 → 칸(workshopPane), 가운데 화면(WorkshopScreen), 옆 목록(WorkshopList).
// 모모 App 의 코드 공간(#/cc·#/sessions/…)과 맡긴 일 공간(#/tasks)을 작업실 탭 한 곳에 모았다:
//   #/workshop/session/<호스트>/<세션>(/docs/…) 세션 화면(cc-screen/screen.tsx CcScreen → session-view) · #/workshop/sessions 세션 첫 자리
//   (넓은 화면은 가장 오래 밀린 일의 세션을 바로 연다 — cc-start, 폰은 세션 목록이 화면 전체) · #/workshop/approvals 승인함 ·
//   #/workshop/usage 사용량 · #/workshop/drafts(/<id>) 아티팩트 · #/workshop/aside(…) 맡긴 일(U34 tasks-view).
//   #/workshop/projects(작업실 첫 화면)는 프로젝트 목록, #/workshop/projects/<id> 는 프로젝트 방(U42b — projects/projects-view.tsx).
// 옆 목록(넓은 화면 side-nav · 폰 목록 시트)은 프로젝트 목록·방·모르는 주소에서 프로젝트 목록(넓은 화면은 왼쪽에 늘 — docs/frame.md 회의 2),
// 세션 칸에서는 세션 목록(cc-screen/cc-list.tsx — 모모 NOTES 23행: 맨 위 「진행 중」 강조 묶음 + 프로젝트별 묶음 — 세션 사이를 오가려고 그대로 둠),
// 맡긴 일 화면에서는 맡긴 일 목록(TaskList).
// 자료(세션·호스트·터미널·기다리는 승인)는 App 이 읽어 둔 것을 받는다.
import type { ReactNode } from "react";
import type { Approval, CcHost, CcSession } from "./api.ts";
import { CcScreen } from "./cc-screen/screen.tsx";
import { CcList } from "./cc-screen/cc-list.tsx";
import { useKeepScroll } from "./keep-scroll.ts";
import type { Route } from "./nav.ts";
import type { HostShells } from "./sessions.tsx";
import type { ProjectBoard } from "./projects/projects-api.ts";
import { ProjectListView, ProjectRoom } from "./projects/projects-view.tsx";
import { TaskList, TasksSpace, type TaskListData } from "./tasks-view.tsx";
import { tasksRoute, type TasksRoute } from "./tasks-nav.ts";
import "./cc-screen/cc-screen.css";
import "./tasks.css";
import "./workshop-list.css";

/** 작업실 안 칸 */
export type WorkshopPane =
  | { kind: "projects" }
  /** 프로젝트 방(U42b) */
  | { kind: "project"; id: string }
  | { kind: "sessions" }
  | { kind: "approvals" }
  | { kind: "usage" }
  | { kind: "drafts"; draft: string | null }
  | { kind: "aside"; route: TasksRoute }
  | { kind: "session"; host: string; sessionId: string; doc?: string }
  /** 모르는 하위 주소 — 프로젝트 목록 자리로 그린다 */
  | { kind: "unknown" };

/** 주소 → 작업실 칸(작업실이 아니면 null) */
export function workshopPane(r: Route): WorkshopPane | null {
  if (r.view === "session") return { kind: "session", host: r.host, sessionId: r.sessionId, ...(r.doc !== undefined ? { doc: r.doc } : {}) };
  if (r.view !== "tab" || r.tab !== "workshop") return null;
  const [a, b] = r.path;
  const one = r.path.length === 1;
  if (a === "projects" && one) return { kind: "projects" };
  if (a === "projects" && r.path.length === 2 && b) return { kind: "project", id: b };
  if (a === "sessions" && one) return { kind: "sessions" };
  if (a === "approvals" && one) return { kind: "approvals" };
  if (a === "usage" && one) return { kind: "usage" };
  if (a === "drafts" && (one || (r.path.length === 2 && /^[a-z0-9]{6,32}$/.test(b!)))) return { kind: "drafts", draft: one ? null : b! };
  const t = tasksRoute(r.path);
  if (t) return { kind: "aside", route: t };
  return { kind: "unknown" };
}

/** 세션 화면이 그리는 칸(CcScreen 이 맡음). 프로젝트 목록·맡긴 일·모르는 주소는 아님 */
const CC_PANES = new Set<WorkshopPane["kind"]>(["sessions", "approvals", "usage", "drafts", "session"]);

/** 앱 머리줄(「작업실」 ‹ 뒤로)을 그리지 않는 칸: 세션 화면은 제 머리(‹ 뒤로 · 이름)가 있고, 넓은 화면 코드 칸은 세션 머리가 맨 위(모모 12-01) */
export function workshopBare(p: WorkshopPane | null, wide: boolean): boolean {
  if (!p) return false;
  if (p.kind === "session") return true;
  return wide && CC_PANES.has(p.kind);
}

/** App 이 읽어 둔 작업실 자료 */
export interface WorkshopData {
  sessions: CcSession[];
  hosts: CcHost[];
  shells: HostShells[];
  /** 기다리는 승인 전부 */
  pending: Approval[];
  /** 세션 키 → 기다리는 승인·질문 수 */
  pendingBySession: Map<string, number>;
  /** 세션 목록을 한 번이라도 받았나 */
  loaded: boolean;
  dockShell: { host: string; shellId: string } | null;
  /** 오류 난 세션 있음(목록 머리 빨간 점) */
  ccDot?: boolean;
  /** 프로젝트 보고판(U42b — 보관 포함. 없으면 아직 못 읽음) */
  board?: ProjectBoard | null;
  /** 프로젝트 방을 다시 읽게 하는 신호 */
  projectsKey?: number;
}

export interface WorkshopActions {
  onNewSession: () => void;
  onRefresh: () => Promise<void>;
  onReload: () => void;
  onOpenShell: (host: string, shellId: string, fromSession?: string) => void;
  onKillShell: (host: string, shellId: string) => void;
  onApprovalChange: () => void;
  onError: (e: unknown) => void;
  /** 새 프로젝트 시트(U42b) */
  onCreateProject?: () => void;
  /** 프로젝트 보고판 다시 읽기 */
  onReloadProjects?: () => void;
}

/** 세션 목록(넓은 화면 옆 목록 · 폰 목록 시트 · 폰 세션 첫 자리 화면 전체) */
export function WorkshopList({ pane, data, now, page = false, act }: { pane: WorkshopPane | null; data: WorkshopData; now: number; page?: boolean; act: WorkshopActions }) {
  const ccPending = data.pending.filter((a) => a.source === "cc" && a.status === "pending");
  const current = pane?.kind === "session" ? `${pane.host}/${pane.sessionId}` : null;
  const listPane = pane && pane.kind !== "session" && pane.kind !== "sessions" && pane.kind !== "projects" && pane.kind !== "project" && pane.kind !== "unknown" ? pane.kind : null;
  return (
    <CcList
      sessions={data.sessions}
      hosts={data.hosts}
      shells={data.shells}
      pending={ccPending}
      pendingBySession={data.pendingBySession}
      ccApprovals={ccPending.length}
      loaded={data.loaded}
      now={now}
      current={current}
      pane={listPane}
      ccDot={!!data.ccDot}
      dockShell={data.dockShell}
      page={page}
      onNewSession={act.onNewSession}
      onRefresh={act.onRefresh}
      onReload={act.onReload}
      onOpenShell={(h, id) => act.onOpenShell(h, id)}
      onKillShell={act.onKillShell}
      onError={act.onError}
    />
  );
}

const noop = () => {};

/** 폰 세션 첫 자리·프로젝트 목록 자리: 세션 목록이 화면 전체(스크롤 자리를 지킨다 — 모모 리디자인 7) */
function ListPage({ children }: { children: ReactNode }) {
  const ref = useKeepScroll<HTMLDivElement>("workshop-list-page");
  return (
    <div className="ccs">
      <div className="ccs-page ccs-listpage" ref={ref}>
        {children}
      </div>
    </div>
  );
}

/** 프로젝트 목록을 옆에 두는 칸(목록·방·모르는 주소) */
export const projectPaneKind = (p: WorkshopPane | null): boolean => !!p && (p.kind === "projects" || p.kind === "project" || p.kind === "unknown");

/** 옆 목록 안(넓은 화면 side-nav · 폰 목록 시트): 프로젝트 칸이면 프로젝트 목록, 맡긴 일 화면이면 맡긴 일 목록, 아니면 세션 목록 */
export function workshopSideList(o: { pane: WorkshopPane | null; data: WorkshopData; now: number; act: WorkshopActions; tasks: { data: TaskListData | null; reload: () => void } }): ReactNode {
  if (projectPaneKind(o.pane))
    return (
      <ProjectListView
        board={o.data.board ?? null}
        now={o.now}
        current={o.pane?.kind === "project" ? o.pane.id : null}
        compact
        {...(o.act.onCreateProject ? { onCreate: o.act.onCreateProject } : {})}
      />
    );
  if (o.pane?.kind === "aside") return <TaskList data={o.tasks.data} current={o.pane.route} now={o.now} onReload={o.tasks.reload} />;
  return <WorkshopList pane={o.pane} data={o.data} now={o.now} act={o.act} />;
}

/** 작업실 가운데 화면 */
export function WorkshopScreen({
  pane,
  wide,
  data,
  now,
  refreshKey,
  ocKey = 0,
  draftsKey = 0,
  tasks,
  tasksKey = 0,
  onBack,
  act,
}: {
  pane: WorkshopPane;
  wide: boolean;
  data: WorkshopData;
  now: number;
  refreshKey: number;
  ocKey?: number;
  draftsKey?: number;
  tasks: { data: TaskListData | null; reload: () => void };
  tasksKey?: number;
  onBack: () => void;
  act: WorkshopActions;
}) {
  // 작업실 첫 화면·모르는 주소: 프로젝트 목록이 화면 전체(U42b)
  if (pane.kind === "projects" || pane.kind === "unknown")
    return (
      <ListPage>
        <ProjectListView board={data.board ?? null} now={now} {...(act.onCreateProject ? { onCreate: act.onCreateProject } : {})} />
      </ListPage>
    );
  if (pane.kind === "project")
    return (
      <ListPage>
        <ProjectRoom id={pane.id} now={now} hosts={data.hosts.filter((h) => h.connected)} signal={data.projectsKey ?? 0} onReloadList={act.onReloadProjects ?? noop} onError={act.onError} />
      </ListPage>
    );
  // 세션 첫 자리: 세션 목록이 화면 전체(넓은 화면도 — 옆 목록 칸은 없앴다, docs/design.md §4.3)
  if (pane.kind === "sessions")
    return (
      <ListPage>
        <nav className="snav snav--workshop snav--page" aria-label="작업실 목록">
          <div className="snav__scroll">
            <WorkshopList pane={pane} data={data} now={now} page act={act} />
          </div>
        </nav>
      </ListPage>
    );
  if (pane.kind === "aside")
    return <TasksSpace route={pane.route} list={tasks.data} wide={wide} signal={tasksKey} now={now} onListChanged={tasks.reload} onError={act.onError} />;
  const ccPane = pane.kind === "session" ? "sessions" : pane.kind;
  return (
    <CcScreen
      sessions={data.sessions}
      hosts={data.hosts}
      shells={data.shells}
      pending={data.pending}
      pendingBySession={data.pendingBySession}
      pane={ccPane}
      draft={pane.kind === "drafts" ? pane.draft : null}
      draftsKey={draftsKey}
      loaded={data.loaded}
      selected={pane.kind === "session" ? { host: pane.host, sessionId: pane.sessionId, ...(pane.doc !== undefined ? { doc: pane.doc } : {}) } : null}
      wide={wide}
      now={now}
      refreshKey={refreshKey}
      ocKey={ocKey}
      dockShell={data.dockShell}
      onNewSession={act.onNewSession}
      onOpenShell={act.onOpenShell}
      onKillShell={act.onKillShell}
      onApprovalChange={act.onApprovalChange}
      onReload={act.onReload}
      onBack={onBack}
      onError={act.onError}
    />
  );
}
