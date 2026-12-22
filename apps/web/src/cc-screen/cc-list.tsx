// 코드 세션 목록(2026-12-01 시안 2 「할 일 줄」 — 「코드 첫 화면은 무쓸모, 세션 화면을 주로 쓴다. 내가 뭘 했고 세션은 뭘 하는지,
// 내 답을 기다리는지, 다음 작업 추천을 항상 잘 보이게」). 넓은 화면은 왼쪽 목록(side-nav.tsx), 폰은 코드 탭 첫 화면 그대로(page).
//   맨 위 「진행 중」 강조 묶음(12-04, 아래 설명) → 프로젝트(워크스페이스)별 세션 줄(점 · 이름 · 작은 글, 아래에 한 줄:
//   답 기다림 = 물음, 일하는 중 = 지금 하는 일, 쉼 = 상황의 「세션이 한 일」) → 최근 끝난 세션 · 터미널 → 작은 링크(승인함 · 사용량 · 자료실 · 여러 세션에 보내기).
//   예전 맨 위 「진행 중」 강조 묶음(11-13)은 「다음 할 일」로 바꿨다 — 일하는 세션은 점(보라)과 아래 한 줄로 본다.
//   12-04 「다음 할 일 … 삭제해줘」「예전처럼 목록 제일 위에 현재 작업 중인 세션, 내 응답을 기다리는 세션, 질문 카드 뜬 세션 강조」:
//   「다음 할 일」을 지우고 맨 위 「진행 중」 강조 묶음(답을 기다림 — 승인·질문 카드, 응답 필요 → 일하는 중)을 되살렸다.
//   진행 중 세션도 프로젝트 묶음의 제자리에 그대로 둔다(11-14 「지우고 다시 그리지는 마」).
//   예전 코드 첫 화면(cc-home.tsx)에만 있던 것(끝난 세션 · 터미널 · Claude Code 새 판 띠 · 여러 세션에 보내기)을 여기로 옮겼다.
import { RunRing } from "../running.tsx";
import { serviceShort } from "@otto/shared/agents";
import { useState } from "react";
import type { CcHost, CcSession, Approval } from "../api.ts";
import { sessionDisplayName } from "@otto/shared/workspace";
import { sessionHash, sessionKey, type HostShells } from "../sessions.tsx";
import { Icon, Skeleton } from "../ui/index.ts";
import { BroadcastSheet } from "./broadcast.tsx";
import { activeRows, ccByProject, ccRows, type CcRow } from "./cc-home-model.ts";
import { EndedSection } from "./ended.tsx";
import { canSend, isLive } from "./list-model.ts";
import { ShellList } from "./shells.tsx";
import { ProjectIcon } from "./project-icon.tsx";
import { NewSessionButton, RefreshButton } from "./toolbar.tsx";
import { ClaudeUpdateNotice } from "./update.tsx";
import { t, useT } from "../i18n.ts";

const CC_LINKS = [
  { pane: "approvals", href: "#/workshop/approvals", get label() { return t("session.ccListApprovals"); } },
  { pane: "usage", href: "#/workshop/usage", get label() { return t("session.ccListUsage"); } },
  { pane: "drafts", href: "#/workshop/drafts", get label() { return t("session.ccListLibrary"); } },
  // OTTO(U41): 맡긴 일(Aside, U34)도 작업실 안이라 같은 줄에
  { pane: "aside", href: "#/errands", get label() { return t("session.ccListErrands"); } },
] as const;

/**
 * 프로젝트 묶음: 머리(대표 이미지 · 이름 · 답을 기다리는 수) + 세션 줄(이름 줄 + 아래 한 줄).
 * 리디자인 7(12-03 「프로필 사진때문에 세로 정렬 틀어지고」): 글자 얼굴(색 원 + 첫 글자)을 없애 머리·점·이름·배지가 한 왼쪽 선에 선다.
 * 대표 이미지(project-icon.tsx)는 머리 글줄 높이 안에서만, 없으면 아무것도 그리지 않는다.
 */
function ProjectGroup({ label, rows, current, waiting, icon = true, active = false }: { label: string; rows: CcRow[]; current: string | null; waiting: number; icon?: boolean; active?: boolean }) {
  const t = useT();
  if (rows.length === 0) return null;
  const s = icon ? (rows.find((r) => r.s)?.s ?? null) : null;
  return (
    <section className={`snav__grp${active ? " snav__grp--active" : ""}`} aria-label={`${label} ${rows.length}`}>
      <h3 className="snav__grph">
        {s && <ProjectIcon s={s} className="pico--grp" />}
        {label}
        {/* 숫자는 아이콘 줄·폰 탭 한 곳에서만 센다(12-04) — 여기는 세션 줄의 「답하기」 배지가 같은 것을 말한다 */}
        {waiting > 0 && <span className="visually-hidden">{t("session.ccListWaitingN", { n: waiting })}</span>}
      </h3>
      {rows.map((r) => (
        <a
          key={r.key}
          className={`snav__li snav__li--two${r.key === current ? " snav__li--on" : ""}`}
          href={r.href}
          aria-current={r.key === current ? "page" : undefined}
          title={[r.name, r.sub, r.text].filter(Boolean).join(", ")}
        >
          <span className="snav__lirow">
            {r.dot === "spin" ? <RunRing size={12} /> : <i className={`hr__dot${r.dot ? ` hr__dot--${r.dot}` : ""}`} aria-hidden="true" />}
            <span className="snav__liname">{r.listName}</span>
            {r.s && <span className="snav__svc svc-tag" data-svc={serviceShort(r.s.agent)}>{serviceShort(r.s.agent)}</span>}
            {r.small && <small className={r.group === "waiting" ? "snav__badge" : r.dot === "bad" ? "snav__bad" : undefined}>{r.small}</small>}
          </span>
          {r.text && <span className="snav__lisub">{r.text}</span>}
        </a>
      ))}
    </section>
  );
}

