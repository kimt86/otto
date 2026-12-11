// 찾기(⌘K·상태 점 → 찾기)의 계산(순수 함수). 창은 otto/find.tsx(docs/design.md §5.6 — 명조 입력 한 줄 + 결과 줄).
// 찾는 대상은 웹이 이미 가진 목록: 지난 OTTO 대화 · 프로젝트(보관한 것 포함 — U42b, 보관한 프로젝트는 목록에 없고 여기서만 찾는다) · 코드 세션 ·
// 화면 이름(탭·탭 안 자리·설정 묶음) · 하기 · 기록(otto/find.tsx 가 기록 API 로 모은다 — 보관함은 넣지 않는다).
// 지난 대화는 주소가 아니라 대화 시트로 연다(action thread — App 이 시트 열림 이벤트로 넘긴다, docs/frame.md 「지난 대화는 ⌘K」).
// 빈 글이면 최근에 간 곳 5개 — 이 기기 localStorage(otto.recentGo, 막힌 브라우저면 이번 실행 동안만).
import type { CcSession, TaskChat, Thread } from "./api.ts";
import { taskChatHash } from "./tasks-nav.ts";
import { sessionDisplayName, workspaceName } from "@otto/shared/workspace";
import { INBOX_HASH, TOOLS_HASH, toolHash, sessionHash, SETTINGS_GROUPS, TABS, WORKSHOP_DRAFTS_HASH, WORKSHOP_LIST_HASH, WORKSHOP_USAGE_HASH, type Route } from "./nav.ts";
import { sessionKey } from "./sessions.tsx";
import type { ProjectView } from "./projects/projects-api.ts";
import { projectHash } from "./projects/room-model.ts";
import type { IconName } from "./ui/icon.tsx";
import { TOOLS } from "./tools/registry.ts";
import type { TabId } from "./nav.ts";

/** 찾기 창의 자리 표지(옛 아이콘 줄에서 옮김 — 찾기 창 모양을 새로 짜는 단위가 정리한다) */
const TAB_ICON: Record<TabId, IconName> = { today: "home", plan: "calendar", records: "grid", errands: "aside", workshop: "briefcase", heard: "glasses" };

export type PaletteKind = "session" | "conv" | "project" | "errand" | "record" | "screen" | "action";
/** 결과 묶음 순서와 이름 */
export const PALETTE_KINDS: { kind: PaletteKind; label: string }[] = [
  { kind: "conv", label: "지난 대화" },
  { kind: "project", label: "프로젝트" },
  { kind: "errand", label: "심부름" },
  { kind: "record", label: "기록" },
  { kind: "session", label: "세션" },
  { kind: "screen", label: "화면" },
  { kind: "action", label: "하기" },
];

/** 주소 대신 하는 일: 새 코드 세션 열기 · 지난 대화를 시트로 열기 */
export type PaletteAction = { type: "newSession" } | { type: "newProject" } | { type: "keys" } | { type: "thread"; id: string };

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
  /** 세션 상태 점(일하는 중이면 도는 점) */
  tone?: "working" | "waiting" | "error" | "idle";
  /** 찾기에만 쓰는 글(보이지 않음) */
  keywords?: string;
  href?: string;
  action?: PaletteAction;
}

const STATE_TEXT: Partial<Record<CcSession["state"], string>> = {
  working: "일하는 중",
  needs_attention: "답할 차례",
  waiting_input: "입력 기다림",
  done: "쉬는 중",
  error: "오류",
  ended: "끝남",
};

export function sessionItems(sessions: CcSession[], pendingBySession: Map<string, number>): PaletteItem[] {
  // 살아 있는 세션 먼저(끝난 세션도 찾을 수는 있게 뒤에)
  const order = (s: CcSession) => (s.state === "ended" ? 1 : 0);
  return [...sessions]
    .sort((a, b) => order(a) - order(b) || (a.updatedAt < b.updatedAt ? 1 : a.updatedAt > b.updatedAt ? -1 : 0))
    .map((s) => {
      const waiting = (pendingBySession.get(sessionKey(s)) ?? 0) > 0 || s.state === "needs_attention";
      const ws = workspaceName(s);
      const line = s.taskLine?.trim() || null;
      return {
        id: `s:${sessionKey(s)}`,
        kind: "session" as const,
        title: sessionDisplayName(s),
        sub: [ws && !sessionDisplayName(s).startsWith(ws) ? ws : "", line ?? ""].filter(Boolean).join(", ") || undefined,
        hint: waiting ? "답 기다림" : (STATE_TEXT[s.state] ?? ""),
        icon: "sessions" as const,
        tone: waiting ? ("waiting" as const) : s.state === "working" ? ("working" as const) : s.state === "error" ? ("error" as const) : ("idle" as const),
        keywords: [ws, s.name ?? "", s.title ?? "", s.cwd ?? "", s.host].join(" "),
        href: sessionHash(s.host, s.sessionId),
      };
    })
    .map(({ sub, ...it }) => (sub ? { ...it, sub } : it));
}

/** 프로젝트(보관 안 한 것 먼저, 보관한 것은 흐린 글 「보관함」). 이름·저장소 폴더·워크스페이스로 찾는다 */
export function projectItems(projects: ProjectView[]): PaletteItem[] {
  const order = (p: ProjectView) => (p.archivedAt ? 1 : 0);
  return [...projects]
    .sort((a, b) => order(a) - order(b))
    .map((p) => ({
      id: `p:${p.id}`,
      kind: "project" as const,
      title: p.name,
      icon: "folder" as const,
      href: projectHash(p.id),
      ...(p.archivedAt ? { sub: "보관함", hint: "보관" } : p.approvals ? { hint: "승인 기다림" } : {}),
      keywords: ["프로젝트 project", p.archivedAt ? "보관 archived" : "", ...p.repos.flatMap((r) => [r.path, r.workspace ?? ""])].join(" "),
    }));
}

