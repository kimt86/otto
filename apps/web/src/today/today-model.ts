// 오늘 탭(#/today)의 계산(순수 함수 — U35a, 모모 today-model·home-board·home-lines·glance 를 OTTO 오늘 화면으로 다시 짬).
// 화면은 today-view.tsx. 화면 차례는 위에서부터 띠 → 사다리 → 보고판 → 일정(docs/frame.md 「오늘 — 정함」).
// 화면 규칙(모모 NOTES 23행): 띠 머리에 개수 없음, 메타는 쉼표.
import { sessionHash } from "../nav.ts";
import { projectHash } from "../projects/room-model.ts";
import type { BoardOthers, BoardProject, BriefingKind, LadderLevel, TodayEvent, TodayStrip, TodayView } from "./today-api.ts";

/** 화면 칸 차례(위에서부터) */
export const TODAY_PARTS = ["strip", "ladder", "board", "events"] as const;
export type TodayPartKey = (typeof TODAY_PARTS)[number];

const KST = 9 * 3600_000;
const DAYS = ["일", "월", "화", "수", "목", "금", "토"];

/** 머리 날짜: "12월 8일 화요일" */
export function todayTitle(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  return `${d.getUTCMonth() + 1}월 ${d.getUTCDate()}일 ${DAYS[d.getUTCDay()]}요일`;
}

// ── 주소 ─────────────────────────────

/** 돌아보기 화면(U36b — 계획 탭 안). 주소 꼴은 U32 저녁 정리 review.draft 와 같은 #/plan/review/<level>/<기간 시작일>, 시작일을 모르면 지금 기간 */
export const reviewHash = (level: "week" | "month", start?: string | null) => `#/plan/review/${level}${start ? `/${start}` : ""}`;
/** 기록 앱 화면 */
export const recordsAppHash = (app: string) => `#/records/${encodeURIComponent(app)}`;
/** 세션 화면 */
export const boardSessionHash = (s: { host: string; sessionId: string }) => sessionHash(s.host, s.sessionId);
export { projectHash };
/** 「그 밖」 줄이 여는 곳: 확인 카드가 있으면 승인함, 아니면 맡긴 일 */
export const othersHash = (o: BoardOthers) => (o.approvals.count ? "#/workshop/approvals" : "#/workshop/aside");

// ── 펼침 ─────────────────────────────

/** 펼친 줄 열쇠: 사다리 층 `level:<연·월·주>`, 보고판 프로젝트 `project:<id>`(접힌 프로젝트를 펼침 / 펼친 것을 접음) */
export type OpenKeys = ReadonlySet<string>;
export const levelKey = (l: LadderLevel["level"]) => `level:${l}`;
export const projectKey = (id: string) => `project:${id}`;

export function toggleOpen(open: OpenKeys, key: string): Set<string> {
  const next = new Set(open);
  if (next.has(key)) next.delete(key);
  else next.add(key);
  return next;
}

/** 프로젝트 줄이 지금 펼쳐져 있나: 접힌 것(24시간 조용)은 누르면 펼침, 펼친 것은 누르면 접음 */
export const projectOpen = (p: BoardProject, open: OpenKeys) => (p.folded ? open.has(projectKey(p.id)) : !open.has(projectKey(p.id)));

// ── 사다리 ─────────────────────────────

/** 층 한 줄 메타: "목표 2, 1 닿음" · 목표 없으면 "목표 없음" */
export function levelMeta(l: Pick<LadderLevel, "count" | "reached">): string {
  return l.count ? `목표 ${l.count}, ${l.reached} 닿음` : "목표 없음";
}

/** 후보 줄 글 — 0 이면 줄 없음(null) */
export const candidateLine = (n: number) => (n > 0 ? `후보 ${n}` : null);

// ── 띠 ─────────────────────────────

/** 띠가 여는 돌아보기(일요일 week · 말일 month) */
export function reviewLinks(
  s: Pick<TodayStrip, "review">,
  levels: Pick<LadderLevel, "level" | "period">[] = [],
): { level: "week" | "month"; label: string; href: string }[] {
  if (!s.review) return [];
  const start = (l: "week" | "month") => levels.find((x) => x.level === l)?.period.start ?? null;
  const out: { level: "week" | "month"; label: string; href: string }[] = [];
  if (s.review.week) out.push({ level: "week", label: "이번 주 돌아보기", href: reviewHash("week", start("week")) });
  if (s.review.month) out.push({ level: "month", label: "이번 달 돌아보기", href: reviewHash("month", start("month")) });
  return out;
}

