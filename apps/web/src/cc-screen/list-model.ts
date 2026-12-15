// Claude Code 화면 목록·개요의 규칙(순수 함수). 화면은 list.tsx(넓은 화면 왼쪽 줄)·board.tsx(개요 카드).
// 리디자인 S2b(설계서 §5.1, 대조조사 §4): 상태 칩 5개(전체·작업 중·승인 대기·입력 대기·오류)는 실행 중(끝나지 않은) 세션만 거른다.
// 끝나지 않은 세션은 모두 워크스페이스별 묶음(워크스페이스 > 세션 — 2026-10-27 「내 차례」 칸을 없앰),
// 끝난 세션은 「최근 끝난 세션」(접힘)에 따로.
import { promptView } from "@otto/shared/cc-prompt";
import type { CcSession, CcState } from "../api.ts";
import { sessionOwnName, workspaceName } from "@otto/shared/workspace";
import { sessionTitle } from "../sessions.tsx";
import type { DisplayState } from "../ui/marks.tsx";
import { t } from "../i18n.ts";

/** 입력 대기가 이보다 오래되면 「유휴」로 보인다(설계서 idle) */
export const IDLE_MS = 30 * 60_000;

/** 화면에 보이는 상태: 입력 대기가 30분 넘으면 idle */
export function displayState(s: Pick<CcSession, "state" | "stateAt">, now: number): DisplayState {
  if (s.state === "waiting_input" && now - Date.parse(s.stateAt) > IDLE_MS) return "idle";
  return s.state;
}

export type ChipFilter = "all" | "working" | "needs_attention" | "waiting" | "error";

/** short: 넓은 화면 왼쪽 목록(280px)에서 칩 5개가 한 줄에 들도록 쓰는 짧은 이름 — 요약 줄 낱말과 같다 */
export const CHIPS: { key: ChipFilter; label: string; short: string }[] = [
  { key: "all", get label() { return t("session.listModelAll"); }, get short() { return t("session.listModelAllShort"); } },
  { key: "working", get label() { return t("session.listModelWorking"); }, get short() { return t("session.listModelWorkingShort"); } },
  { key: "needs_attention", get label() { return t("session.listModelAttention"); }, get short() { return t("session.listModelAttentionShort"); } },
  { key: "waiting", get label() { return t("session.listModelWaiting"); }, get short() { return t("session.listModelWaitingShort"); } },
  { key: "error", get label() { return t("session.listModelError"); }, get short() { return t("session.listModelErrorShort"); } },
];

/** 보이는 상태 → 칩(전체 말고). 알 수 없음·끝남은 어느 칩에도 안 든다 */
export function chipOf(d: DisplayState): Exclude<ChipFilter, "all"> | null {
  if (d === "working" || d === "needs_attention" || d === "error") return d;
  if (d === "waiting_input" || d === "done" || d === "idle") return "waiting";
  return null;
}

export const isLive = (s: Pick<CcSession, "state">) => s.state !== "ended";

/** 세션 줄의 한마디(사람이 할 일이 있으면 왜인지). 그냥 쉬는 중이면 null */
export function waitNote(s: Pick<CcSession, "state">): string | null {
  if (s.state === "needs_attention") return t("session.listModelNoteAttention");
  if (s.state === "error") return t("session.listModelNoteError");
  if (s.state === "done") return t("session.listModelNoteDone");
  return null;
}

/** 찾기: 워크스페이스 이름 · 이름 · 터미널 제목 · 폴더 경로 · 호스트 · 브랜치 · 마지막 요청(설계서 §5.1, 소문자로 포함 검사) */
export function matchesQuery(s: CcSession, query: string): boolean {
  const n = query.trim().toLowerCase();
  if (!n) return true;
  return [workspaceName(s), sessionTitle(s), s.title, s.cwd, s.host, s.branch, s.lastPrompt].some((v) => !!v && v.toLowerCase().includes(n));
}

/** 칩에 맞나(실행 중 세션만 — 끝난 세션은 칩으로 거르지 않는다) */
export function inChip(s: CcSession, f: ChipFilter, now: number): boolean {
  if (!isLive(s)) return false;
  return f === "all" || chipOf(displayState(s, now)) === f;
}

/** 칩 옆 숫자(실행 중 세션, 찾기 글자는 반영) */
export function countChips(sessions: CcSession[], query: string, now: number): Record<ChipFilter, number> {
  const out: Record<ChipFilter, number> = { all: 0, working: 0, needs_attention: 0, waiting: 0, error: 0 };
  for (const s of sessions) {
    if (!isLive(s) || !matchesQuery(s, query)) continue;
    out.all++;
    const c = chipOf(displayState(s, now));
    if (c) out[c]++;
  }
  return out;
}

