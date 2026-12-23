// 코드 세션 목록의 계산(순수 함수, 2026-11-12 리디자인 A ② — research/2026-11-12-리디자인-A/기준.md R10). 화면은 cc-list.tsx(왼쪽 목록 · 폰 코드 탭).
// 세션 줄을 「답을 기다림 → 일하는 중 → 쉬는 것」으로 나누고(같은 세션은 한 곳에만), 왼쪽 목록은 프로젝트별로 묶는다.
// (첫 화면의 맨 위 작은 줄 · 첫 문장 · 「진행 중」 묶음은 2026-12-01 첫 화면·시안 2 와 함께 없앰 — 다음 할 일은 todo-model.ts)
import { workspaceName } from "@otto/shared/workspace";
import type { Approval, CcSession } from "../api.ts";
import { CC_PERMISSION_ACTIONS } from "../approvals.tsx";
import { actParts, trustRow } from "./approval-parts.ts";
import { ago, sessionHash, sessionKey } from "../sessions.tsx";
import { durationText } from "./activity.ts";
import { isLive, leafName, runningSubagents, taskLineOf } from "./list-model.ts";
import { situationOf } from "./todo-model.ts";
import { t } from "../i18n.ts";
import { looseCardHash } from "../nav.ts";

// ── 세션 줄 ─────────────────────────────

export type CcGroup = "waiting" | "working" | "idle";

export interface CcRow {
  key: string;
  /** 세션 줄이면 그 세션. 세션 목록에 없는 카드(새 세션 신뢰 질문 등)는 null — ⋯ 메뉴·고르기가 없다 */
  s: CcSession | null;
  group: CcGroup;
  /** 상태 점: warn = 답 기다림(주황), spin = 일하는 중(보라), bad = 오류로 멈춤(빨강), null = 쉼 */
  dot: "warn" | "spin" | "bad" | null;
  /** 굵은 이름: 세션 이름(없으면 워크스페이스 이름 → 세션 ID 앞 8자) */
  name: string;
  /** 왼쪽 목록(한 줄)의 이름: name 그대로, 같은 이름이 여럿이면(세션 이름이 모두 「main」인 운영 모양) 「워크스페이스 · 이름」 */
  listName: string;
  /** 이름 아래: 워크스페이스(폴더) · 호스트(여럿일 때) · 서브 에이전트 수 · 보기 전용 · relay 끊김 */
  sub: string;
  /** 왼쪽 목록의 작은 글: 워크스페이스(답 기다림) 또는 짧은 경과(일하는 중·쉬는 것), 오류면 「오류」 */
  small: string;
  /** 가운데 한 줄: 답 기다림 = 물음, 일하는 중 = 지금 하는 일, 쉬는 것 = 마지막 말(오류면 오류 글) */
  text: string;
  /** 오른쪽: 「답하기」 · 경과(「1시간 36분」) · 지난 시간(「25분 전」) */
  end: string;
  href: string;
}

const oneLine = (s: string, max = 160) => {
  const x = s.replace(/\s+/g, " ").trim();
  return [...x].length > max ? `${[...x].slice(0, max).join("")}…` : x;
};

/** 왼쪽 목록 작은 글의 시간: 방금 · n분 · n시간 · n일 */
export function shortAgo(iso: string, now: number): string {
  const s = Math.max(0, Math.round((now - Date.parse(iso)) / 1000));
  if (s < 60) return t("session.ccHomeModelJustNow");
  if (s < 3600) return t("session.ccHomeModelMinutes", { n: Math.floor(s / 60) });
  if (s < 86400) return t("session.ccHomeModelHours", { n: Math.floor(s / 3600) });
  return t("session.ccHomeModelDays", { n: Math.floor(s / 86400) });
}

/** 승인 카드 하나를 물음 한 줄로: 질문은 첫 질문, 권한은 「git push 를 실행해도 될까요?」, 그 밖은 요약 */
export function askText(a: Pick<Approval, "source" | "summary" | "payload" | "action">): string {
  const p = (a.payload ?? {}) as { questions?: { question: string }[] };
  const parts = actParts(a);
  if (p.questions?.length) return oneLine(p.questions[0]!.question || parts.text);
  if (CC_PERMISSION_ACTIONS.includes(a.action)) {
    const tool = parts.text.match(/^(\S+)\s+([\s\S]+)$/);
    return tool?.[1] === "Bash" ? t("session.ccHomeModelRunBash", { cmd: oneLine(tool[2]!, 120) }) : t("session.ccHomeModelAllow", { what: oneLine(parts.text, 120) });
  }
  return oneLine(parts.text);
}

/** 쉬는 세션의 한 줄: 오류 글 → Claude 마지막 답 → 내 마지막 요청 → 없음 */
export function lastLineOf(s: Pick<CcSession, "state" | "lastError" | "lastMessage" | "lastPrompt">): string {
  if (s.state === "error") return s.lastError ? t("session.ccHomeModelErrorWith", { error: oneLine(s.lastError) }) : t("session.ccHomeModelError");
  if (s.lastMessage) return oneLine(s.lastMessage);
  if (s.lastPrompt) return oneLine(s.lastPrompt);
  return t("session.ccHomeModelNoChat");
}

