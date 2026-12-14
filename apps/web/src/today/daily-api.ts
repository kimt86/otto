// 매일 질문 API(core /api/daily — O-29). 오늘 카드·답·건너뛰기·일기 초안·알게 된 것.
import { call } from "../api.ts";
import { monthDay } from "./dates.ts";

export type AskForm = "choice" | "scale" | "short" | "free";
export type AskStatus = "open" | "answered" | "skipped" | "expired";

export interface DailyAsk {
  id: number;
  kind: "question" | "followup" | "system";
  qid: string;
  text: string;
  form: AskForm;
  choices: string[];
  source: string | null;
  status: AskStatus;
  answer: string | null;
  reflection: string | null;
  parentId: number | null;
  closed: string | null;
  /** 질문 밑 도움말 */
  hint?: string | null;
  /** 답을 고쳤나 */
  edited?: boolean;
}

export interface DailyInsight {
  id: number;
  week: string;
  key: string;
  text: string;
  basis: string;
  sensitive: boolean;
  status: "proposed" | "accepted" | "rejected" | "passed";
}

export interface DraftSummary {
  day: string;
  status: "draft" | "confirmed" | "skipped";
  chars: number;
  sentences: number;
  quotes: number;
  preview: string;
}

export type DailyMode = "on" | "three" | "paused";

export interface DailyView {
  day: string;
  eveningDay: string;
  settings: { morning: string; evening: string; mode: DailyMode };
  mode: DailyMode;
  morning: DailyAsk[];
  evening: DailyAsk[];
  eveningAt: string;
  why: string | null;
  crisis: string[] | null;
  /** 위기 안내가 걸린 날(「그런 뜻이 아니었어요」) */
  crisisDay?: string | null;
  draft: DraftSummary | null;
  insights: DailyInsight[];
}

export type SrcKind = "answer" | "record" | "heard";

export interface DraftSentence {
  text: string;
  src: SrcKind;
  refs: string[];
  quote: boolean;
  label?: string;
}

export interface DraftSource {
  id: string;
  kind: "answer" | "record" | "heard" | "quote";
  label: string;
  text: string;
  q: string | null;
}

export interface DiaryDraft {
  day: string;
  status: "draft" | "confirmed" | "skipped";
  sentences: DraftSentence[];
  sources: DraftSource[];
  mood: string | null;
  note: string | null;
  by: "model" | "rules";
  diaryId: number | null;
  maxChars: number;
  maxQuotes: number;
}

export interface AnswerResult {
  followup: DailyAsk | null;
  crisis: string[] | null;
  view: DailyView;
}

const json = (method: string, body?: unknown): RequestInit => ({ method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });

export const dailyApi = {
  today: () => call<{ view: DailyView }>("/api/daily/today").then((r) => r.view),
  answer: (id: number, a: { text?: string; choice?: number }) => call<AnswerResult>(`/api/daily/asks/${id}/answer`, json("POST", a)),
  edit: (id: number, a: { text?: string; choice?: number }) => call<{ view: DailyView }>(`/api/daily/asks/${id}/answer`, json("PUT", a)).then((r) => r.view),
  undoCrisis: (day: string) => call<{ view: DailyView }>(`/api/daily/crisis/${day}/undo`, json("POST", {})).then((r) => r.view),
  skip: (id: number) => call<{ view: DailyView }>(`/api/daily/asks/${id}/skip`, json("POST", {})).then((r) => r.view),
  draft: (day: string) => call<{ draft: DiaryDraft }>(`/api/daily/diary/${day}`).then((r) => r.draft),
  drafts: () => call<{ drafts: DraftSummary[] }>("/api/daily/drafts").then((r) => r.drafts),
  saveDraft: (day: string, p: { sentences?: DraftSentence[]; mood?: string | null }) => call<{ draft: DiaryDraft }>(`/api/daily/diary/${day}`, json("PUT", p)).then((r) => r.draft),
  confirm: (day: string, p: { sentences?: DraftSentence[]; mood?: string | null }) => call<{ draft: DiaryDraft; diaryId: number }>(`/api/daily/diary/${day}/confirm`, json("POST", p)),
  discard: (day: string) => call<{ draft: DiaryDraft }>(`/api/daily/diary/${day}`, json("DELETE")).then((r) => r.draft),
  accept: (id: number, text?: string) => call<{ insight: DailyInsight }>(`/api/daily/insights/${id}/accept`, json("POST", text ? { text } : {})).then((r) => r.insight),
  reject: (id: number) => call<{ insight: DailyInsight }>(`/api/daily/insights/${id}/reject`, json("POST", {})).then((r) => r.insight),
  pass: (id: number) => call<{ insight: DailyInsight }>(`/api/daily/insights/${id}/pass`, json("POST", {})).then((r) => r.insight),
};

export type DailyApi = typeof dailyApi;

/** 화면이 지금 보여 줄 자리: 저녁 질문이 있으면 저녁, 아니면 아침 */
export function slotOf(v: DailyView): "morning" | "evening" | null {
  if (v.evening.length) return "evening";
  if (v.morning.length) return "morning";
  return null;
}

/** 자리 안 지금 답할 질문(열린 것 중 첫째) */
export const currentAsk = (asks: DailyAsk[]): DailyAsk | null => asks.find((a) => a.status === "open") ?? null;

/** 「12월 14일」 */
export const dayKo = (day: string) => monthDay(Number(day.slice(5, 7)), Number(day.slice(8, 10)));
