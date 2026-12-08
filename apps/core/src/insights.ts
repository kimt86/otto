// 대화 정리(docs/insights.md): G2 대화 묶음 목록·찾기·상세(요약·핵심·결정·할 일·질문과 답·안경 힌트)와 할 일 → 승인 카드.
//   - 묶음·요약 캐시는 한눈에(glance.ts groupTalks·TalkSummarizer, listen_talk_summaries)와 같은 것. 한눈에 "최근 회의·대화"는 recent() 를 쓴다.
//   - 목록 범위는 자막 보관 기한(기본 30일) 안만 — 그보다 앞 묶음의 요약을 다시 만들지 않게.
//   - 근거 발췌(1문장 60자)는 저장하지 않고 볼 때 원문(listen_segments)에서 읽는다. 힌트 기록(listen_suggestions)은 읽기만.
//   - 할 일 → 승인 카드만(Google 할 일 추가, 늘 pending — 정책 자동 실행도 안 함). 실행은 사용자이 승인한 뒤 승인 서비스가.
import type { Approval, ListenSegment, ListenSuggestion, Repo } from "./db/repo.ts";
import { groupTalks, kstDate, TALK_WINDOW_MS, TALKS_SHOWN, type GlanceTalk, type SummaryState, type TalkGroup, type TalkSummarizer } from "./heard/day-view.ts";
import { findLeaks, insightsText, readInsights, type InsightItem, type QaItem, type TalkInsights, type TodoItem } from "./talk-insights.ts";

const DAY_MS = 86_400_000;
const KST = 9 * 3600_000;
/** 목록 한 번에 */
export const PAGE_SIZE = 20;
/** 근거 발췌·찾기 발췌 길이(화면용, 저장 안 함) */
export const EXCERPT_CHARS = 60;
const MATCH_SIDE = 30;
/** 찾는 말 길이 */
export const MAX_QUERY = 50;
/** 한 번에 읽는 대화 수(30일 × 하루 40여 개) */
const MAX_CONVERSATIONS = 5000;

export interface InsightCounts {
  points: number;
  decisions: number;
  todos: number;
  questions: number;
  hints: number;
}

/** 목록·한눈에 카드 한 장 */
export interface InsightTalk extends GlanceTalk {
  /** 항목 수(아직 정리 전이면 null), hints 는 안경 힌트 기록 수 */
  counts: InsightCounts | null;
  /** 찾기가 원문에서 걸렸을 때 그 문장 둘레(화면에만) */
  match?: { at: string; text: string };
}

export interface InsightList {
  now: string;
  from: string;
  to: string;
  /** 고를 수 있는 첫날(보관 기한) */
  minDate: string;
  talks: InsightTalk[];
  /** 더 보기(before 로 넘김), 없으면 null */
  next: string | null;
}

/** 근거 한 문장: 시각 + 원문 발췌(볼 때 읽음) */
export interface InsightRef {
  id: number;
  at: string;
  text: string;
}
export interface ResolvedItem extends Omit<InsightItem, "refs"> {
  refs: InsightRef[];
}
export interface ResolvedTodo extends Omit<TodoItem, "refs" | "approvalId"> {
  refs: InsightRef[];
  approval: { id: string; status: Approval["status"]; execStatus: Approval["execStatus"] } | null;
}
export interface ResolvedQa extends Omit<QaItem, "refs" | "answerRefs"> {
  refs: InsightRef[];
  answerRefs: InsightRef[];
}

export interface InsightHint {
  id: number;
  scene: string;
  kind: string;
  title: string;
  due: string | null;
  dueTime: string | null;
  /** 근거 한 문장(힌트 기록의 인용, 60자) */
  quote: string;
  saidAt: string;
  shown: ListenSuggestion["shown"];
  accepted: boolean;
  segmentId: number | null;
}

export interface InsightDetail extends InsightTalk {
  insightsState: SummaryState;
  /** 한 번 실패해 기다리는 중이면 저절로 다시 부르는 시각 */
  retryAt: string | null;
  /** "다시 정리"를 누를 수 있나(실패·기다림·정리할 것 없음) */
  canRetry: boolean;
  insights: { points: ResolvedItem[]; decisions: ResolvedItem[]; todos: ResolvedTodo[]; questions: ResolvedQa[]; truncated: boolean } | null;
  hints: InsightHint[];
  /** 대화별 원문(문장 번호 포함) */
  items: { id: number; startedAt: string; endedAt: string; segments: { id: number; startAt: string; speaker: string | null; text: string }[] }[];
}

