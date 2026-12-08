// OTTO 앱 틀(docs/migration.md U17 — 모모 App.tsx 리디자인 A 틀을 바탕으로 다시 짬, docs/decisions.md O-12·O-13, docs/frame.md).
// 탭 다섯 「오늘 · 계획 · 기록 · 작업실 · 들은 것」 + 탭 밖 설정. 주소는 nav.ts.
// 넓은 화면(≥900px): 왼쪽 아이콘 줄(rail.tsx — 표지 · 탭 다섯 · 찾기 · 계정·사용량 고리 · 연결 점 · 설정 톱니) + (작업실·기록 안쪽이면) 탭 안 왼쪽 목록(side-nav.tsx) + 화면.
// 폰: 화면마다 머리(‹ 뒤로 · 이름 · 연결 점 · 더보기) + 아래 탭 다섯(tabbar.tsx). 더보기 시트(phone-more.tsx)는 찾기·계정·사용량·연결·설정.
// 모든 탭 화면 아래 입력칸(ask-bar.tsx): 보내면 대화 시트 열림 이벤트에 맥락 {tab, screen} 을 싣는다 — 시트 안은 U18.
// 탭 화면 자리(TabScreen)는 빈 틀이다 — 뒤 단위가 tab·path 를 보고 화면을 채운다(U35a 오늘 · U36 계획(plan/plan-view.tsx PlanSpace) · U37a 기록 · U40~U42b 작업실 · U43 들은 것, 설정 U19).
// 작업실(U41): 세션 화면·세션 목록·승인함·사용량·아티팩트·맡긴 일은 workshop.tsx 가 그리고, 자료(세션·호스트·터미널)·새 세션 창·터미널 창은 App 이 든다.
// 프로젝트(U42b): 보고판(보관 포함)은 App 이 들고(projects-view useProjectBoard) 작업실 목록·⌘K·시키기 이름 맞추기에 같이 쓴다.
// 「#이름 …」 입력칸 글은 시키기 화면(projects/dispatch-sheet.tsx DispatchHost)이 받는다.
// ⌘K(Ctrl+K)는 찾기 창(command-palette.tsx — 지난 대화 · 프로젝트 · 세션 · 화면). 탭 링크는 탭별 마지막 자리로, 이미 그 탭이면 첫 화면(작업실은 목록 — nav.ts tabLinkHash).
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { api, AuthError, type Approval, type CcHost, type CcSession, type Thread } from "./api.ts";
import { AppPanel } from "./app-panel.tsx";
import { AskBar, askContext, hasAskBar, openChatSheet, openChatThreadFromHash } from "./ask-bar.tsx";
import { ChatSheetHost } from "./chat-sheet.tsx";
import { spaceBadges, type SpaceBadges } from "./badges.ts";
import { CommandPalette, paletteAfterKey, paletteKeyLabel } from "./command-palette.tsx";
import { ConnDot } from "./conn-dot.tsx";
import { EventsConnection, setGlobalConnection } from "./events.ts";
import { approvalToast, sessionToast, type LiveToast, type Viewing } from "./live-toasts.ts";
import { countMarks } from "./marks.ts";
import { NewSessionSheet } from "./new-session.tsx";
import { refreshMessage } from "./cc-screen/screen.tsx";
import { sessionHash, sessionKey, SessionsContext, type HostShells } from "./sessions.tsx";
import { ShellDock, type Dock } from "./shell-dock.tsx";
import { useTaskList } from "./tasks-view.tsx";
import { DispatchHost } from "./projects/dispatch-sheet.tsx";
import { CreateProjectSheet, useProjectBoard } from "./projects/projects-view.tsx";
import { allProjects, projectHash } from "./projects/room-model.ts";
import { workshopBare, workshopPane, WorkshopScreen, workshopSideList, type WorkshopActions, type WorkshopData } from "./workshop.tsx";
import { HeardScreen, heardEvent } from "./heard-screen.tsx";
import { coreHandlers, relayCore } from "./heard/core-events.ts";
import { dataHandlers, joinHandlers, relayData } from "./live-data.ts";
import { TodayScreen } from "./today/today-view.tsx";
import { PlanSpace } from "./plan/plan-view.tsx";
import { RecordsList, RecordsSpace } from "./records/space.tsx";
import {
  chatThreadOfHash,
  isDeep,
  loadTabMemory,
  parentHash,
  parseHash,
  rememberTab,
  restoreHash,
  saveTabMemory,
  SETTINGS_GROUPS,
  TODAY_HASH,
  settingsGroup,
  tabLabel,
  tabLinkHash,
  tabOf,
  type Route,
  type Tab,
  type TabId,
  type TabMemory,
} from "./nav.ts";
import { NavResizer } from "./nav-resizer.tsx";
import { actionList, convItems, paletteIdOf, projectItems, pushRecent, screenItems, sessionItems, type PaletteAction } from "./palette.ts";
import { PhoneMore } from "./phone-more.tsx";
import { Rail } from "./rail.tsx";
import { SettingsView } from "./settings.tsx";
import { SideNav, sideNavOf } from "./side-nav.tsx";
import { useEdgeBack } from "./swipe.ts";
import { BackButton, TabBar } from "./tabbar.tsx";
import { Banner } from "./ui/notice.tsx";
import { Button } from "./ui/button.tsx";
import { Crash } from "./ui/crash.tsx";
import { Icon } from "./ui/icon.tsx";
import { Sheet } from "./ui/sheet.tsx";
import { toast, ToastHost } from "./ui/toast.tsx";
import { LOCAL, sameBuild, serverBuild, updateAndReload, updateStuck, type Build } from "./version.ts";
import "./frame.css";

