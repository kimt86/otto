// 찾기(⌘K·상태 점 → 찾기)의 계산(순수 함수). 창은 otto/find.tsx(docs/design.md §5.6 — 명조 입력 한 줄 + 결과 줄).
// 찾는 대상은 웹이 이미 가진 목록: 프로젝트(보관한 것 포함 — U42b, 보관한 프로젝트는 목록에 없고 여기서만 찾는다) · 코드 세션 ·
// 화면 이름(탭·탭 안 자리·설정 묶음) · 하기 · 기록(otto/find.tsx 가 기록 API 로 모은다 — 보관함은 넣지 않는다) ·
// OTTO 와 나눈 말(O-69 — 대화는 하나라 대화 목록 대신 그 안의 말. otto/find.tsx 가 GET /api/otto/search 로 모은다).
// 찾은 말은 주소가 아니라 대화 시트로 연다(action message — App 이 시트 열림 이벤트로 넘기고, 대화가 그 말까지 거슬러 올라간다).
// 빈 글이면 최근에 간 곳 5개 — 이 기기 localStorage(otto.recentGo, 막힌 브라우저면 이번 실행 동안만).
import { serviceShort } from "@otto/shared/agents";
import { localDay, localHm, wallClock } from "@otto/shared/tz";
import type { CcSession, OttoSearchHit, TaskChat } from "./api.ts";
import { taskChatHash } from "./tasks-nav.ts";
import { sessionDisplayName, workspaceName } from "@otto/shared/workspace";
import { DAY_BOOK_HASH, INBOX_HASH, PAGES_HASH, TALK_HASH, TOOLS_HASH, toolHash, sessionHash, SETTINGS_GROUPS, TABS, WORKSHOP_LIST_HASH, WORKSHOP_MACHINES_HASH, WORKSHOP_USAGE_HASH, type Route } from "./nav.ts";
import { sessionKey } from "./sessions.tsx";
import { askingOf, askingOfMany, type AskKind, type AskKinds } from "./asking-model.ts";
import type { ProjectView } from "./projects/projects-api.ts";
import { projectHash } from "./projects/room-model.ts";
import type { IconName } from "./ui/icon.tsx";
import { TOOLS } from "./tools/registry.ts";
import { t as tr } from "./i18n.ts";
import type { TabId } from "./nav.ts";

/** 찾기 창의 자리 표지(옛 아이콘 줄에서 옮김 — 찾기 창 모양을 새로 짜는 단위가 정리한다) */
const TAB_ICON: Record<TabId, IconName> = { today: "home", plan: "calendar", records: "grid", errands: "aside", workshop: "briefcase", heard: "glasses" };

export type PaletteKind = "session" | "conv" | "page" | "source" | "project" | "errand" | "record" | "screen" | "action";
/** 결과 묶음 순서와 이름 */
export const PALETTE_KINDS: { kind: PaletteKind; label: string }[] = [
  { kind: "conv", get label() { return tr("shell.kindTalk"); } },
  // 주제(O-72): 사람·프로젝트·주제·곳 쪽. 누르면 쪽 시트(pages/page-sheet.tsx)
  { kind: "page", get label() { return tr("shell.kindPage"); } },
  // 자료(O-71): 들은 대화·일기·영상 글·알림·공유 … 를 낱말+뜻으로 찾은 것(otto/find.tsx sourceItems)
  { kind: "source", get label() { return tr("shell.kindSource"); } },
  { kind: "project", get label() { return tr("shell.kindProject"); } },
  { kind: "errand", get label() { return tr("shell.tabErrands"); } },
  { kind: "record", get label() { return tr("shell.kindRecord"); } },
  { kind: "session", get label() { return tr("shell.kindSession"); } },
  { kind: "screen", get label() { return tr("shell.kindScreen"); } },
  { kind: "action", get label() { return tr("shell.kindAction"); } },
];

/** 주소 대신 하는 일: 새 코드 세션 열기 · 찾은 말로 대화를 열기(O-69 — 그 말까지 거슬러 올라가 보인다) */
export type PaletteAction = { type: "newSession" } | { type: "newProject" } | { type: "keys" } | { type: "message"; id: string; threadId: string } | { type: "page"; id: number };