const nameOf = (s: CcSession) => {
  const own = leafName(s);
  const ws = workspaceName(s);
  // 세션 이름이 없어 ID 앞자리만 나올 때는 워크스페이스 이름이 더 알아보기 쉽다
  return own === s.sessionId.slice(0, 8) && ws ? ws : own;
};

function subOf(s: CcSession, name: string, showHost: boolean): string {
  const ws = workspaceName(s);
  const bots = runningSubagents(s);
  return [ws && ws !== name ? ws : "", showHost ? s.host : "", bots > 0 ? t("session.ccHomeModelSubagents", { count: bots }) : "", !s.viaHerdr && !s.agent ? t("session.ccHomeModelViewOnly") : "", !s.hostConnected ? t("session.ccHomeModelRelayDown") : ""].filter(Boolean).join(", ");
}

const byPlace = (a: CcSession, b: CcSession) =>
  workspaceName(a).localeCompare(workspaceName(b), "ko") || leafName(a).localeCompare(leafName(b), "ko") || a.sessionId.localeCompare(b.sessionId);

export interface CcRows {
  waiting: CcRow[];
  working: CcRow[];
  idle: CcRow[];
  /** 끝난 세션(「최근 끝난 세션」 접힌 칸) — 끝난 지 최근 것부터 */
  ended: CcSession[];
}

/**
 * 끝나지 않은 세션을 묶음 하나씩에 넣는다.
 *   답을 기다림: 기다리는 카드가 있거나 승인 대기 상태(일하는 중이어도 — 사람 손이 먼저). 물음은 그 세션의 첫 카드, 카드가 없으면 Claude 마지막 말.
 *                세션 목록에 없는 Claude Code 카드(새 세션 신뢰 질문 등)도 이 묶음 끝에 줄로(세션 목록에서는 그 자리에 카드로 — sessions-page.tsx).
 *   일하는 중: 작업 중. 지금 하는 일 한 줄 + 경과.
 *   쉬는 것: 나머지. 오류로 멈춘 세션이 맨 위, 그 아래는 마지막으로 움직인 것부터.
 * 답 기다림·일하는 중 안 차례는 워크스페이스 → 이름 순(상태가 그대로면 자리도 그대로).
 */
export function ccRows(sessions: CcSession[], pending: Approval[], pendingBySession: Map<string, number>, now: number, showHost: boolean): CcRows {
  const cards = pending.filter((a) => a.source === "cc" && a.status === "pending");
  const cardOf = (a: Approval) => {
    const p = (a.payload ?? {}) as { host?: string; sessionId?: string };
    return p.host && p.sessionId ? `${p.host}/${p.sessionId}` : null;
  };
  const live = sessions.filter(isLive);
  const liveKeys = new Set(live.map(sessionKey));
  const waiting: CcRow[] = [];
  const working: CcRow[] = [];
  const idle: CcRow[] = [];
  for (const s of [...live].sort(byPlace)) {
    const key = sessionKey(s);
    const name = nameOf(s);
    const base = { key, s, name, listName: name, sub: subOf(s, name, showHost), href: sessionHash(s) };
    const n = pendingBySession.get(key) ?? 0;
    if (n > 0 || s.state === "needs_attention") {
      const mine = cards.filter((a) => cardOf(a) === key);
      const text = mine[0] ? askText(mine[0]) : s.lastMessage ? oneLine(s.lastMessage) : t("session.ccHomeModelAwaiting");
      waiting.push({ ...base, group: "waiting", dot: "warn", small: workspaceName(s), text: mine.length > 1 ? t("session.ccHomeModelMore", { text, count: mine.length - 1 }) : text, end: t("session.ccHomeModelAnswer") });
    } else if (s.state === "working") {
      const took = now - Date.parse(s.stateAt);
      working.push({ ...base, group: "working", dot: "spin", small: took < 60_000 ? durationText(took) : shortAgo(s.stateAt, now), text: taskLineOf(s) ?? t("session.ccHomeModelWorking"), end: durationText(took) });
    } else {
      const bad = s.state === "error";
      // 쉬는 세션의 한 줄: 이 답의 상황(core haiku 「세션이 한 일」)이 있으면 그것, 없으면 마지막 말(2026-12-01)
      const did = bad ? null : situationOf(s)?.did;
      idle.push({ ...base, group: "idle", dot: bad ? "bad" : null, small: bad ? t("session.ccHomeModelErrorShort") : shortAgo(s.updatedAt, now), text: did || lastLineOf(s), end: ago(s.updatedAt, now) });
    }
  }
  idle.sort((a, b) => Number(b.dot === "bad") - Number(a.dot === "bad") || (a.s!.updatedAt < b.s!.updatedAt ? 1 : a.s!.updatedAt > b.s!.updatedAt ? -1 : 0));
  for (const a of cards) {
    const k = cardOf(a);
    if (k && liveKeys.has(k)) continue;
    const trust = trustRow(a);
    const parts = actParts(a);
    const p = (a.payload ?? {}) as { host?: string };
    waiting.push({
      key: `a:${a.id}`,
      s: null,
      group: "waiting",
      dot: "warn",
      name: trust ? t("session.ccHomeModelNewSession") : parts.who || t("session.ccHomeModelSession"),
      listName: trust ? t("session.ccHomeModelNewSession") : parts.who || t("session.ccHomeModelSession"),
      sub: trust ? [t("session.ccHomeModelTrust"), p.host ?? ""].filter(Boolean).join(", ") : parts.kind,
      small: trust ? t("session.ccHomeModelTrust") : parts.kind,
      text: trust ? t("session.ccHomeModelTrustAsk", { path: trust.path || trust.folder }) : askText(a),
      end: t("session.ccHomeModelAnswer"),
      href: looseCardHash(a.id),
    });
  }
  // 같은 이름이 여럿이면 한 줄 목록에서 못 가른다 — 워크스페이스를 앞에 붙인다
  const all = [...waiting, ...working, ...idle];
  const count = new Map<string, number>();
  for (const r of all) count.set(r.name, (count.get(r.name) ?? 0) + 1);
  for (const r of all) {
    const ws = r.s ? workspaceName(r.s) : "";
    if ((count.get(r.name) ?? 0) > 1 && ws && ws !== r.name) r.listName = `${ws} · ${r.name}`;
  }
  const ended = sessions.filter((s) => !isLive(s)).sort((a, b) => ((a.endedAt ?? a.updatedAt) < (b.endedAt ?? b.updatedAt) ? 1 : -1));
  return { waiting, working, idle, ended };
}

