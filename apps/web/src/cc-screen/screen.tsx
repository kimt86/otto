// Claude Code 메뉴 화면(리디자인 S2b — 설계서 §5.1~§5.5, 대조조사 §4, 계획 D3). OTTO 화면과 따로 만든 것.
// 첫 화면 #/workshop/sessions(2026-12-01 — 예전 문장 + 세션 줄 첫 화면은 「무쓸모」로 없앰): 폰은 App 이 세션 목록(cc-list.tsx)을 화면 전체로 그린다.
// 넓은 화면은 왼쪽에 같은 목록이 있으니, 여기서는 가장 오래 밀린 할 일의 세션(없으면 가장 최근 세션)을 바로 연다(CcStart).
// 넓은 화면(≥900px): 세션 화면·승인함·사용량·자료실에서는 세션 목록이 앱 왼쪽 목록(side-nav.tsx). 세션 화면은 ≥1100px 에서 오른쪽 패널까지.
// 좁은 화면: #/workshop/sessions 첫 화면 → 세션 화면(#/workshop/session/<호스트>/<세션>) 단계 이동, ‹ 뒤로. 승인함·사용량·자료실는 위 칸 막대(CcNav)로 오간다.
// (팀장·작업 카드는 10-28 팀장 체계 코드와 함께 없앰.)
// 데이터: 세션 목록·호스트·터미널·기다리는 승인은 App 이 읽어 둔 것(/api/cc/sessions 등), 세션 화면은 use-session.ts.
import { useEffect, useState } from "react";
import { api, AuthError, type Approval, type CcHost, type CcSession } from "../api.ts";
import type { HostShells } from "../sessions.tsx";
import { toast } from "../ui/index.ts";
import { t } from "../i18n.ts";
import { ApprovalsPane } from "./approvals-pane.tsx";
import { CcStart } from "./cc-start.tsx";
import { useCcLayout, type CcLayout } from "./layout.ts";
import { SessionView } from "./session-view.tsx";
import { CcNav } from "./toolbar.tsx";
import { UsagePane } from "./usage.tsx";
import { DraftsPane } from "./drafts.tsx";
import "./cc-screen.css";

/** 새로고침(계약 8) 결과 한 줄 */
export function refreshMessage(r: { ok: boolean; hosts?: { host: string; ok: boolean; error?: string }[] }): { title: string; body?: string; tone: "success" | "info" | "warn" } {
  const hosts = r.hosts ?? [];
  const ok = hosts.filter((h) => h.ok).length;
  const bad = hosts.filter((h) => !h.ok);
  if (!hosts.length) return r.ok ? { title: t("session.screenRefreshed"), tone: "success" } : { title: t("session.screenNoHosts"), tone: "info" };
  if (!bad.length) return { title: t("session.screenRefreshedHosts", { count: ok }), tone: "success" };
  return { title: ok ? t("session.screenRefreshedHosts", { count: ok }) : t("session.screenRefreshFailed"), body: bad.map((h) => `${h.host}: ${h.error ?? t("session.screenFailed")}`).join(", "), tone: "warn" };
}