/** 작업실 안 칸 머리 이름(폰 머리줄) */
const WORKSHOP_TITLES: Record<string, string> = { sessions: "세션", approvals: "승인함", usage: "사용량", drafts: "아티팩트", aside: "맡긴 일" };

/** 화면 머리 이름 */
export function screenTitle(r: Route): string {
  if (r.view === "session") return "세션";
  if (r.view === "tab" && r.tab === "workshop") {
    if (r.path[0] === "projects" && r.path.length === 2) return "프로젝트";
    const k = r.path.length === 1 ? r.path[0] : r.path[0] === "drafts" || r.path[0] === "aside" ? r.path[0] : null;
    const name = k ? WORKSHOP_TITLES[k] : undefined;
    if (name) return name;
  }
  if (r.view === "tab" && r.tab === "plan") {
    if (r.path[0] === "interview") return "계획 인터뷰";
    if (r.path[0] === "review") return "돌아보기";
  }
  if (r.view === "settings") {
    const g = settingsGroup(r);
    return g ? (SETTINGS_GROUPS.find((x) => x.id === g)?.label ?? "설정") : "설정";
  }
  return tabLabel(r.tab);
}

/**
 * 탭 화면 자리(빈 틀): 뒤 단위가 tab·path 를 보고 여기에 화면을 넣는다. data-tab·data-screen 은 입력칸 맥락과 같은 값.
 * 설정 「앱」 묶음은 모모 app-panel(테마·버전·완전히 새로 받기)을 그대로 둔다 — 나머지 설정 묶음은 U19.
 */
export function TabScreen({
  route,
  now = Date.now(),
  onBack = () => history.back(),
  onError = () => {},
  newBuild = false,
  refreshKey = 0,
}: {
  route: Route;
  now?: number;
  onBack?: () => void;
  onError?: (e: unknown) => void;
  /** 새 앱 버전이 올라옴(설정 첫 화면 「확인할 것」) */
  newBuild?: boolean;
  refreshKey?: number;
}) {
  const ctx = askContext(route);
  const label = screenTitle(route);
  let body: ReactNode = <p className="tabscreen__empty">{label} 화면은 곧 여기에 놓입니다.</p>;
  if (route.view === "tab" && route.tab === "today") {
    body = <TodayScreen onError={onError} />;
  } else if (route.view === "tab" && route.tab === "plan") {
    body = <PlanSpace path={route.path} onError={onError} />;
  } else if (route.view === "tab" && route.tab === "heard") {
    body = <HeardScreen path={route.path} now={now} onBack={onBack} onError={onError} />;
  } else if (route.view === "tab" && route.tab === "records") {
    body = <RecordsSpace path={route.path} now={now} onError={onError} />;
  } else if (route.view === "settings") {
    body = <SettingsView query={route.query} refreshKey={refreshKey} newBuild={newBuild} onError={onError} />;
  }
  return (
    <section className={`tabscreen tabscreen--${ctx.tab}`} data-tab={ctx.tab} data-screen={ctx.screen} aria-label={label}>
      {body}
    </section>
  );
}