export interface PaletteItem {
  /** s:<호스트>/<세션> · c:<대화 id> · v:<주소> · a:<하기> */
  id: string;
  kind: PaletteKind;
  title: string;
  /** 이름 옆 흐린 글(워크스페이스 · 지금 한 줄, 화면이 속한 곳 등) */
  sub?: string;
  /** 오른쪽 끝 작은 글(세션 상태·대화 시각) */
  hint?: string;
  icon?: IconName;
  /** 기록 종류의 삶의 결(money·body·food·words·read·place·seen) — 찾기 결과 줄의 6px 점 */
  grain?: string;
  /** 질문·승인 카드를 기다리는 세션(또는 그런 세션을 품은 프로젝트) — 끝 글 대신 낱말 표(asking.tsx AskMark) */
  asking?: AskKind;
  /** 세션 상태 점(일하는 중이면 도는 점) */
  tone?: "working" | "waiting" | "error" | "idle";
  /** 찾기에만 쓰는 글(보이지 않음) */
  keywords?: string;
  href?: string;
  action?: PaletteAction;
}

const STATE_TEXT: Partial<Record<CcSession["state"], string>> = {
  get working() { return tr("shell.stateWorking"); },
  get needs_attention() { return tr("shell.stateNeedsAttention"); },
  get waiting_input() { return tr("shell.stateWaitingInput"); },
  get done() { return tr("shell.stateDone"); },
  get error() { return tr("shell.stateError"); },
  get ended() { return tr("shell.stateEnded"); },
};

export function sessionItems(sessions: CcSession[], pendingBySession: Map<string, number>, kinds: AskKinds = new Map()): PaletteItem[] {
  // 질문·승인 카드를 기다리는 세션 맨 위(O-68) → 살아 있는 세션 → 끝난 세션(찾을 수는 있게 뒤에)
  const askOf = (s: CcSession) => askingOf(s, kinds) ?? ((pendingBySession.get(sessionKey(s)) ?? 0) > 0 ? "approval" : null);
  const order = (s: CcSession) => (askOf(s) ? -1 : s.state === "ended" ? 1 : 0);
  return [...sessions]
    .sort((a, b) => order(a) - order(b) || (a.updatedAt < b.updatedAt ? 1 : a.updatedAt > b.updatedAt ? -1 : 0))
    .map((s) => {
      const asking = askOf(s);
      const waiting = !!asking;
      const ws = workspaceName(s);
      const line = s.taskLine?.trim() || null;
      return {
        id: `s:${sessionKey(s)}`,
        kind: "session" as const,
        title: sessionDisplayName(s),
        // 서비스 표지(O-58 — 「Claude」·「Antigravity」)를 앞에
        sub: [serviceShort(s.agent), ws && !sessionDisplayName(s).startsWith(ws) ? ws : "", line ?? ""].filter(Boolean).join(", ") || undefined,
        hint: waiting ? tr("shell.awaitingReply") : (STATE_TEXT[s.state] ?? ""),
        ...(asking ? { asking } : {}),
        icon: "sessions" as const,
        tone: waiting ? ("waiting" as const) : s.state === "working" ? ("working" as const) : s.state === "error" ? ("error" as const) : ("idle" as const),
        keywords: [ws, s.name ?? "", s.title ?? "", s.cwd ?? "", s.host].join(" "),
        href: sessionHash(s.host, s.sessionId),
      };
    })
    .map(({ sub, ...it }) => (sub ? { ...it, sub } : it));
}

/** 프로젝트(보관 안 한 것 먼저, 보관한 것은 흐린 글 「보관함」). 이름·저장소 폴더·워크스페이스로 찾는다 */
export function projectItems(projects: ProjectView[], kinds: AskKinds = new Map()): PaletteItem[] {
  const order = (p: ProjectView) => (p.archivedAt ? 1 : 0);
  return [...projects]
    .sort((a, b) => order(a) - order(b))
    .map((p) => ({ p, asking: p.archivedAt ? null : askingOfMany(p.sessions, kinds) }))
    .map(({ p, asking }) => ({
      id: `p:${p.id}`,
      kind: "project" as const,
      ...(asking ? { asking } : {}),
      title: p.name,
      icon: "folder" as const,
      href: projectHash(p.id),
      ...(p.archivedAt ? { sub: tr("shell.archive"), hint: tr("shell.archived") } : p.approvals || asking ? { hint: tr("shell.awaitingApproval") } : {}),
      // i18n-ignore — 찾기 숨은 낱말(두 말 다 걸리게)
      keywords: ["프로젝트 project", p.archivedAt ? "보관 archived" : "", ...p.repos.flatMap((r) => [r.path, r.workspace ?? ""])].join(" "),
    }));
}