export interface TaskProposal {
  title: string;
  due: string | null;
  notes: string;
}

export type ProposeResult =
  | { ok: true; approval: Approval }
  | { ok: false; code: "not_found" | "not_mine" | "exists" | "unavailable"; message: string; approval?: Approval };

export interface InsightsSources {
  repo: Repo;
  summarizer: TalkSummarizer;
  /** 자막 보관 기한(기본 30일) — 목록 범위 */
  transcriptDays?: number;
  /** Google 할 일 승인 카드 만들기(늘 pending). 없으면 할 일로 올리기를 못 함 */
  proposeTask?: (t: TaskProposal) => Promise<Approval>;
  now?: () => number;
}

const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
const dayStart = (d: string) => Date.parse(`${d}T00:00:00+09:00`);
const isDay = (d: string | undefined): d is string => !!d && /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(dayStart(d));
const clip = (t: string, n = EXCERPT_CHARS) => {
  const s = t.replace(/\s+/g, " ").trim();
  return s.length > n ? `${s.slice(0, n - 1)}…` : s;
};
/** 찾은 말 둘레(앞뒤 30자) */
function around(text: string, q: string): string {
  const s = text.replace(/\s+/g, " ").trim();
  const i = s.toLowerCase().indexOf(q.toLowerCase());
  if (i < 0) return clip(s);
  const a = Math.max(0, i - MATCH_SIDE);
  const b = Math.min(s.length, i + q.length + MATCH_SIDE);
  return `${a > 0 ? "…" : ""}${s.slice(a, b)}${b < s.length ? "…" : ""}`;
}
const md = (iso: string) => {
  const d = new Date(Date.parse(iso) + KST);
  return `${d.getUTCMonth() + 1}/${d.getUTCDate()} ${d.toISOString().slice(11, 16)}`;
};

/** 승인이 살아 있거나 이미 실행됨(같은 할 일을 또 올리지 않게) */
const liveApproval = (a: Approval) =>
  a.status === "pending" || ((a.status === "approved" || a.status === "auto_approved") && a.execStatus !== "failed");

export class InsightsService {
  private readonly s: InsightsSources;
  private readonly now: () => number;

  constructor(s: InsightsSources) {
    this.s = s;
    this.now = s.now ?? Date.now;
  }

  private get days(): number {
    return Math.max(1, this.s.transcriptDays ?? 30);
  }

  /** 한눈에 "최근 회의·대화": 48시간 안, 새 묶음부터 5개(보이는 것만 요약) */
  recent(): InsightTalk[] {
    const t = this.now();
    const shown = this.groups(t - TALK_WINDOW_MS - DAY_MS, t + DAY_MS)
      .filter((x) => Date.parse(x.endedAt) >= t - TALK_WINDOW_MS)
      .slice(0, TALKS_SHOWN);
    this.s.summarizer.request(shown);
    return this.cards(shown);
  }

  /**
   * 목록: from~to(한국 날짜, 둘 다 포함, 기본 최근 7일) 안에 시작한 묶음, 새 것부터. 보관 기한 앞은 잘라 낸다.
   * q: 요약·항목 글 또는 원문 문장에 든 것만. before: 더 보기(그 시각보다 앞에 시작한 것). 받은 쪽(보일 것)만 요약을 부른다.
   */
  list(o: { from?: string | undefined; to?: string | undefined; q?: string | undefined; before?: string | undefined; limit?: number | undefined } = {}): InsightList {
    const t = this.now();
    const today = kstDate(t);
    const minMs = t - this.days * DAY_MS;
    const minDate = kstDate(minMs);
    let to = isDay(o.to) && o.to <= today ? o.to : today;
    let from = isDay(o.from) ? o.from : addDays(to, -6);
    if (from < minDate) from = minDate;
    if (to < from) to = from;
    const fromMs = Math.max(dayStart(from), minMs);
    const toMs = dayStart(addDays(to, 1));
    let groups = this.groups(fromMs - DAY_MS, toMs + DAY_MS).filter((g) => {
      const s = Date.parse(g.startedAt);
      return s >= fromMs && s < toMs;
    });
    const q = o.q?.trim().slice(0, MAX_QUERY) ?? "";
    const matches = new Map<number, { at: string; text: string }>();
    if (q) {
      const lower = q.toLowerCase();
      const hits = new Map(
        this.s.repo.searchSegments(new Date(fromMs - DAY_MS).toISOString(), new Date(toMs + DAY_MS).toISOString(), q).map((x) => [x.conversationId, x]),
      );
      groups = groups.filter((g) => {
        const v = this.s.summarizer.view(g);
        if (insightsText(v.summary, v.insights).toLowerCase().includes(lower)) return true;
        const seg = g.conversationIds.map((id) => hits.get(id)).find((x) => x);
        if (seg) matches.set(g.id, { at: seg.startAt, text: around(seg.text, q) });
        return !!seg;
      });
    }
    if (o.before) groups = groups.filter((g) => g.startedAt < o.before!);
    const limit = Math.min(50, Math.max(1, o.limit ?? PAGE_SIZE));
    const page = groups.slice(0, limit);
    this.s.summarizer.request(page);
    const cards = this.cards(page).map((c) => (matches.has(c.id) ? { ...c, match: matches.get(c.id)! } : c));
    return { now: new Date(t).toISOString(), from, to, minDate, talks: cards, next: groups.length > limit ? page.at(-1)!.startedAt : null };
  }