export interface FrameProps {
  route: Route;
  wide: boolean;
  badges: SpaceBadges;
  /** OTTO 가 보고를 쓰는 중(폰 오늘 탭 점) */
  busy?: boolean;
  keyLabel: string;
  now: number;
  usageKey: number;
  /** 새 앱 버전이 올라옴 */
  newBuild?: boolean;
  /** 폰에서 글 쓰는 중(키보드) — 아래 탭을 숨긴다 */
  typing?: boolean;
  /** 탭 링크 주소(nav.ts tabLinkHash) */
  hashOf?: (t: TabId) => string;
  onTab?: () => void;
  onSearch: () => void;
  onMore: () => void;
  onBack: () => void;
  /** 폰: 지금 탭에 옆 목록이 있으면 탭을 눌러 목록 시트를 연다 */
  onList?: () => void;
  onError: (e: unknown) => void;
  /** 오래 가는 상태 띠(새 버전·로그인 만료) */
  notice?: ReactNode;
  /** 화면 자리(없으면 빈 틀 TabScreen) */
  children?: ReactNode;
  /** 옆 목록 안(뒤 단위) */
  sideList?: ReactNode;
  /** 화면 칸(폰 왼쪽 가장자리 밀기 — swipe.ts) */
  mainRef?: RefObject<HTMLElement | null>;
  /** 앱 머리줄을 그리지 않는다(세션 화면처럼 화면이 제 머리를 그릴 때 — workshop.tsx workshopBare) */
  bare?: boolean;
}

/** 탭 안 옆 목록 안(뒤 단위가 탭마다 채움): 기록은 앱 목록(U37a). 없으면 SideNav 의 빈 자리 */
export function sideListOf(route: Route): ReactNode {
  if (route.view === "tab" && route.tab === "records") return <RecordsList current={route.path[0] ?? null} />;
  return undefined;
}

