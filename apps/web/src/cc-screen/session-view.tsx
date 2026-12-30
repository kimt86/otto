// 세션 화면(설계서 §5.4, 대조조사 §4): 머리 / (오류 배너) / (폰: 다른 세션 칩 줄) / 대화 + 입력창 | 오른쪽 패널.
// 오른쪽 패널 탭(2026-11-26 「터미널/파일 기능을 우측 패널로 — 정보/터미널/파일/메모 탭, 아티팩트도 전용 탭」):
//   ≥1100px: 가운데는 대화만, 오른쪽 패널에 [정보][터미널][파일][메모][사용량](panel-tabs.ts). 정보 = 2026-11-01 패널 A 한 흐름
//   (지금 · 도는 쉘 · 서브 에이전트 · 지금까지의 흐름 · 현재 상태 · 세션 정보 — 세션 메모장은 메모 탭으로 옮김). 폭은 정보 탭과 나머지 탭을 따로 기억.
//   <1100px(폰·900~1099px): 패널 자리가 없어 위 탭 줄이 [대화][정보][터미널][파일][메모][사용량](질문 카드 「위 탭 줄에 함께」) — ⓘ 는 없앴다.
//   승인·질문 카드는 패널이 아니라 대화창에 둔다(2026-11-02 「질문 카드 우측 사이드바 말고 세션 대화창에」) — 12-11 부터 대화 기록 맨 끝 한 항목
//   (입력창 위 고정 지면은 위로 굴려도 남아 대화 칸을 좁혔다), 좁은 화면에서 대화가 아닌 보기는 맨 아래 한 줄(.ccs-dockline). 파일 탭(O-24)은 주소에 고른 파일이 남는다(filesHash) — 넓은 화면에선 패널의 파일 탭이 열린다.
// 「여기까지」 띠(2026-12-01)는 12-04 요청으로 지웠다.
// OTTO 작업실(U41): 패널 탭에 「사용량」(session-usage-tab.tsx)을 더하고 파일 탭 이름을 「문서」로(panel-tabs.ts).
// 진행 표시(1차 A+C): 대화 탭에서 Claude Code 화면을 주기로 읽어(use-live.ts) 입력창 위에 진행 띠를 둔다. 예전 탭 줄의 「작업 중 · N 시작」 칩은
// 화면을 못 읽을 때 대신 보이는 띠(live.ts bandOf fallback)로 합쳤다.
// opencode 로 이어 하기(2026-11-04)는 2026-12-10 사용자 요청으로 뺐다.
import { ShellsCard } from "./running-shells.tsx";
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { useKeyAction } from "../shell/key-layer.tsx";
import { api, type Approval, AuthError, type CcHost, type CcLive, type CcSession } from "../api.ts";
import { CC_DECIDE_ACTION, isCcTrust } from "../approvals.tsx";
import { sessionKey } from "../sessions.tsx";
import { Banner, toast } from "../ui/index.ts";
import { LensRail, WordLink } from "../design/index.ts";
import { activityOf } from "./activity.ts";
import { fillComposer, PromptComposer, sendBlock } from "./composer.tsx";
import { bandOf, pendingReplyOf } from "./live.ts";
import { LiveBand } from "./live-band.tsx";
import { useLive } from "./use-live.ts";
import { HideSheet } from "./ended.tsx";
import { sideAlwaysOpen, type CcLayout } from "./layout.ts";
import { SessionHeader } from "./session-header.tsx";
import { ModeSheet } from "./mode-sheet.tsx";
import { ModelSheet } from "./model-sheet.tsx";
import { EffortSheet } from "./effort-sheet.tsx";
import { AcpModelSheet, AcpModeSheet } from "./acp-sheets.tsx";
import { installedOf, sessionOutdated, sessionRestartable, UpdateSheet } from "./update.tsx";
import { CloseSheet, MoreSheet, RenameSheet, type SheetKind } from "./session-sheets.tsx";
import { sessionSteps, useStepSwipe } from "./session-strip.tsx";
import { SessionSwitch, useSwitchKey } from "./session-switch.tsx";
import { ApprovalDock, ApprovalInline, jumpLabel } from "./approval-rise.tsx";
import { SideResizer, useSideWidth } from "./side-resizer.tsx";
import { CurrentCard, FlowCard, InfoCard, NowCard, SubagentsCard, useTimeline } from "./side-panel.tsx";
import { MemoTab } from "./memo-tab.tsx";
import { MAIN_TABS, PANEL_TABS, type PanelTab, type SessionTab } from "./panel-tabs.ts";