export function CcList({
  sessions,
  hosts,
  shells,
  pending,
  pendingBySession,
  ccApprovals,
  loaded,
  now,
  current,
  pane,
  ccDot = false,
  dockShell,
  page = false,
  onNewSession,
  onRefresh,
  onReload,
  onOpenShell,
  onKillShell,
  onError,
}: {
  sessions: CcSession[];
  hosts: CcHost[];
  shells: HostShells[];
  /** 기다리는 Claude Code 승인(답하기 할 일의 물음) */
  pending: Approval[];
  pendingBySession: Map<string, number>;
  ccApprovals: number;
  loaded: boolean;
  now: number;
  /** 지금 보는 세션(host/sessionId) */
  current: string | null;
  /** 지금 보는 코드 칸(승인함·사용량·자료실 링크 표시) */
  pane: string | null;
  /** 오류 난 세션 있음(머리 빨간 점) */
  ccDot?: boolean;
  dockShell: { host: string; shellId: string } | null;
  /** 폰 코드 탭 첫 화면(목록이 화면 전체) */
  page?: boolean;
  onNewSession: () => void;
  onRefresh: () => Promise<void>;
  onReload: () => void;
  onOpenShell: (host: string, shellId: string) => void;
  onKillShell: (host: string, shellId: string) => void;
  onError: (e: unknown) => void;
}) {
  const t = useT();
  const [sending, setSending] = useState(false);
  const showHost = hosts.length > 1;
  const rows = ccRows(sessions, pending, pendingBySession, now, showHost);
  const active = activeRows(rows);
  const anySession = rows.waiting.length + rows.working.length + rows.idle.length > 0;
  /** 끝난 세션을 보고 있으면 그 줄만 목록에(끝난 세션 전부는 아래 접힌 칸) */
  const endedNow = current ? (rows.ended.find((s) => sessionKey(s) === current) ?? null) : null;
  const live = sessions.filter(isLive);
  const sendable = live.filter(canSend);

  return (
    <section className={`snav__sec snav__sec--cc${page ? " cct--page" : ""}`} aria-label={t("session.ccListAria")}>
      <div className="snav__head snav__head--on">
        <span className="snav__title cct__title">
          <Icon name="sessions" size={16} />
          <span>{t("session.ccListCode")}</span>
          {ccDot && <span className="snav__dot snav__dot--bad" role="img" aria-label={t("session.ccListErrorDot")} />}
        </span>
        <span className="snav__tools">
          <RefreshButton onRefresh={onRefresh} />
          <NewSessionButton compact loading={!loaded} disabled={!hosts.some((h) => h.connected)} onClick={onNewSession} />
        </span>
      </div>
      {loaded && <ClaudeUpdateNotice hosts={hosts} onChanged={onReload} onError={onError} />}
      {!loaded ? (
        <div className="snav__loading">
          {Array.from({ length: 3 }, (_, i) => (
            <Skeleton key={i} height={30} label={t("session.ccListLoading")} />
          ))}
        </div>
      ) : (
        <div className="snav__cc">
          {hosts.length === 0 && (
            <p className="ccs-note">
              {t("session.ccListNoHosts")} <a href="#/settings/connect">{t("session.ccListNoHostsLink")}</a>{t("session.ccListNoHostsTail")}
            </p>
          )}
          {hosts.length > 0 && !anySession && <p className="ccs-note">{t("session.ccListNoSessions")}</p>}
          {/* 맨 위 「진행 중」 강조 묶음: 답을 기다림(승인·질문 카드 · 응답 필요) → 일하는 중 */}
          <ProjectGroup label={t("session.ccListActive")} rows={active} waiting={rows.waiting.length} current={current} icon={false} active />
          {ccByProject(rows).map((p) => (
            <ProjectGroup key={p.name} label={p.name} rows={p.rows} waiting={p.waiting} current={current} />
          ))}
          {endedNow && (
            <ProjectGroup
              label={t("session.ccListEnded")}
              icon={false}
              waiting={0}
              current={current}
              rows={[{ key: current!, s: endedNow, group: "idle", dot: null, name: sessionDisplayName(endedNow), listName: sessionDisplayName(endedNow), sub: "", small: t("session.ccListEndedBadge"), text: "", end: "", href: sessionHash(endedNow) }]}
            />
          )}
          <EndedSection sessions={rows.ended} now={now} showHost={showHost} onHidden={onReload} />
          <ShellList shells={shells} dockShell={dockShell} now={now} showHost={showHost} onOpen={onOpenShell} onKill={onKillShell} />
        </div>
      )}
      <p className="snav__links">
        {CC_LINKS.map((x) => (
          <a key={x.pane} href={x.href} aria-current={pane === x.pane ? "page" : undefined}>
            {x.label}
            {x.pane === "approvals" && ccApprovals > 0 && <span className="snav__dot snav__dot--wait" role="img" aria-label={t("session.ccListApprovalsWaiting", { n: ccApprovals })} />}
          </a>
        ))}
        {sendable.length > 1 && (
          <button type="button" className="snav__linkbtn" onClick={() => setSending(true)} title={t("session.ccListBroadcastTitle")}>
            {t("session.ccListBroadcast")}
          </button>
        )}
      </p>
      <BroadcastSheet open={sending} choices={sendable} targets={[]} showHost={showHost} onClose={() => setSending(false)} onSent={() => {}} onError={onError} />
    </section>
  );
}