/** 띠 글을 문단으로(빈 줄로 나눔, 「## 제안」 칸은 단추가 따로 있으니 뺌) */
export function stripParagraphs(body: string): string[] {
  const cut = body.split(/\n##\s*제안[\s\S]*$/)[0] ?? body;
  return cut
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);
}

// ── 보고판 ─────────────────────────────

/** 보고판 차례: 내 차례 있는 프로젝트 먼저(같은 칸 안은 core 가 준 차례 — 최근 활동) */
export function boardOrder(ps: BoardProject[]): BoardProject[] {
  return ps.map((p, i) => ({ p, i })).sort((a, b) => Number(b.p.myTurn > 0) - Number(a.p.myTurn > 0) || a.i - b.i).map((x) => x.p);
}

/** 세션 줄 차례: 내 차례 먼저 */
export const sessionOrder = (p: BoardProject) => [...p.sessions].sort((a, b) => Number(b.myTurn) - Number(a.myTurn));

/** 프로젝트 줄 메타(쉼표): "회의록 2, 맡긴 일 1" */
export function projectMeta(p: BoardProject): string {
  const parts: string[] = [];
  if (p.notes) parts.push(p.notes.live ? `회의록 ${p.notes.count}, 회의 중` : `회의록 ${p.notes.count}`);
  if (p.asideRunning) parts.push(`맡긴 일 ${p.asideRunning}`);
  return parts.join(", ");
}

const STATE_KO: Record<string, string> = { working: "작업 중", waiting_input: "입력 대기", needs_attention: "응답 필요", done: "완료", error: "오류", ended: "끝남", unknown: "알 수 없음" };
export const stateText = (s: string) => STATE_KO[s] ?? s;

/** 「그 밖」 한 줄: "맡긴 일 2, 하는 중 1, 확인 카드 1" */
export function othersText(o: BoardOthers): string {
  const parts: string[] = [];
  if (o.aside.total) parts.push(`맡긴 일 ${o.aside.total}`);
  if (o.aside.running) parts.push(`하는 중 ${o.aside.running}`);
  if (o.aside.failed) parts.push(`실패 ${o.aside.failed}`);
  if (o.approvals.count) parts.push(`확인 카드 ${o.approvals.count}`);
  return parts.join(", ");
}

// ── 일정 ─────────────────────────────

const hm = (iso: string) => new Date(Date.parse(iso) + KST).toISOString().slice(11, 16);

/** 일정 시각 글: 종일 · "14:00~15:00" · 끝 없으면 "14:00" */
export function eventTime(e: Pick<TodayEvent, "allDay" | "start" | "end">): string {
  if (e.allDay) return "종일";
  return e.end ? `${hm(e.start)}~${hm(e.end)}` : hm(e.start);
}

// ── 받은 값 고치기(누른 뒤 바로 보이게) ─────────────────────────────

/** 제안을 누른 뒤: 띠 제안 목록을 core 답으로 바꿈 */
export function withSuggestions(v: TodayView, suggestions: TodayStrip["suggestions"]): TodayView {
  return v.strip ? { ...v, strip: { ...v.strip, suggestions } } : v;
}

/** 후보 일괄 뒤: 처리한 후보를 띠에서 빼고 남은 수를 사다리·띠에 */
export function withoutCandidates(v: TodayView, ids: number[], pending: number): TodayView {
  const gone = new Set(ids);
  return {
    ...v,
    strip: v.strip ? { ...v.strip, candidates: { count: pending, items: v.strip.candidates.items.filter((c) => !gone.has(c.id)) } } : v.strip,
    ladder: v.ladder ? { ...v.ladder, candidates: pending } : v.ladder,
  };
}

/**
 * 띠 바꾸기 단추(F2-5)가 고를 띠. 목표는 지금 보이는 종류의 반대이고, 그것이 저절로 고른 띠(auto)면 null(고른 것 지움).
 * null 이어야 주기 받기가 다시 저절로 고르는 기준(정리 시각)을 따른다 — 「morning」을 남기면 21:30 을 넘겨도 저녁으로 안 바뀐다.
 */
export function stripSwapTarget(s: Pick<TodayStrip, "kind" | "auto">): BriefingKind | null {
  const target: BriefingKind = s.kind === "morning" ? "evening" : "morning";
  return target === s.auto ? null : target;
}
