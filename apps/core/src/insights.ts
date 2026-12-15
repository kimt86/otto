// 대화 정리(docs/insights.md): G2 대화 묶음 목록·찾기·하루 묶음(날짜 목록·그날 대화)·상세(요약·핵심·결정·할 일·질문과 답·안경 힌트).
//   - 묶음·요약 캐시는 한눈에(glance.ts groupTalks·TalkSummarizer, listen_talk_summaries)와 같은 것. 한눈에 "최근 회의·대화"는 recent() 를 쓴다.
//   - 목록 범위는 자막 보관 기한(기본 30일) 안만 — 그보다 앞 묶음의 요약을 다시 만들지 않게.
//   - 근거 발췌(1문장 60자)는 저장하지 않고 볼 때 원문(listen_segments)에서 읽는다. 힌트 기록(listen_suggestions)은 읽기만.
//   - O-59: 카드마다 마이크 출처(source), 목록에 버린 소리 수(discarded), 상세에 구간 소제목·알게 된 것·화자 이름·앞뒤 대화,
//     화자 이름 붙이기(listen_speaker_names), 주간 막대(week — 정리를 부르지 않고 저장된 제목만).
//   - 할 일·약속은 여기서 어디로도 보내지 않는다. 정리가 저장되면 후보함 모듈(modules/candidates.ts)이 후보로 넣고, 넣기·버리기로만 OTTO 할 일이 된다(O-07·frame 「나오자마자 후보함」, F1-4).
import { zonedMs } from "@otto/shared/tz";
import type { ListenSegment, ListenSuggestion, Repo } from "./db/repo.ts";
import type { VoiceBook } from "./g2/voice-id.ts";
import { groupTalks, kstDate, TALK_WINDOW_MS, TALKS_SHOWN, type GlanceTalk, type SummaryState, type TalkGroup, type TalkSummarizer } from "./heard/day-view.ts";
import { findLeaks, insightsText, type InsightItem, type QaItem, type TodoItem } from "./talk-insights.ts";

/** 마이크 출처(O-59 — 들은 것 줄의 출처 무늬). g2/service.ts 기기 ID 규칙: omi-wearable · web-* 브라우저 · ext-*·theo-* 바깥 도구 · 그 밖 안경 */
export type TalkSource = "glasses" | "omi" | "phone" | "external";
export function sourceOf(deviceId: string): TalkSource {
  if (deviceId === "omi-wearable") return "omi";
  if (deviceId.startsWith("web-")) return "phone";
  if (/^(ext|theo)-/.test(deviceId)) return "external";
  return "glasses";
}
/** 화자 이름 길이·화자 번호 꼴(음성 인식이 붙인 「사람n」의 n) */
export const MAX_SPEAKER_NAME = 20;
/** 화자 번호 「1」 또는 목소리 「v12」(O-63 — g2/voice-id.ts 가 알아본 목소리) */
export const SPEAKER_RE = /^(\d{1,3}|v\d{1,9})$/;
/** 주간 찾기 걸림 수 */
export const MAX_WEEK_HITS = 200;

const DAY_MS = 86_400_000;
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
  /** OTTO 가 붙인 제목(정리 v2 title — 정리 전이면 null). 들은 것 화면의 대화 줄 표제 */
  title?: string | null;
  /** 대화 종류(정리 v2 kind — meeting·call·errand…). 정리 전이면 null */
  kind?: string | null;
  /** 요약·제목이 아직 없을 때 받아쓴 첫 문장(들은 것 줄이 정리 중에도 무슨 대화인지 보이게) */
  first?: string | null;
  /** 마이크 출처(O-59) */
  source: TalkSource;
  deviceId: string;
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
  /** from~to 에 시작해 버림 판단된 대화 수(「버린 소리 n」, O-59) */
  discarded: number;
}