export function CcScreen({
  sessions,
  hosts,
  shells,
  pending,
  pendingBySession,
  pane = "sessions",
  draft,
  draftsKey,
  loaded = true,
  selected,
  wide,
  layout: forced,
  now,
  refreshKey,
  dockShell,
  onNewSession,
  onOpenShell,
  onKillShell,
  onApprovalChange,
  onReload,
  onBack,
  onNavHidden,
  onError,
}: {
  sessions: CcSession[];
  hosts: CcHost[];
  shells: HostShells[];
  /** 기다리는 승인 전부(승인함·배너는 Claude Code 것만 센다) */
  pending: Approval[];
  /** 세션 키 → 기다리는 승인·질문 수 */
  pendingBySession: Map<string, number>;
  /** Claude Code 메뉴 안 칸: 세션(#/workshop/sessions) · 승인함(#/workshop/approvals) */
  pane?: "sessions" | "approvals" | "usage" | "drafts";
  /** 시안 칸에서 연 시안 id(#/workshop/drafts/<id>) */
  draft?: string | null;
  /** 새 시안·새 판(drafts.updated)마다 바뀐다 */
  draftsKey?: number;
  /** 세션 목록을 한 번이라도 받았나 */
  loaded?: boolean;
  /** 연 세션(없으면 개요·승인함) */
  selected: { host: string; sessionId: string; file?: string; line?: number } | null;
  /** 넓은 화면(≥900px): 목록과 오른쪽을 나란히 */
  wide: boolean;
  /** 배치를 정해 줄 때(시험). 없으면 창 폭으로 */
  layout?: CcLayout;
  now: number;
  refreshKey: number;
  dockShell: { host: string; shellId: string } | null;
  onNewSession: () => void;
  /** 터미널 창. fromSession: 그 세션 폴더에서 새로 열 때 */
  onOpenShell: (host: string, shellId: string, fromSession?: string) => void;
  onKillShell: (host: string, shellId: string) => void;
  /** 승인 카드를 결정했을 때(기다리는 승인 다시 읽기) */
  onApprovalChange?: () => void;
  /** 세션 목록 다시 읽기(새로고침·종료·지우기 뒤) */
  onReload?: () => void;
  /** 좁은 화면 세션 화면의 ‹ 뒤로 */
  onBack: () => void;
  /** 넓은 화면 문서 탭이 앱 사이드바를 접었나(접으면 세로 탭) — 이 화면을 떠나면 false */
  onNavHidden?: (hidden: boolean) => void;
  onError: (e: unknown) => void;
}) {
  const auto = useCcLayout(wide ? "wide" : "narrow");
  const layout = forced ?? auto;
  const reload = onReload ?? (() => {});
  const current = selected ? `${selected.host}/${selected.sessionId}` : null;
  // 예전엔 넓은 화면 파일 탭에서 앱 사이드바를 접었다(A안 범위 8). 11-26 부터 파일 탭은 오른쪽 패널 안이라 접지 않는다
  useEffect(() => {
    onNavHidden?.(false);
  }, [onNavHidden]);
  const ccPending = pending.filter((a) => a.source === "cc" && a.status === "pending");

  const refresh = async () => {
    try {
      const r = await api.ccRefresh();
      const m = refreshMessage(r);
      toast(m.title, { tone: m.tone, ...(m.body ? { body: m.body } : {}), timeout: m.body ? 6000 : 2500 });
      setTimeout(reload, 1000);
    } catch (e) {
      if (e instanceof AuthError) onError(e);
      else toast(t("session.screenRefreshFailed"), { tone: "error", body: e instanceof Error ? e.message : String(e) });
    }
  };

  const main = selected ? (
    <SessionView
      key={current}
      host={selected.host}
      sessionId={selected.sessionId}
      filePath={selected.file}
      fileLine={selected.line}
      refreshKey={refreshKey}
      layout={layout}
      back={!wide}
      showHost={hosts.length > 1}
      sessions={sessions}
      hosts={hosts}
      loaded={loaded}
      pendingBySession={pendingBySession}
      pending={pending}
      onApprovalChange={onApprovalChange}
      onBack={onBack}
      onPopOutShell={(shellId) => onOpenShell(selected.host, shellId, shellId === "new" ? selected.sessionId : undefined)}
      onReload={reload}
      onError={onError}
    />
  ) : pane === "drafts" ? (
    <div className="ccs-page">
      <CcNav pane="drafts" approvals={ccPending.length} />
      <DraftsPane draftId={draft ?? null} refreshKey={draftsKey ?? 0} now={now} onError={onError} />
    </div>
  ) : pane === "usage" ? (
    <div className="ccs-page">
      <CcNav pane="usage" approvals={ccPending.length} />
      <UsagePane refreshKey={refreshKey} now={now} onError={onError} />
    </div>
  ) : pane === "approvals" ? (
    <div className="ccs-page">
      <ApprovalsPane nav pending={ccPending} now={now} refreshKey={refreshKey} onChange={onApprovalChange ?? (() => {})} onError={onError} />
    </div>
  ) : (
    <div className="ccs-page">
      <CcStart sessions={sessions} pending={ccPending} pendingBySession={pendingBySession} hosts={hosts} loaded={loaded} now={now} onNewSession={onNewSession} />
    </div>
  );

  return (
    <div className={`ccs${wide ? " ccs--wide" : ""}${selected ? " ccs--open" : ""}`}>
      {main}
    </div>
  );
}
