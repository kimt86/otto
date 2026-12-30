// OTTO 앱 틀의 탭과 주소(순수 함수) — docs/decisions.md O-12·O-13, docs/frame.md, docs/migration.md U17.
// 모모 nav.ts(공간 다섯 홈·코드·들은 것·기록·유튜브)를 바탕으로 다시 짰다: 탭 다섯 「오늘 · 계획 · 기록 · 작업실 · 들은 것」, 설정은 탭 밖.
// 2026-12-11 O-31: 여섯째 자리 「심부름」(#/errands — Aside 에게 웹 일 시키기)을 기록과 작업실 사이에 더했다.
// 주소: 오늘 #/today · 계획 #/plan · 기록 #/records · 작업실 #/workshop · 들은 것 #/heard · 설정 #/settings(/<묶음>).
// 탭 안 화면은 주소 조각(path)으로만 받는다 — 무엇을 그릴지는 뒤 단위(U35a 오늘 · U36 계획 · U37a 기록 · U40~U42b 작업실 · U43 들은 것)가 정한다.
// 세션 주소는 작업실 안 #/workshop/session/<호스트>/<세션>(/docs/…)(U41). 모모 꼴 #/sessions/… 는 옮겨 적는다.
// 모르는 주소는 오늘로. core 가 아직 내는 모모 꼴 알림 주소(#/cc… · #/g2… · #/news · #/approvals 등)는 새 자리로 옮겨 적는다(canonical).

import { t } from "./i18n.ts";

export type TabId = "today" | "plan" | "records" | "errands" | "workshop" | "heard";
/** 지금 켜진 자리(설정은 탭이 아니라 아무 탭도 켜지지 않는다) */
export type Tab = TabId | "settings";

export const TABS: { tab: TabId; label: string; hash: string }[] = [
  // label 은 getter — 읽을 때마다 주인 언어(i18n.ts 머리, O-51 ②-2a)
  { tab: "today", get label() { return t("shell.tabToday"); }, hash: "#/today" },
  { tab: "plan", get label() { return t("shell.tabPlan"); }, hash: "#/plan" },
  { tab: "records", get label() { return t("shell.tabRecords"); }, hash: "#/records" },
  // 심부름(O-31): Aside 에게 웹 일을 시키는 자리 — 맡기는 자리 둘(생활 웹 일 · 코드 일)을 나란히
  { tab: "errands", get label() { return t("shell.tabErrands"); }, hash: "#/errands" },
  { tab: "workshop", get label() { return t("shell.tabWorkshop"); }, hash: "#/workshop" },
  { tab: "heard", get label() { return t("shell.tabHeard"); }, hash: "#/heard" },
];

/** OTTO 대화 한 장(O-77) — 넓은 화면의 첫 화면. 대화는 하나라 주소도 하나 */
export const TALK_HASH = "#/otto";
/** 주제로 보기(O-77): 주제 쪽 목록 · 쪽 하나 #/pages/<번호> */
export const PAGES_HASH = "#/pages";
export const pageHash = (id: number | string) => `${PAGES_HASH}/${id}`;
/** 대화 안 문서 크게 보기(O-77) */
export const docHash = (id: string) => `#/doc/${id}`;
export const TODAY_HASH = "#/today";
export const PLAN_HASH = "#/plan";
/** 모아 보기(O-81) — 자주 보는 대시보드와 기록 화면. 예전 첫 화면(하루 기록)은 DAY_BOOK_HASH */
export const RECORDS_HASH = "#/records";
export const DAY_BOOK_HASH = "#/records/all/day";
/** OTTO 가 만든 대시보드 하나(O-81) */
export const boardHash = (id: string) => `#/board/${id}`;
export const ERRANDS_HASH = "#/errands";
export const WORKSHOP_HASH = "#/workshop";
export const HEARD_HASH = "#/heard";
export const SETTINGS_HASH = "#/settings";
/** 알림함(O-32): 지나간 알림을 날마다 묶어 새 것 먼저. 자리가 아니다(설정·목차 단 아래·⌘K 로 들어온다) */
export const INBOX_HASH = "#/inbox";
/** 도구(O-39): OTTO 안에서 만든 작은 앱 모음. 자리가 아니다(목차 단 아래·설정·⌘K 로 들어온다). 도구 하나는 #/tools/<id>(/…) */
export const TOOLS_HASH = "#/tools";
/** 도구 안 주소 — toolHash("youtube", "p", 폴더, 파일) → #/tools/youtube/p/<폴더>/<파일>(조각마다 encodeURIComponent) */
export const toolHash = (id: string, ...parts: string[]) => `${TOOLS_HASH}/${[id, ...parts].map(encodeURIComponent).join("/")}`;