/** 하루 묶음 목록(GET /api/insights/days): 대화가 있는 날만, 새 날부터 */
export interface InsightDay {
  /** YYYY-MM-DD(한국 날짜, 묶음이 시작한 날) */
  date: string;
  /** 그날 시작한 대화 묶음 수 */
  count: number;
}
export interface InsightDays {
  now: string;
  /** 고를 수 있는 첫날(보관 기한) */
  minDate: string;
  days: InsightDay[];
}
/** 그날 대화(GET /api/insights/days/:date): 그날 시작한 묶음 전부(새 것부터)와 대화가 있는 앞뒤 날 */
export interface InsightDayData {
  date: string;
  talks: InsightTalk[];
  prev: string | null;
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

/** 구간 소제목(O-59) — at 은 첫 근거 문장 시각 */
export interface ResolvedSection {
  title: string;
  summary: string;
  at: string | null;
  refs: InsightRef[];
}
/** 앞뒤 대화(같은 보관 기한 안, 시각 차례) */
export interface TalkNeighbour {
  id: number;
  title: string | null;
  startedAt: string;
}

/** 주간 막대 하루(O-59, GET /api/heard/week) */
export interface WeekTalk {
  id: number;
  startedAt: string;
  endedAt: string;
  source: TalkSource;
  title: string | null;
  kind: string | null;
}
export interface WeekView {
  from: string;
  to: string;
  minDate: string;
  days: { date: string; talks: WeekTalk[]; discarded: number }[];
  hits: { talkId: number; date: string; at: string; text: string }[];
}

export interface InsightDetail extends InsightTalk {
  insightsState: SummaryState;
  /** 한 번 실패해 기다리는 중이면 저절로 다시 부르는 시각 */
  retryAt: string | null;
  /** "다시 정리"를 누를 수 있나(실패·기다림·정리할 것 없음) */
  canRetry: boolean;
  insights: {
    points: ResolvedItem[];
    decisions: ResolvedItem[];
    todos: ResolvedTodo[];
    questions: ResolvedQa[];
    truncated: boolean;
    /** 구간 소제목(O-59 — 옛 정리는 []) */
    sections: ResolvedSection[];
    /** 알게 된 것(O-59 — 없으면 []) */
    facts: ResolvedItem[];
  } | null;
  /** 화자 번호 → 주인이 붙인 이름(O-59) */
  speakers: Record<string, string>;
  /** 앞(이른) 대화·뒤(늦은) 대화 — 보관 기한 안 */
  prev: TalkNeighbour | null;
  next: TalkNeighbour | null;
  hints: InsightHint[];
  /** 종류별 칸(정리 v2 record — 회의면 주제·사람·정한 것·다음). 들은 것 대화 지면의 「회의록」. 없으면 null */
  record?: Record<string, string | string[]> | null;
  /** 어디서·어떤 상황 한 줄(정리 v2 scene). 없으면 null */
  scene?: string | null;
  /** 대화별 원문(문장 번호 포함) */
  items: { id: number; startedAt: string; endedAt: string; segments: { id: number; startAt: string; speaker: string | null; text: string }[] }[];
}

export interface InsightsSources {
  repo: Repo;
  summarizer: TalkSummarizer;
  /** 자막 보관 기한(기본 30일) — 목록 범위 */
  transcriptDays?: number;
  /** 알아본 목소리(O-63, g2/voice-id.ts) — 없으면 화자 번호만 */
  voices?: () => VoiceBook | null;
  now?: () => number;
}

const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
const dayStart = (d: string) => zonedMs(d);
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

export class InsightsService {
  private readonly s: InsightsSources;
  private readonly now: () => number;

  constructor(s: InsightsSources) {
    this.s = s;
    this.now = s.now ?? Date.now;
  }

  private get keepDays(): number {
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
    const minMs = t - this.keepDays * DAY_MS;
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
    const discarded = this.discardedBetween(fromMs, toMs);
    return { now: new Date(t).toISOString(), from, to, minDate, talks: cards, next: groups.length > limit ? page.at(-1)!.startedAt : null, discarded };
  }

  /** 하루 묶음 목록: 보관 기한 안에서 대화가 있는 날(한국 날짜, 묶음이 시작한 날)과 그날 묶음 수, 새 날부터 limit 개(기본 30, 많아야 60). 요약은 부르지 않는다 */
  days(limit = 30): InsightDays {
    const t = this.now();
    const minMs = t - this.keepDays * DAY_MS;
    const count = new Map<string, number>();
    for (const g of this.kept(t)) {
      const d = kstDate(Date.parse(g.startedAt));
      count.set(d, (count.get(d) ?? 0) + 1);
    }
    const days = [...count].map(([date, n]) => ({ date, count: n })).sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
    return { now: new Date(t).toISOString(), minDate: kstDate(minMs), days: days.slice(0, Math.min(60, Math.max(1, Math.floor(limit) || 30))) };
  }

