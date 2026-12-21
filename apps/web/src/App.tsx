// OTTO 앱(docs/design.md §4 「앱 뼈대」, docs/decisions.md O-13·O-20). 자리 다섯 「오늘 · 계획 · 기록 · 작업실 · 들은 것」 + 「나와 OTTO」(설정). 주소는 nav.ts.
// 틀은 shell/: 폰은 지면 + 떠 있는 데스크(OTTO 줄 + 자리 줄, desk.tsx) + 오른쪽 위 상태 점(status-dot.tsx),
// 넓은 화면은 목차 단(contents-column.tsx) · 본문 단 · OTTO 여백 단(margin-column.tsx — 대화가 늘 열림). 틀 모양은 shell/frame.tsx Frame.
// 입력은 앱 전체에 OTTO 줄 하나(shell/use-line.ts): 「#이름 …」 시키기 → 말 명령 → 적기·할 일 → 대화(shell/route-line.ts).
// 대화(otto/conversation.tsx)는 폰에서 아래 시트(peek), 넓은 화면에서 여백 단 안. 대화는 하나(O-69) — 그 안의 말은 찾기(otto/find.tsx — 상태 점·⌘K)로도 찾는다.
// 작업실(U41): 세션 화면·세션 목록·승인함·사용량·자료실·맡긴 일은 workshop.tsx 가 그리고, 자료(세션·호스트·터미널)·새 세션 창·터미널 창은 App 이 든다.
// 프로젝트(U42b): 보고판(보관 포함)은 App 이 들고 작업실 목록·찾기·시키기 이름 맞추기에 같이 쓴다.
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Icon } from "./design/icon.tsx";
import { api, AuthError, type Approval, type CcHost, type CcSession } from "./api.ts";
import { OttoConversationHost } from "./otto/conversation.tsx";
import { spaceBadges } from "./badges.ts";
import { Find, findAfterKey, findKeyLabel } from "./otto/find.tsx";
import { EventsConnection, setGlobalConnection } from "./events.ts";
import { approvalToast, sessionToast, type LiveToast, type Viewing } from "./live-toasts.ts";
import { countMarks } from "./marks.ts";
import { NewSessionSheet } from "./new-session.tsx";
import { refreshMessage } from "./cc-screen/screen.tsx";
import { sessionHash, sessionKey, SessionsContext, type HostShells } from "./sessions.tsx";
import { AskingContext, askKindsOf } from "./asking.tsx";
import { ShellDock, type Dock } from "./shell-dock.tsx";
import { useTaskList } from "./tasks-view.tsx";
import { DispatchHost } from "./projects/dispatch-countdown.tsx";
import { CreateProjectSheet, useProjectBoard } from "./projects/workshop-list.tsx";
import { allProjects, projectHash } from "./projects/room-model.ts";
import { workshopBare, workshopPane, WorkshopScreen, type WorkshopActions, type WorkshopData } from "./workshop.tsx";
import { HeardScreen, heardEvent } from "./heard/heard.tsx";
import { coreHandlers, relayCore } from "./heard/core-events.ts";
import { dataHandlers, joinHandlers, relayData } from "./live-data.ts";
import { DiaryDraftScreen } from "./today/diary-draft.tsx";
import { TodayScreen } from "./today/today.tsx";
import { PlanSpace } from "./plan/plan-view.tsx";
import { RecordsBook } from "./records/book/book.tsx";
import {
  chatThreadOfHash,
  homeHash,
  isBlankHash,
  isDeep,
  loadTabMemory,
  parentHash,
  parseHash,
  rememberTab,
  restoreHash,
  saveTabMemory,
  SETTINGS_GROUPS,
  TALK_HASH,
  settingsGroup,
  tabLabel,
  tabLinkHash,
  tabOf,
  type Route,
  type TabId,
  type TabMemory,
} from "./nav.ts";
import { actionList, errandItems, paletteIdOf, projectItems, pushRecent, screenItems, sessionItems, type PaletteAction } from "./palette.ts";
import { ErrandsSpace, useErrands } from "./errands.tsx";
import { errandSummary } from "./errands-model.ts";
import { MeView } from "./me/me.tsx";
import { useEdgeBack } from "./swipe.ts";
import { Crash } from "./ui/crash.tsx";
import { Gate } from "./ui/gate.tsx";
import { toast, ToastHost } from "./ui/toast.tsx";
import { LOCAL, sameBuild, serverBuild, updateAndReload, updateStuck, type Build } from "./version.ts";
import { ContentsColumn } from "./shell/contents-column.tsx";
import { Desk } from "./shell/desk.tsx";
import { Frame, layoutOf, placeTransition, useCloseOnNav, useLayout, useRevealLine, type Layout } from "./shell/frame.tsx";
import { askContext, closeChatSheet, openChatSheet, openChatThreadFromHash } from "./shell/line-events.ts";
import { PlacesSheet } from "./shell/places-sheet.tsx";
import { PlaceRow, placeAlerts } from "./shell/place-row.tsx";
import { MeSheet, StatusDot, useConnState } from "./shell/status-dot.tsx";
import { useVoicePhase, VoiceToggle } from "./voice/voice-toggle.tsx";
import { DeskUsage, UsageLine } from "./shell/usage-glance.tsx";
import { followViewport } from "./shell/viewport.ts";
import { useUsageStatus } from "./shell/use-usage.ts";
import { usageGlance } from "./usage.ts";
import { useSummaries } from "./shell/summaries.ts";
import { markVisited, orderByVisit, useProjectVisits } from "./shell/project-visits.ts";
import { useLine } from "./shell/use-line.ts";
import "./shell/shell.css";
import "./inbox.css";
import { InboxScreen, useInboxUnseen } from "./inbox.tsx";
import { ToolsScreen } from "./tools/tools.tsx";
import { KeyLayer, useRovingList } from "./shell/key-layer.tsx";
import { keyboardLike, openKeySheet, type GoTarget } from "./shell/keys.ts";
import { toolById } from "./tools/registry.ts";
import { t as tt, useT } from "./i18n.ts";
import { PageSheetHost } from "./pages/page-sheet.tsx";
import { openPageSheet } from "./pages/pages-api.ts";
import { PagesScreen } from "./pages/pages-screen.tsx";
import { DocScreen } from "./otto/doc-frame.tsx";
import { relayDoc } from "./otto/docs-api.ts";
import { TabStrip } from "./shell/tab-strip.tsx";
import { TabAddSheet } from "./shell/tab-add.tsx";
import { addTab, closeTab, orderTabs, pushTarget, refreshTabs, useTabs, waitingIn } from "./shell/tabs.ts";
import { hashOfTarget, rememberName, targetKey, targetOf } from "./shell/view-target.ts";