/** 요약 줄·KPI 숫자(찾기·칩과 무관한 전체) */
export interface Summary {
  /** 끝나지 않은 세션 */
  running: number;
  working: number;
  attention: number;
  /** 입력 대기·답 끝남·유휴 */
  waiting: number;
  error: number;
  /** 최근 끝난 세션(core 가 24시간 동안 목록에 둔다) */
  ended: number;
}

export function summarize(sessions: CcSession[], now: number): Summary {
  const out: Summary = { running: 0, working: 0, attention: 0, waiting: 0, error: 0, ended: 0 };
  for (const s of sessions) {
    if (!isLive(s)) {
      out.ended++;
      continue;
    }
    out.running++;
    const c = chipOf(displayState(s, now));
    if (c === "working") out.working++;
    else if (c === "needs_attention") out.attention++;
    else if (c === "waiting") out.waiting++;
    else if (c === "error") out.error++;
  }
  return out;
}

/** 요약 줄 글: "실행 중 5 · 작업 1 · 승인 2 · 대기 1 · 오류 1"(0 인 칸은 뺀다) */
export function summaryText(m: Summary): string {
  const parts = [t("session.listModelSumRunning", { n: m.running })];
  if (m.working) parts.push(t("session.listModelSumWorking", { n: m.working }));
  if (m.attention) parts.push(t("session.listModelSumAttention", { n: m.attention }));
  if (m.waiting) parts.push(t("session.listModelSumWaiting", { n: m.waiting }));
  if (m.error) parts.push(t("session.listModelSumError", { n: m.error }));
  return parts.join(", ");
}

/** 워크스페이스 아래 세션 줄의 이름(워크스페이스 이름은 묶음 머리에 있으니 빼고): 세션 이름 → 세션 ID 앞 8자 */
export const leafName = (s: Pick<CcSession, "name" | "title" | "sessionId">) => sessionOwnName(s) || s.sessionId.slice(0, 8) || t("session.listModelSession");

/** 묶음의 열쇠 — 워크스페이스 이름(없으면 폴더 이름, 둘 다 모르면 ""). 이름이 같으면 호스트·폴더가 달라도 한 묶음 */
export const projectKey = (s: Pick<CcSession, "workspace" | "cwd">) => workspaceName(s);

/** /Users/x/Projects/momo → momo (모르면 "폴더 모름" — 묶음 머리용) */
export const folderName = (path: string | null) => path?.split("/").filter(Boolean).pop() ?? t("session.listModelNoFolder");

export interface ProjectGroup {
  key: string;
  /** 워크스페이스 이름(묶음 머리) */
  label: string;
  /** 묶음 세션들의 폴더 전체 경로(모두 같을 때만, 다르거나 모르면 null) */
  path: string | null;
  sessions: CcSession[];
}

export interface ListModel {
  /** 끝나지 않은 세션 — 워크스페이스별 */
  groups: ProjectGroup[];
  /** 최근 끝난 세션 — 끝난 지 최근 것부터. 칩이 「전체」일 때만(찾기는 반영) */
  ended: CcSession[];
}

const newer = (a: string, b: string) => (a < b ? 1 : a > b ? -1 : 0);

/**
 * 목록 만들기. 묶음 차례: 워크스페이스 이름 순(자리가 바뀌지 않게), 이름 모름("")은 맨 뒤.
 * 묶음 안: 이름 순, 같으면 세션 ID 순 — 상태가 바뀌어도 줄이 움직이지 않는다(상태는 점·숫자로 보인다).
 */
export function buildList(sessions: CcSession[], filter: ChipFilter, query: string, now: number): ListModel {
  const picked = sessions.filter((s) => inChip(s, filter, now) && matchesQuery(s, query));
  const byKey = new Map<string, ProjectGroup>();
  for (const s of picked) {
    const key = projectKey(s);
    let g = byKey.get(key);
    if (!g) byKey.set(key, (g = { key, label: key || t("session.listModelNoFolder"), path: s.cwd, sessions: [] }));
    else if (g.path !== s.cwd) g.path = null;
    g.sessions.push(s);
  }
  const groups = [...byKey.values()];
  for (const g of groups) g.sessions.sort((a, b) => leafName(a).localeCompare(leafName(b), "ko") || a.sessionId.localeCompare(b.sessionId));
  groups.sort((a, b) => (a.key ? 0 : 1) - (b.key ? 0 : 1) || a.label.localeCompare(b.label, "ko"));
  const ended =
    filter === "all"
      ? sessions.filter((s) => !isLive(s) && matchesQuery(s, query)).sort((a, b) => newer(a.endedAt ?? a.updatedAt, b.endedAt ?? b.updatedAt))
      : [];
  return { groups, ended };
}