/** 들은 것 안 칸(첫 화면 = 하루 대화 줄. 아래 작은 줄 링크로 닿는다 — 예전 왼쪽 목록·폰 칸 막대는 없앰) */
export type G2Section = "talks" | "sounds" | "voices" | "device";
export const G2_SECTIONS: { id: G2Section; label: string; hash: string }[] = [
  { id: "talks", get label() { return t("shell.heardTalks"); }, hash: HEARD_HASH },
  { id: "sounds", get label() { return t("shell.heardSounds"); }, hash: `${HEARD_HASH}/sounds` },
  { id: "voices", get label() { return t("shell.heardVoices"); }, hash: `${HEARD_HASH}/voices` },
  { id: "device", get label() { return t("shell.heardDevice"); }, hash: `${HEARD_HASH}/device` },
];
/** 모든 대화 목록(기간·찾기) — 첫 화면 아래 깊이 1. 받아쓴 원문은 ${TALKS_HASH}/raw */
export const TALKS_HASH = `${HEARD_HASH}/talks`;
/** 지금 듣는 중 — 앱에서 안경 실시간 보기(g2-live-view.tsx) */
export const G2_LIVE_HASH = `${HEARD_HASH}/live`;
export const talkDayHash = (date: string) => `${TALKS_HASH}/day/${date}`;
export const talkHash = (id: number) => `${TALKS_HASH}/${id}`;
/** 그 대화의 그 문장(근거 번호를 누르면 — O-59) */
export const talkSegHash = (id: number, segId: number) => `${talkHash(id)}?seg=${segId}`;
/** 오늘 고를 것 전부(O-59 — 「다 보기」·오늘 화면 「들은 것에서 고를 것 n」) */
export const HEARD_PICKS_HASH = `${HEARD_HASH}/picks`;
/** 찾기·묻기 답(O-59) */
export const HEARD_ASK_HASH = `${HEARD_HASH}/ask`;
export const heardAskHash = (q: string, scope: string) => `${HEARD_ASK_HASH}?q=${encodeURIComponent(q)}&scope=${encodeURIComponent(scope)}`;
/** 지난 날 — 일주일 막대(O-59) */
export const HEARD_WEEK_HASH = `${HEARD_HASH}/week`;

/** 들은 것 탭 안 화면(path 조각 → 무엇을 그릴까). 모르는 조각은 첫 화면 */
export type HeardScreen =
  | { kind: "day"; date: string | null }
  | { kind: "all" }
  | { kind: "talk"; id: number }
  | { kind: "picks" }
  | { kind: "ask" }
  | { kind: "week" }
  | { kind: "pane"; pane: "raw" | "sounds" | "voices" | "device" | "live" | "mics" };
export function heardScreen(path: string[]): HeardScreen {
  const [a, b, c] = path;
  if (a === "talks") {
    if (path.length === 1) return { kind: "all" };
    if (b === "raw" && path.length === 2) return { kind: "pane", pane: "raw" };
    if (b === "day" && c && /^\d{4}-\d{2}-\d{2}$/.test(c) && path.length === 3) return { kind: "day", date: c };
    if (b && /^\d+$/.test(b) && path.length === 2) return { kind: "talk", id: Number(b) };
    return { kind: "day", date: null };
  }
  if (path.length === 1 && (a === "picks" || a === "ask" || a === "week")) return { kind: a };
  // mics: 마이크 연결하기 시트(O-25 — 연결 요청 푸시·「녹음 끊김」 푸시가 연다)
  if (path.length === 1 && (a === "sounds" || a === "voices" || a === "device" || a === "live" || a === "mics")) return { kind: "pane", pane: a };
  return { kind: "day", date: null };
}

