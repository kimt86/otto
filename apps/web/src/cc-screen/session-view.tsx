// 세션 화면(설계서 §5.4, 대조조사 §4): 머리 / (오류 배너) / (폰: 다른 세션 칩 줄) / 대화 + 입력창 | 오른쪽 패널.
// 오른쪽 패널 탭(2026-11-26 「터미널/파일 기능을 우측 패널로 — 정보/터미널/파일/메모 탭, 아티팩트도 전용 탭」):
//   ≥1100px: 가운데는 대화만, 오른쪽 패널에 [정보][터미널][파일][메모][아티팩트](panel-tabs.ts). 정보 = 2026-11-01 패널 A 한 흐름
//   (지금 · 도는 쉘 · 서브 에이전트 · 지금까지의 흐름 · 현재 상태 · 세션 정보 — 세션 메모장은 메모 탭으로 옮김). 폭은 정보 탭과 나머지 탭을 따로 기억.
//   <1100px(폰·900~1099px): 패널 자리가 없어 위 탭 줄이 [대화][정보][터미널][파일][메모][아티팩트](질문 카드 「위 탭 줄에 함께」) — ⓘ 는 없앴다.
//   승인·질문 카드는 패널이 아니라 대화창에 둔다(2026-11-02 「질문 카드 우측 사이드바 말고 세션 대화창에」) — 12-03 부터 입력창 바로 위(.ccs-dock),
//   좁은 화면에서 대화가 아닌 탭을 볼 때는 탭 줄 위(.ccs-top) — 어느 탭에서도 보인다. 파일 탭은 주소에 고른 파일이 남는다(docsHash) — 넓은 화면에선 패널의 파일 탭이 열린다.
// 「여기까지」 띠(2026-12-01)는 12-04 요청으로 지웠다.
// OTTO 작업실(U41): 패널 탭에 「사용량」(session-usage-tab.tsx)·「opencode」(oc-tab.tsx)를 더하고 파일 탭 이름을 「문서」로(panel-tabs.ts).
// 진행 표시(1차 A+C): 대화 탭에서 Claude Code 화면을 주기로 읽어(use-live.ts) 입력창 위에 진행 띠를 둔다. 예전 탭 줄의 「작업 중 · N 시작」 칩은
// 화면을 못 읽을 때 대신 보이는 띠(live.ts bandOf fallback)로 합쳤다.
// opencode 로 이어 하기(2026-11-04, opencode.tsx): core 가 available 이라 할 때만 머리에 켜기 단추. 켜면 대화 탭이 opencode 띠 + opencode 대화
// (원래 기록은 띠의 「Claude Code 기록 보기」), 입력창은 같은 prompt 길로 글만, 머리 「중단」은 숨기고 멈추기는 띠에. 켜기 전엔 지금 화면 그대로.
import { ShellsCard } from "./running-shells.tsx";
import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { api, AuthError, type CcHost, type CcLive, type CcSession } from "../api.ts";
import { sessionKey } from "../sessions.tsx";
import { Banner, toast } from "../ui/index.ts";
import { LensRail, WordLink } from "../design/index.ts";
import { activityOf } from "./activity.ts";
import { PromptComposer, sendBlock } from "./composer.tsx";
import { bandOf, pendingReplyOf } from "./live.ts";
import { LiveBand } from "./live-band.tsx";
import { useLive } from "./use-live.ts";
import { HideSheet } from "./ended.tsx";
import { sideAlwaysOpen, type CcLayout } from "./layout.ts";
import { SessionHeader } from "./session-header.tsx";
import { ModeSheet } from "./mode-sheet.tsx";
import { ModelSheet } from "./model-sheet.tsx";
import { EffortSheet } from "./effort-sheet.tsx";
import { installedOf, sessionOutdated, sessionRestartable, UpdateSheet } from "./update.tsx";
import { CloseSheet, MoreSheet, RenameSheet, type SheetKind } from "./session-sheets.tsx";
import { sessionSteps, useStepSwipe } from "./session-strip.tsx";
import { ApprovalRise, useRiseFold } from "./approval-rise.tsx";
import { SideResizer, useSideWidth } from "./side-resizer.tsx";
import { CurrentCard, FlowCard, InfoCard, NowCard, SubagentsCard, useTimeline } from "./side-panel.tsx";
import { MemoTab } from "./memo-tab.tsx";
import { ArtifactsTab } from "./artifacts-tab.tsx";
import { MAIN_TABS, PANEL_TABS, type PanelTab, type SessionTab } from "./panel-tabs.ts";
import { DocsTab } from "./docs-tab.tsx";
import { docsHash, sessionHash } from "../nav.ts";
import { TerminalTab } from "./terminal-tab.tsx";
import { Transcript } from "./transcript.tsx";
import { useSession } from "./use-session.ts";
import { PendingReply } from "./turn.tsx";
import { SessionPathContext } from "./path-links.tsx";
import { OcBand, ocToggleHint, OcTranscript, toggleOpencode, useOpencode } from "./opencode.tsx";
import { ocActive, ocLastTurn, ocToggleShown } from "./opencode-model.ts";
import { OcTab } from "./oc-tab.tsx";
import { SessionUsageTab } from "./session-usage-tab.tsx";