/** 심부름(O-31): 최근 심부름 줄 — 제목 · 상태 낱말(확인 필요 · 하는 중 · 끝남 · 멈춤), 한 줄(물음·결과)로도 찾는다 */
export function errandItems(chats: TaskChat[]): PaletteItem[] {
  const word = { check: "확인 필요", running: "하는 중", done: "끝남", stopped: "멈춤" } as const;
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
      keywords: ["심부름 errand aside 맡긴 일", line].join(" "),
    };
  });
}

/** 대화 시각: "14:05" · "어제" · "10/28" */
export function convWhen(iso: string, now: number): string {
  const KST = 9 * 3600_000;
  const d = (ms: number) => new Date(ms + KST).toISOString().slice(0, 10);
  const t = Date.parse(iso);
  if (d(t) === d(now)) return new Date(t + KST).toISOString().slice(11, 16);
  if (d(t) === d(now - 86_400_000)) return "어제";
  const x = new Date(t + KST);
  return `${x.getUTCMonth() + 1}/${x.getUTCDate()}`;
}

/** 대화 제목(비었으면 「새 대화」) */
export const convTitle = (t: Pick<Thread, "title">) => t.title.trim() || "새 대화";

export function convItems(threads: Thread[], now: number): PaletteItem[] {
  return threads.map((t) => ({ id: `c:${t.id}`, kind: "conv" as const, title: convTitle(t), hint: convWhen(t.updatedAt, now), icon: "chat" as const, action: { type: "thread" as const, id: t.id } }));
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
  const KEYWORDS: Record<string, string> = {
    today: "today 홈 브리핑 정리 보고판 일정",
    plan: "plan 목표 주 월 연 인생 돌아보기",
    records: "records 기록 가계부 일기 메모 나날로그",
    errands: "errands 심부름 aside 맡긴 일 시키기 웹 대신 에이전트",
    workshop: "workshop 프로젝트 코드 세션 claude code",
    heard: "heard 들은 것 대화 자막 회의록 g2 안경",
  };
  return [
    ...TABS.map((t) => v(t.tab === "workshop" ? WORKSHOP_LIST_HASH : t.hash, t.label, TAB_ICON[t.tab], undefined, KEYWORDS[t.tab])),
    v(WORKSHOP_USAGE_HASH, "사용량", "chart", "작업실", "토큰 usage 구독"),
    v(WORKSHOP_DRAFTS_HASH, "자료실", "image", "작업실", "아티팩트 artifact library 시안 draft 자료 게시판"),
    v(INBOX_HASH, "알림함", "clock", undefined, "inbox 알림 지난 알림 푸시 notifications 소식 승인 심부름"),
    // 도구(O-39): 도구 첫 화면 + 도구마다 한 줄(tools/registry.ts)
    v(TOOLS_HASH, "도구", "sparkle", undefined, `tools 도구 앱 미니앱 작은 앱 ${TOOLS.map((t) => t.name).join(" ")}`),
    ...TOOLS.map((t) => v(toolHash(t.id), t.name, t.icon ?? "sparkle", "도구", t.keywords)),
    v("#/settings", "설정", "gear", undefined, "settings"),
    ...SETTINGS_GROUPS.map((g) => v(`#/settings/${g.id}`, g.label, "gear", "설정", `settings ${g.id}`)),
  ];
}

/** 하기 줄. keys = 단축키 표(O-38 — 키보드가 있을 법한 기기에서만) */
export function actionList(canNewSession: boolean, canNewProject = false, keys = false): PaletteItem[] {
  return [
    ...(canNewSession
      ? [{ id: "a:cc-new", kind: "action" as const, title: "새 Claude Code 세션", sub: "작업실", icon: "terminal" as const, action: { type: "newSession" as const }, keywords: "세션 열기 시작 cc code 코드 new" }]
      : []),
    ...(canNewProject ? [{ id: "a:proj-new", kind: "action" as const, title: "새 프로젝트", sub: "작업실", icon: "plus" as const, action: { type: "newProject" as const }, keywords: "프로젝트 만들기 추가 project new" }] : []),
    ...(keys ? [{ id: "a:keys", kind: "action" as const, title: "단축키", sub: "?", icon: "key" as const, action: { type: "keys" as const }, keywords: "단축키 키보드 shortcut keyboard keys 열쇠 hotkey" }] : []),
  ];
}

const norm = (s: string) => s.toLowerCase().normalize("NFC");

/**
 * 찾기: 띄어 쓴 조각이 모두 들어 있으면 걸린다(이름 · 흐린 글 · 숨은 낱말). 묶음 순서(지난 대화 · 세션 · 화면 · 하기),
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
  if (r.view === "tools") return r.path.length === 0 ? `v:${TOOLS_HASH}` : r.path.length === 1 && TOOLS.some((t) => t.id === r.path[0]) ? `v:${toolHash(r.path[0]!)}` : null;
  if (r.tab === "errands" && r.path[0] === "c" && r.path[1]) return `e:${r.path[1]}`;
  if (r.tab === "workshop") {
    const p = r.path[0];
    if (p === "projects" && r.path.length === 2) return `p:${r.path[1]}`;
    return p === "projects" ? `v:${WORKSHOP_LIST_HASH}` : p === "usage" ? `v:${WORKSHOP_USAGE_HASH}` : p === "drafts" && r.path.length === 1 ? `v:${WORKSHOP_DRAFTS_HASH}` : null;
  }
  return r.path.length === 0 ? `v:${TABS.find((t) => t.tab === r.tab)!.hash}` : null;
}
