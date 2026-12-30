// 터미널 화면이 쓰는 셈(순수 함수)과 이 브라우저에만 두는 작은 기억들.
import { serviceShort } from "@otto/shared/agents";
import type { AgentPaneView, CcSession } from "../api.ts";
import { sessionKey, shortPath } from "../sessions.tsx";
import type { TermHost, TermInfo } from "./api.ts";

/** 지킴이 칸인가 — 실제 터미널이 있는 칸(@otto/shared/keeper isKeeperPane 과 같은 규칙. 그 파일은 zod 를 끌고 와서 여기 따로 둔다) */
export const isTermPane = (pane: string | null | undefined): pane is string => !!pane && pane.startsWith("wk");

export const TERM_HASH = "#/workshop/term/";
export const termHash = (host: string, pane: string): string => `${TERM_HASH}${encodeURIComponent(host)}/${encodeURIComponent(pane)}`;
export const sessionTermHash = (s: Pick<CcSession, "host" | "sessionId">): string => `#/workshop/session/${encodeURIComponent(s.host)}/${encodeURIComponent(s.sessionId)}`;

export interface TermRef {
  host: string;
  term: TermInfo;
}

const lastPart = (p: string | null | undefined) => p?.split("/").filter(Boolean).pop() ?? "";

/** 터미널의 이름: 붙인 이름 → CLI·셸 이름과 폴더 */
export function termTitle(x: TermInfo, shell: string): string {
  if (x.label) return x.label;
  const folder = lastPart(x.cwd);
  const what = x.agent ? serviceShort(x.agent) : x.kind === "command" ? x.title || shell : shell;
  return folder && folder !== what ? `${what} · ${folder}` : what;
}

/** 목록 줄의 상태. 셸과 모르는 CLI 는 글이 나오는지만 안다 — 도는 중이라고 적지 않는다 */
export type TermState = "ask" | "running" | "done" | "idle" | "unknown" | "busy" | "quiet" | "exited";

export function termState(x: TermInfo, p: Pick<AgentPaneView, "status"> | undefined): TermState {
  if (x.exited) return "exited";
  if (x.kind === "agent" && p) {
    if (p.status === "blocked") return "ask";
    if (p.status === "working") return "running";
    if (p.status === "done") return "done";
    return p.status === "idle" ? "idle" : "unknown";
  }
  if (x.kind === "agent" || x.kind === "claude") return "unknown";
  return x.busy ? "busy" : "quiet";
}

/** 세션 목록에 이미 있는 Claude 는 뺀 터미널들(한 세션이 두 줄이 되지 않게) */
export function looseTerms(hosts: readonly TermHost[], sessions: readonly CcSession[]): TermRef[] {
  const known = new Set(sessions.map(sessionKey));
  const panes = new Set(sessions.filter((s) => s.pane && s.state !== "ended").map((s) => `${s.host}/${s.pane}`));
  return hosts.flatMap((h) => h.terms.filter((x) => !(x.sessionId && known.has(`${h.host}/${x.sessionId}`)) && !panes.has(`${h.host}/${x.pane}`)).map((term) => ({ host: h.host, term })));
}

/** 줄 아래 작은 글: 기기(여럿일 때) · 폴더 · 다시 열림 */
export const termSub = (r: TermRef, showHost: boolean, reopened: string): string => [showHost ? r.host : "", r.term.cwd ? shortPath(r.term.cwd) : "", r.term.restored ? reopened : ""].filter(Boolean).join(" · ");

export const findTerm = (hosts: readonly TermHost[], host: string, pane: string): TermInfo | undefined => hosts.find((h) => h.host === host)?.terms.find((x) => x.pane === pane);

// ── 이 브라우저의 기억 ──
type Store = Pick<Storage, "getItem" | "setItem">;
const store = (): Store | null => {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
};

function readMap<T>(key: string, s: Store | null): Record<string, T> {
  try {
    const v = JSON.parse(s?.getItem(key) ?? "{}") as unknown;
    return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, T>) : {};
  } catch {
    return {};
  }
}
/** 넣은 것이 맨 뒤로 가고, 오래된 것부터 버린다 */
function writeMap<T>(key: string, id: string, value: T | null, keep: number, s: Store | null): void {
  const m = readMap<T>(key, s);
  delete m[id];
  if (value !== null) m[id] = value;
  try {
    s?.setItem(key, JSON.stringify(Object.fromEntries(Object.entries(m).slice(-keep))));
  } catch {
    // 막힌 저장소
  }
}

export type SessionPaneView = "chat" | "term";
const VIEW_KEY = "otto.term.view";
/** 세션마다 마지막에 고른 보기. 고른 적이 없으면 null */
export const viewOf = (key: string, s = store()): SessionPaneView | null => {
  const v = readMap<string>(VIEW_KEY, s)[key];
  return v === "term" || v === "chat" ? v : null;
};
export const rememberView = (key: string, v: SessionPaneView, s = store()): void => writeMap(VIEW_KEY, key, v, 200, s);

const SIDE_KEY = "otto.term.side";
/** 세션 옆 판의 셸이 쓰는 칸 */
export const sidePane = (key: string, s = store()): string | null => readMap<string>(SIDE_KEY, s)[key] ?? null;
export const rememberSidePane = (key: string, pane: string | null, s = store()): void => writeMap(SIDE_KEY, key, pane, 100, s);

const CMD_KEY = "otto.term.commands";
export const RECENT_COMMANDS = 8;
/** 비밀이 섞였을 법한 명령은 기억하지 않는다. 헷갈리면 기억하지 않는 쪽으로 */
export function looksSecret(cmd: string): boolean {
  return (
    /pass(wd|word|phrase)?\b|secret|token|bearer|credential|api[-_]?key|private[-_]?key|\bauth\b|authorization/i.test(cmd) ||
    /\b(sk|pk|rk|ghp|gho|ghs|github_pat|glpat|xox[abps]|AKIA|AIza)[-_A-Za-z0-9]{8,}/.test(cmd) ||
    /:\/\/[^/\s:@]+:[^/\s@]+@/.test(cmd) ||
    /(^|\s)(export\s+)?[A-Z][A-Z0-9_]{2,}=\S/.test(cmd) ||
    /(^|\s)-p\S+/.test(cmd) ||
    (cmd.match(/[A-Za-z0-9+/=_-]{28,}/g) ?? []).some((w) => /\d/.test(w) && /[A-Za-z]/.test(w) && !w.includes("/"))
  );
}
export const recentCommands = (host: string, s = store()): string[] => {
  const v = readMap<unknown>(CMD_KEY, s)[host];
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").slice(0, RECENT_COMMANDS) : [];
};
export function rememberCommand(host: string, cmd: string, s = store()): void {
  const c = cmd.trim();
  if (!c || looksSecret(c)) return;
  writeMap(CMD_KEY, host, [c, ...recentCommands(host, s).filter((x) => x !== c)].slice(0, RECENT_COMMANDS), 30, s);
}
export const forgetCommand = (host: string, cmd: string, s = store()): void => writeMap(CMD_KEY, host, recentCommands(host, s).filter((x) => x !== cmd), 30, s);