/** 왼쪽 목록의 프로젝트(워크스페이스) 묶음 하나 */
export interface CcProject {
  /** 워크스페이스 이름(세션 목록에 없는 카드 줄은 「그 밖」) */
  name: string;
  /** 그 프로젝트의 줄: 답을 기다림 → 일하는 중 → 쉬는 것 차례(상태는 점으로) */
  rows: CcRow[];
  /** 답을 기다리는 줄 수(묶음 머리 숫자) */
  waiting: number;
}

/**
 * 왼쪽 목록용: 세션 줄을 프로젝트(워크스페이스)별로 묶는다(2026-11-12 「역시 프로젝트 별로 그룹핑을 해야 할 것 같아. 보기가 너무 힘드네」 —
 * 같은 날 「상태별 묶음, 일단 그렇게 해봐」를 왼쪽 목록에서만 되돌림. 코드 첫 화면은 상태별 그대로).
 * 묶음 차례는 이름 순(상태가 바뀌어도 자리가 안 움직이게), 묶음 안은 답을 기다림 → 일하는 중 → 쉬는 것.
 * 줄 이름은 세션 이름 그대로(프로젝트가 머리에 있으니 「워크스페이스 · 이름」을 안 붙임), 작은 글은 답 기다림이면 「답하기」.
 */
export function ccByProject(rows: Pick<CcRows, "waiting" | "working" | "idle">): CcProject[] {
  const by = new Map<string, CcRow[]>();
  const other = t("session.ccHomeModelOther");
  for (const r of [...rows.waiting, ...rows.working, ...rows.idle]) {
    const name = r.s ? workspaceName(r.s) : other;
    const row = { ...r, listName: r.name, small: r.group === "waiting" ? t("session.ccHomeModelAnswer") : r.small };
    by.set(name, [...(by.get(name) ?? []), row]);
  }
  return [...by.entries()]
    .sort(([a], [b]) => Number(a === other) - Number(b === other) || a.localeCompare(b, "ko"))
    .map(([name, list]) => ({ name, rows: list, waiting: list.filter((r) => r.group === "waiting").length }));
}

/**
 * 왼쪽 목록 맨 위 「진행 중」 강조 묶음 줄(2026-12-04 되살림 — 11-13 ccActive 와 같은 뜻): 답을 기다림(승인·질문 카드, 응답 필요) → 일하는 중.
 * 여러 프로젝트가 섞이니 이름 앞에 「프로젝트 · 」(이름이 곧 프로젝트면 그대로), 답을 기다리면 작은 글은 「답하기」.
 */
export function activeRows(rows: Pick<CcRows, "waiting" | "working">): CcRow[] {
  return [...rows.waiting, ...rows.working].map((r) => {
    const ws = r.s ? workspaceName(r.s) : "";
    return { ...r, listName: ws && ws !== r.name ? `${ws} · ${r.name}` : r.name, small: r.group === "waiting" ? t("session.ccHomeModelAnswer") : r.small };
  });
}