/** 심부름(O-31): 최근 심부름 줄 — 제목 · 상태 낱말(확인 필요 · 하는 중 · 끝남 · 멈춤), 한 줄(물음·결과)로도 찾는다 */
export function errandItems(chats: TaskChat[]): PaletteItem[] {
  const word = { check: tr("shell.errandCheck"), running: tr("shell.errandRunning"), done: tr("shell.stateEnded"), stopped: tr("shell.errandStopped") } as const;
  return chats.map((c) => {
    const st = c.state ?? (c.status === "failed" ? "check" : c.status);
    const line = c.ask ?? c.result ?? "";
    return {
      id: `e:${c.id}`,
      kind: "errand" as const,
      title: c.title,
      icon: "aside" as const,
      hint: word[st],
      href: taskChatHash(c.id),
      ...(st === "check" ? { tone: "waiting" as const } : st === "running" ? { tone: "working" as const } : {}),
      // i18n-ignore — 찾기 숨은 낱말
      keywords: ["심부름 errand aside 맡긴 일", line].join(" "),
    };
  });
}

/**
 * 찾은 말 → 찾기 줄(O-69 — 대화 목록 대신 하나의 대화 안의 말). 이름 = 그 말 둘레 글, 흐린 글 = 누가(나 · OTTO),
 * 끝 글 = 시각. 예전에 따로 연 대화의 말은 흐린 글에 「따로 나눈 이야기」.
 */
export function talkItems(hits: OttoSearchHit[], now: number): PaletteItem[] {
  return hits.map((h) => ({
    id: `m:${h.id}`,
    kind: "conv" as const,
    title: h.text,
    sub: [h.role === "user" ? tr("shell.talkMe") : "OTTO", h.main ? "" : tr("shell.talkSide")].filter(Boolean).join(" · "),
    hint: convWhen(h.createdAt, now),
    action: { type: "message" as const, id: h.id, threadId: h.threadId },
  }));
}

/** 대화 시각: "14:05" · "어제" · "10/28" */
export function convWhen(iso: string, now: number): string {
  const d = (ms: number) => localDay(ms);
  const t = Date.parse(iso);
  if (d(t) === d(now)) return localHm(t);
  if (d(t) === d(now - 86_400_000)) return tr("shell.yesterday");
  const x = wallClock(t);
  return `${x.getUTCMonth() + 1}/${x.getUTCDate()}`;
}


