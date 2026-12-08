// 아래 탭 배지(순수 함수). docs/ui-redesign.md §2.2 — 숫자는 모모 메뉴에만(한눈에가 모모 안으로 옮겨 감, 작업 #43), 다른 탭은 점.
// 한눈에 = 나를 기다리는 것 수 = 기다리는 승인 + 승인 없이 응답이 필요한 세션.
// 겹쳐 세지 않는다: 권한·질문 카드가 있는 "응답 필요" 세션은 그 승인으로만 센다.
import type { Approval, CcSession } from "./api.ts";
import { situationOf } from "./cc-screen/todo-model.ts";

type SitFields = Partial<Pick<CcSession, "situation" | "lastMessageAt">>;

export interface TabBadges {
  /** 한눈에: 나를 기다리는 것 수 */
  now: number;
  /** Claude Code: 오류 난 세션이 있으면 점 */
  ccDot: boolean;
  /** 설정: 새 버전·Google 다시 연결 */
  settingsDot: boolean;
}

export function waitingCount(
  pending: Pick<Approval, "status" | "source" | "payload">[],
  sessions: Pick<CcSession, "host" | "sessionId" | "state">[],
): number {
  const open = pending.filter((a) => a.status === "pending");
  const withCard = new Set<string>();
  for (const a of open) {
    const p = a.payload as { host?: string; sessionId?: string } | undefined;
    if (a.source === "cc" && p?.host && p.sessionId) withCard.add(`${p.host}/${p.sessionId}`);
  }
  const bare = sessions.filter((s) => s.state === "needs_attention" && !withCard.has(`${s.host}/${s.sessionId}`)).length;
  return open.length + bare;
}

/**
 * 내 차례 수(12-04 홈 보고판): waitingCount + 카드 없이 상황 wait 로 기다리는 쉬는 세션(그 답의 상황, 「했음」 안 누름).
 * 카드가 있거나 응답 필요인 세션은 waitingCount 쪽에서만 센다(겹쳐 세지 않음) — home-board.ts homeBoard().mine 과 같은 수.
 */
export function myTurnCount(
  pending: Pick<Approval, "status" | "source" | "payload">[],
  sessions: (Pick<CcSession, "host" | "sessionId" | "state"> & SitFields)[],
): number {
  const withCard = new Set<string>();
  for (const a of pending) {
    const p = a.payload as { host?: string; sessionId?: string } | undefined;
    if (a.status === "pending" && a.source === "cc" && p?.host && p.sessionId) withCard.add(`${p.host}/${p.sessionId}`);
  }
  const sitWaits = sessions.filter((s) => {
    if (s.state === "ended" || s.state === "needs_attention" || withCard.has(`${s.host}/${s.sessionId}`)) return false;
    const sit = situationOf({ situation: s.situation ?? null, lastMessageAt: s.lastMessageAt ?? null, state: s.state });
    return !!sit && !sit.doneAt && !!sit.wait;
  }).length;
  return waitingCount(pending, sessions) + sitWaits;
}

export function tabBadges(
  pending: Pick<Approval, "status" | "source" | "payload">[],
  sessions: Pick<CcSession, "host" | "sessionId" | "state">[],
  settings: { newBuild: boolean; googleReconnect: boolean },
): TabBadges {
  return {
    now: waitingCount(pending, sessions),
    ccDot: sessions.some((s) => s.state === "error"),
    settingsDot: settings.newBuild || settings.googleReconnect,
  };
}

/**
 * 모모 메뉴 표시(숫자 하나): 기다리는 것(한눈에)이 먼저, 없으면 안 읽은 보고(홈), 둘 다 없으면 답하거나 보고를 쓰는 중일 때 점.
 * 칸 막대에서는 한눈에·홈 칸에 각각 숫자를 따로 보인다.
 */
export type MomoMark = { kind: "count"; n: number; label: string } | { kind: "busy" } | null;

export function momoMark(waiting: number, unread: number, busy: boolean): MomoMark {
  const parts = [waiting > 0 ? `기다리는 것 ${waiting}개` : "", unread > 0 ? `새 보고 ${unread}개` : ""].filter(Boolean);
  if (waiting > 0) return { kind: "count", n: waiting, label: parts.join(", ") };
  if (unread > 0) return { kind: "count", n: unread, label: parts.join(", ") };
  return busy ? { kind: "busy" } : null;
}

/**
 * 공간 탭 배지(2026-11-01 틀 B, research/2026-11-01-앱-틀-다시/기준.md A1) — 넓은 화면 머리줄 탭과 폰 아래 탭이 같이 쓴다.
 * 모모: 새 소식 수, 없으면 모모 승인 대기 수(Claude Code 카드는 빼고). Claude Code: 일하는 세션 수 · 답을 기다리는 세션 수
 * (세션 묶음 cc-screen/list-model.ts bucketsOf 와 같은 규칙: 기다리는 카드가 있거나 응답 필요면 「답을 기다림」, 아니면 작업 중이면 「일하는 중」).
 * G2: 연결한 안경이 지금 끊겨 있으면 점(g2Off — 부르는 쪽이 /api/today 의 g2.state 로 정한다).
 */
export interface SpaceBadges {
  /**
   * 홈 아이콘 배지(2026-11-12 리디자인 A R1 — 모모 배지를 홈으로 합침): 내 차례 수(myTurnCount — 홈 첫 문장 「내 차례가 N개」와 같다, 주황),
   * 없으면 아래 momo(새 소식 수 → 모모 승인 대기 수).
   */
  home: { n: number; label: string; warn: boolean } | null;
  momo: { n: number; label: string } | null;
  ccWorking: number;
  ccWaiting: number;
  /** 오류 난 세션 */
  ccError: boolean;
  g2Off: boolean;
  /** 나날로그 「모모 초안」 기록할 줄 수(11-10 모모 메뉴에서 옮김) */
  nanalog: number;
  /** 설정 톱니 점: 새 버전·Google 다시 연결 */
  settingsDot: boolean;
}

export function spaceBadges(
  pending: Pick<Approval, "status" | "source" | "payload">[],
  sessions: (Pick<CcSession, "host" | "sessionId" | "state"> & SitFields)[],
  pendingBySession: Map<string, number>,
  o: { unread: number; g2Off: boolean; newBuild: boolean; googleReconnect: boolean; nanalogPending?: number },
): SpaceBadges {
  const momoWaiting = pending.filter((a) => a.status === "pending" && a.source !== "cc").length;
  let ccWorking = 0;
  let ccWaiting = 0;
  for (const s of sessions) {
    if (s.state === "ended") continue;
    if ((pendingBySession.get(`${s.host}/${s.sessionId}`) ?? 0) > 0 || s.state === "needs_attention") ccWaiting++;
    else if (s.state === "working") ccWorking++;
  }
  const momo = o.unread > 0 ? { n: o.unread, label: `새 소식 ${o.unread}개` } : momoWaiting > 0 ? { n: momoWaiting, label: `모모 승인 대기 ${momoWaiting}건` } : null;
  const waiting = myTurnCount(pending, sessions);
  return {
    home: waiting > 0 ? { n: waiting, label: `내 차례 ${waiting}개`, warn: true } : momo ? { ...momo, warn: false } : null,
    momo,
    ccWorking,
    ccWaiting,
    ccError: sessions.some((s) => s.state === "error"),
    g2Off: o.g2Off,
    nanalog: o.nanalogPending ?? 0,
    settingsDot: o.newBuild || o.googleReconnect,
  };
}