/** 작업실 안 칸 이름 */
const WORKSHOP_TITLES = { sessions: "shell.sessions", approvals: "shell.approvals", usage: "shell.usage", drafts: "shell.library" } as const;

/** 화면 이름(화면 읽기·찾기) */
export function screenTitle(r: Route): string {
  if (r.view === "session") return tt("shell.session");
  if (r.view === "tab" && r.tab === "workshop") {
    if (r.path[0] === "projects" && r.path.length === 2) return tt("shell.project");
    const k = r.path.length === 1 ? r.path[0] : r.path[0] === "drafts" ? r.path[0] : null;
    const name = k && Object.hasOwn(WORKSHOP_TITLES, k) ? tt(WORKSHOP_TITLES[k as keyof typeof WORKSHOP_TITLES]) : undefined;
    if (name) return name;
  }
  if (r.view === "tab" && r.tab === "errands") return tt("shell.tabErrands");
  if (r.view === "tab" && r.tab === "plan") {
    if (r.path[0] === "interview") return tt("shell.planInterview");
    if (r.path[0] === "review") return tt("shell.planReview");
  }
  if (r.view === "settings") {
    const g = settingsGroup(r);
    return g ? (SETTINGS_GROUPS.find((x) => x.id === g)?.label ?? tt("shell.meAndOtto")) : tt("shell.meAndOtto");
  }
  if (r.view === "inbox") return tt("shell.inbox");
  if (r.view === "talk") return tt("shell.talk");
  if (r.view === "pages") return tt("shell.recByTopic");
  if (r.view === "doc") return tt("shell.doc");
  if (r.view === "tools") return toolById(r.path[0])?.name ?? tt("shell.tools");
  return tabLabel(r.tab);
}

/**
 * 자리 화면: tab·path 를 보고 화면을 고른다. data-tab·data-screen 은 OTTO 줄이 대화 맥락으로 싣는 값과 같다.
 * 작업실은 App 이 자료를 들고 WorkshopScreen 을 children 으로 넣는다.
 */
export function TabScreen({
  route,
  now = Date.now(),
  onBack = () => history.back(),
  onError = () => {},
  newBuild = false,
  refreshKey = 0,
  wide = false,
}: {
  route: Route;
  /** 두 칸을 놓을 만큼 넓은가(주제로 보기) */
  wide?: boolean;
  now?: number;
  onBack?: () => void;
  onError?: (e: unknown) => void;
  newBuild?: boolean;
  refreshKey?: number;
}) {
  const ctx = askContext(route);
  const label = screenTitle(route);
  let body: ReactNode = null;
  if (route.view === "tab" && route.tab === "today")
    body = route.path[0] === "diary" && /^\d{4}-\d{2}-\d{2}$/.test(route.path[1] ?? "") ? <DiaryDraftScreen day={route.path[1]!} onError={onError} /> : <TodayScreen onError={onError} />;
  else if (route.view === "tab" && route.tab === "plan") body = <PlanSpace path={route.path} onError={onError} />;
  else if (route.view === "tab" && route.tab === "heard") body = <HeardScreen path={route.path} now={now} onBack={onBack} onError={onError} />;
  else if (route.view === "tab" && route.tab === "records") body = <RecordsBook path={route.path} now={now} onError={onError} />;
  else if (route.view === "pages") body = <PagesScreen id={route.id} wide={wide} onError={onError} />;
  else if (route.view === "doc") body = <DocScreen id={route.id} onError={onError} />;
  else if (route.view === "settings") body = <MeView query={route.query} refreshKey={refreshKey} newBuild={newBuild} onError={onError} />;
  return (
    <section className={`tabscreen tabscreen--${ctx.tab}`} data-tab={ctx.tab} data-screen={ctx.screen} aria-label={label}>
      {body}
    </section>
  );
}

/**
 * 새 버전 쪽지(O-32, 2026-12-11 사용자 「업데이트 알림이 너무 눈에 안띄는 문제」·「업데이트 알람이 뜨면 세션이 한칸 내려가서 입력칸 아랫공간이 안보여」).
 * 옛 꼴은 본문 단 맨 위 caption 한 줄이라 눈에 잘 안 띄었고, 흐름 안에 있어 세션 화면(100% 높이)을 한 줄 밀어 입력칸 아래가 잘렸다.
 * 이제 화면 위 가운데 떠 있는 쪽지(흐름 밖 — 아무것도 밀지 않는다): 인주 점 · 「새 버전이 있어요」 · 인주 낱말 「지금 바꾸기」(한 번 누르면 다시 열기) · 「닫기」.
 * 닫으면 이번 실행 동안만 숨는다 — 앱을 다시 열면 또 뜬다(조르지 않되 잊히지도 않게).
 */
export function UpdateSlip({ stuck = false, busy = false, onUpdate, onClose }: { stuck?: boolean; busy?: boolean; onUpdate: () => void; onClose: () => void }) {
  const t = useT();
  return (
    <div className="shell-slip" role="status">
      <span className="shell-slip__dot" aria-hidden="true" />
      <span className="shell-slip__text">
        <span className="t-ui">{t("shell.updateReady")}</span>
        {stuck && <span className="t-caption shell-slip__sub">{t("shell.updateStuck")}</span>}
      </span>
      <button type="button" className="shell-slip__go" onClick={onUpdate} disabled={busy}>
        {busy ? t("shell.updating") : t("shell.updateNow")}
      </button>
      <button type="button" className="shell-slip__close" onClick={onClose} aria-label={t("shell.updateCloseLabel")} title={t("shell.close")}>
        <Icon name="close" size={16} />
      </button>
    </div>
  );
}