/** 화면 이름(탭 다섯 · 작업실 안 자리 · 설정 묶음). 탭 안 자리는 뒤 단위가 화면을 채우며 더한다 */
export function screenItems(): PaletteItem[] {
  const v = (hash: string, title: string, icon: IconName, sub?: string, keywords?: string): PaletteItem => ({
    id: `v:${hash}`,
    kind: "screen",
    title,
    icon,
    href: hash,
    ...(sub ? { sub } : {}),
    ...(keywords ? { keywords } : {}),
  });
  // 찾기 숨은 낱말(한국어로 쳐도 영어로 쳐도 걸리게) — 줄마다 i18n-ignore
  const KEYWORDS: Record<string, string> = {
    today: "today 홈 브리핑 정리 보고판 일정", // i18n-ignore
    plan: "plan 목표 주 월 연 인생 돌아보기", // i18n-ignore
    records: "records dashboard 대시보드 기록 가계부 일기 메모 나날로그", // i18n-ignore
    errands: "errands 심부름 aside 맡긴 일 시키기 웹 대신 에이전트", // i18n-ignore
    workshop: "work workshop 작업실 프로젝트 코드 세션 claude code", // i18n-ignore
    heard: "live heard 들은 것 대화 자막 회의록 g2 안경 기기 마이크", // i18n-ignore
  };
  return [
    v(TALK_HASH, tr("shell.talk"), "chat", undefined, "talk chat otto 오토 대화"), // i18n-ignore — 숨은 낱말
    v(DAY_BOOK_HASH, tr("shell.recByDay"), "calendar", tr("shell.kindRecord"), "days 날마다 하루 기록장 흐름"), // i18n-ignore — 숨은 낱말
    v(PAGES_HASH, tr("shell.recByTopic"), "file", tr("shell.kindRecord"), "topics pages 주제 쪽 사람 곳"), // i18n-ignore — 숨은 낱말
    ...TABS.map((t) => v(t.tab === "workshop" ? WORKSHOP_LIST_HASH : t.hash, t.label, TAB_ICON[t.tab], undefined, KEYWORDS[t.tab])),
    v(WORKSHOP_USAGE_HASH, tr("shell.usage"), "chart", tr("shell.tabWorkshop"), "토큰 usage 구독"), // i18n-ignore — 숨은 낱말
    v(WORKSHOP_MACHINES_HASH, tr("workshop.mcTitle"), "terminal", tr("shell.tabWorkshop"), "machines 기기 서버 server ssh 원격 터미널 terminal"), // i18n-ignore — 숨은 낱말
    v(INBOX_HASH, tr("shell.inbox"), "clock", undefined, "inbox 알림 지난 알림 푸시 notifications 소식 승인 심부름"), // i18n-ignore — 숨은 낱말
    // 도구(O-39): 도구 첫 화면 + 도구마다 한 줄(tools/registry.ts)
    v(TOOLS_HASH, tr("shell.tools"), "sparkle", undefined, `tools 도구 앱 미니앱 작은 앱 ${TOOLS.map((t) => t.name).join(" ")}`), // i18n-ignore — 숨은 낱말
    ...TOOLS.map((t) => v(toolHash(t.id), t.name, t.icon ?? "sparkle", tr("shell.tools"), t.keywords)),
    v("#/settings", tr("shell.settings"), "gear", undefined, "settings"),
    ...SETTINGS_GROUPS.map((g) => v(`#/settings/${g.id}`, g.label, "gear", tr("shell.settings"), `settings ${g.id}`)),
  ];
}

/** 하기 줄. keys = 단축키 표(O-38 — 키보드가 있을 법한 기기에서만) */
export function actionList(canNewSession: boolean, canNewProject = false, keys = false): PaletteItem[] {
  return [
    ...(canNewSession
      ? [{ id: "a:cc-new", kind: "action" as const, title: tr("shell.newCcSession"), sub: tr("shell.tabWorkshop"), icon: "terminal" as const, action: { type: "newSession" as const }, keywords: "세션 열기 시작 cc code 코드 new" }] // i18n-ignore — 숨은 낱말
      : []),
    ...(canNewProject ? [{ id: "a:proj-new", kind: "action" as const, title: tr("shell.newProject"), sub: tr("shell.tabWorkshop"), icon: "plus" as const, action: { type: "newProject" as const }, keywords: "프로젝트 만들기 추가 project new" }] : []), // i18n-ignore — 숨은 낱말
    ...(keys ? [{ id: "a:keys", kind: "action" as const, title: tr("shell.shortcuts"), sub: "?", icon: "key" as const, action: { type: "keys" as const }, keywords: "단축키 키보드 shortcut keyboard keys 열쇠 hotkey" }] : []), // i18n-ignore — 숨은 낱말
  ];
}

const norm = (s: string) => s.toLowerCase().normalize("NFC");

/**
 * 찾기: 띄어 쓴 조각이 모두 들어 있으면 걸린다(이름 · 흐린 글 · 숨은 낱말). 묶음 순서(OTTO 와 나눈 말 · 프로젝트 · … · 하기),
 * 묶음 안에서는 이름이 그 글로 시작 → 이름에 있음 → 다른 곳에 있음, 같으면 원래 순서. 묶음마다 perKind 개까지.
 */
