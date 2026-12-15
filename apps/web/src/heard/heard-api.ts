// 들은 것 재개편(O-59) 새 API — core heard/ask.ts·api/candidates.ts·api/insights.ts 와 같은 모양(바꾸면 둘 다).
//   GET  /api/heard/picks?day=&all=1      오늘 고를 것(하루 상한 3) · 나중에 · 고른 것(영수증·되돌리기)
//   POST /api/heard/ask {q, scope}        글자 그대로 찾은 곳 + OTTO 답(문장마다 근거 번호 · 확인 못 함)
//   GET  /api/heard/week?end=&q=          일주일 막대(대화 띠 · 출처) + 찾기 일치 눈금
//   PUT  /api/heard/talks/:id/speakers    대화 안 화자 번호에 이름 붙이기
//   POST /api/insights/talks/:id/retry    다시 정리(있던 길 — 대화 지면 낱말)
import { call } from "../api.ts";
import type { Candidate } from "../candidates/candidates-api.ts";

export type TalkSource = "glasses" | "omi" | "phone" | "external";

export interface Picks {
  day: string;
  limit: number;
  /** 오늘 고른 수(넣기·버리기·나중에) — 하루 상한을 센다 */
  decidedToday: number;
  /** 지금 고를 것(상한 안) */
  items: Candidate[];
  /** 상한 밖에 남은 수(「다 보기」) */
  rest: number;
  later: Candidate[];
  /** 그날 대화에서 고른 것(새 것부터) — 영수증 + 되돌리기 */
  decided: Candidate[];
}

export type AskScope = "today" | "week" | "30d" | `talk:${number}`;
export interface AskLine {
  segId: number;
  at: string;
  speaker: string | null;
  /** 목소리로 알아본 이름(O-63) */
  voice?: string;
  text: string;
}
export interface AskMatch {
  talkId: number;
  title: string | null;
  startedAt: string;
  endedAt: string;
  count: number;
  lines: AskLine[];
}
export interface AskSource extends AskLine {
  n: number;
  talkId: number;
  talkTitle: string | null;
}
export interface HeardAnswer {
  q: string;
  scope: AskScope;
  from: string;
  to: string;
  words: string[];
  matches: AskMatch[];
  sources: AskSource[];
  answer: { sentences: { text: string; refs: number[] }[]; unsure: string[] } | null;
  readTalks: number;
  error?: "no_brain" | "failed";
}

export interface WeekTalk {
  id: number;
  startedAt: string;
  endedAt: string;
  source: TalkSource;
  title: string | null;
  kind: string | null;
}
export interface WeekData {
  from: string;
  to: string;
  minDate: string;
  days: { date: string; talks: WeekTalk[]; discarded: number }[];
  hits: { talkId: number; date: string; at: string; text: string }[];
}

const json = (method: string, body: unknown) => ({ method, body: JSON.stringify(body) }) as const;

export const heardApi2 = {
  picks: (day: string, all = false) => call<Picks>(`/api/heard/picks?day=${day}${all ? "&all=1" : ""}`),
  ask: (q: string, scope: AskScope) => call<HeardAnswer>("/api/heard/ask", json("POST", { q, scope })),
  week: (end: string, q?: string) => call<WeekData>(`/api/heard/week?end=${end}${q ? `&q=${encodeURIComponent(q)}` : ""}`),
  nameSpeaker: (talkId: number, speaker: string, name: string) => call<{ speakers: Record<string, string> }>(`/api/heard/talks/${talkId}/speakers`, json("PUT", { speaker, name })),
  retry: (talkId: number) => call<{ queued: boolean }>(`/api/insights/talks/${talkId}/retry`, json("POST", {})),
};
export type HeardApi2 = typeof heardApi2;