/** 보고판 읽기 실패는 조용히(옛 core·잠깐 끊김) — 로그인 만료만 알린다 */
const silentFns = new WeakMap<(e: unknown) => void, (e: unknown) => void>();
function silentUnlessAuth(f: (e: unknown) => void): (e: unknown) => void {
  let g = silentFns.get(f);
  if (!g) silentFns.set(f, (g = (e: unknown) => e instanceof AuthError && f(e)));
  return g;
}

function routeFromHash(): Route {
  // 빈 주소: 폰은 오늘, 그보다 넓으면 OTTO 대화(O-77)
  if (isBlankHash(location.hash)) history.replaceState(null, "", homeHash(layoutOf(window.innerWidth) === "phone"));
  const { route, canonical } = parseHash(location.hash);
  if (canonical !== null) history.replaceState(null, "", canonical);
  return route;
}

/** iOS 자판: 앱을 보이는 창(visualViewport) 자리·높이에 붙인다(shell/viewport.ts) */
function useViewportHeight() {
  useEffect(() => followViewport(), []);
}

/** 마지막으로 보던 화면(이 기기) — 10분 안에 다시 열면 그 화면으로(nav.ts restoreHash) */
const LAST_KEY = "otto.last";
function readLast(): { hash: string; at: number } | null {
  try {
    const v = JSON.parse(localStorage.getItem(LAST_KEY) ?? "null") as { hash?: unknown; at?: unknown } | null;
    return v && typeof v.hash === "string" && typeof v.at === "number" ? { hash: v.hash, at: v.at } : null;
  } catch {
    return null;
  }
}
function writeLast() {
  try {
    localStorage.setItem(LAST_KEY, JSON.stringify({ hash: location.hash, at: Date.now() }));
  } catch {
    // 개인 정보 보호 모드 등
  }
}

/** 넓은 화면 여백 단 접기(⌘\) — 이 기기에 기억 */
const MARGIN_KEY = "otto.marginClosed";
function readMarginClosed(): boolean {
  try {
    return localStorage.getItem(MARGIN_KEY) === "1";
  } catch {
    return false;
  }
}

/** 데스크를 그릴까: 세션 화면은 제 입력창이 있어 빠진다 */
export const hasDesk = (r: Route): boolean => r.view !== "session";