/** 앱 틀(상태 없음 — 시험이 그대로 그린다): 아이콘 줄 · 옆 목록 · 머리 · 화면 · 입력칸 · 아래 탭 */
export function Frame(p: FrameProps) {
  const { route, wide } = p;
  const tab: Tab = tabOf(route);
  const deep = isDeep(route);
  const listTab = wide ? sideNavOf(route) : null;
  const ask = hasAskBar(route);
  const title = screenTitle(route);
  return (
    <div className={`app app--frame${deep ? " app--deep" : ""}${p.typing ? " app--typing" : ""}${listTab ? " app--list" : ""}`} data-tab={tab}>
      {wide && <Rail current={tab} hashOf={p.hashOf} onTab={p.onTab} badges={p.badges} keyLabel={p.keyLabel} now={p.now} usageKey={p.usageKey} onSearch={p.onSearch} onError={p.onError} />}
      <main className="chat" ref={p.mainRef}>
        {(!wide || deep) && !p.bare && (
          <header className={`topbar${!wide ? " topbar--tools" : ""}`}>
            {deep ? <BackButton onBack={p.onBack} /> : <span className="topbar__new" aria-hidden="true" />}
            <h1 className="topbar__title">
              <span className="topbar__name">{title}</span>
            </h1>
            {!wide && (
              <span className="topbar__tools">
                <ConnDot />
                <button type="button" className="btn btn--quiet topbar__tool" onClick={p.onMore} aria-label="더보기" aria-haspopup="dialog">
                  <Icon name="more" size={20} />
                  {p.badges.settingsDot && <span className="topbar__tool-dot" role="img" aria-label="확인할 것 있음" />}
                </button>
              </span>
            )}
          </header>
        )}
        {p.notice && <div className="notice">{p.notice}</div>}
        <div className="frame__screen">
          <Crash where={tab} home={parentHash(route)} resetKey={JSON.stringify(route.view === "settings" ? [...route.query] : route)}>
            {p.children ?? <TabScreen route={route} now={p.now} onBack={p.onBack} onError={p.onError} newBuild={!!p.newBuild} refreshKey={p.usageKey} />}
          </Crash>
        </div>
        {ask && <AskBar key={tab} route={route} />}
      </main>
      {listTab && (
        <>
          <SideNav tab={listTab}>{p.sideList ?? sideListOf(route)}</SideNav>
          <NavResizer />
        </>
      )}
      {!wide && <TabBar current={tab} hashOf={p.hashOf} onTab={p.onTab} badges={p.badges} busy={!!p.busy} onList={p.onList} />}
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
  const { route, canonical } = parseHash(location.hash);
  if (canonical !== null) history.replaceState(null, "", canonical);
  return route;
}

/** PC(≥900px): 왼쪽 아이콘 줄·옆 목록 */
function useWide(): boolean {
  const [wide, setWide] = useState(() => typeof matchMedia !== "undefined" && matchMedia("(min-width: 900px)").matches);
  useEffect(() => {
    const m = matchMedia("(min-width: 900px)");
    const on = () => setWide(m.matches);
    m.addEventListener("change", on);
    return () => m.removeEventListener("change", on);
  }, []);
  return wide;
}

/** iOS 키보드가 올라오면 visualViewport 높이에 맞춰 앱 높이를 줄인다(입력칸이 가려지지 않게) */
function useViewportHeight() {
  useEffect(() => {
    const vv = window.visualViewport;
    const apply = () => {
      document.documentElement.style.setProperty("--app-h", `${vv ? vv.height : window.innerHeight}px`);
      window.scrollTo(0, 0);
    };
    apply();
    vv?.addEventListener("resize", apply);
    window.addEventListener("resize", apply);
    return () => {
      vv?.removeEventListener("resize", apply);
      window.removeEventListener("resize", apply);
    };
  }, []);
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

/** 폰에서 글 칸에 들어가 있나(키보드) */
function useTyping(): boolean {
  const [typing, setTyping] = useState(false);
  useEffect(() => {
    const isField = (el: Element | null) =>
      el instanceof HTMLTextAreaElement || (el instanceof HTMLInputElement && !["checkbox", "radio", "range", "button", "submit", "file", "color"].includes(el.type));
    let t: ReturnType<typeof setTimeout> | undefined;
    const onIn = (e: FocusEvent) => {
      clearTimeout(t);
      if (isField(e.target as Element)) setTyping(true);
    };
    const onOut = () => {
      clearTimeout(t);
      t = setTimeout(() => setTyping(isField(document.activeElement)), 120);
    };
    document.addEventListener("focusin", onIn);
    document.addEventListener("focusout", onOut);
    return () => {
      clearTimeout(t);
      document.removeEventListener("focusin", onIn);
      document.removeEventListener("focusout", onOut);
    };
  }, []);
  return typing;
}

export function App() {
  useViewportHeight();
  const wide = useWide();
  const typing = useTyping();
  const [route, setRoute] = useState<Route>(() => {
    const back = restoreHash(location.hash, readLast(), Date.now());
    if (back) history.replaceState(null, "", back);
    return routeFromHash();
  });
  const routeRef = useRef(route);
  routeRef.current = route;
  const tab = tabOf(route);
  /** 앱 안에서 깊이 1 로 들어왔으면 ‹ 뒤로는 history.back(), 알림 등으로 바로 열었으면 탭 첫 화면으로 */
  const backable = useRef(false);
  /** 탭별 마지막 자리와, 탭 링크를 누른 시각(그렇게 깊이 1 로 들어오면 ‹ 뒤로는 앞 탭이 아니라 그 탭 첫 화면) */
  const [tabMem, setTabMem] = useState<TabMemory>(() => loadTabMemory());
  const tabJumpAt = useRef(0);
  const onTab = useCallback(() => {
    tabJumpAt.current = Date.now();
  }, []);
  const [now, setNow] = useState(Date.now());
  const [palette, setPalette] = useState(false);
  const [more, setMore] = useState(false);
  const [phoneList, setPhoneList] = useState(false);
  const [newer, setNewer] = useState<Build | null>(null);
  const [updating, setUpdating] = useState(false);
  const [needLogin, setNeedLogin] = useState(false);
  const [pending, setPending] = useState<Approval[]>([]);
  const [sessions, setSessions] = useState<CcSession[]>([]);
  // 작업실(U41): 호스트·터미널·세션 목록을 한 번이라도 받았나, 떠 있는 터미널 창, 새 세션 창
  const [hosts, setHosts] = useState<CcHost[]>([]);
  const [ccLoaded, setCcLoaded] = useState(false);
  const [shells, setShells] = useState<HostShells[]>([]);
  const [dock, setDock] = useState<Dock | null>(null);
  const [dockMin, setDockMin] = useState(false);
  const [newSession, setNewSession] = useState(false);
  /** 작업실 화면을 다시 읽게 하는 신호(세션·승인·메모 이벤트) */
  const [ccKey, setCcKey] = useState(0);
  /** 보고 있는 세션에 cc.opencode_updated 가 오면 오른다 */
  const [ocKey, setOcKey] = useState(0);
  /** 새 시안·새 판(drafts.updated) */
  const [draftsKey, setDraftsKey] = useState(0);
  /** 맡긴 일 목록·화면(tasks.*) */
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
  const [threads, setThreads] = useState<Thread[]>([]);
  const [googleReconnect, setGoogleReconnect] = useState(false);
  const [usageKey, setUsageKey] = useState(0);
  /** 대화·승인 이벤트 신호 — 대화 시트가 열린 대화를 다시 읽는다(U18) */
  const [chatSignal, setChatSignal] = useState(0);
  /** 구독 토큰이 없어 OTTO 가 답할 수 없음(/api/status agentAuthConfigured 가 false 일 때만 — 지금 core 는 이 칸을 안 낸다) — 대화 시트 빨간 띠 */
  const [agentMissing, setAgentMissing] = useState(false);
  useEffect(() => setPhoneList(false), [route]);

  const handleError = useCallback((e: unknown) => {
    if (e instanceof AuthError) setNeedLogin(true);
    else {
      const msg = e instanceof Error ? e.message : String(e);
      toast("하지 못했습니다", { body: msg, tone: "error", key: `err:${msg}` });
    }
  }, []);

  // 알림 주소 #/today?thread=<id> → 그 대화를 대화 시트로(열고 나면 #/today 로 바꿔 적어 다시 열리지 않게). 처음 열 때도 한 번 본다
  useEffect(() => {
    const openThread = () => {
      if (!chatThreadOfHash(location.hash)) return;
      const route = parseHash(location.hash).route;
      openChatThreadFromHash(location.hash, askContext(route));
      history.replaceState(null, "", TODAY_HASH);
    };
    openThread();
    window.addEventListener("hashchange", openThread);
    return () => window.removeEventListener("hashchange", openThread);
  }, []);
  // 주소 → 화면
  useEffect(() => {
    const onHash = () => {
      const next = routeFromHash();
      const prev = routeRef.current;
      const jumped = Date.now() - tabJumpAt.current < 1000;
      tabJumpAt.current = 0;
      backable.current = !jumped && isDeep(next) && (isDeep(prev) ? backable.current : true);
      setRoute(next);
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);
  // 보던 화면·탭별 마지막 자리·⌘K 최근에 간 곳 적기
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
  const mainRef = useRef<HTMLElement>(null);
  useEdgeBack(mainRef, isDeep(route) && !wide, back);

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

  // 배지 자료: 기다리는 승인 · 코드 세션 · Google 다시 연결 · 지난 대화(⌘K)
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
  const loadThreads = useCallback(() => void api.threads().then(setThreads).catch(() => {}), []);
  useEffect(() => {
    loadPending();
    loadSessions();
    loadShells();
    loadThreads();
    void api
      .status()
      .then((st) => setAgentMissing(st.agentAuthConfigured === false))
      .catch(() => {});
    void api
      .settings()
      .then((s) => setGoogleReconnect(!!s.google?.needsReconnect))
      .catch(() => {});
  }, [loadPending, loadSessions, loadShells, loadThreads]);
  const bumpChat = useCallback(() => setChatSignal((n) => n + 1), []);
  useEffect(() => {
    // 들은 것 첫 화면·대화 상세·대화 시트가 받는 이벤트(명령 결과·회의록 권함·후보함 — U44)는 window "otto:core" 로 알린다
    const core = coreHandlers((e) => relayCore(e));
    // 열린 오늘·계획·기록 화면이 다시 읽는 자료 변경(G3-2)은 window "otto:data" 로(replay 는 빼고)
    const data = dataHandlers((e) => relayData(e));
    const conn = new EventsConnection(
      "/api/events",
      joinHandlers({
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
        "chat.thread_created": loadThreads,
        "chat.thread_updated": loadThreads,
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
        "cc.opencode_updated": (ev) => {
          const d = JSON.parse(ev.data as string) as { host?: string; sessionId?: string };
          const r = routeRef.current;
          if (r.view === "session" && r.host === d.host && r.sessionId === d.sessionId) setOcKey((k) => k + 1);
        },
        "cc.shells_changed": loadShells,
        "drafts.updated": () => setDraftsKey((k) => k + 1),
        "tasks.updated": () => setTasksKey((k) => k + 1),
        "projects.updated": () => bumpProjects(),
        "talk.project": (ev, info) => {
          bumpProjects();
          core["talk.project"]!(ev, info);
        },
        "tasks.script_updated": () => setTasksKey((k) => k + 1),
        "tasks.master": () => setTasksKey((k) => k + 1),
        "cc.usage_updated": () => setUsageKey((k) => k + 1),
        // 들은 것 탭: 대화 카드 · 안 칸 자료(자막은 몇 초마다 와도 이 화면이 열려 있을 때만 받는다)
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
      }, data),
      {
        onReopen: () => {
          loadPending(true);
          loadSessions();
          loadShells();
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
  }, [loadPending, loadSessions, loadShells, loadThreads, bumpChat, showLive, viewing, bumpProjects]);

  // ⌘K·Ctrl+K: 어디서나 찾기 창(터미널 안 Ctrl+K 는 셸 것)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const next = paletteAfterKey(e, e.target as Element | null, palette);
      if (next === palette) return;
      e.preventDefault();
      setPalette(next);
      if (next) loadThreads();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [palette, loadThreads]);

  // 기다리는 승인을 세션별로 센다(세션 줄 「답하기」·배지)
  const bySession = useMemo(() => countMarks(pending, new Set(sessions.map(sessionKey)), new Set()).bySession, [pending, sessions]);
  const badges = useMemo(
    () => spaceBadges(pending, sessions, bySession, { unread: 0, g2Off: false, newBuild: !!newer, googleReconnect }),
    [pending, sessions, bySession, newer, googleReconnect],
  );

  const projectBoard = useProjectBoard(projKey, silentUnlessAuth(handleError));
  const projectList = useMemo(() => allProjects(projectBoard.board), [projectBoard.board]);
  const keyLabel = useMemo(paletteKeyLabel, []);
  const paletteItems = useMemo(
    () => [...convItems(threads, now), ...projectItems(projectList), ...sessionItems(sessions, bySession), ...screenItems(), ...actionList(hosts.some((h) => h.connected))],
    [threads, projectList, sessions, bySession, hosts, now],
  );
  const onPaletteAction = useCallback((a: PaletteAction) => {
    if (a.type === "thread") openChatSheet({ threadId: a.id, context: askContext(routeRef.current) });
    else if (a.type === "newSession") setNewSession(true);
  }, []);
  const hashOf = useCallback((t: TabId) => tabLinkHash(t, tab, tabMem), [tab, tabMem]);
  const listTab = sideNavOf(route);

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
      else toast("새로 받지 못했습니다", { tone: "error", body: e instanceof Error ? e.message : String(e) });
    }
  }, [loadSessions, handleError]);
  const wsPane = workshopPane(route);
  const tasks = useTaskList(tasksKey, wsPane?.kind === "aside", handleError);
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
    onNewSession: () => {
      setPhoneList(false);
      setNewSession(true);
    },
    onRefresh: refreshCc,
    onReload: () => {
      loadSessions();
      setCcKey((k) => k + 1);
    },
    onOpenShell: openShell,
    onKillShell: killShell,
    onApprovalChange: () => loadPending(),
    onError: handleError,
    onCreateProject: () => {
      setPhoneList(false);
      setNewProject(true);
    },
    onReloadProjects: projectBoard.reload,
  };
  const sideList = listTab === "workshop" ? workshopSideList({ pane: wsPane, data: wsData, now, act: wsAct, tasks }) : undefined;
  const screen = wsPane ? (
    <WorkshopScreen pane={wsPane} wide={wide} data={wsData} now={now} refreshKey={ccKey} ocKey={ocKey} draftsKey={draftsKey} tasks={tasks} tasksKey={tasksKey} onBack={back} act={wsAct} />
  ) : undefined;

  const notice =
    needLogin || newer ? (
      needLogin ? (
        <Banner
          tone="red"
          icon="lock"
          action={
            // 새로 고침은 서비스 워커가 저장된 화면을 띄워 로그인 화면으로 안 간다 → 서비스 워커가 안 가로채는 /api/login 으로
            <Button size="sm" variant="primary" onClick={() => location.assign("/api/login")}>
              다시 로그인
            </Button>
          }
        >
          로그인이 만료되었습니다.
        </Banner>
      ) : (
        <Banner
          tone="accent"
          icon="download"
          action={
            <Button
              size="sm"
              variant="primary"
              busy={updating}
              onClick={() => {
                setUpdating(true);
                void updateAndReload(newer);
              }}
            >
              업데이트
            </Button>
          }
        >
          {updateStuck() ? "새 버전이 올라왔습니다. 안 바뀌면 설정 → 앱 → 「완전히 새로 받기」." : "새 버전이 올라왔습니다."}
        </Banner>
      )
    ) : null;

  return (
    <SessionsContext.Provider value={sessions}>
      <Frame
        route={route}
        wide={wide}
        badges={badges}
        keyLabel={keyLabel}
        now={now}
        usageKey={usageKey}
        newBuild={!!newer}
        typing={typing}
        hashOf={hashOf}
        onTab={onTab}
        onSearch={() => {
          loadThreads();
          setPalette(true);
        }}
        onMore={() => setMore(true)}
        onBack={back}
        {...(listTab && !wide ? { onList: () => setPhoneList(true) } : {})}
        onError={handleError}
        notice={notice}
        mainRef={mainRef}
        bare={workshopBare(wsPane, wide)}
        sideList={sideList}
      >
        {screen}
      </Frame>
      <ToastHost />
      {!wide && listTab && (
        <Sheet open={phoneList} onClose={() => setPhoneList(false)} title={`${tabLabel(listTab)} 목록`}>
          {phoneList && <SideNav tab={listTab}>{sideList ?? sideListOf(route)}</SideNav>}
        </Sheet>
      )}
      {!wide && (
        <PhoneMore
          open={more}
          now={now}
          usageKey={usageKey}
          settingsDot={badges.settingsDot}
          onSearch={() => {
            loadThreads();
            setPalette(true);
          }}
          onClose={() => setMore(false)}
          onError={handleError}
        />
      )}
      <CommandPalette open={palette} items={paletteItems} onClose={() => setPalette(false)} onAction={onPaletteAction} />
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
      <ChatSheetHost signal={chatSignal} googleBroken={googleReconnect} agentMissing={agentMissing} onChanged={loadThreads} onApprovalChange={() => loadPending()} onError={handleError} />
      {newSession && (
        <NewSessionSheet
          hosts={hosts.filter((h) => h.connected)}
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
    </SessionsContext.Provider>
  );
}