export function searchPalette(items: PaletteItem[], query: string, perKind = 6): PaletteItem[] {
  const q = norm(query.trim());
  if (!q) return [];
  const parts = q.split(/\s+/).filter(Boolean);
  const scored = items
    .map((it, i) => {
      const title = norm(it.title);
      const hay = `${title} ${norm(it.sub ?? "")} ${norm(it.keywords ?? "")}`;
      if (!parts.every((p) => hay.includes(p))) return null;
      const score = title.startsWith(q) ? 0 : title.includes(q) ? 1 : parts.every((p) => title.includes(p)) ? 2 : 3;
      return { it, i, score };
    })
    .filter((x): x is { it: PaletteItem; i: number; score: number } => x !== null);
  const out: PaletteItem[] = [];
  for (const { kind } of PALETTE_KINDS) {
    out.push(
      ...scored
        .filter((x) => x.it.kind === kind)
        .sort((a, b) => a.score - b.score || a.i - b.i)
        .slice(0, perKind)
        .map((x) => x.it),
    );
  }
  return out;
}

// ── 최근에 간 곳 ─────────────────────────────

export const RECENT_KEY = "otto.recentGo";
export const RECENT_MAX = 5;
type Store = Pick<Storage, "getItem" | "setItem">;
const store = (): Store | null => {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
};
/** 저장이 막힌 브라우저: 이번 실행 동안만 */
let memo: string[] = [];

export function loadRecent(s: Store | null = store()): string[] {
  try {
    const v = JSON.parse(s?.getItem(RECENT_KEY) ?? "null") as unknown;
    if (Array.isArray(v)) return v.filter((x): x is string => typeof x === "string").slice(0, 20);
  } catch {
    /* 깨진 값·막힌 저장 */
  }
  return memo;
}

/** 맨 앞에 넣는다(같은 것은 한 번만, 20개까지 — 보일 땐 지금 있는 것 중 5개) */
export function pushRecent(id: string, s: Store | null = store()): string[] {
  const next = [id, ...loadRecent(s).filter((x) => x !== id)].slice(0, 20);
  memo = next;
  try {
    s?.setItem(RECENT_KEY, JSON.stringify(next));
  } catch {
    /* 개인 정보 보호 모드 등 */
  }
  return next;
}

/** 최근 id → 지금 있는 항목(없어진 세션·대화는 건너뜀) n개 */
export function recentItems(items: PaletteItem[], recent: string[], n = RECENT_MAX): PaletteItem[] {
  const by = new Map(items.map((x) => [x.id, x]));
  return recent
    .map((id) => by.get(id))
    .filter((x): x is PaletteItem => !!x)
    .slice(0, n);
}

/** 지금 화면 → 찾기 항목 id(최근에 간 곳으로 적는다). 적을 것이 없으면 null */
export function paletteIdOf(r: Route): string | null {
  if (r.view === "session") return `s:${r.host}/${r.sessionId}`;
  if (r.view === "settings") {
    const g = r.query.get("section");
    return g ? `v:#/settings/${g}` : "v:#/settings";
  }
  if (r.view === "inbox") return `v:${INBOX_HASH}`;
  if (r.view === "talk") return `v:${TALK_HASH}`;
  if (r.view === "pages") return r.id === undefined ? `v:${PAGES_HASH}` : null;
  if (r.view === "doc" || r.view === "board") return null;
  if (r.view === "tools") return r.path.length === 0 ? `v:${TOOLS_HASH}` : r.path.length === 1 && TOOLS.some((t) => t.id === r.path[0]) ? `v:${toolHash(r.path[0]!)}` : null;
  if (r.tab === "errands" && r.path[0] === "c" && r.path[1]) return `e:${r.path[1]}`;
  if (r.tab === "workshop") {
    const p = r.path[0];
    if (p === "projects" && r.path.length === 2) return `p:${r.path[1]}`;
    return p === "projects" ? `v:${WORKSHOP_LIST_HASH}` : p === "usage" ? `v:${WORKSHOP_USAGE_HASH}` : p === "machines" && r.path.length === 1 ? `v:${WORKSHOP_MACHINES_HASH}` : null;
  }
  return r.path.length === 0 ? `v:${TABS.find((t) => t.tab === r.tab)!.hash}` : null;
}
