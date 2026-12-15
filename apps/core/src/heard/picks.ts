// 오늘 고를 것(O-59 「건진 것」, GET /api/heard/picks): 그날 대화에서 나온 기다리는 후보를 하루 상한(3)만큼 보여 준다.
// - 먼저 그날 시작한 대화 묶음마다 저장된 정리에서 후보를 넣는다(ingestTalk — 같은 글은 다시 안 넣음). 결정·알게 된 것·질문 후보가 생기기 전의 옛 대화도 이때 채워진다.
// - 고를 것 = 그날 대화의 pending 후보 + (오늘이면) 다시 올 때가 된 「나중에」 후보(어느 날 대화든).
//   차례: 약속 → 할 일 → 질문 → 결정 → 알게 된 것 → 기록, 같은 종류는 기한 이른 것(없으면 뒤), 그다음 새것.
// - 하루 상한: 오늘(주인 시간대) 넣기·버리기·나중에를 고른 수(decidedToday)를 빼고 남은 만큼. all=1 이면 다 보인다(「다 보기」).
// - later: 아직 때가 안 된 「나중에」 후보. decided: 그날 대화에서 고른 것(영수증·되돌리기 — 고른 때 새것부터).
// 모델은 부르지 않는다(저장된 정리만 읽음).
import { dayBounds } from "@otto/shared/tz";
import type { Candidate, CandidateKind, CandidateStore } from "../candidates/store.ts";
import type { InsightsService } from "../insights.ts";
import { kstDate } from "./day-view.ts";

/** 하루에 고를 것 상한(O-59 기본값 — 설정은 나중) */
export const PICKS_PER_DAY = 3;

const ORDER: Record<CandidateKind, number> = { promise: 0, todo: 1, question: 2, decision: 3, fact: 4, record: 5 };
const isDay = (d: string | undefined): d is string => !!d && /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(`${d}T00:00:00Z`));

export interface HeardPicksView {
  day: string;
  limit: number;
  /** 오늘 고른 수(넣기·버리기·나중에) — 하루 상한 세기 */
  decidedToday: number;
  items: Candidate[];
  /** 상한 때문에 안 보인 수 */
  rest: number;
  later: Candidate[];
  decided: Candidate[];
}

/** 고를 것 차례 */
export function pickOrder(a: Candidate, b: Candidate): number {
  const k = ORDER[a.kind] - ORDER[b.kind];
  if (k) return k;
  if (a.dueDate !== b.dueDate) {
    if (a.dueDate === null) return 1;
    if (b.dueDate === null) return -1;
    return a.dueDate < b.dueDate ? -1 : 1;
  }
  if (a.createdAt !== b.createdAt) return a.createdAt < b.createdAt ? 1 : -1;
  return b.id - a.id;
}

export class HeardPicks {
  private readonly store: CandidateStore;
  private readonly insights: InsightsService;
  private readonly now: () => number;
  private readonly limit: number;

  constructor(d: { store: CandidateStore; insights: InsightsService; now?: () => number; limit?: number }) {
    this.store = d.store;
    this.insights = d.insights;
    this.now = d.now ?? Date.now;
    this.limit = d.limit ?? PICKS_PER_DAY;
  }

  /** day 꼴이 틀리면 null */
  picks(o: { day?: string | undefined; all?: boolean } = {}): HeardPicksView | null {
    const now = this.now();
    const today = kstDate(now);
    if (o.day !== undefined && !isDay(o.day)) return null;
    const day = o.day ?? today;
    const groups = this.insights.talksOn(day).map((g) => g.id);
    for (const g of groups) this.store.ingestTalk(g);
    const ofDay = this.store.listForTalks(groups);
    const nowIso = new Date(now).toISOString();
    const laterAll = this.store.listLater();
    const due = day === today ? laterAll.filter((c) => c.laterUntil !== null && c.laterUntil <= nowIso) : [];
    const seen = new Set<number>();
    const eligible = [...ofDay.filter((c) => c.status === "pending"), ...due].filter((c) => !seen.has(c.id) && seen.add(c.id)).sort(pickOrder);
    const [from, to] = dayBounds(today);
    const decidedToday = this.store.decidedBetween(new Date(from).toISOString(), new Date(to).toISOString());
    const remaining = Math.max(0, this.limit - decidedToday);
    const items = o.all ? eligible : eligible.slice(0, remaining);
    const decided = ofDay
      .filter((c) => c.status === "accepted" || c.status === "dropped" || c.status === "later")
      .sort((a, b) => ((a.decidedAt ?? "") < (b.decidedAt ?? "") ? 1 : (a.decidedAt ?? "") > (b.decidedAt ?? "") ? -1 : b.id - a.id));
    return {
      day,
      limit: this.limit,
      decidedToday,
      items,
      rest: eligible.length - items.length,
      later: laterAll.filter((c) => c.laterUntil === null || c.laterUntil > nowIso),
      decided,
    };
  }
}