export function SessionView({
  host,
  sessionId,
  docPath,
  listToggle,
  refreshKey,
  ocKey = 0,
  layout,
  back,
  showHost,
  sessions,
  hosts = [],
  loaded,
  pendingBySession,
  onBack,
  onPopOutShell,
  onReload,
  onError,
}: {
  host: string;
  sessionId: string;
  /** 「문서」 탭(3차 D): 주소의 문서 경로(""=고른 문서 없음). undefined 면 대화·터미널 탭 */
  docPath?: string | undefined;
  /** 넓은 화면 문서 탭: 왼쪽 세션 목록 접기·펴기(머리 단추). 없으면 단추도 없음 */
  listToggle?: { open: boolean; onToggle: () => void } | undefined;
  refreshKey: number;
  /** cc.opencode_updated 가 이 세션에 오면 오른다(App) — opencode 상태 다시 읽기 */
  ocKey?: number | undefined;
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
  onBack: () => void;
  /** 떠 있는 터미널 창(셸 ID — "new" 면 이 세션 폴더에서 새로) */
  onPopOutShell: (shellId: string) => void;
  /** 목록 다시 읽기(종료·지우기 뒤) */
  onReload: () => void;
  onError: (e: unknown) => void;
}) {
  const d = useSession(host, sessionId, sessions, loaded, refreshKey, onError);
  const { session } = d;
  const cwd = session?.cwd ?? null;
  const pathCtx = useMemo(() => ({ host, sessionId, cwd }), [host, sessionId, cwd]);
  const wide = layout === "wide";
  // 좁은 화면 위 탭(대화 + 패널 탭) · 넓은 화면 패널 탭. 파일 탭은 주소가 정한다(고른 파일이 주소에 남게) — 다른 탭으로 가면 세션 주소로,
  // 파일 탭으로 오면 마지막 파일로
  const [plainMain, setPlainMain] = useState<Exclude<SessionTab, "docs">>("chat");
  const [plainPanel, setPlainPanel] = useState<Exclude<PanelTab, "docs">>("info");
  const tab: SessionTab = wide ? "chat" : docPath !== undefined ? "docs" : plainMain;
  const panelTab: PanelTab = docPath !== undefined ? "docs" : plainPanel;
  /** 지금 보이는 패널 탭(넓은 화면은 오른쪽, 좁은 화면은 위 탭이 대화가 아닐 때) */
  const shownPanel: PanelTab | null = wide ? panelTab : tab === "chat" ? null : tab;
  const lastDoc = useRef("");
  if (docPath !== undefined) lastDoc.current = docPath;
  const setTab = (t: SessionTab) => {
    if (t === "docs") {
      if (docPath === undefined) location.hash = docsHash(host, sessionId, lastDoc.current);
      return;
    }
    if (wide) {
      if (t !== "chat") setPlainPanel(t);
    } else setPlainMain(t);
    if (docPath !== undefined) location.hash = sessionHash(host, sessionId);
  };
  // 폰 문서 보기(한 칸): 세션 머리·칩 줄·탭을 문서와 같은 스크롤 칸(.doc-view) 맨 위에 둬 글과 함께 밀려 올라가게 한다(A안 범위 9, A3).
  // 배치가 바뀌지 않으니 튐·빈 칸이 없다. DocsTab 이 그 자리를 품을 수 있을 때(한 칸·문서 고름·보기가 있음) onLead(true) 로 알린다.
  const [docLeadOk, setDocLeadOk] = useState(false);
  const [sheet, setSheet] = useState<SheetKind>(null);
  const [modelOpen, setModelOpen] = useState(false);
  const [effortOpen, setEffortOpen] = useState(false);
  const [updateOpen, setUpdateOpen] = useState(false);
  const [modeOpen, setModeOpen] = useState(false);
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
  // opencode 모드(켰을 때만 대화 탭이 바뀐다 — 켜기 전엔 단추 말고 그대로, O8)
  const oc = useOpencode(host, sessionId, ocKey, onError);
  const ocState = ocActive(oc.state) ? oc.state : null;
  const ocOn = ocState !== null;
  const [showCc, setShowCc] = useState(false);
  const [ocToggling, setOcToggling] = useState(false);
  const [ocStopping, setOcStopping] = useState(false);
  // 화면 진행 상태: 보낼 수 있는 세션(끝남·herdr 밖·relay 끊김이 아님)이고 대화가 보일 때만 읽는다(넓은 화면은 늘 — opencode 모드에선 Claude Code 화면을 읽지 않는다)
  const live = useLive(
    host,
    sessionId,
    { enabled: sendable && tab === "chat" && !ocOn, offReason: blocked ?? (ocOn ? "opencode 모드입니다" : "대화 탭이 아닙니다"), working, stateAt: session?.stateAt },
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
  const hasCards = d.cards.length > 0;
  // 폰 승인 지면 접기(J2-4): 대화를 위로 굴리거나 다른 보기에 있으면 한 줄로 — 넓은 화면은 늘 펼침
  const mainRef = useRef<HTMLDivElement>(null);
  const riseFold = useRiseFold(mainRef, tab === "chat" ? "chat" : "other", !wide);

  const interrupt = async () => {
    if (!session) return;
    try {
      await api.ccInterrupt(session.host, session.sessionId);
      live.markStopped();
      toast("중단했습니다", { tone: "success", body: "하던 일을 멈추라고 보냈습니다.", timeout: 2500 });
      setTimeout(() => void d.poll(), 600);
    } catch (e) {
      if (e instanceof AuthError) onError(e);
      else toast("중단하지 못했습니다", { tone: "error", body: e instanceof Error ? e.message : String(e) });
    }
  };

  const toggleOc = async (on: boolean) => {
    setOcToggling(true);
    await toggleOpencode(host, sessionId, on, oc.apply, onError);
    setOcToggling(false);
    setShowCc(false);
  };
  const stopOc = async () => {
    setOcStopping(true);
    try {
      await api.ccInterrupt(host, sessionId);
      toast("멈췄습니다", { tone: "info", body: "opencode 에 멈추기를 보냈습니다.", timeout: 2500 });
      setTimeout(() => void oc.reload(), 600);
    } catch (e) {
      if (e instanceof AuthError) onError(e);
      else toast("멈추지 못했습니다", { tone: "error", body: e instanceof Error ? e.message : String(e) });
    } finally {
      setOcStopping(false);
    }
  };

  const steps = sessionSteps(sessions, `${host}/${sessionId}`, pendingBySession);
  const swipe = useStepSwipe(steps);

  // 사라진 세션(설계서 §5.4): 머리는 뒤로 + 제목만, 본문은 빈 상태 + 「세션 목록으로」
  if (session === null)
    return (
      <section className="ccs-session ccs-session--gone" aria-label="세션">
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
          <p className="t-lead ccs-log__fail-line">{d.vanished ? "목록에서 빠진 세션이에요." : "세션을 찾지 못했어요."}</p>
          <p className="t-caption ccs-log__fail-why">
            {d.vanished ? "다른 기기에서 지웠거나 끝난 지 오래됐어요. 맥의 대화 기록 파일은 그대로 있어요." : "끝난 지 하루가 지났거나, 목록에서 지웠거나, 맥 연결을 해제했어요."}
          </p>
          <p className="ccs-gone__act">
            <WordLink label="세션 목록으로" href="#/workshop/sessions" />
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
      hideStop={ocOn}
      onSettings={(k) => (k === "model" ? setModelOpen(true) : k === "effort" ? setEffortOpen(true) : setModeOpen(true))}
      update={session && sessionRestartable(session, hosts) ? { installed: installedOf(session, hosts), outdated: !!outdated, onOpen: () => setUpdateOpen(true) } : undefined}
      mode={liveMode}
      steps={steps}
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
        <WordLink label="대화로" onClick={() => setTab("chat")} />
        <WordLink label="다른 보기" onClick={() => setSheet("more")} />
      </p>
    );
  // 넓은 화면 옆 판의 낱말 줄(LensRail — 켜진 낱말 ink + 아래 인주 점). opencode 는 쓸 수 있거나 켜져 있을 때만 낱말이 선다.
  // 늘 한 줄 — 판이 좁으면 간격을 줄이고 가로로 밀며 끝이 흐려진다(cc-screen.css .ccs-sidetabs)
  const panelWords = PANEL_TABS.filter((t) => t.id !== "oc" || ocToggleShown(oc.state) || panelTab === "oc").map(({ id, label }) => ({ id, label }));
  const panelBar = (
    <div className="ccs-sidetabs">
      <LensRail<PanelTab> label="세션 옆 판" items={panelWords} value={panelTab} onChange={setTab} />
    </div>
  );
  /** 패널 탭 하나의 내용(넓은 화면 오른쪽 · 좁은 화면 위 탭) */
  const panelBody = (t: PanelTab) => {
    if (!session) return null;
    switch (t) {
      case "info":
        return infoBody;
      case "term":
        return <TerminalTab host={host} sessionId={sessionId} blocked={blocked} onBackToChat={() => setTab(wide ? "info" : "chat")} onPopOut={onPopOutShell} onError={onError} />;
      case "docs":
        return (
          <DocsTab
            session={session}
            docPath={docPath ?? ""}
            now={now}
            onError={onError}
            compactable={narrow}
            lead={
              docLead ? (
                <>
                  {header}
                  {strip}
                  {tabsBar}
                </>
              ) : undefined
            }
            onLead={setDocLeadOk}
          />
        );
      case "memo":
        return <MemoTab s={session} waitingCards={d.cards.length} onError={onError} onSent={afterSend} />;
      case "art":
        return <ArtifactsTab s={session} refreshKey={refreshKey} now={now} onError={onError} />;
      case "usage":
        return <SessionUsageTab s={session} refreshKey={refreshKey} onError={onError} />;
      case "oc":
        return <OcTab state={oc.state} problem={oc.problem} busy={ocToggling} onToggle={(on) => void toggleOc(on)} onToChat={wide ? undefined : () => setTab("chat")} />;
    }
  };
  // 대화가 아닌 보기의 맨 아래 줄: 제 입력이 없는 보기(정보·문서·아티팩트·사용량·opencode)에서 보낼 수 있으면
  const otherLine = !!session && tab !== "chat" && tab !== "memo" && tab !== "term" && blocked === null && !ocState;
  // 폰 문서 보기: 머리·칩 줄·탭을 DocsTab 보기 칸 맨 위로. 오류 띠·승인 카드 줄(.ccs-top)은 칸 밖(위)에 남아 늘 보인다(A1·A2 와 같게)
  const docLead = narrow && tab === "docs" && !!docPath && docLeadOk;

  return (
    <section className={`ccs-session ccs-session--${layout}${sideOpen && sidePanel ? " ccs-session--side" : ""}`} aria-label="세션">
      {!docLead && header}
      {errband}
      {!docLead && strip}
      <div
        className="ccs-session__body"
        ref={bodyRef}
        style={sidePanel && side.width !== null ? ({ "--side-w": `${side.width}px` } as CSSProperties) : undefined}
      >
        <div className="ccs-main" ref={mainRef}>
          {!docLead && tabsBar}
          {tab === "chat" ? (
            <div className="ccs-pane" id="ccs-pane-chat" role="tabpanel" {...swipe}>
              {ocState && (
                <OcBand state={ocState} problem={oc.problem} showCc={showCc} stopping={ocStopping} onShowCc={setShowCc} onStop={() => void stopOc()} />
              )}
              {/* 글·도구 줄 속 세션 폴더 안 파일 경로 → 이 세션 파일 탭(path-links.tsx) */}
              <SessionPathContext.Provider value={pathCtx}>
                {ocState && !showCc ? (
                  <OcTranscript state={ocState} now={now} stickSignal={stickSignal}>
                  </OcTranscript>
                ) : (
                  <Transcript
                    page={d.page}
                    problem={d.problem}
                    missing={false}
                    loadingOlder={d.loadingOlder}
                    stickSignal={stickSignal}
                    onOlder={(keep) => void d.older(keep)}
                    onRetry={d.retry}
                    askCard={d.cards.some((c) => Array.isArray((c.payload as { questions?: unknown } | undefined)?.questions))}
                  >
                    {/* 질문·권한 창 위 답 글이 기록에 아직 없으면 화면에서 읽은 것으로(2026-10-30) */}
                    {pending && <PendingReply text={pending} />}
                  </Transcript>
                )}
              </SessionPathContext.Provider>
              {/* 이 세션에서 기다리는 승인·질문 카드: 입력창 바로 위에 붙는다(기록을 굴려도 그 자리). 폰에서 위로 굴리면 한 줄로 접힌다(J2-4) */}
              <ApprovalRise cards={d.cards} onChange={d.updateCard} fold={riseFold} />
              {session && ocState ? (
                // opencode 모드: 같은 prompt 길(core 가 opencode 로 가름). Claude Code 쪽이 보낼 수 없는 세션이어도 core 가 판단한다
                <PromptComposer
                  s={session}
                  oc={{
                    busy: ocState.status === "busy" || ocState.status === "permission",
                    failed: ocState.status === "error" ? (ocState.error ?? "opencode 가 일을 끝내지 못했습니다") : null,
                    ...ocLastTurn(ocState.messages),
                  }}
                  onError={onError}
                  onSent={() => {
                    setStickSignal((n) => n + 1);
                    setTimeout(() => void oc.reload(), 600);
                  }}
                />
              ) : (
                session &&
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
                ))
              )}
            </div>
          ) : (
            <>
              <div className={`ccs-pane ccs-pane--${tab}`} id={`ccs-pane-${tab}`} role="tabpanel">
                {panelBody(tab)}
              </div>
              {/* 다른 보기(정보·문서…)에서도 승인 지면은 늘 세션에게 말하는 줄 바로 위 — 머리 위로 뜨지 않는다(J1-2).
                  메모·터미널은 제 입력이 있어 줄은 두지 않고 지면만 같은 자리(맨 아래)에. 폰에서는 한 줄로 접힌 채 시작한다(J2-4) */}
              {(hasCards || otherLine) && (
                <div className="ccs-dockline">
                  <ApprovalRise cards={d.cards} onChange={d.updateCard} fold={riseFold} />
                  {otherLine && session && <PromptComposer s={session} live={live} onError={onError} onSent={afterSend} />}
                </div>
              )}
            </>
          )}
        </div>
        {sidePanel && <SideResizer bodyRef={bodyRef} width={side.width} bodyWidth={side.bodyWidth} sideWidth={side.sideWidth} onChange={side.set} />}
        {sidePanel && (
          <aside className={`ccs-side ccs-side--${panelTab}`} aria-label="세션 패널" ref={sideRef}>
            {panelBar}
            <div className="ccs-side__body" id={`ccs-pane-${panelTab}`} role="tabpanel">
              {panelBody(panelTab)}
            </div>
          </aside>
        )}
      </div>
      {session && (
        <>
          <MoreSheet
            open={sheet === "more"}
            s={session}
            canManage={sendable}
            narrow={narrow}
            onPick={(k) => setSheet(k)}
            {...(ocOn ? {} : { onInterrupt: () => void interrupt() })}
            onPopOut={() => onPopOutShell("new")}
            {...(narrow ? { views: { now: tab, items: MAIN_TABS.filter((t) => t.id !== "oc" || ocToggleShown(oc.state) || tab === "oc").map(({ id, label }) => ({ id, label })), onPick: (t: SessionTab) => setTab(t) } } : {})}
            oc={ocToggleShown(oc.state) ? { on: oc.state.on, hint: ocToggleHint(oc.state), busy: ocToggling, onToggle: (on) => void toggleOc(on) } : undefined}
            onClose={() => setSheet(null)}
          />
          <RenameSheet open={sheet === "rename"} s={session} onClose={() => setSheet(null)} onError={onError} />
          <ModeSheet open={modeOpen} s={session} mode={liveMode} ocOn={ocOn} onClose={() => setModeOpen(false)} onChanged={() => live.refresh()} onError={onError} />
          <ModelSheet open={modelOpen} s={session} ocOn={ocOn} onClose={() => setModelOpen(false)} onChanged={onReload} onError={onError} />
          <EffortSheet open={effortOpen} s={session} ocOn={ocOn} onClose={() => setEffortOpen(false)} onChanged={onReload} onError={onError} />
          <UpdateSheet open={updateOpen} s={session} installed={installedOf(session, hosts)} ocOn={ocOn} onClose={() => setUpdateOpen(false)} onChanged={onReload} onError={onError} />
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
