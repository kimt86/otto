// 왼쪽 단 「지금 볼 것」(O-78) — 메뉴 아래에 서는 추천. 모델 없이 사실만으로 고른다(순수 함수).
//   차례: 질문·승인 카드가 뜬 세션 → 오류 난 세션 → 방금 끝났는데 아직 안 연 세션 → 도는 세션(따로 묶음). 다른 화면의 소식은 메뉴 줄 오른쪽에 있다(O-79).
import type { CcSession } from "../api.ts";
import { askingOf, type AskKind, type AskKinds } from "../asking-model.ts";
import { isRunning, runFor } from "../running.tsx";
import { ago, sessionHash, sessionKey } from "../sessions.tsx";
import { sessionOwnTitle } from "../cc-screen/session-header.tsx";
import { workspaceName } from "@otto/shared/workspace";

export type PickKind = AskKind | "error" | "running" | "done";
export interface SessionPick {
  key: string;
  href: string;
  title: string;
  kind: PickKind;
  /** 프로젝트 이름(세션 이름과 같으면 빈 글) */
  project: string;
  /** 도는 것은 얼마나(「12분」), 나머지는 언제(「3분 전」) */
  when: string;
  /** 도는 세션이 지금 하는 일 한 줄 */
  doing: string;
}

/** 끝난 세션을 권하는 시간 — 그 뒤에는 볼 것이 아니라 지난 일이다 */
export const DONE_FOR_MS = 3 * 3_600_000;
export const DONE_MAX = 4;

const RANK: Record<PickKind, number> = { question: 0, approval: 1, error: 2, done: 3, running: 4 };

/** 세션 하나가 볼 것인가 — 아니면 null. seen: 세션 키 → 마지막으로 연 시각(ms) */
export function pickKind(s: CcSession, kinds: AskKinds, seen: Readonly<Record<string, number>>, now: number): PickKind | null {
  if (s.state === "ended") return null;
  const ask = askingOf(s, kinds);
  if (ask) return ask;
  if (s.state === "error") return "error";
  if (isRunning(s)) return "running";
  const at = Date.parse(s.stateAt);
  // done 은 턴을 마친 것. 터미널에서 이미 본 세션은 herdr 가 waiting_input 으로 바꾸므로 여기 오지 않는다
  if (s.state === "done" && now - at <= DONE_FOR_MS && (seen[sessionKey(s)] ?? 0) < at) return "done";
  return null;
}

export function sessionPicks(sessions: readonly CcSession[], kinds: AskKinds, seen: Readonly<Record<string, number>>, now: number): SessionPick[] {
  let done = 0;
  return sessions
    .flatMap((s) => {
      const kind = pickKind(s, kinds, seen, now);
      return kind ? [{ s, kind }] : [];
    })
    .sort((a, b) => RANK[a.kind] - RANK[b.kind] || Date.parse(b.s.stateAt) - Date.parse(a.s.stateAt) || (sessionKey(a.s) < sessionKey(b.s) ? -1 : 1))
    .filter((x) => x.kind !== "done" || ++done <= DONE_MAX)
    .map(({ s, kind }) => {
      const title = sessionOwnTitle(s);
      const ws = workspaceName(s);
      return {
        key: sessionKey(s),
        href: sessionHash(s),
        title,
        kind,
        project: ws.toLowerCase() === title.toLowerCase() ? "" : ws,
        when: kind === "running" ? runFor(s.stateAt, now) : ago(s.stateAt, now),
        doing: kind === "running" ? (s.taskLine ?? "").replace(/\s+/g, " ").trim() : "",
      };
    });
}

// ── 연 세션 기억(이 기기) — 끝난 세션을 앱에서 열어 보면 추천에서 빠진다 ──
const SEEN_KEY = "otto.sessionSeen";
export function readSeen(): Record<string, number> {
  try {
    const v = JSON.parse(localStorage.getItem(SEEN_KEY) ?? "{}") as unknown;
    return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, number>) : {};
  } catch {
    return {};
  }
}
/** 연 때를 적는다. 하루 지난 것은 버린다(추천은 3시간 안 것만 본다) */
export function markSeen(key: string, now: number = Date.now()): Record<string, number> {
  const next = Object.fromEntries(Object.entries(readSeen()).filter(([, at]) => now - at < 86_400_000));
  next[key] = now;
  try {
    localStorage.setItem(SEEN_KEY, JSON.stringify(next));
  } catch {
    // 막힌 브라우저 — 이번 실행 동안만
  }
  return next;
}
