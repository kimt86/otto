// 작업실 탭 조립(U41 — docs/migration.md §7): 주소 → 칸(workshopPane), 가운데 화면(WorkshopScreen), 옆 목록(WorkshopList).
// 모모 App 의 코드 공간(#/cc·#/sessions/…)과 맡긴 일 공간(#/tasks)을 작업실 탭 한 곳에 모았다:
//   #/workshop/session/<호스트>/<세션>(/docs/…) 세션 화면(cc-screen/screen.tsx CcScreen → session-view) · #/workshop/sessions 세션 첫 자리
//   (넓은 화면은 가장 오래 밀린 일의 세션을 바로 연다 — cc-start, 폰은 세션 목록이 화면 전체) · #/workshop/approvals 승인함 ·
//   #/workshop/usage 사용량 · #/workshop/drafts(/<id>) 자료실. 맡긴 일(Aside)은 O-31 부터 아래 자리 「심부름」(#/errands — errands.tsx).
//   #/workshop/projects(작업실 첫 화면)는 작업실 목록(projects/workshop-list.tsx), #/workshop/projects/<id> 는 프로젝트 방(projects/room.tsx) — docs/design.md §5.4.
// 세션 화면은 종이 판(design Stage tone="paper" — 테마를 따른다)에 놓는다. 넓은 화면 프로젝트 이름 목록은 목차 단(shell/contents-column.tsx)이 맡는다.
// 자료(세션·호스트·터미널·기다리는 승인)는 App 이 읽어 둔 것을 받는다.
import type { ReactNode } from "react";
import type { Approval, CcHost, CcSession } from "./api.ts";
import { CcScreen } from "./cc-screen/screen.tsx";
import { CcList } from "./cc-screen/cc-list.tsx";
import type { Route } from "./nav.ts";
import type { HostShells } from "./sessions.tsx";
import type { ProjectBoard } from "./projects/projects-api.ts";
import { ProjectList } from "./projects/workshop-list.tsx";
import { ProjectRoom } from "./projects/room.tsx";
import { SessionsPage } from "./projects/sessions-page.tsx";
import { Stage } from "./design/index.ts";
import { AgentPaneScreen } from "./cc-screen/agent-pane.tsx";
import { t } from "./i18n.ts";
import "./cc-screen/cc-screen.css";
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
  | { kind: "session"; host: string; sessionId: string; file?: string; line?: number }
  /** 다른 회사 에이전트 칸의 화면 보기(O-55) — #/workshop/agent/<호스트>/<칸> */
  | { kind: "agent"; host: string; pane: string }
  /** 모르는 하위 주소 — 프로젝트 목록 자리로 그린다 */
  | { kind: "unknown" };

/** 주소 → 작업실 칸(작업실이 아니면 null) */
export function workshopPane(r: Route): WorkshopPane | null {
  if (r.view === "session") return { kind: "session", host: r.host, sessionId: r.sessionId, ...(r.file !== undefined ? { file: r.file } : {}), ...(r.line !== undefined ? { line: r.line } : {}) };
  if (r.view !== "tab" || r.tab !== "workshop") return null;
  const [a, b] = r.path;
  const one = r.path.length === 1;
  if (a === "projects" && one) return { kind: "projects" };
  if (a === "projects" && r.path.length === 2 && b) return { kind: "project", id: b };
  if (a === "sessions" && one) return { kind: "sessions" };
  if (a === "approvals" && one) return { kind: "approvals" };
  if (a === "usage" && one) return { kind: "usage" };
  if (a === "agent" && r.path.length === 3 && b && r.path[2]) return { kind: "agent", host: b, pane: r.path[2] };
  if (a === "drafts" && (one || (r.path.length === 2 && /^[a-z0-9]{6,32}$/.test(b!)))) return { kind: "drafts", draft: one ? null : b! };
  return { kind: "unknown" };
}

/** 세션 화면이 그리는 칸(CcScreen 이 맡음). 프로젝트 목록·맡긴 일·모르는 주소는 아님 */
const CC_PANES = new Set<WorkshopPane["kind"]>(["sessions", "approvals", "usage", "drafts", "session"]);

/** 앱 머리줄(「작업실」 ‹ 뒤로)을 그리지 않는 칸: 세션 화면은 제 머리(‹ 뒤로 · 이름)가 있고, 넓은 화면 코드 칸은 세션 머리가 맨 위(모모 12-01) */
export function workshopBare(p: WorkshopPane | null, wide: boolean): boolean {
  if (!p) return false;
  if (p.kind === "session" || p.kind === "agent") return true;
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
  /** 프로젝트 방의 「+ 새 세션」 — 그 방 저장소(맥·폴더)를 미리 고른 새 세션 시트. at 이 null 이면 평소처럼 */
  onNewSessionAt?: (at: { host: string; path: string } | null) => void;
  /** 새 프로젝트 시트(U42b) */
  onCreateProject?: () => void;
  /** 프로젝트 보고판 다시 읽기 */
  onReloadProjects?: () => void;
}