/** 지시를 보낼 수 있는 세션인가(끝나지 않음 · herdr 안 · relay 연결) — 여러 세션에 같은 지시의 대상 */
export const canSend = (s: Pick<CcSession, "state" | "viaHerdr" | "hostConnected" | "pane"> & { agent?: string | undefined }) => s.state !== "ended" && (s.viaHerdr || !!s.agent) && s.hostConnected;

/** 실행 중인 서브 에이전트 수(계약 2 — 값이 없으면 0) */
export const runningSubagents = (s: Pick<CcSession, "subagents">) => (s.subagents ?? []).filter((a) => a.state === "running").length;

/**
 * 세션 묶음(2026-11-01 시안 사이드바 B — 넓은 화면 사이드바·폰 Claude Code 목록):
 * 위에 강조 묶음 「지금 일하는 중」(작업 중) · 「답을 기다림」(기다리는 카드가 있거나 승인 대기 상태), 그 아래 「세션 목록」(끝나지 않은 모든 세션 — 워크스페이스로 묶음) · 끝난 세션.
 * 11-09 「일하는 중 세션이 원래 목록에서 사라지지 않게, 강조는 더해서」: 강조 묶음에 든 세션도 세션 목록에 그대로 남는다(예전엔 빠짐 — 그때 이름 「쉬는 세션」).
 * 기다리는 카드가 있으면 작업 중이어도 「답을 기다림」(사람 손이 먼저). 묶음 안 차례는 워크스페이스 → 이름 순(상태가 바뀌어도 자리 고정).
 * filter·query(폰 칩·찾기)는 buildList 와 같게 거른 뒤 나눈다.
 */
export interface Buckets {
  working: CcSession[];
  waiting: { s: CcSession; pending: number }[];
  /** 세션 목록: 끝나지 않은 모든 세션(강조 묶음에 든 것 포함) — 워크스페이스별 */
  groups: ProjectGroup[];
  ended: CcSession[];
}

const byPlace = (a: CcSession, b: CcSession) =>
  projectKey(a).localeCompare(projectKey(b), "ko") || leafName(a).localeCompare(leafName(b), "ko") || a.sessionId.localeCompare(b.sessionId);

export function bucketsOf(sessions: CcSession[], pendingBySession: Map<string, number>, now: number, filter: ChipFilter = "all", query = ""): Buckets {
  const working: CcSession[] = [];
  const waiting: Buckets["waiting"] = [];
  for (const s of sessions) {
    if (!isLive(s) || !inChip(s, filter, now) || !matchesQuery(s, query)) continue;
    const pending = pendingBySession.get(`${s.host}/${s.sessionId}`) ?? 0;
    if (pending > 0 || s.state === "needs_attention") waiting.push({ s, pending });
    else if (s.state === "working") working.push(s);
  }
  working.sort(byPlace);
  waiting.sort((a, b) => byPlace(a.s, b.s));
  const { groups, ended } = buildList(sessions, filter, query, now);
  return { working, waiting, groups, ended };
}

/**
 * 지금 한 줄(G4): core 의 taskLine, 없으면(옛 core·아직 없음) 마지막 지시의 첫 줄. 줄이지 않는다(화면이 줄바꿈 — 11-01 「… 으로 줄이지 마」).
 * 다른 세션 메시지·서브 에이전트 보고는 겉포장을 벗기고 보낸 쪽을 머리에(「app-x: 작업 폴더 규칙 공지」). 예전에 겉포장째 저장된 taskLine 도 같이 고친다.
 */
export function taskLineOf(s: Pick<CcSession, "taskLine" | "lastPrompt">): string | null {
  const tl = s.taskLine?.trim();
  if (tl && !/^<(cross-session-message|agent-message)\b/.test(tl)) return tl;
  const raw = s.lastPrompt?.trim() || tl;
  if (!raw) return null;
  const v = promptView(raw);
  const line = v.text.split("\n").map((l) => l.trim()).find(Boolean) ?? "";
  if (!line) return null;
  return v.kind === "session" ? t("session.listModelFrom", { from: v.from ?? t("session.listModelOtherSession"), line }) : v.kind === "agent" ? t("session.listModelAgentReport", { line }) : line;
}
