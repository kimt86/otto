// 오늘 탭의 데이터 층(U35a). 오늘 화면은 여기 한 곳에서만 core API 를 부른다(api.ts 의 모모 Today 계약은 들은 것 탭 안경 한 줄이 그대로 씀).
//   GET  /api/today                                         한 장(core today/service.ts TodayView)
//   POST /api/briefings/:id/suggestions/:key/accept         아침 제안 하나 → 오늘 할 일(source=briefing, U31)
//   POST /api/candidates/bulk {ids, action: accept|drop}    저녁 정리 남은 후보 모두 넣기·버리기(U31)
// 모양은 core today/service.ts 와 같게 둔다(바꾸면 둘 다).
import { call, type Today } from "../api.ts";

export type BriefingKind = "morning" | "evening";

export interface Suggestion {
  key: string;
  title: string;
  goalId: string | null;
  /** 누른 뒤 만든 할 일 번호(누르기 전 null) */
  todoId: number | null;
}

export interface DoneLine {
  id: number;
  title: string;
  goalId: string | null;
  goalText: string | null;
}

export interface TodayStrip {
  kind: BriefingKind;
  /** 저절로 고른 띠 — kind 와 다르면 바꿔 보는 중 */
  auto: BriefingKind;
  date: string;
  id: number;
  title: string;
  body: string;
  by: "model" | "rules";
  final: boolean;
  suggestions: Suggestion[];
  reached: DoneLine[];
  notReached: DoneLine[];
  candidates: { count: number; items: { id: number; kind: string; text: string }[] };
  gaps: { app: string; label: string }[];
  review: { week: boolean; month: boolean } | null;
  /** 놓친 iPhone 알림(O-65 D) — 없으면 null(옛 core 는 칸이 없음) */
  missed?: {
    total: number;
    rooms: { roomId: number; name: string; app: string; isGroup: boolean; level: "muted" | "high" | "normal" | "low"; count: number; lines: string[] }[];
    more: number;
    questions: { id: number; room: string; sender: string; text: string; at: string }[];
  } | null;
}

export type Level = "year" | "month" | "week";

export interface LadderGoal {
  id: string;
  text: string;
  progress: string;
  done: boolean;
}

export interface LadderLevel {
  level: Level;
  label: string;
  period: { start: string; end: string };
  count: number;
  reached: number;
  goals: LadderGoal[];
}

export interface TodayTodo {
  id: number;
  title: string;
  overdue: boolean;
  dueDate: string | null;
  dueTime: string | null;
  goalId: string | null;
  projectId: string | null;
  projectName: string | null;
}

export interface TodayLadder {
  levels: LadderLevel[];
  todos: TodayTodo[];
  candidates: number;
}

export interface BoardSession {
  host: string;
  sessionId: string;
  name: string;
  state: string;
}

export interface BoardProject {
  id: string;
  name: string;
  /** 승인·질문 카드를 기다리는 세션 수 */
  approvals: number;
  folded: boolean;
  doing: string | null;
  summary: string | null;
  notes: { count: number; live: boolean; pending: number } | null;
  asideRunning: number;
  sessions: BoardSession[];
}

export interface BoardOthers {
  aside: { total: number; running: number; failed: number; latest: string | null };
  approvals: { count: number; latest: string | null };
}

export interface TodayBoard {
  projects: BoardProject[];
  others: BoardOthers | null;
}

export interface TodayEvent {
  title: string;
  /** 출처(core TodayEventSource — G1-2): Google 캘린더 / 기록 캘린더. 옛 core 는 안 보냄(= google) */
  source?: "google" | "record";
  /** 기록 일정이면 rec_calendar 번호 */
  recordId?: number;
  start: string;
  end: string | null;
  allDay: boolean;
  now: boolean;
  ended: boolean;
}

export type TodayPart = "strip" | "ladder" | "board" | "events";

export interface TodayView {
  now: string;
  date: string;
  weekday: number;
  strip: TodayStrip | null;
  ladder: TodayLadder | null;
  board: TodayBoard | null;
  events: TodayEvent[] | null;
  /** 안경 상태 한 줄(core G2Brief). 오늘 화면은 안 그리고 들은 것 탭이 api.ts Today 계약으로 읽는다 — 형만 core 와 맞춤 */
  g2: Today["g2"];
  errors: Partial<Record<TodayPart, string>>;
}

export interface BulkResult {
  results: { id: number; ok: boolean; error?: string; message?: string }[];
  pending: number;
}

export const todayApi = {
  today: (strip?: BriefingKind) => call<TodayView>(strip ? `/api/today?strip=${strip}` : "/api/today"),
  /** 아침 제안 누르기 — 오늘 할 일 하나(이미 눌렀으면 그 할 일) */
  acceptSuggestion: (briefingId: number, key: string) =>
    call<{ briefing: { suggestions: Suggestion[] }; todo: { id: number; title: string }; created: boolean }>(
      `/api/briefings/${briefingId}/suggestions/${encodeURIComponent(key)}/accept`,
      { method: "POST" },
    ),
  /** 답하지 않은 물음 「확인」(O-65 D) */
  closeQuestion: (id: number) => call<{ ok: boolean }>(`/api/phone-notify/reads/${id}/close`, { method: "POST" }),
  bulkCandidates: (ids: number[], action: "accept" | "drop") => call<BulkResult>("/api/candidates/bulk", { method: "POST", body: JSON.stringify({ ids, action }) }),
};

export type TodayApi = typeof todayApi;