  /** 상세: 묶음 하나(첫 대화 번호) + 정리 항목(근거 발췌) + 안경 힌트 + 원문. 없으면 null. 항목이 없으면 뒤에서 부른다 */
  detail(id: number): InsightDetail | null {
    const g = this.group(id);
    if (!g) return null;
    this.s.summarizer.request([g], "insights");
    const v = this.s.summarizer.view(g);
    const convs = new Map(this.s.repo.listConversations(new Date(Date.parse(g.startedAt) - DAY_MS).toISOString(), new Date(Date.parse(g.endedAt) + DAY_MS).toISOString(), MAX_CONVERSATIONS).map((x) => [x.id, x]));
    const segsByConv = g.conversationIds.map((cid) => ({ cid, segs: this.s.repo.listSegments(cid) }));
    const segs = new Map<number, ListenSegment>(segsByConv.flatMap((x) => x.segs.map((s) => [s.id, s] as const)));
    const ref = (ids: number[]): InsightRef[] =>
      ids.flatMap((sid) => {
        const s = segs.get(sid);
        return s ? [{ id: s.id, at: s.startAt, text: clip(s.text) }] : [];
      });
    const ins = v.insights;
    const hints = this.s.repo.suggestionsForConversations(g.conversationIds);
    return {
      ...this.card(g, v, hints.length),
      insightsState: v.insightsState,
      retryAt: v.retryAt,
      canRetry: this.s.summarizer.canRetry(g, v),
      insights: ins && {
        points: ins.points.map((x) => ({ text: x.text, refs: ref(x.refs) })),
        decisions: ins.decisions.map((x) => ({ text: x.text, refs: ref(x.refs) })),
        todos: ins.todos.map((x) => {
          const a = x.approvalId ? this.s.repo.getApproval(x.approvalId) : undefined;
          return { text: x.text, who: x.who, due: x.due, refs: ref(x.refs), approval: a ? { id: a.id, status: a.status, execStatus: a.execStatus } : null };
        }),
        questions: ins.questions.map((x) => ({ text: x.text, answer: x.answer, refs: ref(x.refs), answerRefs: ref(x.answerRefs) })),
        truncated: ins.truncated,
      },
      hints: hints.map((h) => ({
        id: h.id,
        scene: h.scene,
        kind: h.kind,
        title: h.title,
        due: h.due,
        dueTime: h.dueTime,
        quote: clip(h.quote),
        saidAt: h.saidAt,
        shown: h.shown,
        accepted: h.acceptedAt !== null,
        segmentId: h.segmentId,
      })),
      items: segsByConv.map(({ cid, segs: ss }) => {
        const cv = convs.get(cid);
        return {
          id: cid,
          startedAt: cv?.startedAt ?? ss[0]?.startAt ?? g.startedAt,
          endedAt: cv?.endedAt ?? ss.at(-1)?.endAt ?? g.endedAt,
          segments: ss.map((s) => ({ id: s.id, startAt: s.startAt, speaker: s.speaker, text: s.text })),
        };
      }),
    };
  }