/** 이 세션의 패널 탭 — ACP 세션(O-58)은 터미널 탭 없음 */
const panelTabsOf = (s: { agent?: string | undefined } | null | undefined) => (s?.agent ? PANEL_TABS.filter((x) => x.id !== "term") : PANEL_TABS);
import { FilesTab } from "./files-tab.tsx";
import { confirmLeaveFiles } from "./files-html.tsx";
import { filesHash, sessionHash } from "../nav.ts";
import { Transcript } from "./transcript.tsx";
import { useSession } from "./use-session.ts";
import { PendingReply } from "./turn.tsx";
import { SessionPathContext } from "./path-links.tsx";
import { SessionUsageTab } from "./session-usage-tab.tsx";
import { useT } from "../i18n.ts";
import { isTermPane, rememberView, viewOf, type SessionPaneView } from "../term/model.ts";
import { TermRail } from "../term/rail.tsx";
import { SideTerm } from "../term/side-term.tsx";
import { TermWords } from "../term/words.tsx";
import type { TermHandle } from "../term/term-view.tsx";

const TermView = lazy(() => import("../term/term-view.tsx").then((m) => ({ default: m.TermView })));


export function SessionView({
  host,
  sessionId,
  filePath,
  fileLine,
  listToggle,
  refreshKey,
  layout,
  back,
  showHost,
  sessions,
  hosts = [],
  loaded,
  pendingBySession,
  pending: pendingCards,
  onApprovalChange,
  onBack,
  onNewTerm,
  onNewSession,
  onReload,
  onError,
}: {
  host: string;
  sessionId: string;
  /** 「파일」 탭(O-24): 주소의 파일 경로(""=고른 파일 없음 — 개요). undefined 면 다른 탭 */
  filePath?: string | undefined;
  /** 파일 탭 주소의 ?l=<줄> */
  fileLine?: number | undefined;
  /** 넓은 화면 문서 탭: 왼쪽 세션 목록 접기·펴기(머리 단추). 없으면 단추도 없음 */
  listToggle?: { open: boolean; onToggle: () => void } | undefined;
  refreshKey: number;
  layout: CcLayout;
  /** 좁은 화면: 머리에 ‹ 뒤로 */
  back: boolean;
  showHost: boolean;
  /** 호스트 목록(App) — 세션 업데이트 칩(설치된 Claude Code 판과 견줌, 11-12). 없으면 칩 없음 */
  hosts?: CcHost[];
  /** 세션 목록(App 이 읽어 둔 것) — 이 세션 상태와 폰 「다른 세션」 칩 줄 */
  sessions: CcSession[];
  /** 세션 목록을 한 번이라도 받았나(세션 상태는 이 목록에서 찾는다) */
  loaded: boolean;
  pendingBySession: Map<string, number>;
  /** 기다리는 카드(App) — 왼쪽 단·탭 표시와 같은 목록 */
  pending: readonly Approval[];
  onApprovalChange?: (() => void) | undefined;
  onBack: () => void;
  /** 이 세션의 폴더에서 새 터미널 */
  onNewTerm: () => void;
  onNewSession: () => void;
  /** 목록 다시 읽기(종료·지우기 뒤) */
  onReload: () => void;
  onError: (e: unknown) => void;
}) {
  // 이 함수에는 지역 이름 t(타이머·탭)가 여럿이라 글 함수는 tr
  const tr = useT();
  const d = useSession(host, sessionId, sessions, loaded, refreshKey, pendingCards, onApprovalChange, onError);
  const { session } = d;
  const cwd = session?.cwd ?? null;
  const pathCtx = useMemo(() => ({ host, sessionId, cwd }), [host, sessionId, cwd]);
  const wide = layout === "wide";
  // 좁은 화면 위 탭(대화 + 패널 탭) · 넓은 화면 패널 탭. 파일 탭은 주소가 정한다(고른 파일이 주소에 남게) — 다른 탭으로 가면 세션 주소로,
  // 파일 탭으로 오면 마지막 파일로
  const [plainMain, setPlainMain] = useState<Exclude<SessionTab, "files">>("chat");
  const [plainPanel, setPlainPanel] = useState<Exclude<PanelTab, "files">>("info");
  // ACP 세션(O-58)은 relay 안 자식 프로세스라 herdr 터미널이 없다 — 터미널 탭을 뺀다(주소·상태에 남아 있으면 정보 탭으로)
  const noTerm = !!session?.agent;
  const tab: SessionTab = wide ? "chat" : filePath !== undefined ? "files" : !!session?.agent && plainMain === "term" ? "chat" : plainMain;
  const panelTab: PanelTab = filePath !== undefined ? "files" : noTerm && plainPanel === "term" ? "info" : plainPanel;
  /** 지금 보이는 패널 탭(넓은 화면은 오른쪽, 좁은 화면은 위 탭이 대화가 아닐 때) */
  const shownPanel: PanelTab | null = wide ? panelTab : tab === "chat" ? null : tab;
  // 「대화 | 터미널」(O-120): 지킴이 칸에 있는 세션만. 고른 것은 세션마다 기억한다.
  // 터미널을 보는 동안 세션이 끝나면(칸이 빈다) 마지막 화면을 그대로 둔다 — 보던 칸(held)에 붙어 있는다
  const viewKey = `${host}/${sessionId}`;
  const [picked, setPicked] = useState<SessionPaneView>(() => viewOf(viewKey) ?? "chat");
  const [held, setHeld] = useState<string | null>(null);
  const livePane = session && session.state !== "ended" && isTermPane(session.pane) ? session.pane : null;
  const termPane = livePane ?? held;
  const onTerm = picked === "term" && termPane !== null && filePath === undefined;
  useEffect(() => {
    if (onTerm && livePane) setHeld(livePane);
    if (picked !== "term") setHeld(null);
  }, [onTerm, livePane, picked]);
  const pickView = (v: SessionPaneView) => {
    if (filePath !== undefined && !confirmLeaveFiles()) return;
    rememberView(viewKey, v);
    setPicked(v);
    if (filePath !== undefined) location.hash = sessionHash(host, sessionId);
  };
  const term = useRef<TermHandle>(null);
  const lastFile = useRef("");
  if (filePath !== undefined) lastFile.current = filePath;
  const setTab = (t: SessionTab) => {
    if (t === "files") {
      if (filePath === undefined) location.hash = filesHash(host, sessionId, lastFile.current);
      return;
    }
    // HTML 글자 편집 중 저장하지 않은 바뀐 곳이 있으면 묻는다(6.7)
    if (filePath !== undefined && !confirmLeaveFiles()) return;
    if (wide) {
      if (t !== "chat") setPlainPanel(t);
    } else setPlainMain(t);
    if (filePath !== undefined) location.hash = sessionHash(host, sessionId);
  };
  const [sheet, setSheet] = useState<SheetKind>(null);
  const [modelOpen, setModelOpen] = useState(false);
  const [effortOpen, setEffortOpen] = useState(false);
  const [updateOpen, setUpdateOpen] = useState(false);
  const [modeOpen, setModeOpen] = useState(false);
  // 세션 바꾸기(머리 이름 · 넓은 화면 ⌘K)
  const [switchOpen, setSwitchOpen] = useState(false);
  useSwitchKey(layout !== "narrow", () => setSwitchOpen((o) => !o));
  const [stickSignal, setStickSignal] = useState(0);
  const [now, setNow] = useState(Date.now());
  // 넓은 화면 패널: 기다리는 카드는 띠로 접혀 있다가 「답하기」로 펼친다(「나중에」로 다시 띠)
  // 오른쪽 패널 폭(≥1100px 세 칸, 손잡이로 조절 — 설계서 §5.4, S3 고침 2)
  const bodyRef = useRef<HTMLDivElement>(null);
  const sideRef = useRef<HTMLElement>(null);
  const sidePanel = wide;
  // 패널 폭은 탭을 바꿔도 같다(마지막으로 조절한 폭 — 모든 세션 공통, side-width.ts)
  const side = useSideWidth(bodyRef, sideRef, sidePanel);
  const working = session?.state === "working";
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), working ? 3000 : 30_000);
    return () => clearInterval(t);
  }, [working]);

  const activity = useMemo(() => activityOf(d.page?.items ?? []), [d.page]);
  const blocked = session ? sendBlock(session) : null;
  const sendable = !!session && blocked === null;
  const narrow = layout === "narrow";
  const sideOpen = sideAlwaysOpen(layout);
  // 화면 진행 상태: 보낼 수 있는 세션(끝남·herdr 밖·relay 끊김이 아님)이고 대화가 보일 때만 읽는다(넓은 화면은 늘)
  const live = useLive(
    host,
    sessionId,
    { enabled: sendable && tab === "chat", offReason: blocked ?? tr("session.sessionViewNotChat"), working, stateAt: session?.stateAt },
    onError,
  );
  // 보낼 수 없는 세션이 작업 중이면(herdr 밖 등) 입력창 대신 줄 위에 대신 보이는 띠
  const pending = pendingReplyOf(live.status, d.page?.items);
  const offBand = session && blocked !== null ? bandOf(live.status, session, null, now) : null;
  // 서브 에이전트 지금 도구(G7): 화면 읽기 결과의 선택 칸(옛 relay·못 읽으면 없음)
  const liveSubs = live.status.kind === "ok" ? (live.status.live as CcLive).subagents : undefined;
  // 지금까지의 흐름(G6): 정보 탭이 보이는 동안만 읽는다
  const panelShown = !!session && shownPanel === "info";
  const timeline = useTimeline(host, sessionId, panelShown, session?.stateAt);
  const hasCards = d.cards.some((c) => c.status === "pending");
  // 기록 맨 끝 카드(2026-12-11): 맨 앞 카드 id 가 바뀌면 새 카드 — 바닥을 보던 중이면 카드까지 굴린다(transcript.tsx)
  const askLabel = jumpLabel(d.cards);
  const askFirst = d.cards.find((c) => c.status === "pending")?.id ?? null;

  // 마지막 차례가 내 답을 기다리나(O-94): 이 세션의 카드가 먼저, 카드가 없어도 세션이 기다린다고 하면
  // 「정해 주실 것」 카드와 폴더 신뢰 카드는 차례가 끝난 뒤(또는 시작 전)의 것이라 차례를 멈춰 세우지 않는다
  const waitCard = d.cards.find((c) => c.status === "pending" && c.action !== CC_DECIDE_ACTION && !isCcTrust(c));
  const waitPayload = waitCard?.payload as { questions?: unknown; toolName?: unknown } | undefined;
  const wait = waitCard
    ? Array.isArray(waitPayload?.questions)
      ? { kind: "question" as const }
      : { kind: "approval" as const, tool: typeof waitPayload?.toolName === "string" && waitPayload.toolName ? waitPayload.toolName : undefined }
    : session?.state === "needs_attention"
      ? { kind: "approval" as const, guess: true }
      : null;

  const interrupt = async () => {
    if (!session) return;
    try {
      await api.ccInterrupt(session.host, session.sessionId);
      live.markStopped();
      toast(tr("session.sessionViewStopped"), { tone: "success", body: tr("session.sessionViewStoppedBody"), timeout: 2500 });
      setTimeout(() => void d.poll(), 600);
    } catch (e) {
      if (e instanceof AuthError) onError(e);
      else toast(tr("session.sessionViewStopFailed"), { tone: "error", body: e instanceof Error ? e.message : String(e) });
    }
  };

  const redo = useCallback((text: string) => fillComposer(`cc:${host}/${sessionId}`, text), [host, sessionId]);

  const steps = sessionSteps(sessions, `${host}/${sessionId}`, pendingBySession);
  const swipe = useStepSwipe(steps);
  // [ ] 앞·뒤 세션(O-38 — ‹ › 와 같은 차례)
  useKeyAction("prevSession", steps.prev ? () => (location.hash = steps.prev!.href) : null);
  useKeyAction("nextSession", steps.next ? () => (location.hash = steps.next!.href) : null);

  // 사라진 세션(설계서 §5.4): 머리는 뒤로 + 제목만, 본문은 빈 상태 + 「세션 목록으로」
  if (session === null)
    return (
      <section className="ccs-session ccs-session--gone" aria-label={tr("session.sessionViewAria")}>
        <SessionHeader
          session={null}
          now={now}
          layout={layout}
          back={back}
          showHost={showHost}
          sendable={false}
          onBack={onBack}
          onInterrupt={() => {}}
          onMore={() => {}}
        />
        <div className="ccs-log__fail ccs-gone">
          <p className="t-lead ccs-log__fail-line">{d.vanished ? tr("session.sessionViewVanished") : tr("session.sessionViewNotFound")}</p>
          <p className="t-caption ccs-log__fail-why">
            {d.vanished ? tr("session.sessionViewVanishedWhy") : tr("session.sessionViewNotFoundWhy")}
          </p>
          <p className="ccs-gone__act">
            <WordLink label={tr("session.sessionViewToList")} href="#/workshop/sessions" />
          </p>
        </div>
      </section>
    );

  // 정보 탭(2026-11-01 패널 A 한 흐름 — 세션 메모장은 메모 탭으로 11-26)
  const infoBody = session ? (
    <>
      <NowCard s={session} now={now} />
      <ShellsCard live={live.status.kind === "ok" ? (live.status.live as CcLive) : null} />
      <SubagentsCard subagents={session.subagents} tools={liveSubs} />
      <FlowCard timeline={timeline} files={activity.files} s={session} now={now} />
      <CurrentCard host={host} sessionId={sessionId} refreshKey={refreshKey} now={now} s={session} onError={onError} />
      <InfoCard s={session} now={now} />
    </>
  ) : null;
  const afterSend = () => {
    setStickSignal((n) => n + 1);
    setTimeout(() => void d.poll(), 600);
  };

  // 권한 모드(11-10): 화면 상태 줄에서 — 화면을 못 읽으면 null(머리엔 「모드」)
  const liveMode = live.status.kind === "ok" ? (live.status.live.mode ?? null) : null;
  /** 세션 판이 설치된 판보다 낮으면 설치된 판(머리 「업데이트」 표시 · 설정 시트 줄) */
  const outdated = session && sessionOutdated(session, hosts) ? installedOf(session, hosts) : null;
  const header = (
    <SessionHeader
      session={session}
      now={now}
      layout={layout}
      back={back}
      showHost={showHost}
      sendable={sendable}
      onBack={onBack}
      listToggle={listToggle}
      onInterrupt={() => void interrupt()}
      onMore={() => setSheet("more")}
      onSettings={(k) => (k === "model" ? setModelOpen(true) : k === "effort" ? setEffortOpen(true) : setModeOpen(true))}
      update={session && sessionRestartable(session, hosts) ? { installed: installedOf(session, hosts), outdated: !!outdated, onOpen: () => setUpdateOpen(true) } : undefined}
      mode={liveMode}
      steps={steps}
      onSwitch={() => setSwitchOpen((o) => !o)}
      switchOpen={switchOpen}
      view={termPane ? { now: onTerm ? "term" : "chat", onPick: pickView } : undefined}
    />
  );
  const errband = session?.state === "error" && session.lastError && (
    <div className="ccs-errband">
      <Banner tone="red">{session.lastError}</Banner>
    </div>
  );
  // 옆 세션은 머리 한 줄의 ‹ › 와 대화 칸 좌우 밀기(옛 알약 칩 줄은 없앴다)
  const strip = null;
  // 좁은 화면 위 탭 줄(대화 + 패널 탭). 넓은 화면은 탭 줄이 패널 안에 있고 가운데는 대화만
  // 폰은 대화가 기본이고 나머지 보기(정보·터미널·문서…)는 ⋯ 시트의 「보기」 목차에서 연다. 대화가 아닌 보기에서는 머리 아래 한 줄 「정보 · 대화로」
  const tabsBar =
    wide || tab === "chat" ? null : (
      <p className="ccs-viewline">
        <span className="t-label ccs-viewline__now">{MAIN_TABS.find((t) => t.id === tab)?.label}</span>
        <WordLink label={tr("session.sessionViewToChat")} onClick={() => setTab("chat")} />
        <WordLink label={tr("session.sessionViewOtherViews")} onClick={() => setSheet("more")} />
      </p>
    );
  // 넓은 화면 옆 판의 낱말 줄(LensRail — 켜진 낱말 ink + 아래 인주 점).
  // 늘 한 줄 — 판이 좁으면 간격을 줄이고 가로로 밀며 끝이 흐려진다(cc-screen.css .ccs-sidetabs)
  const panelWords = panelTabsOf(session).map(({ id, label }) => ({ id, label }));
  const panelBar = (
    <div className="ccs-sidetabs">
      <LensRail<PanelTab> label={tr("session.sessionViewSideRail")} items={panelWords} value={panelTab} onChange={setTab} />
    </div>
  );
  /** 패널 탭 하나의 내용(넓은 화면 오른쪽 · 좁은 화면 위 탭) */
  const panelBody = (t: PanelTab) => {
    if (!session) return null;
    switch (t) {
      case "info":
        return infoBody;
      case "term":
        return <SideTerm host={host} sessionId={sessionId} onError={onError} />;
      case "files":
        return <FilesTab key={`${host}/${sessionId}`} host={host} sessionId={sessionId} path={filePath ?? ""} line={fileLine} />;
      case "memo":
        return <MemoTab s={session} waitingCards={d.cards.length} onError={onError} onSent={afterSend} />;
      case "usage":
        return <SessionUsageTab s={session} refreshKey={refreshKey} onError={onError} />;
    }
  };
  // 대화가 아닌 보기의 맨 아래 줄: 제 입력이 없는 보기(정보·파일·사용량)에서 보낼 수 있으면
  const otherLine = !!session && tab !== "chat" && tab !== "memo" && tab !== "term" && blocked === null;
  return (
    <section className={`ccs-session ccs-session--${layout}${sideOpen && sidePanel ? " ccs-session--side" : ""}`} aria-label={tr("session.sessionViewAria")}>
      {header}
      {errband}
      {strip}
      {onTerm ? (
        <div className={narrow ? "tl tl--one" : "tl"}>
          {!narrow && <TermRail current={viewKey} onNew={onNewSession} />}
          <div className="tl__main">
            <Suspense fallback={<div className="tv" />}>
              <TermView key={`${host}/${termPane}`} ref={term} host={host} pane={termPane} onError={onError} />
            </Suspense>
            {hasCards && (
              <div className="ccs-dockline">
                <ApprovalDock cards={d.cards} onChange={d.updateCard} onOpen={() => pickView("chat")} />
              </div>
            )}
          </div>
        </div>
      ) : (
      <div
        className="ccs-session__body"
        ref={bodyRef}
        style={sidePanel && side.width !== null ? ({ "--side-w": `${side.width}px` } as CSSProperties) : undefined}
      >
        <div className="ccs-main">
          {tabsBar}
          {tab === "chat" ? (
            <div className="ccs-pane" id="ccs-pane-chat" role="tabpanel" {...swipe}>
              {/* 글·도구 줄 속 세션 폴더 안 파일 경로 → 이 세션 파일 탭(path-links.tsx) */}
              <SessionPathContext.Provider value={pathCtx}>
                <Transcript
                  page={d.page}
                  problem={d.problem}
                  missing={false}
                  loadingOlder={d.loadingOlder}
                  olderFailed={d.olderFailed}
                  stickSignal={stickSignal}
                  onOlder={(at) => void d.older(at)}
                  onSeek={d.seek}
                  onRetry={d.retry}
                  doing={{ working, lastPromptAt: session?.lastPromptAt ?? null, wait, now }}
                  onRedo={sendable ? redo : undefined}
                  askCard={d.cards.some((c) => Array.isArray((c.payload as { questions?: unknown } | undefined)?.questions))}
                  ask={askFirst && askLabel ? { key: askFirst, label: askLabel, node: <ApprovalInline cards={d.cards} onChange={d.updateCard} /> } : null}
                >
                  {/* 질문·권한 창 위 답 글이 기록에 아직 없으면 화면에서 읽은 것으로(2026-10-30) */}
                  {pending && <PendingReply text={pending} />}
                </Transcript>
              </SessionPathContext.Provider>
              {session &&
                (blocked === null ? (
                  <PromptComposer
                    s={session}
                    live={live}
                    onError={onError}
                    onSent={() => {
                      setStickSignal((n) => n + 1);
                      setTimeout(() => void d.poll(), 600);
                    }}
                  />
                ) : (
                  <div className="ccs-composer ccs-composer--off">
                    {offBand && <LiveBand band={offBand} canStop={false} stopping={false} onStop={() => {}} />}
                    <p className="ccs-composer__off">{blocked}</p>
                  </div>
                ))}
            </div>
          ) : (
            <>
              <div className={`ccs-pane ccs-pane--${tab}`} id={`ccs-pane-${tab}`} role="tabpanel">
                {panelBody(tab)}
              </div>
              {/* 다른 보기(정보·문서…)에서는 기다리는 카드를 맨 아래 한 줄로만(머리 위로 뜨지 않는다, J1-2) — 「답하기·보기」는 대화로 가서 카드를 보인다.
                  메모·터미널은 제 입력이 있어 세션에게 말하는 줄은 두지 않고 한 줄만 같은 자리(맨 아래)에 */}
              {(hasCards || otherLine) && (
                <div className="ccs-dockline">
                  <ApprovalDock cards={d.cards} onChange={d.updateCard} onOpen={() => setTab("chat")} />
                  {otherLine && session && <PromptComposer s={session} live={live} onError={onError} onSent={afterSend} />}
                </div>
              )}
            </>
          )}
        </div>
        {sidePanel && <SideResizer bodyRef={bodyRef} width={side.width} bodyWidth={side.bodyWidth} sideWidth={side.sideWidth} onChange={side.set} />}
        {sidePanel && (
          <aside className={`ccs-side ccs-side--${panelTab}`} aria-label={tr("session.sessionViewPanel")} ref={sideRef}>
            {panelBar}
            <div className="ccs-side__body" id={`ccs-pane-${panelTab}`} role="tabpanel">
              {panelBody(panelTab)}
            </div>
          </aside>
        )}
      </div>
      )}
      <SessionSwitch
        open={switchOpen}
        narrow={narrow}
        current={`${host}/${sessionId}`}
        sessions={sessions}
        pendingBySession={pendingBySession}
        now={now}
        onClose={() => setSwitchOpen(false)}
        onError={onError}
      />
      {session && (
        <>
          <MoreSheet
            open={sheet === "more"}
            s={session}
            canManage={sendable}
            narrow={narrow}
            onPick={(k) => setSheet(k)}
            onInterrupt={() => void interrupt()}
            onPopOut={onNewTerm}
            {...(onTerm ? { extra: <TermWords term={() => term.current} onClose={() => setSheet(null)} /> } : {})}
            {...(narrow ? { views: { now: tab, items: MAIN_TABS.filter((x) => x.id === "chat" || panelTabsOf(session).some((p) => p.id === x.id)).map(({ id, label }) => ({ id, label })), onPick: (t: SessionTab) => setTab(t) } } : {})}
            onClose={() => setSheet(null)}
          />
          <RenameSheet open={sheet === "rename"} s={session} onClose={() => setSheet(null)} onError={onError} />
          {/* ACP 세션(O-58)은 그 에이전트가 알린 모델·모드 목록 시트 — Claude 시트는 그대로 */}
          {session.agent ? (
            <>
              <AcpModeSheet open={modeOpen} s={session} onClose={() => setModeOpen(false)} onChanged={onReload} onError={onError} />
              <AcpModelSheet open={modelOpen} s={session} onClose={() => setModelOpen(false)} onChanged={onReload} onError={onError} />
            </>
          ) : (
            <>
              <ModeSheet open={modeOpen} s={session} mode={liveMode} onClose={() => setModeOpen(false)} onChanged={() => live.refresh()} onError={onError} />
              <ModelSheet open={modelOpen} s={session} onClose={() => setModelOpen(false)} onChanged={onReload} onError={onError} />
            </>
          )}
          <EffortSheet open={effortOpen} s={session} onClose={() => setEffortOpen(false)} onChanged={onReload} onError={onError} />
          <UpdateSheet open={updateOpen} s={session} installed={installedOf(session, hosts)} onClose={() => setUpdateOpen(false)} onChanged={onReload} onError={onError} />
          <CloseSheet
            open={sheet === "close"}
            s={session}
            onClose={() => setSheet(null)}
            onClosed={onReload}
            onError={onError}
          />
          <HideSheet
            targets={sheet === "hide" ? [session] : null}
            onClose={() => setSheet(null)}
            onDone={() => {
              onReload();
              location.hash = "#/workshop/sessions";
            }}
          />
        </>
      )}
    </section>
  );
}