/** 모모 꼴 #/g2… 주소(core 알림·북마크) → 들은 것 안 주소 */
export function legacyG2Hash(path: string): string | null {
  if (path === "#/g2") return HEARD_HASH;
  const m = path.match(/^#\/g2\/(.*)$/);
  if (!m) return null;
  const rest = m[1]!;
  if (rest === "talks") return HEARD_HASH;
  if (/^talks\/(day\/\d{4}-\d{2}-\d{2}|\d+|raw)$/.test(rest)) return `${TALKS_HASH}${rest.slice("talks".length)}`;
  // hints(힌트 기록)는 2026-12-17 없앴다 — 옛 #/g2/hints 는 아래 첫 화면으로
  if (/^(sounds|voices|device|live|mics|picks|ask|week)$/.test(rest)) return `${HEARD_HASH}/${rest}`;
  return HEARD_HASH;
}
/** 작업실 목록(프로젝트 목록 — U42b, 방은 #/workshop/projects/<id>). 작업실 탭을 다시 누르면 여기로 */
export const WORKSHOP_LIST_HASH = "#/workshop/projects";
/** 세션 첫 자리(U41 — 모모 #/cc): 넓은 화면은 가장 오래 밀린 일의 세션을 바로 열고(cc-start.tsx), 폰은 세션 목록(cc-list.tsx)이 화면 전체 */
export const WORKSHOP_SESSIONS_HASH = "#/workshop/sessions";
export const WORKSHOP_USAGE_HASH = "#/workshop/usage";
/** 기기(O-120) — 안쪽 주소는 machines/model.ts machinesView */
export const WORKSHOP_MACHINES_HASH = "#/workshop/machines";
/** 세션 목록 맨 위의 그 승인 카드(세션에 붙지 않은 것 — 새 폴더 신뢰 질문 등) */
export const looseCardHash = (id: string) => `${WORKSHOP_SESSIONS_HASH}?card=${encodeURIComponent(id)}`;

export const tabLabel = (t: TabId) => TABS.find((x) => x.tab === t)!.label;
export const tabHash = (t: Tab) => (t === "settings" ? SETTINGS_HASH : TABS.find((x) => x.tab === t)!.hash);

/** 설정 묶음 — #/settings/<id>. 묶음 안 화면은 settings.tsx(U19) */
export const SETTINGS_GROUPS = [
  { id: "connect", get label() { return t("shell.settingsConnect"); } },
  { id: "account", get label() { return t("shell.settingsAccount"); } },
  { id: "usage", get label() { return t("shell.settingsUsage"); } },
  { id: "memory", get label() { return t("shell.settingsMemory"); } },
  { id: "news", get label() { return t("shell.settingsNews"); } },
  { id: "otto", get label() { return t("shell.settingsOtto"); } },
  { id: "push", get label() { return t("shell.settingsPush"); } },
  { id: "app", get label() { return t("shell.settingsApp"); } },
  { id: "log", get label() { return t("shell.settingsLog"); } },
] as const;
/** 기억 화면 칸(#/settings/memory?pane=working|log, ?fact=<id> 는 그 사실 펼침) */
export type MemoryPane = "facts" | "working" | "log";
export type SettingsGroup = (typeof SETTINGS_GROUPS)[number]["id"];

export type Route =
  /** 탭 화면. path 는 탭 주소 뒤 조각(풀어 둔 것) — #/records/expense/e/3 → ["expense", "e", "3"] */
  | { view: "tab"; tab: TabId; path: string[] }
  /** 코드 세션(작업실 안 — 깊이 1). file: 파일 탭(#/workshop/session/<호스트>/<세션>/files(/경로)(?l=줄)) — ""는 고른 파일 없음(개요) */
  | { view: "session"; host: string; sessionId: string; file?: string; line?: number }
  /** 설정. #/settings/<묶음> 은 query 의 section 으로 */
  | { view: "settings"; query: URLSearchParams }
  /** 알림함(O-32) — 깊이 1, 켜진 자리 없음(설정과 같이 「설정」 쪽) */
  | { view: "inbox" }
  /** 도구(O-39) — path 가 비면 도구 첫 화면, [id, …] 면 그 도구. 깊이 1, 켜진 자리 없음 */
  | { view: "tools"; path: string[] }
  /** OTTO 대화 한 장(O-77) — 하나의 대화가 본문 자리를 쓴다 */
  | { view: "talk" }
  /** 주제로 보기(O-77). id 가 있으면 그 쪽 */
  | { view: "pages"; id?: number }
  /** 대화 안 문서 하나(O-77) */
  | { view: "doc"; id: string }
  /** 대시보드 하나(O-81) */
  | { view: "board"; id: string };

/** 세션 주소 머리(작업실 안). 모모 꼴 #/sessions/ 는 parseHash 가 이리로 옮겨 적는다 */
export const SESSION_HASH_PREFIX = "#/workshop/session/";
/** 세션 주소(대화 탭) — sessions.tsx sessionHash 와 같은 꼴 */
export const sessionHash = (host: string, sessionId: string) => `${SESSION_HASH_PREFIX}${encodeURIComponent(host)}/${encodeURIComponent(sessionId)}`;
/** 파일 탭 주소(O-24): path 가 없으면 개요. 경로는 조각마다 encodeURIComponent(`/` 는 그대로), line 은 ?l=<줄> */
export const filesHash = (host: string, sessionId: string, path = "", line?: number | null) =>
  `${sessionHash(host, sessionId)}/files${path ? `/${path.split("/").map(encodeURIComponent).join("/")}` : ""}${line && line > 0 ? `?l=${line}` : ""}`;
/** 탭 안 주소 — tabPathHash("records", "memo", "e", id) → #/records/memo/e/<id>(조각마다 encodeURIComponent) */
export const tabPathHash = (tab: TabId, ...parts: string[]) => (parts.length ? `${tabHash(tab)}/${parts.map(encodeURIComponent).join("/")}` : tabHash(tab));

function decodeParts(raw: string[]): string[] | null {
  try {
    return raw.map((s) => decodeURIComponent(s));
  } catch {
    return null;
  }
}

/** 오늘 위에 그 대화를 대화 시트로 여는 주소 — core 「OTTO 승인 요청」 푸시(push/service.ts)가 낸다. 열고 나면 App 이 #/today 로 바꿔 적는다 */
export const chatThreadHash = (threadId: string) => `${TODAY_HASH}?thread=${encodeURIComponent(threadId)}`;
/** 주소가 대화 시트로 열 대화(#/today?thread=<id>)면 그 id, 아니면 null */
export function chatThreadOfHash(hash: string): string | null {
  const h = hash.startsWith("#") ? hash : `#${hash}`;
  if (h.split("?")[0]!.replace(/\/+$/, "") !== TODAY_HASH) return null;
  const id = queryOf(h).get("thread");
  return id ? id : null;
}

const queryOf = (h: string) => new URLSearchParams(h.includes("?") ? h.slice(h.indexOf("?") + 1) : "");
const withQuery = (path: string, q: URLSearchParams) => (q.toString() ? `${path}?${q}` : path);

/** 모모 꼴 주소 → OTTO 자리(core 알림·옛 북마크). 앞 조각이 맞으면 그 주소 */
const LEGACY: [RegExp, string][] = [
  [/^#\/memory(\/working|\/log)?$/, "#/settings/memory"],
  [/^#\/cc\/usage$/, WORKSHOP_USAGE_HASH],
  // 자료실은 없앴다(O-106) — 옛 링크는 작업실 첫 화면으로
  [/^#\/cc\/drafts(\/.*)?$/, WORKSHOP_LIST_HASH],
  [/^#\/draft-view\/.*$/, WORKSHOP_LIST_HASH],
  [/^#\/cc(\/.*)?$/, WORKSHOP_SESSIONS_HASH],
  [/^#\/dev$/, WORKSHOP_LIST_HASH],
  // 모모 맡긴 일 공간(#/tasks/…) → 심부름(O-31, tasks-nav.ts TASKS_HASH). 아래 주소는 parseHash 가 하위 주소까지 옮긴다
  [/^#\/tasks(\/.*)?$/, ERRANDS_HASH],
  [/^#\/nanalog(\/.*)?$/, RECORDS_HASH],
  // 모모 유튜브 공간(#/youtube·#/videos) → 도구 「유튜브 → 글」(O-39)
  [/^#\/(youtube|videos)(\/.*)?$/, `${TOOLS_HASH}/youtube`],
  [/^#\/(news|chat|approvals|now)(\/.*)?$/, TODAY_HASH],
  [/^#\/(t|c)\/[^/]+$/, TODAY_HASH],
];

const TAB_OF_PATH = new Map(TABS.map((t) => [t.hash, t.tab]));

/** 주소 → 화면. canonical: 바꿔 적을 주소(그대로면 null) */
export function parseHash(hash: string): { route: Route; canonical: string | null } {
  const h = hash.startsWith("#") ? hash : `#${hash}`;
  const path = h.split("?")[0]!.replace(/\/+$/, "");
  const q = queryOf(h);
  const keep = (route: Route) => ({ route, canonical: null });
  const today = { route: { view: "tab", tab: "today", path: [] } as Route, canonical: TODAY_HASH };

  if (path === "#" || path === "") return today;

  // 세션(작업실 안): #/workshop/session/<호스트>/<세션>(/files(/경로)(?l=줄)). 모모 꼴 #/sessions/… 와 옛 문서 탭 …/docs(/경로)는 같은 자리로 옮겨 적는다(O-24)
  const ses = path.match(/^#\/(?:workshop\/session|sessions)\/([^/]+)\/([^/]+)(\/(files|docs)(?:\/(.+))?)?$/);
  if (ses) {
    const ids = decodeParts([ses[1]!, ses[2]!]);
    const legacy = path.startsWith("#/sessions/") || ses[4] === "docs";
    if (ids) {
      const [host, sessionId] = ids as [string, string];
      if (!ses[3]) return { route: { view: "session", host, sessionId }, canonical: legacy ? withQuery(sessionHash(host, sessionId), q) : null };
      const named = ses[5] ? decodeParts(ses[5].split("/"))?.join("/") : "";
      // 홈 폴더(O-97)의 `~/…/` 는 끝의 `/` 로 폴더와 파일을 가른다 — 위에서 뗀 것을 되붙인다
      const file = named && /^~(\/|$)/.test(named) && h.split("?")[0]!.endsWith("/") ? `${named}/` : named;
      // 깨진 경로는 파일 탭 개요로
      if (file === undefined) return { route: { view: "session", host, sessionId, file: "" }, canonical: filesHash(host, sessionId) };
      const l = Number(q.get("l") ?? "");
      const line = file && Number.isInteger(l) && l > 0 ? l : undefined;
      const route: Route = { view: "session", host, sessionId, file, ...(line ? { line } : {}) };
      return { route, canonical: legacy ? filesHash(host, sessionId, file, line) : null };
    }
  }

  // 옛 작업실 안 맡긴 일(#/workshop/aside(/…), U34) → 심부름 같은 하위 주소(O-31)
  const oldAside = path.match(/^#\/workshop\/aside(\/.*)?$/);
  if (oldAside) {
    const to = withQuery(`${ERRANDS_HASH}${oldAside[1] ?? ""}`, q);
    const r = parseHash(to);
    return { route: r.route, canonical: r.canonical ?? to };
  }

  // 마스터(O-33 에 뺌)의 옛 주소 #/errands/master → 심부름 첫 화면
  if (path === `${ERRANDS_HASH}/master`) return { route: { view: "tab", tab: "errands", path: [] }, canonical: ERRANDS_HASH };

  // 옛 기록 「영상 글」 렌즈·앱(#/records/seen…·#/records/videos…) → 도구 「유튜브 → 글」(O-39). 글 하나(…/p/<채널>/<파일>)는 그 글 읽기로
  const oldVideos = path.match(/^#\/records\/(?:seen|videos)(\/.*)?$/);
  if (oldVideos) {
    const post = (oldVideos[1] ?? "").match(/^\/p\/([^/]+)\/([^/]+)$/);
    const to = post ? `${TOOLS_HASH}/youtube/p/${post[1]}/${post[2]}` : `${TOOLS_HASH}/youtube`;
    return { route: parseHash(to).route, canonical: to };
  }

  // OTTO 대화 · 주제로 보기 · 대화 안 문서(O-77)
  if (path === TALK_HASH) return keep({ view: "talk" });
  if (path === PAGES_HASH) return keep({ view: "pages" });
  const pg = path.match(/^#\/pages\/(\d{1,9})$/);
  if (pg) return keep({ view: "pages", id: Number(pg[1]) });
  const doc = path.match(/^#\/doc\/([a-z0-9]{10})$/);
  if (doc) return keep({ view: "doc", id: doc[1]! });
  const board = path.match(/^#\/board\/([a-z0-9]{10})$/);
  if (board) return keep({ view: "board", id: board[1]! });

  // 도구(O-39): #/tools(/<id>(/조각…))
  if (path === TOOLS_HASH || path.startsWith(`${TOOLS_HASH}/`)) {
    const parts = decodeParts(path.slice(TOOLS_HASH.length).split("/").filter(Boolean));
    if (!parts) return { route: { view: "tools", path: [] }, canonical: TOOLS_HASH };
    return keep({ view: "tools", path: parts });
  }

  // 승인함은 없앴다(O-106) — 옛 알림·북마크는 세션 목록으로(카드가 있으면 그 카드)
  if (/^#\/(cc|workshop)\/approvals$/.test(path)) {
    const card = q.get("card");
    const to = card ? looseCardHash(card) : WORKSHOP_SESSIONS_HASH;
    return { route: { view: "tab", tab: "workshop", path: ["sessions"] }, canonical: to };
  }
  if (/^#\/workshop\/drafts(\/.*)?$/.test(path)) return { route: { view: "tab", tab: "workshop", path: ["projects"] }, canonical: WORKSHOP_LIST_HASH };

  // 탭: #/<탭>(/조각…)
  const head = path.match(/^#\/[a-z]+/)?.[0] ?? "";
  const tab = TAB_OF_PATH.get(head);
  if (tab && (path === head || path.startsWith(`${head}/`))) {
    // 작업실 첫 자리는 목록(프로젝트) — 탭 주소 그대로 오면 목록 주소로 적는다
    if (tab === "workshop" && path === head) return { route: { view: "tab", tab, path: ["projects"] }, canonical: WORKSHOP_LIST_HASH };
    const parts = decodeParts(path.slice(head.length).split("/").filter(Boolean));
    if (!parts) return { route: { view: "tab", tab, path: [] }, canonical: tabHash(tab) };
    return keep({ view: "tab", tab, path: parts });
  }

  if (path === INBOX_HASH) return { route: { view: "inbox" }, canonical: h === INBOX_HASH ? null : INBOX_HASH };

  if (path === SETTINGS_HASH || path.startsWith(`${SETTINGS_HASH}/`)) {
    const asked = path.slice(`${SETTINGS_HASH}/`.length) || q.get("section");
    const section = asked && SETTINGS_GROUPS.some((g) => g.id === asked) ? asked : null;
    const rest = new URLSearchParams(q);
    rest.delete("section");
    const query = new URLSearchParams(rest);
    if (section) query.set("section", section);
    const canonical = withQuery(section ? `${SETTINGS_HASH}/${section}` : SETTINGS_HASH, rest);
    return { route: { view: "settings", query }, canonical: canonical === h ? null : canonical };
  }

  const g2 = legacyG2Hash(path);
  if (g2) return { route: parseHash(g2).route, canonical: g2 };
  for (const [re, to] of LEGACY) if (re.test(path)) return { route: parseHash(to).route, canonical: to };

  // 모르는 주소는 오늘로
  return today;
}

/** 지금 화면이 어느 탭에 속하나(세션은 작업실, 설정은 "settings") */
export const tabOf = (r: Route): Tab =>
  r.view === "tab" ? r.tab : r.view === "session" ? "workshop" : r.view === "talk" || r.view === "doc" ? "today" : r.view === "pages" || r.view === "board" ? "records" : "settings";

/** 설정 묶음(없으면 null) */
export const settingsGroup = (r: Route): SettingsGroup | null => (r.view === "settings" ? ((r.query.get("section") as SettingsGroup | null) ?? null) : null);

/**
 * 화면 id — 입력칸이 대화 맥락으로 싣는 값(docs/frame.md 「지금 보는 탭·화면이 대화의 맥락」).
 * 탭 화면은 「탭/조각/…」(오늘 첫 화면 "today", 기록 가계부 "records/expense"), 세션은 「workshop/session/<호스트>/<세션>」, 설정은 「settings(/묶음)」.
 */
export function screenOf(r: Route): string {
  if (r.view === "tab") return [r.tab, ...r.path].join("/");
  if (r.view === "session") return `workshop/session/${r.host}/${r.sessionId}${r.file !== undefined ? "/files" : ""}`;
  if (r.view === "inbox") return "inbox";
  if (r.view === "tools") return ["tools", ...r.path].join("/");
  if (r.view === "talk") return "otto";
  if (r.view === "pages") return r.id === undefined ? "pages" : `pages/${r.id}`;
  if (r.view === "doc") return `doc/${r.id}`;
  if (r.view === "board") return `board/${r.id}`;
  const g = settingsGroup(r);
  return g ? `settings/${g}` : "settings";
}

/**
 * 깊이 1 화면: 위에 ‹ 뒤로, 폰에선 아래 탭을 숨긴다. 탭 첫 화면(조각 없음)과 작업실 목록은 깊이 0.
 * 세션 · 탭 안 하위 화면(기록 앱, 들은 것 대화 등)은 깊이 1.
 */
export const isDeep = (r: Route): boolean => {
  if (r.view === "session") return true;
  // 설정 는 한 장(옛 묶음 주소는 그 줄을 펼칠 뿐 — docs/design.md §5.7)
  if (r.view === "settings") return false;
  if (r.view === "inbox" || r.view === "tools" || r.view === "doc" || r.view === "board") return true;
  if (r.view === "talk") return false;
  if (r.view === "pages") return r.id !== undefined;
  if (r.tab === "workshop") return !(r.path.length === 1 && r.path[0] === "projects");
  // 기록장은 한 권이라 렌즈·줌(#/records/money/month/…)도 같은 지면 — 깊이 0(docs/design.md §5.3)
  if (r.tab === "records") return false;
  return r.path.length > 0;
};

/** 깊이 1 화면의 ‹ 뒤로가 갈 곳(앞 화면 기록이 없을 때 — 알림으로 바로 열었을 때 등) */
/** 자동화(O-118): 주소는 심부름 아래에 있지만 OTTO 화면에서 들고 난다 */
export const isAuto = (r: Route): boolean => r.view === "tab" && r.tab === "errands" && r.path[0] === "auto";
export const parentHash = (r: Route): string => {
  if (isAuto(r)) return TALK_HASH;
  // 도구 하나 → 도구 첫 화면, 도구 첫 화면 → 설정(알림함과 같다)
  if (r.view === "tools" && r.path.length > 0) return TOOLS_HASH;
  if (r.view === "doc") return TALK_HASH;
  if (r.view === "pages") return r.id !== undefined ? PAGES_HASH : RECORDS_HASH;
  if (r.view === "tab" && r.tab === "workshop" && r.path[0] === "machines" && r.path.length > 1) return WORKSHOP_MACHINES_HASH;
  const t = tabOf(r);
  return t === "workshop" ? WORKSHOP_LIST_HASH : tabHash(t);
};

/** 옛 기록 주소(#/records/diary 등) → 렌즈 */
export const LENS_ALIAS: Record<string, string> = { diary: "words", memo: "words", reading: "read", photos: "photo", travel: "place", "custom-new": "new" };

/** 빈 주소로 열었을 때의 첫 화면: 어느 폭이든 OTTO 대화(O-77 · 폰도 O-100) */
export const HOME_HASH = TALK_HASH;
/** 빈 주소인가(아무 데도 가리키지 않고 연 앱) */
export const isBlankHash = (hash: string): boolean => hash === "" || hash === "#" || hash === "#/";

/** 앱을 다시 열 때 마지막 화면으로 돌아가는 시간 */
export const LAST_SCREEN_MS = 10 * 60_000;

/** 첫 화면(빈 주소·#/)으로 열렸고 10분 안에 보던 화면이 있으면 그 주소. 알림처럼 주소를 갖고 열렸으면 그대로(null) */
export function restoreHash(current: string, saved: { hash: string; at: number } | null, now: number): string | null {
  if (!isBlankHash(current) || !saved || now < saved.at || now - saved.at > LAST_SCREEN_MS) return null;
  if (!saved.hash.startsWith("#/") || saved.hash === "#/") return null;
  return saved.hash;
}

/**
 * 탭별 마지막 자리(모모 「이전 메뉴에서의 위치를 기억」 그대로): 탭을 오갈 때 그 탭에서 마지막으로 보던 주소로 돌아온다.
 * 작업실 규칙(docs/decisions.md — 「작업실 탭은 마지막 화면을 열고, 한 번 더 누르면 목록」)이 이 기억 위에 선다.
 * 이 기기 localStorage['otto.tabLast'], 설정은 탭이 아니라 기억하지 않는다.
 */
export type TabMemory = Partial<Record<TabId, string>>;
export const TAB_LAST_KEY = "otto.tabLast";

/** 주소가 속한 탭(설정·모르는 주소·옮겨 적는 주소는 null) */
function tabOfHash(hash: string): TabId | null {
  if (!hash.startsWith("#/")) return null;
  const { route, canonical } = parseHash(hash);
  if (canonical !== null) return null;
  // 대화·주제·문서(O-77)는 자리 기억에 적지 않는다(오늘·기록의 마지막 자리가 아니다)
  if (route.view === "talk" || route.view === "pages" || route.view === "doc" || route.view === "board" || isAuto(route)) return null;
  const t = tabOf(route);
  return t === "settings" ? null : t;
}

/** 지금 주소를 그 탭의 마지막 자리로 적은 새 기억(바뀐 것이 없으면 받은 것 그대로) */
export function rememberTab(mem: TabMemory, hash: string): TabMemory {
  const tab = tabOfHash(hash);
  if (!tab || mem[tab] === hash || hash.length > 600) return mem;
  return { ...mem, [tab]: hash };
}

/**
 * 탭 링크가 갈 주소: 늘 그 탭의 첫 화면 — 작업실은 목록(#/workshop/projects).
 * 예전(O-19)에는 다른 탭에서 누르면 그 탭의 마지막 자리(세션·심부름 대화 안)로 가서, 첫 화면에 가려면 한 번 더 눌러야 했다.
 * 2026-12-20 폰 보고 「작업실 홈, 심부름 홈에 들어가기 어려워」로 바꿨다(O-73). mem 은 다른 쓰임(뒤로 등)을 위해 받기만 한다.
 */
export function tabLinkHash(tab: TabId, _current?: Tab, _mem?: TabMemory): string {
  return tab === "workshop" ? WORKSHOP_LIST_HASH : tabHash(tab);
}

/** 저장된 글 → 기억(깨졌으면 빈 기억) */
export function parseTabMemory(raw: string | null): TabMemory {
  try {
    const v = JSON.parse(raw ?? "{}") as Record<string, unknown>;
    const out: TabMemory = {};
    for (const t of TABS) if (typeof v?.[t.tab] === "string" && tabOfHash(v[t.tab] as string) === t.tab) out[t.tab] = v[t.tab] as string;
    return out;
  } catch {
    return {};
  }
}

type Store = Pick<Storage, "getItem" | "setItem">;
const safeStore = (): Store | null => {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
};
/** 이 기기 탭 기억 읽기(막힌 브라우저면 빈 기억) */
export function loadTabMemory(s: Store | null = safeStore()): TabMemory {
  try {
    return parseTabMemory(s?.getItem(TAB_LAST_KEY) ?? null);
  } catch {
    return {};
  }
}
/** 이 기기 탭 기억 쓰기(막혀도 조용히) */
export function saveTabMemory(mem: TabMemory, s: Store | null = safeStore()): void {
  try {
    s?.setItem(TAB_LAST_KEY, JSON.stringify(mem));
  } catch {
    /* 개인 정보 보호 모드 등 */
  }
}