  /** 그날 대화: 그날(한국 날짜) 시작한 묶음 전부(새 것부터 — 받은 것만 요약을 부른다)와 대화가 있는 앞뒤 날. 날짜 꼴이 아니면 null, 보관 기한 밖이면 빈 날 */
  day(date: string): InsightDayData | null {
    if (!isDay(date)) return null;
    const all = this.kept(this.now());
    const dateOf = (g: TalkGroup) => kstDate(Date.parse(g.startedAt));
    const page = all.filter((g) => dateOf(g) === date);
    this.s.summarizer.request(page);
    const dates = [...new Set(all.map(dateOf))].sort();
    const prev = dates.filter((d) => d < date).at(-1) ?? null;
    const next = dates.find((d) => d > date) ?? null;
    return { date, talks: this.cards(page), prev, next };
  }

  /** 상세: 묶음 하나(첫 대화 번호) + 정리 항목(근거 발췌) + 안경 힌트 + 원문. 없으면 null. 항목이 없으면 뒤에서 부른다 */
  detail(id: number): InsightDetail | null {
    const g = this.group(id);
    if (!g) return null;
    this.s.summarizer.request([g], "insights");
    const v = this.s.summarizer.view(g);
    const convs = new Map(this.s.repo.listConversations(new Date(Date.parse(g.startedAt) - DAY_MS).toISOString(), new Date(Date.parse(g.endedAt) + DAY_MS).toISOString(), MAX_CONVERSATIONS).map((x) => [x.id, x]));
    const segsByConv = g.conversationIds.map((cid) => ({ cid, segs: this.s.repo.listSegments(cid) }));
    // 화자: 주인이 이 대화에서 번호에 붙인 이름이 먼저, 아니면 알아본 목소리(v번호), 아니면 번호
    const heard = this.s.voices?.()?.ofSegments(g.conversationIds);
    const speakers = this.voiceNames(g);
    const who = (s: ListenSegment): string | null => {
      const v = heard?.get(s.id);
      return v && !(s.speaker && speakers[s.speaker]) ? `v${v.id}` : s.speaker;
    };
    const segs = new Map<number, ListenSegment>(segsByConv.flatMap((x) => x.segs.map((s) => [s.id, s] as const)));
    const ref = (ids: number[]): InsightRef[] =>
      ids.flatMap((sid) => {
        const s = segs.get(sid);
        return s ? [{ id: s.id, at: s.startAt, text: clip(s.text) }] : [];
      });
    const ins = v.insights;
    const hints = this.s.repo.suggestionsForConversations(g.conversationIds);
    // 앞뒤 대화: 보관 기한 안 묶음(새 것부터)에서 이 묶음의 이웃
    const all = this.kept(this.now());
    const at = all.findIndex((x) => x.id === g.id);
    const near = (x: TalkGroup | undefined): TalkNeighbour | null => (x ? { id: x.id, title: this.s.summarizer.view(x).insights?.title?.trim() || null, startedAt: x.startedAt } : null);
    return {
      ...this.card(g, v, hints.length),
      insightsState: v.insightsState,
      retryAt: v.retryAt,
      canRetry: this.s.summarizer.canRetry(g, v),
      insights: ins && {
        points: ins.points.map((x) => ({ text: x.text, refs: ref(x.refs) })),
        decisions: ins.decisions.map((x) => ({ text: x.text, refs: ref(x.refs) })),
        todos: ins.todos.map((x) => ({ text: x.text, who: x.who, due: x.due, refs: ref(x.refs) })),
        questions: ins.questions.map((x) => ({ text: x.text, answer: x.answer, refs: ref(x.refs), answerRefs: ref(x.answerRefs) })),
        truncated: ins.truncated,
        sections: (ins.sections ?? []).map((x) => {
          const refs = ref(x.refs);
          return { title: x.title, summary: x.summary, at: refs[0]?.at ?? null, refs };
        }),
        facts: (ins.facts ?? []).map((x) => ({ text: x.text, refs: ref(x.refs) })),
      },
      speakers,
      prev: at >= 0 ? near(all[at + 1]) : null,
      next: at > 0 ? near(all[at - 1]) : null,
      record: ins?.record ?? null,
      scene: ins?.scene ?? null,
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
          segments: ss.map((s) => ({ id: s.id, startAt: s.startAt, speaker: who(s), text: s.text })),
        };
      }),
    };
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

  // ── O-59 들은 것 재개편 ─────────────────────────────

  /** 그날(주인 시간대) 시작한 묶음(보관 기한 안, 새 것부터). 요약은 부르지 않는다 — 고를 것(heard/picks.ts) */
  talksOn(date: string): TalkGroup[] {
    if (!isDay(date)) return [];
    const from = dayStart(date);
    const to = dayStart(addDays(date, 1));
    const minMs = this.now() - this.keepDays * DAY_MS;
    return this.groups(from - DAY_MS, to + DAY_MS).filter((g) => {
      const s = Date.parse(g.startedAt);
      return s >= from && s < to && s >= minMs;
    });
  }

  /** from ≤ 시작 < to(ms) 인 묶음(보관 기한 안, 새 것부터). 요약은 부르지 않는다 — 묻기(heard/ask.ts) */
  talksBetween(fromMs: number, toMs: number): TalkGroup[] {
    const minMs = this.now() - this.keepDays * DAY_MS;
    return this.groups(fromMs - DAY_MS, toMs + DAY_MS).filter((g) => {
      const s = Date.parse(g.startedAt);
      return s >= fromMs && s < toMs && s >= minMs;
    });
  }

  /** 묶음 하나(첫 대화 번호) — 없으면 null */
  findGroup(id: number): TalkGroup | null {
    return this.group(id);
  }

  /** 저장된 정리 보기(부르지 않음) */
  viewOf(g: TalkGroup): ReturnType<TalkSummarizer["view"]> {
    return this.s.summarizer.view(g);
  }

  /** 보관 기한 첫 시각(ms) */
  minMs(): number {
    return this.now() - this.keepDays * DAY_MS;
  }

  /** from ≤ 시작 < to(ms) 에 버림 판단된 대화 수 */
  discardedBetween(fromMs: number, toMs: number): number {
    return this.s.repo.countDiscarded(new Date(fromMs).toISOString(), new Date(toMs).toISOString());
  }

  /** 화자 번호에 붙인 이름 + 알아본 목소리(「v번호」)의 이름 */
  private voiceNames(g: TalkGroup): Record<string, string> {
    const out = this.speakers(g.id);
    for (const v of this.s.voices?.()?.ofSegments(g.conversationIds).values() ?? []) if (v.name) out[`v${v.id}`] = v.name;
    return out;
  }

  /** 묶음 안 화자 번호 → 이름 */
  speakers(groupId: number): Record<string, string> {
    const rows = this.s.repo.db.prepare("SELECT speaker, name FROM listen_speaker_names WHERE group_id = ? ORDER BY speaker").all(groupId) as { speaker: string; name: string }[];
    return Object.fromEntries(rows.map((r) => [r.speaker, r.name]));
  }

  /**
   * 화자 이름 붙이기(O-59): 묶음(첫 대화 번호) 안 화자 번호에 이름을. 빈 이름은 지운다. 묶음이 없으면 null.
   * 감사 로그에는 이름 글을 넣지 않는다(화자 번호·붙였나 지웠나만).
   */
  setSpeaker(groupId: number, speaker: string, name: string, actor = "me"): Record<string, string> | null {
    const g = this.group(groupId);
    if (!g) return null;
    if (speaker.startsWith("v")) {
      if (!this.s.voices?.()?.correct(Number(speaker.slice(1)), g.conversationIds, name.slice(0, MAX_SPEAKER_NAME))) return null;
      this.s.repo.audit(actor, name.trim() ? "heard.voice_named" : "heard.voice_cleared", `talk:${g.id}`, { speaker });
      return this.voiceNames(g);
    }
    const n = name.replace(/\s+/g, " ").trim().slice(0, MAX_SPEAKER_NAME);
    if (n) {
      this.s.repo.db
        .prepare("INSERT INTO listen_speaker_names (group_id, speaker, name, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(group_id, speaker) DO UPDATE SET name = excluded.name, updated_at = excluded.updated_at")
        .run(g.id, speaker, n, new Date(this.now()).toISOString());
    } else this.s.repo.db.prepare("DELETE FROM listen_speaker_names WHERE group_id = ? AND speaker = ?").run(g.id, speaker);
    this.s.repo.audit(actor, n ? "heard.speaker_named" : "heard.speaker_cleared", `talk:${g.id}`, { speaker });
    return this.speakers(g.id);
  }

  /**
   * 주간 막대(O-59): end(기본 오늘)로 끝나는 7일, 옛날부터. 날마다 그날 시작한 묶음(옛 것부터 — 막대의 띠)과 버린 소리 수.
   * 정리는 부르지 않는다(저장된 제목만). q 가 있으면 7일 안 문장·저장된 정리 글에서 찾은 자리(hits, 200개까지). end 꼴이 틀리면 null
   */
  week(o: { end?: string | undefined; q?: string | undefined } = {}): WeekView | null {
    const t = this.now();
    const today = kstDate(t);
    if (o.end !== undefined && !isDay(o.end)) return null;
    const end = o.end ?? today;
    const from = addDays(end, -6);
    const minMs = t - this.keepDays * DAY_MS;
    const fromMs = dayStart(from);
    const toMs = dayStart(addDays(end, 1));
    const groups = this.groups(fromMs - DAY_MS, toMs + DAY_MS).filter((g) => {
      const s = Date.parse(g.startedAt);
      return s >= fromMs && s < toMs && s >= minMs;
    });
    const dateOf = (g: TalkGroup) => kstDate(Date.parse(g.startedAt));
    const days = Array.from({ length: 7 }, (_, i) => {
      const date = addDays(from, i);
      const talks = groups
        .filter((g) => dateOf(g) === date)
        .reverse()
        .map((g): WeekTalk => {
          const ins = this.s.summarizer.view(g).insights;
          return { id: g.id, startedAt: g.startedAt, endedAt: g.endedAt, source: sourceOf(g.deviceId), title: ins?.title?.trim() || null, kind: ins?.kind ?? null };
        });
      const d0 = Math.max(dayStart(date), minMs);
      const d1 = dayStart(addDays(date, 1));
      return { date, talks, discarded: d1 > d0 ? this.discardedBetween(d0, d1) : 0 };
    });
    const hits: WeekView["hits"] = [];
    const q = o.q?.trim().slice(0, MAX_QUERY) ?? "";
    if (q) {
      const byConv = new Map<number, TalkGroup>();
      for (const g of groups) for (const id of g.conversationIds) byConv.set(id, g);
      for (const s of this.s.repo.findSegments(new Date(fromMs - DAY_MS).toISOString(), new Date(toMs).toISOString(), q, MAX_WEEK_HITS * 2)) {
        const g = byConv.get(s.conversationId);
        if (g) hits.push({ talkId: g.id, date: dateOf(g), at: s.startAt, text: around(s.text, q) });
      }
      const lower = q.toLowerCase();
      for (const g of groups) {
        const v = this.s.summarizer.view(g);
        const line = insightsText(v.summary, v.insights)
          .split("\n")
          .find((x) => x.toLowerCase().includes(lower));
        if (line) hits.push({ talkId: g.id, date: dateOf(g), at: g.startedAt, text: around(line, q) });
      }
      hits.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : a.talkId - b.talkId));
    }
    return { from, to: end, minDate: kstDate(minMs), days, hits: hits.slice(0, MAX_WEEK_HITS) };
  }

  /** 첫 대화 번호로 묶음 찾기(앞뒤 하루를 같이 읽어 묶음을 다시 만든다) */
  private group(id: number): TalkGroup | null {
    const c = this.s.repo.getConversation(id);
    if (!c) return null;
    const at = Date.parse(c.startedAt);
    return this.groups(at - DAY_MS, at + 2 * DAY_MS).find((x) => x.id === id) ?? null;
  }

  /** 보관 기한 안에 시작한 묶음 전부(새 것부터) */
  private kept(t: number): TalkGroup[] {
    const minMs = t - this.keepDays * DAY_MS;
    return this.groups(minMs - DAY_MS, t + DAY_MS).filter((g) => Date.parse(g.startedAt) >= minMs);
  }

  private groups(from: number, to: number): TalkGroup[] {
    return groupTalks(this.s.repo.listConversations(new Date(from).toISOString(), new Date(to).toISOString(), MAX_CONVERSATIONS), this.now());
  }

  private cards(gs: TalkGroup[]): InsightTalk[] {
    const hints = this.s.repo.suggestionsForConversations(gs.flatMap((g) => g.conversationIds));
    const byConv = new Map<number, number>();
    for (const h of hints) if (h.conversationId !== null) byConv.set(h.conversationId, (byConv.get(h.conversationId) ?? 0) + 1);
    return gs.map((g) => {
      const c = this.card(g, this.s.summarizer.view(g), g.conversationIds.reduce((n, id) => n + (byConv.get(id) ?? 0), 0));
      if (c.summary || c.title) return c;
      const seg = g.conversationIds.length ? this.s.repo.listSegments(g.conversationIds[0]!).find((x) => x.text.trim()) : undefined;
      return { ...c, first: seg ? clip(seg.text.trim()) : null };
    });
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
      title: i?.title?.trim() || null,
      kind: i?.kind ?? null,
      source: sourceOf(g.deviceId),
      deviceId: g.deviceId,
    };
  }
}