  /**
   * 할 일·약속 n번째(0부터)로 Google 할 일 승인 카드를 만든다(늘 pending). 다른 사람 할 일은 안 됨,
   * 같은 항목에 살아 있는(기다림·실행됨) 카드가 있으면 그 카드를 돌려주고 새로 안 만듦.
   */
  async proposeTodo(id: number, n: number): Promise<ProposeResult> {
    const g = this.group(id);
    const c = g && this.s.repo.getTalkSummary(g.id);
    const ins: TalkInsights | null = g && c && c.lastConversationId === g.conversationIds.at(-1) ? readInsights(c.insights) : null;
    const todo = ins?.todos[n];
    if (!g || !ins || !todo) return { ok: false, code: "not_found", message: "그 할 일을 찾을 수 없습니다" };
    if (todo.who === "other") return { ok: false, code: "not_mine", message: "다른 사람의 할 일은 올리지 않습니다" };
    const before = todo.approvalId ? this.s.repo.getApproval(todo.approvalId) : undefined;
    if (before && liveApproval(before)) return { ok: false, code: "exists", message: "이미 올린 할 일입니다", approval: before };
    if (!this.s.proposeTask) return { ok: false, code: "unavailable", message: "Google 연결 없음" };
    const approval = await this.s.proposeTask({ title: todo.text, due: todo.due, notes: `G2 대화 ${md(g.startedAt)} 에서(대화 정리)` });
    // 읽은 뒤 다시 읽어 그 항목에만 적는다(사이에 정리가 새로 됐으면 같은 글의 할 일에)
    const now = readInsights(this.s.repo.getTalkSummary(g.id)?.insights ?? null);
    const target = now?.todos[n]?.text === todo.text ? now.todos[n] : now?.todos.find((x) => x.text === todo.text);
    if (now && target) {
      target.approvalId = approval.id;
      this.s.repo.setTalkInsights(g.id, JSON.stringify(now));
    }
    return { ok: true, approval };
  }

  /** "다시 정리": 실패했거나 정리할 것이 없다고 나온 묶음을 바로 다시 부른다(기다리지 않음). 없으면 null, 안 되면 false */
  retry(id: number): boolean | null {
    const g = this.group(id);
    return g ? this.s.summarizer.retry(g) : null;
  }

  /** 저장된 요약·항목 중 묻는 글의 규칙 문장이 섞인 것(옛 요약 — 읽기만) */
  leaks(): { id: number; startedAt: string; endedAt: string; updatedAt: string; found: { where: string; text: string }[] }[] {
    return this.s.repo
      .listTalkSummaries()
      .map((c) => ({ id: c.firstConversationId, startedAt: c.startedAt, endedAt: c.endedAt, updatedAt: c.updatedAt, found: findLeaks(c.summary, c.insights) }))
      .filter((x) => x.found.length > 0);
  }

  /** 묶음 하나를 다시 정리하고 끝날 때까지 기다린다(pnpm insights:regen). 묶음이 없으면 null */
  async regenerate(id: number): Promise<ReturnType<TalkSummarizer["view"]> | null> {
    const g = this.group(id);
    return g ? this.s.summarizer.regenerate(g) : null;
  }

  /** 첫 대화 번호로 묶음 찾기(앞뒤 하루를 같이 읽어 묶음을 다시 만든다) */
  private group(id: number): TalkGroup | null {
    const c = this.s.repo.getConversation(id);
    if (!c) return null;
    const at = Date.parse(c.startedAt);
    return this.groups(at - DAY_MS, at + 2 * DAY_MS).find((x) => x.id === id) ?? null;
  }

  private groups(from: number, to: number): TalkGroup[] {
    return groupTalks(this.s.repo.listConversations(new Date(from).toISOString(), new Date(to).toISOString(), MAX_CONVERSATIONS), this.now());
  }

  private cards(gs: TalkGroup[]): InsightTalk[] {
    const hints = this.s.repo.suggestionsForConversations(gs.flatMap((g) => g.conversationIds));
    const byConv = new Map<number, number>();
    for (const h of hints) if (h.conversationId !== null) byConv.set(h.conversationId, (byConv.get(h.conversationId) ?? 0) + 1);
    return gs.map((g) => this.card(g, this.s.summarizer.view(g), g.conversationIds.reduce((n, id) => n + (byConv.get(id) ?? 0), 0)));
  }

  private card(g: TalkGroup, v: ReturnType<TalkSummarizer["view"]>, hints: number): InsightTalk {
    const i = v.insights;
    return {
      id: g.id,
      startedAt: g.startedAt,
      endedAt: g.endedAt,
      segments: g.segments,
      chars: g.chars,
      state: g.state,
      conversations: g.conversationIds.length,
      summary: v.summary,
      summaryState: v.summaryState,
      counts: i || hints ? { points: i?.points.length ?? 0, decisions: i?.decisions.length ?? 0, todos: i?.todos.length ?? 0, questions: i?.questions.length ?? 0, hints } : null,
    };
  }
}