/** 세션 목록(넓은 화면 옆 목록 · 폰 목록 시트 · 폰 세션 첫 자리 화면 전체) */
export function WorkshopList({ pane, data, now, page = false, act }: { pane: WorkshopPane | null; data: WorkshopData; now: number; page?: boolean; act: WorkshopActions }) {
  const ccPending = data.pending.filter((a) => a.source === "cc" && a.status === "pending");
  const current = pane?.kind === "session" ? `${pane.host}/${pane.sessionId}` : null;
  const listPane = pane && pane.kind !== "session" && pane.kind !== "agent" && pane.kind !== "sessions" && pane.kind !== "projects" && pane.kind !== "project" && pane.kind !== "unknown" ? pane.kind : null;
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

/** 작업실 지면 한 장(목록·방): 폰 좌우 24, 읽는 폭 640, 아래 데스크 여백. 스크롤은 본문 단(shell-main)이 맡는다 */
function WsPage({ room = false, children }: { room?: boolean; children: ReactNode }) {
  return <div className={`ws-page${room ? " ws-page--room" : ""}`}>{children}</div>;
}

/** 작업실 가운데 화면 */
export function WorkshopScreen({
  pane,
  wide,
  data,
  now,
  refreshKey,
  draftsKey = 0,
  onBack,
  act,
}: {
  pane: WorkshopPane;
  wide: boolean;
  data: WorkshopData;
  now: number;
  refreshKey: number;
  draftsKey?: number;
  onBack: () => void;
  act: WorkshopActions;
}) {
  // 작업실 첫 화면·모르는 주소: 프로젝트 목록이 화면 전체(U42b)
  if (pane.kind === "projects" || pane.kind === "unknown")
    return (
      <WsPage>
        <ProjectList
          board={data.board ?? null}
          now={now}
          {...(act.onCreateProject ? { onCreate: act.onCreateProject } : {})}
          {...(act.onReloadProjects ? { onReload: act.onReloadProjects } : {})}
          onError={act.onError}
        />
      </WsPage>
    );
  if (pane.kind === "project")
    return (
      <WsPage room>
        <ProjectRoom id={pane.id} now={now} hosts={data.hosts.filter((h) => h.connected)} signal={data.projectsKey ?? 0} onReloadList={act.onReloadProjects ?? noop}
          onError={act.onError}
          {...(act.onNewSessionAt ? { onNewSession: act.onNewSessionAt } : {})}
        />
      </WsPage>
    );
  // 세션 첫 자리: 세션 목록이 화면 전체(넓은 화면도 — 옆 목록 칸은 없앴다, docs/design.md §4.3)
  if (pane.kind === "sessions")
    return (
      <WsPage>
        <SessionsPage
          sessions={data.sessions}
          hosts={data.hosts}
          pending={data.pending}
          pendingBySession={data.pendingBySession}
          loaded={data.loaded}
          now={now}
          onNewSession={act.onNewSession}
          onRefresh={act.onRefresh}
          onReload={act.onReload}
          onError={act.onError}
        />
      </WsPage>
    );
  // 다른 회사 에이전트 칸: Claude 전용 탭(대화·승인·모델) 없이 화면 보기만, 세션 화면과 같은 종이 판
  if (pane.kind === "agent")
    return (
      <Stage tone="paper" className="ws-stage" label={t("workshop.workshopStageLabel")}>
        <WsPage>
          <AgentPaneScreen key={`${pane.host}/${pane.pane}`} host={pane.host} pane={pane.pane} onBack={onBack} onError={act.onError} />
        </WsPage>
      </Stage>
    );
  const ccPane = pane.kind === "session" ? "sessions" : pane.kind;
  const screen = (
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
      selected={pane.kind === "session" ? { host: pane.host, sessionId: pane.sessionId, ...(pane.file !== undefined ? { file: pane.file } : {}), ...(pane.line !== undefined ? { line: pane.line } : {}) } : null}
      wide={wide}
      now={now}
      refreshKey={refreshKey}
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
  // 세션 화면은 종이 판(Stage tone="paper" — 테마를 따른다. 2026-12-10 「세션 화면이 다크모드로 나와」로 늘 어두운 판을 걷음). 승인함·사용량·자료실 칸은 종이 지면(좌우 24 — 목록·방과 같은 지면)
  if (pane.kind !== "session") return <WsPage>{screen}</WsPage>;
  return (
    <Stage tone="paper" className="ws-stage" label={t("workshop.workshopStageLabel")}>
      {screen}
    </Stage>
  );
}