export function App() {
  // 언어가 바뀌면 틀 전체를 다시 그린다(자리 이름 등 getter 글)
  useT();
  useViewportHeight();
  const layout: Layout = useLayout();
  const wide = layout === "wide";
  const [route, setRoute] = useState<Route>(() => {
    const back = restoreHash(location.hash, readLast(), Date.now());
    if (back) history.replaceState(null, "", back);
    return routeFromHash();
  });
  const layoutRef = useRef(layout);
  layoutRef.current = layout;
  const routeRef = useRef(route);
  routeRef.current = route;
  const tab = tabOf(route);
  /** 앱 안에서 깊이 1 로 들어왔으면 뒤로는 history.back(), 알림 등으로 바로 열었으면 자리 첫 화면으로 */
  const backable = useRef(false);
  /** 자리별 마지막 자리와, 자리 낱말을 누른 시각(그렇게 깊이 1 로 들어오면 뒤로는 앞 자리가 아니라 그 자리 첫 화면) */
  const [tabMem, setTabMem] = useState<TabMemory>(() => loadTabMemory());
  const tabJumpAt = useRef(0);
  const onTab = useCallback(() => {
    tabJumpAt.current = Date.now();
  }, []);
  const [now, setNow] = useState(Date.now());
  const [palette, setPalette] = useState(false);
  const [me, setMe] = useState(false);
  // 폰 데스크 OTTO 점(「나와 OTTO」 단추)의 연결 표시 · 자리표시 「말로 조작 듣는 중」(O-46)
  const conn = useConnState();
  const voicePhase = useVoicePhase();
  const [marginClosed, setMarginClosed] = useState(readMarginClosed);
  const [chatOpen, setChatOpen] = useState(false);
  const [newer, setNewer] = useState<Build | null>(null);
  const [updating, setUpdating] = useState(false);
  /** 닫은 새 버전 쪽지(그 빌드) — 이번 실행 동안만 */
  const [slipClosed, setSlipClosed] = useState<string | null>(null);
  const [needLogin, setNeedLogin] = useState(false);
  const [pending, setPending] = useState<Approval[]>([]);
  const [sessions, setSessions] = useState<CcSession[]>([]);
  // 작업실(U41): 호스트·터미널·세션 목록을 한 번이라도 받았나, 떠 있는 터미널 창, 새 세션 창
  const [hosts, setHosts] = useState<CcHost[]>([]);
  const [ccLoaded, setCcLoaded] = useState(false);
  const [shells, setShells] = useState<HostShells[]>([]);
  const [dock, setDock] = useState<Dock | null>(null);
  const [dockMin, setDockMin] = useState(false);
  /** 새 세션 시트: false = 닫힘, true = 평소, {host, path} = 프로젝트 방에서 그 저장소를 미리 고름 */
  const [newSession, setNewSession] = useState<boolean | { host: string; path: string }>(false);
  /** 작업실 화면을 다시 읽게 하는 신호(세션·승인·메모 이벤트) */
  const [ccKey, setCcKey] = useState(0);
  /** 새 시안·새 판(drafts.updated) */
  const [draftsKey, setDraftsKey] = useState(0);
  /** 심부름(맡긴 일) 목록·화면·자리 숫자(tasks.*) */
  const [tasksKey, setTasksKey] = useState(0);
  /** 프로젝트 보고판·방(U42b): projects.updated 는 바로, 세션 변화는 3초에 한 번으로 묶어 다시 읽는다 */
  const [projKey, setProjKey] = useState(0);
  const [newProject, setNewProject] = useState(false);
  const projTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const bumpProjects = useCallback((soon = false) => {
    if (!soon) {
      setProjKey((k) => k + 1);
      return;
    }
    if (projTimer.current) return;
    projTimer.current = setTimeout(() => {
      projTimer.current = null;
      setProjKey((k) => k + 1);
    }, 3000);
  }, []);
  const [googleReconnect, setGoogleReconnect] = useState(false);
  const [usageKey, setUsageKey] = useState(0);
  const usageNow = useUsageStatus(usageKey, true, true);
  /** 대화·승인 이벤트 신호 — 열린 대화를 다시 읽는다(U18) */
  const [chatSignal, setChatSignal] = useState(0);
  /** 구독 토큰이 없어 OTTO 가 답할 수 없음(/api/status agentAuthConfigured 가 false 일 때만) */
  const [agentMissing, setAgentMissing] = useState(false);

  const handleError = useCallback((e: unknown) => {
    if (e instanceof AuthError) setNeedLogin(true);
    else {
      const msg = e instanceof Error ? e.message : String(e);
      toast(tt("shell.failed"), { body: msg, tone: "error", key: `err:${msg}` });
    }
  }, []);

  // 알림 주소 #/today?thread=<id> → 그 대화를 연다(열고 나면 첫 화면 주소로 바꿔 적어 다시 열리지 않게). 처음 열 때도 한 번 본다
  useEffect(() => {
    const openThread = () => {
      if (!chatThreadOfHash(location.hash)) return;
      const r = parseHash(location.hash).route;
      openChatThreadFromHash(location.hash, askContext(r));
      // 폰은 오늘 위 시트로, 넓으면 대화 한 장으로(O-77)
      const home = homeHash(layoutRef.current === "phone");
      history.replaceState(null, "", home);
      setRoute(parseHash(home).route);
    };
    // 대화 쪽(OttoConversationHost)이 먼저 귀를 열도록 한 박자 뒤
    const t = setTimeout(openThread, 0);
    window.addEventListener("hashchange", openThread);
    return () => {
      clearTimeout(t);
      window.removeEventListener("hashchange", openThread);
    };
  }, []);
  // 주소 → 화면(자리가 바뀌면 본문 단만 교차 페이드 — View Transitions)
  useEffect(() => {
    const onHash = () => {
      const next = routeFromHash();
      const prev = routeRef.current;
      const jumped = Date.now() - tabJumpAt.current < 1000;
      tabJumpAt.current = 0;
      backable.current = !jumped && isDeep(next) && (isDeep(prev) ? backable.current : true);
      placeTransition(() => setRoute(next), tabOf(prev), tabOf(next));
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);
  // 보던 화면·자리별 마지막 자리·찾기 최근에 간 곳 적기
  useEffect(() => {
    writeLast();
    setTabMem((m) => {
      const next = rememberTab(m, location.hash);
      if (next !== m) saveTabMemory(next);
      return next;
    });
    const id = paletteIdOf(route);
    if (id) pushRecent(id);
  }, [route]);
  useEffect(() => {
    const onHide = () => document.visibilityState === "hidden" && writeLast();
    document.addEventListener("visibilitychange", onHide);
    return () => document.removeEventListener("visibilitychange", onHide);
  }, []);
  const back = useCallback(() => {
    if (backable.current) history.back();
    else location.hash = parentHash(routeRef.current);
  }, []);
  const mainRef = useRef<HTMLDivElement>(null);
  useEdgeBack(mainRef, isDeep(route) && layout === "phone", back);
  const routeKey = route.view === "tab" ? `${route.tab}/${route.path.join("/")}` : route.view === "session" ? `s/${route.host}/${route.sessionId}` : route.view === "inbox" ? "inbox" : route.view === "tools" ? `tools/${route.path[0] ?? ""}` : route.view === "pages" && wide ? "pages" : route.view === "settings" ? "settings" : askContext(route).screen;
  // 알림함에서 안 본 수(O-32) — 화면을 옮길 때마다 다시 읽는다
  const [inboxUnseen, setInboxUnseen] = useInboxUnseen(routeKey);
  // 자리를 옮기면 본문 단을 맨 위로
  useEffect(() => {
    mainRef.current?.scrollTo({ top: 0 });
  }, [routeKey]);

  // 새 버전 확인: 열 때, 앱이 다시 앞으로 나올 때, 10분마다
  useEffect(() => {
    const check = () => void serverBuild().then((b) => setNewer(b && !sameBuild(LOCAL, b) ? b : null));
    check();
    const onVis = () => document.visibilityState === "visible" && check();
    document.addEventListener("visibilitychange", onVis);
    const t = setInterval(check, 10 * 60_000);
    return () => {
      document.removeEventListener("visibilitychange", onVis);
      clearInterval(t);
    };
  }, []);

  /** 화면 안 알림 토스트(live-toasts.ts): 지금 보는 세션은 빼고, 누르면 그 자리로 */
  const sessionsRef = useRef(sessions);
  sessionsRef.current = sessions;
  const viewing = useCallback((): Viewing => {
    const r = routeRef.current;
    return { session: r.view === "session" ? { host: r.host, sessionId: r.sessionId } : null, momoChat: false };
  }, []);
  const showLive = useCallback((t: LiveToast | null) => {
    if (!t || document.visibilityState !== "visible") return;
    toast(t.title, { body: t.body, tone: t.tone, key: t.key, timeout: 12_000, onClick: () => (location.hash = t.href) });
  }, []);
  /** 이미 본 기다리는 승인(새로 생긴 것만 토스트) — 처음 읽기 전엔 null */
  const knownPending = useRef<Set<string> | null>(null);
  const loadPending = useCallback(
    (announce = false) =>
      void api
        .approvals("pending")
        .then((list) => {
          setPending(list);
          const known = knownPending.current;
          knownPending.current = new Set(list.map((a) => a.id));
          if (announce && known) for (const a of list) if (!known.has(a.id)) showLive(approvalToast(a, viewing()));
        })
        .catch(handleError),
    [handleError, showLive, viewing],
  );
  const loadSessions = useCallback(
    () =>
      void api
        .ccSessions()
        .then((d) => {
          setSessions(d.sessions);
          setHosts(d.hosts);
          setCcLoaded(true);
        })
        .catch(() => {}),
    [],
  );
  const loadShells = useCallback(
    () =>
      void api
        .shells()
        .then((d) => setShells(d.hosts))
        .catch(() => {}),
    [],
  );
  useEffect(() => {
    loadPending();
    loadSessions();
    loadShells();
    void refreshTabs();
    void api
      .status()
      .then((st) => setAgentMissing(st.agentAuthConfigured === false))
      .catch(() => {});
    void api
      .settings()
      .then((s) => setGoogleReconnect(!!s.google?.needsReconnect))
      .catch(() => {});
  }, [loadPending, loadSessions, loadShells]);
  const bumpChat = useCallback(() => setChatSignal((n) => n + 1), []);
  useEffect(() => {
    // 들은 것 첫 화면·대화 상세·대화가 받는 이벤트(명령 결과·회의록 권함·후보함 — U44)는 window "otto:core" 로 알린다
    const core = coreHandlers((e) => relayCore(e));
    // 열린 오늘·계획·기록 화면이 다시 읽는 자료 변경(G3-2)은 window "otto:data" 로(replay 는 빼고)
    const data = dataHandlers((e) => relayData(e));
    const conn = new EventsConnection(
      "/api/events",
      joinHandlers(
        {
          ...core,
          "approval.created": (_ev, info) => {
            loadPending(!info.replay);
            bumpChat();
            setCcKey((k) => k + 1);
          },
          "approval.updated": () => {
            loadPending();
            bumpChat();
            setCcKey((k) => k + 1);
          },
          "chat.turn_started": bumpChat,
          "chat.turn_completed": bumpChat,
          "cc.session_updated": (ev, info) => {
            loadSessions();
            setCcKey((k) => k + 1);
            bumpProjects(true);
            if (info.replay) return;
            const d = JSON.parse(ev.data as string) as { host?: string; sessionId?: string; state?: string; prevState?: string | null };
            const s = sessionsRef.current.find((x) => x.host === d.host && x.sessionId === d.sessionId);
            showLive(sessionToast(d, s, viewing()));
          },
          "cc.host_updated": () => {
            loadSessions();
            setCcKey((k) => k + 1);
          },
          // 세션 메모(메모 탭·목록 메모 수)
          "cc.notes_updated": () => setCcKey((k) => k + 1),
          "cc.shells_changed": loadShells,
          "drafts.updated": () => setDraftsKey((k) => k + 1),
          // 위쪽 탭·대화 안 문서(O-77)
          "tabs.updated": () => void refreshTabs(),
          "docs.updated": (ev, info) => {
            if (!info.replay) relayDoc((JSON.parse(ev.data as string) as { id?: string }).id ?? "");
            void refreshTabs();
          },
          "tasks.updated": () => setTasksKey((k) => k + 1),
          "projects.updated": () => {
            bumpProjects();
            void refreshTabs();
          },
          "talk.project": (ev, info) => {
            bumpProjects();
            core["talk.project"]!(ev, info);
          },
          "tasks.script_updated": () => setTasksKey((k) => k + 1),
          "cc.usage_updated": () => setUsageKey((k) => k + 1),
          // 들은 것: 대화 줄 · 안 칸 자료(자막은 몇 초마다 와도 이 화면이 열려 있을 때만 받는다)
          "candidates.changed": (ev, info) => {
            heardEvent("talk");
            core["candidates.changed"]!(ev, info);
          },
          "g2.talk_summarized": () => heardEvent("talk"),
          "g2.updated": () => heardEvent("pane"),
          "g2.caption": () => heardEvent("pane"),
          "g2.conversation_closed": () => heardEvent("pane"),
          "g2.conversation_judged": () => heardEvent("pane"),
          "g2.suggestion": () => heardEvent("pane"),
        },
        data,
      ),
      {
        onReopen: () => {
          loadPending(true);
          loadSessions();
          loadShells();
          void refreshTabs();
          setCcKey((k) => k + 1);
          bumpChat();
          setUsageKey((k) => k + 1);
          bumpProjects();
          heardEvent("all");
        },
      },
    );
    setGlobalConnection(conn);
    conn.start();
    const onVis = () => {
      if (document.visibilityState !== "visible") return;
      conn.nudge();
      setNow(Date.now());
    };
    document.addEventListener("visibilitychange", onVis);
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => {
      document.removeEventListener("visibilitychange", onVis);
      clearInterval(t);
      conn.stop();
      setGlobalConnection(null);
    };
  }, [loadPending, loadSessions, loadShells, bumpChat, showLive, viewing, bumpProjects]);

  // 주소가 바뀌면(알림·결과 줄·뒤로 가기) 덮개를 닫는다 — 찾기 지면이 남아 바뀐 뒤 화면을 가리지 않게(J4-6)
  useCloseOnNav(
    useCallback(() => {
      setPalette(false);
      setMe(false);
      setAdding(false);
    }, []),
  );
  // 찾기에서 고른 기록 줄을 기록장에서 가운데로 데려와 물들인다
  useRevealLine();
  const openSearch = useCallback(() => setPalette(true), []);
  // ⌘K·Ctrl+K: 어디서나 찾기(터미널 안 Ctrl+K 는 셸 것). ⌘\: 넓은 화면 여백 단 접기
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === "\\") {
        e.preventDefault();
        setMarginClosed((c) => {
          try {
            localStorage.setItem(MARGIN_KEY, c ? "0" : "1");
          } catch {
            // 막힌 저장소
          }
          return !c;
        });
        return;
      }
      const next = findAfterKey(e, e.target as Element | null, palette);
      if (next === palette) return;
      e.preventDefault();
      setPalette(next);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [palette]);

  // 기다리는 승인을 세션별로 센다(세션 줄 「답하기」·자리 알림)
  const bySession = useMemo(() => countMarks(pending, new Set(sessions.map(sessionKey)), new Set()).bySession, [pending, sessions]);
  // 세션별 기다리는 카드 종류(질문·승인) — 세션이 보이는 모든 자리의 강조(asking.tsx, O-68)
  const askKinds = useMemo(() => askKindsOf(pending), [pending]);
  const summaries = useSummaries(true, projKey + ccKey);
  const badges = useMemo(
    () => spaceBadges(pending, sessions, bySession, { unread: 0, g2Off: false, newBuild: !!newer, googleReconnect }),
    [pending, sessions, bySession, newer, googleReconnect],
  );
  // 작업실 숫자 = 승인·질문 카드를 기다리는 세션 수(사실만 — O-30 「내 차례」 판단 없음)
  // 심부름 숫자 = 확인 필요 수(O-31 — Aside 가 묻거나 실패한 심부름, 사실만)
  const errands = useErrands(tasksKey);
  const alerts = useMemo(
    () => placeAlerts(badges, { listening: summaries.listening, planDue: summaries.planDue, errandsCheck: errands?.check ?? 0 }),
    [badges, summaries.listening, summaries.planDue, errands?.check],
  );

  const projectBoard = useProjectBoard(projKey, silentUnlessAuth(handleError));
  const projectList = useMemo(() => allProjects(projectBoard.board), [projectBoard.board]);
  const keyLabel = useMemo(findKeyLabel, []);
  const paletteItems = useMemo(
    () => [
      ...projectItems(projectList, askKinds),
      ...errandItems(errands?.errands ?? []),
      ...sessionItems(sessions, bySession, askKinds),
      ...screenItems(),
      ...actionList(hosts.some((h) => h.connected), true, keyboardLike()),
    ],
    [projectList, errands, sessions, bySession, askKinds, hosts],
  );
  const onPaletteAction = useCallback((a: PaletteAction) => {
    if (a.type === "page") openPageSheet({ id: a.id });
    else if (a.type === "message") openChatSheet({ threadId: a.threadId, messageId: a.id, context: askContext(routeRef.current) });
    else if (a.type === "newSession") setNewSession(true);
    else if (a.type === "newProject") setNewProject(true);
    else if (a.type === "keys") openKeySheet();
  }, []);
  const hashOf = useCallback((t: TabId) => tabLinkHash(t, tab, tabMem), [tab, tabMem]);
  const toTop = useCallback(() => mainRef.current?.scrollTo({ top: 0, behavior: "smooth" }), []);

  // 단축키(O-38 — shell/keys.ts): G 가기는 목차 단을 누른 것과 같다(자리 기억 · 뒤로 쌓지 않음)
  const keyGo = useCallback(
    (to: GoTarget) => {
      onTab();
      location.hash = "tab" in to ? hashOf(to.tab) : to.hash;
    },
    [onTab, hashOf],
  );
  // Esc 의 마지막: 한 단계 뒤로(깊이 1 화면, 또는 자리 안 갈래 — 기록 렌즈·계획 인터뷰 등). 자리 첫 화면에서는 아무것도 안 한다
  const keyBack = useCallback(() => {
    const r = routeRef.current;
    if (!(isDeep(r) || (r.view === "tab" && r.path.length > 0 && r.tab !== "workshop"))) return false;
    back();
    return true;
  }, [back]);
  // N: 자리가 등록한 것이 없을 때 — 작업실·세션은 새 세션, 계획은 「+ 목표」, 기록은 OTTO 줄(적기는 줄로)
  const keyNew = useCallback(() => {
    const r = routeRef.current;
    if (r.view === "session" || (r.view === "tab" && r.tab === "workshop")) {
      setNewSession(true);
      return true;
    }
    if (r.view === "tab" && r.tab === "plan") {
      const add = mainRef.current?.querySelector<HTMLElement>("button.plan-add");
      add?.click();
      return !!add;
    }
    if (r.view === "tab" && r.tab === "records") {
      const el = document.querySelector<HTMLElement>("textarea.shell-line__input");
      el?.focus();
      return !!el;
    }
    return false;
  }, []);
  // 도구 첫 화면 목록(O-39 화면은 그대로 두고 여기서 J/K 등록)
  useRovingList(mainRef, { items: "a.tools-row__in", enabled: route.view === "tools" });

  // OTTO 줄 하나(데스크·여백 단·대화 시트 발이 함께 쓴다)
  const line = useLine({ route, projects: projectList, onError: handleError, toOtto: layout !== "phone" });
  const openFrom = useCallback((href: string) => {
    if (href === "chat") openChatSheet({ context: askContext(routeRef.current) });
    else location.hash = href;
  }, []);

  // 작업실(U41 — workshop.tsx): 터미널 창 열기·닫기·끄기, 세션 상황 새로 받기
  const openShell = useCallback((host: string, shellId: string, fromSession?: string) => {
    setDockMin(false);
    setDock((d) => (d && shellId !== "new" && d.host === host && d.shellId === shellId ? d : { host, shellId, fromSession: fromSession ?? null, seq: Date.now() }));
  }, []);
  const closeShell = useCallback(() => {
    setDock(null);
    setTimeout(loadShells, 600);
  }, [loadShells]);
  const killShell = useCallback(
    (host: string, shellId: string) => {
      setDock((d) => (d?.host === host && d.shellId === shellId ? null : d));
      api
        .shellKill(host, shellId)
        .then(() => setTimeout(loadShells, 300))
        .catch(handleError);
    },
    [loadShells, handleError],
  );
  const refreshCc = useCallback(async () => {
    try {
      const r = await api.ccRefresh();
      const m = refreshMessage(r);
      toast(m.title, { tone: m.tone, ...(m.body ? { body: m.body } : {}), timeout: m.body ? 6000 : 2500 });
      setTimeout(() => {
        loadSessions();
        setCcKey((k) => k + 1);
      }, 1000);
    } catch (e) {
      if (e instanceof AuthError) handleError(e);
      else toast(tt("shell.refetchFailed"), { tone: "error", body: e instanceof Error ? e.message : String(e) });
    }
  }, [loadSessions, handleError]);
  const wsPane = workshopPane(route);
  const onErrands = route.view === "tab" && route.tab === "errands";
  const tasks = useTaskList(tasksKey, onErrands, handleError);
  const wsData: WorkshopData = {
    sessions,
    hosts,
    shells,
    pending,
    pendingBySession: bySession,
    loaded: ccLoaded,
    dockShell: dock,
    ccDot: badges.ccError,
    board: projectBoard.board,
    projectsKey: projKey + tasksKey,
  };
  const wsAct: WorkshopActions = {
    onNewSession: () => setNewSession(true),
    onRefresh: refreshCc,
    onReload: () => {
      loadSessions();
      setCcKey((k) => k + 1);
    },
    onOpenShell: openShell,
    onKillShell: killShell,
    onApprovalChange: () => loadPending(),
    onError: handleError,
    onNewSessionAt: (at) => setNewSession(at ?? true),
    onCreateProject: () => setNewProject(true),
    onReloadProjects: projectBoard.reload,
  };
  const wideLike = layout !== "phone";
  const startUpdate = () => {
    if (!newer) return;
    setUpdating(true);
    void updateAndReload(newer);
  };
  const screen = wsPane ? (
    <WorkshopScreen pane={wsPane} wide={wideLike} data={wsData} now={now} refreshKey={ccKey} draftsKey={draftsKey} onBack={back} act={wsAct} />
  ) : route.view === "tab" && route.tab === "errands" ? (
    <ErrandsSpace path={route.path} list={tasks.data} signal={tasksKey} now={now} projects={projectList} onListChanged={tasks.reload} onError={handleError} />
  ) : route.view === "tools" ? (
    <ToolsScreen path={route.path} now={now} onError={handleError} />
  ) : route.view === "inbox" ? (
    <InboxScreen now={now} newBuild={!!newer} onUpdate={startUpdate} onSeen={() => setInboxUnseen(0)} onError={handleError} />
  ) : (
    <TabScreen route={route} now={now} onBack={back} onError={handleError} newBuild={!!newer} refreshKey={usageKey} wide={wide} />
  );

  const notice =
    // 알림함은 지면 맨 위에 같은 줄을 둔다 — 쪽지를 겹쳐 띄우지 않는다
    needLogin || !newer || route.view === "inbox" || slipClosed === `${newer.sha}@${newer.builtAt}` ? null : (
      <UpdateSlip
        stuck={updateStuck()}
        busy={updating}
        onUpdate={() => {
          setUpdating(true);
          void updateAndReload(newer);
        }}
        onClose={() => setSlipClosed(`${newer.sha}@${newer.builtAt}`)}
      />
    );

  const showDesk = hasDesk(route);
  const talk = route.view === "talk";
  // 대화 한 장과 문서에서는 여섯 자리 중 켜진 것이 없다(O-77)
  const placeTab: typeof tab = talk || route.view === "doc" ? "settings" : tab;
  const marginOn = talk || (wide && !marginClosed && route.view !== "session");
  const projectId = route.view === "tab" && route.tab === "workshop" && route.path[0] === "projects" && route.path[1] ? route.path[1] : null;
  // 홈 왼쪽 프로젝트 목록: 최근 들른 순(방 또는 그 프로젝트의 세션 화면에 들어오면 적음)
  const visits = useProjectVisits();
  const sessionProject = route.view === "session" ? (projectList.find((p) => p.sessions.some((x) => x.host === route.host && x.sessionId === route.sessionId))?.id ?? null) : null;
  const visitedId = projectId ?? sessionProject;
  useEffect(() => {
    if (visitedId) markVisited(visitedId);
  }, [visitedId]);
  // 위쪽 탭(O-77): 지금 보는 대상과 같은 열쇠의 탭이 켜진다. 이름은 읽은 것을 적어 두어 대화 맥락에 함께 싣는다
  const tabs = useTabs();
  const target = targetOf(route);
  const activeTab = target ? targetKey(target) : null;
  const [adding, setAdding] = useState(false);
  for (const p of projectList) rememberName("project", p.id, p.name);
  useEffect(() => {
    if (activeTab) pushTarget(activeTab);
  }, [activeTab]);
  const tabWaiting = useMemo(
    () => Object.fromEntries(tabs.flatMap((x) => (x.kind === "project" ? [[x.key, waitingIn(projectList.find((p) => p.id === x.ref)?.sessions ?? [], askKinds)]] : []))),
    [tabs, projectList, askKinds],
  );
  const tabFail = useCallback(
    (e: unknown) => {
      if (e instanceof AuthError) handleError(e);
      else toast(tt("shell.tabFailed"), { tone: "error", key: "tabs" });
    },
    [handleError],
  );
  const onCloseTab = useCallback(
    (key: string) => {
      // 보던 탭을 닫으면 대화로(없어진 탭의 화면에 남지 않게)
      const r = targetOf(routeRef.current);
      if (r && targetKey(r) === key && layoutRef.current !== "phone") location.hash = TALK_HASH;
      closeTab(key).catch(tabFail);
    },
    [tabFail],
  );
  const onOrderTabs = useCallback((keys: string[]) => void orderTabs(keys).catch(tabFail), [tabFail]);
  // 폰: 첫 화면은 그대로 두고(O-77), 대화 한 장과 탭으로 연 화면에서만 탭 줄을 보인다
  const phoneTabs = talk || route.view === "doc" || route.view === "pages" || (target !== null && target.kind !== "today" && tabs.some((x) => x.key === activeTab));
  const tabStrip =
    layout !== "phone" || phoneTabs ? (
      <TabStrip tabs={tabs} active={activeTab} talkOn={talk} waiting={tabWaiting} talkWaiting={badges.momo?.n ?? 0} onAdd={() => setAdding(true)} onClose={onCloseTab} onOrder={onOrderTabs} />
    ) : undefined;
  const contentsProjects = useMemo(() => {
    const activeAt = Object.fromEntries(projectList.map((p) => [p.id, p.lastActiveAt ? Date.parse(p.lastActiveAt) || 0 : 0]));
    return orderByVisit(summaries.projects, visits, activeAt);
  }, [summaries.projects, visits, projectList]);
  const places = <PlaceRow current={placeTab} alerts={alerts} hashOf={hashOf} onPick={onTab} onAgain={toTop} />;
  // 폰 대화 시트 아래에도 자리 줄(O-73): 누르면 시트를 닫고 그 자리로
  const sheetPlaces = (
    <PlaceRow
      current={placeTab}
      alerts={alerts}
      hashOf={hashOf}
      onPick={() => {
        onTab();
        closeChatSheet();
      }}
      onAgain={closeChatSheet}
    />
  );
  const chatHost = (variant: "sheet" | "margin", foot?: ReactNode) => (
    <OttoConversationHost
      tab={tab}
      variant={variant}
      signal={chatSignal}
      googleBroken={googleReconnect}
      agentMissing={agentMissing}
      onApprovalChange={() => loadPending()}
      onError={handleError}
      context={askContext(route)}
      onOpenChange={setChatOpen}
      {...(foot !== undefined ? { foot } : {})}
    />
  );
  // 늘 보이는 사용량(O-40): 목차 단 한 줄 · 폰 데스크 윗변 괘선. core 가 읽어 둔 값만 1분마다(+ 사용량 소식)
  const glance = usageGlance(usageNow.status, { now, failed: usageNow.failed });
  const meAlert = badges.settingsDot || inboxUnseen > 0;
  const deskFloat =
    showDesk && !marginOn && !(chatOpen && !wide) ? (
      <Desk
        line={line}
        tab={tab}
        onOpen={openFrom}
        voiceOn={voicePhase === "listening"}
        {...(layout === "phone"
          ? {
              places,
              usage: <DeskUsage m={glance} />,
              // 폰(O-46): OTTO 점 = 「나와 OTTO」 단추, 마이크 왼쪽 = 말로 조작 켜기(오른쪽 위 fixed 알약을 걷음)
              me: { onOpen: () => setMe(true), conn, alert: meAlert },
              voice: <VoiceToggle compact />,
            }
          : {})}
      />
    ) : null;

  return (
    <SessionsContext.Provider value={sessions}>
      <AskingContext.Provider value={askKinds}>
      <Frame
        route={route}
        layout={layout}
        notice={notice}
        mainRef={mainRef}
        bare={workshopBare(wsPane, wideLike) || (wideLike && (route.view === "doc" || route.view === "pages"))}
        tabs={tabStrip}
        onBack={back}
        contents={
          <ContentsColumn
            current={placeTab}
            currentProject={projectId}
            talkOn={talk}
            recordOn={target?.kind === "record" ? target.id : route.view === "pages" ? "topics" : null}
            lines={{ ...summaries.lines, errands: errandSummary(errands), ...(alerts.workshop?.kind === "count" ? { workshop: alerts.workshop.label } : {}) }}
            alerts={alerts}
            projects={contentsProjects}
            hashOf={hashOf}
            onPick={onTab}
            onAgain={toTop}
            onMe={() => setMe(true)}
            alert={badges.settingsDot}
            inbox={{ unseen: inboxUnseen, on: route.view === "inbox" }}
            toolsOn={route.view === "tools"}
            usage={<UsageLine m={glance} onPick={onTab} />}
            libraryOn={route.view === "tab" && route.tab === "workshop" && route.path[0] === "drafts"}
          />
        }
        margin={
          marginOn
            ? chatHost(
                "margin",
                <Desk
                  line={line}
                  tab={tab}
                  onOpen={openFrom}
                  variant="dock"
                  {...(layout === "phone" ? { places, me: { onOpen: () => setMe(true), conn, alert: meAlert }, voice: <VoiceToggle compact />, voiceOn: voicePhase === "listening" } : {})}
                />,
              )
            : undefined
        }
        desk={deskFloat}
        status={
          <>
            {/* 폰 말로 조작 켜기는 데스크 OTTO 줄(세션 화면은 작성기 아래 줄)로 옮겼다(O-46) */}
            <StatusDot alert={meAlert} onClick={() => setMe(true)} />
          </>
        }
      >
        <Crash where={tab} home={parentHash(route)} resetKey={JSON.stringify(route.view === "settings" ? [...route.query] : route)}>
          {screen}
        </Crash>
      </Frame>
      {!marginOn && chatHost("sheet", showDesk ? <Desk line={line} tab={tab} onOpen={openFrom} variant="dock" {...(layout === "phone" ? { places: sheetPlaces } : {})} /> : undefined)}
      <PlacesSheet current={tab} alerts={alerts} hashOf={hashOf} onPick={onTab} />
      <ToastHost />
      <PageSheetHost />
      <TabAddSheet
        open={adding}
        tabs={tabs}
        now={activeTab}
        projects={projectList}
        onAdd={(kind, ref) => {
          setAdding(false);
          // 사용자가 더한 탭은 바로 보여 준다
          addTab(kind, ref).then(() => (location.hash = hashOfTarget(kind, ref)), tabFail);
        }}
        onCloseTab={onCloseTab}
        onOrder={onOrderTabs}
        onClose={() => setAdding(false)}
      />
      <KeyLayer go={keyGo} back={keyBack} fallbackNew={keyNew} findKey={keyLabel} />
      {needLogin && (
        // 로그인 화면(docs/design.md §5.7): 워드마크 + 한 문장 + 행동 하나. 새로 고침은 서비스 워커가 저장된 화면을 띄워 로그인으로 안 가므로
        // 서비스 워커가 안 가로채는 /api/login 으로 간다
        <Gate sentence={tt("shell.signedOutTitle")} sub={tt("shell.signedOutSub")} action={tt("shell.signInAgain")} onAction={() => location.assign("/api/login")} cover />
      )}
      <MeSheet
        open={me}
        onClose={() => setMe(false)}
        now={now}
        usageKey={usageKey}
        keyLabel={wideLike ? keyLabel : null}
        newBuild={!!newer}
        googleReconnect={googleReconnect}
        inboxUnseen={inboxUnseen}
        onSearch={openSearch}
        onUpdate={() => {
          if (!newer) return;
          setUpdating(true);
          void updateAndReload(newer);
        }}
        onError={handleError}
      />
      <Find open={palette} items={paletteItems} onClose={() => setPalette(false)} onAction={onPaletteAction} />
      <DispatchHost projects={projectList} onError={handleError} />
      <CreateProjectSheet
        open={newProject}
        hosts={hosts.filter((h) => h.connected)}
        onClose={() => setNewProject(false)}
        onCreated={(p) => {
          setNewProject(false);
          projectBoard.reload();
          location.hash = projectHash(p.id);
        }}
        onError={handleError}
      />
      {newSession && (
        <NewSessionSheet
          hosts={hosts.filter((h) => h.connected)}
          {...(typeof newSession === "object" ? { initialHost: newSession.host, initialPath: newSession.path } : {})}
          onClose={() => setNewSession(false)}
          onStarted={(host, sessionId) => {
            setNewSession(false);
            loadSessions();
            setCcKey((k) => k + 1);
            // 결과는 시트가 토스트로 알린다
            if (sessionId) location.hash = sessionHash({ host, sessionId });
          }}
          onError={handleError}
        />
      )}
      {dock && (
        <ShellDock
          dock={dock}
          minimized={dockMin}
          onMinimize={() => setDockMin(true)}
          onRestore={() => setDockMin(false)}
          onClose={closeShell}
          onShellId={(id) => {
            setDock((d) => d && { ...d, shellId: id });
            setTimeout(loadShells, 300);
          }}
          onError={handleError}
        />
      )}
      </AskingContext.Provider>
    </SessionsContext.Provider>
  );
}
