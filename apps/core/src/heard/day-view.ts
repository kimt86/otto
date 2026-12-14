// 들은 것 하루 보기에 쓰는 함수 모음(대화 묶음·묶음 요약 캐시·날짜).
// 모모 glance.ts·today.ts 에서 hint-recall(GROUP_GAP_MS)·talk-auto·insights·listen-tools 가 쓰는 부분만 뗀 것이다.
// 한눈에 일정·GlanceService·today 는 여기 없다 — glance 는 U35a 에서 다시 짜며 이 파일을 쓴다.
import type { ListenConversation, Repo } from "../db/repo.ts";
import { isModelFailureText } from "../agent/model-failure.ts";
import { cleanSummary, insightsPlan, isInstructionLeak, parseInsights, readInsights, summarySystem, type ChunkResult, type TalkInsights } from "../talk-insights.ts";
import { kstDate } from "../calendar-pick.ts";

export { kstDate };


/** 앞 대화가 끝나고 이만큼 안에 시작하면 같은 묶음(④ 버릴지 판단의 이웃 간격과 같음) */
export const GROUP_GAP_MS = 10 * 60_000;
/** 한눈에에 보이는 범위·개수 */
export const TALK_WINDOW_MS = 48 * 3600_000;
export const TALKS_SHOWN = 5;
/** 이보다 짧은 묶음은 요약하지 않는다("짧은 대화 · n문장") */
export const MIN_SUMMARY_CHARS = 60;
/** 실패하면 이만큼 뒤 다시, 이 횟수까지 */
export const RETRY_MS = 30 * 60_000;
export const MAX_ATTEMPTS = 2;

export type TalkState = "live" | "settling" | "done";
/**
 * ready 있음 · pending 줄에 섰거나 곧 섬(정리 중) · retry 한 번 실패, retryAt 에 다시(그동안은 안 부름)
 * short 짧아서 안 함 · failed 두 번 실패·모델 없음(손으로 "다시 정리"만) · none 묶음이 안 끝남
 */
export type SummaryState = "ready" | "pending" | "retry" | "short" | "failed" | "none";

export interface TalkGroup {
  /** 첫 대화 번호 */
  id: number;
  deviceId: string;
  startedAt: string;
  endedAt: string;
  conversationIds: number[];
  segments: number;
  chars: number;
  /** live 이어지는 중 · settling 정리 중(10분 안 됐거나 판단 전) · done 더 붙을 대화 없음 */
  state: TalkState;
}

/** 대화들을 묶음으로(버림 판단된 것은 뺀다). 새 묶음부터 */
export function groupTalks(convs: ListenConversation[], now: number): TalkGroup[] {
  const kept = convs.filter((c) => c.decision !== "discard").sort((a, b) => (a.deviceId < b.deviceId ? -1 : a.deviceId > b.deviceId ? 1 : a.startedAt < b.startedAt ? -1 : a.startedAt > b.startedAt ? 1 : a.id - b.id));
  const groups: { convs: ListenConversation[] }[] = [];
  let cur: ListenConversation[] = [];
  for (const c of kept) {
    const prev = cur.at(-1);
    if (prev && prev.deviceId === c.deviceId && Date.parse(c.startedAt) - Date.parse(prev.endedAt) <= GROUP_GAP_MS) cur.push(c);
    else {
      if (cur.length) groups.push({ convs: cur });
      cur = [c];
    }
  }
  if (cur.length) groups.push({ convs: cur });
  return groups
    .map(({ convs: cs }): TalkGroup => {
      const last = cs.at(-1)!;
      const endedAt = cs.reduce((m, c) => (c.endedAt > m ? c.endedAt : m), last.endedAt);
      const state: TalkState = cs.some((c) => c.status === "open")
        ? "live"
        : now - Date.parse(endedAt) < GROUP_GAP_MS || cs.some((c) => c.decision === null)
          ? "settling"
          : "done";
      return {
        id: cs[0]!.id,
        deviceId: cs[0]!.deviceId,
        startedAt: cs[0]!.startedAt,
        endedAt,
        conversationIds: cs.map((c) => c.id),
        segments: cs.reduce((n, c) => n + c.segments, 0),
        chars: cs.reduce((n, c) => n + c.chars, 0),
        state,
      };
    })
    .sort((a, b) => (a.startedAt < b.startedAt ? 1 : a.startedAt > b.startedAt ? -1 : 0));
}

/** 무엇이 보여서 부르나: 목록·한눈에는 요약, 대화 정리 상세는 항목 */
export type SummaryNeed = "summary" | "insights";

export interface TalkCacheView {
  summary: string | null;
  summaryState: SummaryState;
  insights: TalkInsights | null;
  insightsState: SummaryState;
  /** retry 일 때 다음에 저절로 다시 부르는 시각 */
  retryAt: string | null;
}

/**
 * 묶음 요약 + 정리 항목: 캐시를 읽고, 없는 것은 뒤에서 하나씩 모델에 묻는다(한 번에 둘 다).
 * v12 때 요약만 받은 묶음은 요약을 그대로 쓰고, 상세(항목)가 보일 때만 한 번 더 부른다.
 */
export class TalkSummarizer {
  private readonly repo: Repo;
  private readonly ask: ((system: string, prompt: string) => Promise<string>) | null;
  private readonly model: string;
  private readonly log: (m: string) => void;
  private readonly now: () => number;
  private readonly onSaved: (groupId: number) => void;
  private readonly surroundings: ((from: string, to: string) => string | null) | null;
  /** 정리 지시(summarySystem — 주인 이름·신상은 설정에서) */
  private readonly system: string;
  private readonly queued = new Set<number>();
  private chain: Promise<unknown> = Promise.resolve();

  /** onSaved: 받은 정리를 저장한 뒤(main 이 버스 g2.talk_summarized 로 낸다) */
  constructor(deps: {
    repo: Repo;
    ask: ((system: string, prompt: string) => Promise<string>) | null;
    model: string;
    log?: (m: string) => void;
    now?: () => number;
    onSaved?: (groupId: number) => void;
    /** 그 시간의 소리 분류·머문 곳·찾은 노래 몇 줄(G2Service.surroundings) — 있으면 「어디서·어떤 상황」 한 줄(scene)도 받는다 */
    surroundings?: (from: string, to: string) => string | null;
    /** 안경 주인을 부르는 이름(cfg.ownerName — OTTO_OWNER_NAME). 없으면 「사용자」 */
    ownerName?: string;
    /** 주인 신상 한두 문장(cfg.ownerProfile — OTTO_OWNER_PROFILE). 비면 지시에 넣지 않는다 */
    ownerProfile?: string;
  }) {
    this.system = summarySystem(deps.ownerName, deps.ownerProfile);
    this.repo = deps.repo;
    this.ask = deps.ask;
    this.model = deps.model;
    this.log = deps.log ?? (() => {});
    this.now = deps.now ?? Date.now;
    this.onSaved = deps.onSaved ?? (() => {});
    this.surroundings = deps.surroundings ?? null;
  }

  /**
   * 지금 캐시 상태(부르지 않음). 요약·항목은 읽을 때도 거른다(옛 요약에 섞인 규칙 문장·불확실한 항목).
   * 실패한 묶음은 30분 기다리는 동안 pending 이 아니라 retry — 화면이 "정리 중"을 띄우고 기다리지 않게.
   */
  view(g: TalkGroup): TalkCacheView {
    if (g.state !== "done") return { summary: null, summaryState: "none", insights: null, insightsState: "none", retryAt: null };
    if (g.chars < MIN_SUMMARY_CHARS) return { summary: null, summaryState: "short", insights: null, insightsState: "short", retryAt: null };
    const c = this.repo.getTalkSummary(g.id);
    const same = !!c && c.lastConversationId === g.conversationIds.at(-1);
    const summary = same && c.summary ? cleanSummary(c.summary) || null : null;
    const insights = same ? readInsights(c.insights) : null;
    const queued = this.queued.has(g.id);
    // 요약부터 두 번 실패했으면 둘 다 그만 — 거른 뒤 빈 요약(한도 글 등)도 실패로 센다(30분마다 다시 부르지 않고 「다시 정리」로)
    const gaveUp = same && !summary && c.attempts >= MAX_ATTEMPTS;
    const next = same ? Date.parse(c.updatedAt) + RETRY_MS : 0;
    const waiting = same && this.now() < next;
    const state = (have: boolean, failedBefore: boolean, gaveUpThis: boolean): SummaryState =>
      have ? "ready" : queued ? "pending" : gaveUpThis || !this.ask ? "failed" : failedBefore && waiting ? "retry" : "pending";
    const summaryState = state(!!summary, same && c.attempts > 0, gaveUp);
    const insightsState = state(!!insights, same && c.insightsAttempts > 0, gaveUp || (same && c.insightsAttempts >= MAX_ATTEMPTS));
    return {
      summary,
      summaryState,
      insights,
      insightsState,
      retryAt: summaryState === "retry" || insightsState === "retry" ? new Date(next).toISOString() : null,
    };
  }

  /** 보일 묶음 중 요약(또는 항목)이 필요한 것을 줄에 세운다(기다리지 않음). 세운 것 수 */
  request(groups: TalkGroup[], need: SummaryNeed = "summary"): number {
    let n = 0;
    for (const g of groups) {
      const v = this.view(g);
      // 한 번 실패한 묶음은 30분 동안 retry(view) — 그동안 안 부른다
      if ((need === "summary" ? v.summaryState : v.insightsState) !== "pending" || this.queued.has(g.id)) continue;
      void this.enqueue(g);
      n++;
    }
    return n;
  }

  /**
   * "다시 정리"(사용자가 누름): 실패(retry·failed)했거나 정리할 것이 없다고 나온 묶음을 바로 줄에 세운다 — 30분·두 번 제한 없이.
   * 항목이 이미 있는 묶음은 안 함(같은 묶음을 또 부르지 않게). 세웠으면 true
   */
  retry(g: TalkGroup): boolean {
    if (!this.canRetry(g, this.view(g))) return false;
    void this.enqueue(g);
    return true;
  }

  /** "다시 정리"를 띄울 수 있나(retry 와 같은 조건) */
  canRetry(g: TalkGroup, v: TalkCacheView): boolean {
    if (!this.ask || this.queued.has(g.id)) return false;
    const i = v.insights;
    const empty = !!i && i.points.length + i.decisions.length + i.todos.length + i.questions.length === 0;
    const failed = (s: SummaryState) => s === "retry" || s === "failed";
    return failed(v.summaryState) || failed(v.insightsState) || empty;
  }

  /** 다시 만들기(옛 요약에 규칙 문장이 섞인 것 — pnpm insights:regen): 캐시가 있어도 한 번 더 부르고 끝날 때까지 기다린다 */
  async regenerate(g: TalkGroup): Promise<TalkCacheView> {
    if (!this.ask) throw new Error("모델 없음(CLAUDE_CODE_OAUTH_TOKEN)"); // i18n-ignore — 서버 기록(정리 실패 로그)
    if (g.state !== "done") throw new Error(`묶음 ${g.id} 이 아직 안 끝남`); // i18n-ignore — 서버 기록(정리 실패 로그)
    await (this.queued.has(g.id) ? this.idle() : this.enqueue(g));
    return this.view(g);
  }

  private enqueue(g: TalkGroup): Promise<void> {
    this.queued.add(g.id);
    const run = this.chain.then(() => this.once(g)).finally(() => this.queued.delete(g.id));
    this.chain = run.catch(() => {});
    return run;
  }

  /** 줄에 선 것이 다 끝날 때까지(시험용) */
  idle(): Promise<void> {
    return this.chain.then(() => {});
  }

  private async once(g: TalkGroup): Promise<void> {
    if (!this.ask) return;
    const segs = g.conversationIds.flatMap((id) => this.repo.listSegments(id));
    let ctx: string | null = null;
    try {
      ctx = this.surroundings?.(g.startedAt, g.endedAt) ?? null;
    } catch (e) {
      this.log(`대화 묶음 ${g.id} 둘레 읽기 실패: ${e instanceof Error ? e.message : String(e)}`);
    }
    const plan = insightsPlan(segs, kstDate(Date.parse(g.startedAt)), ctx);
    const raw = this.ask;
    // 답 전체가 한도·인증 실패 글이면 이번 시도는 실패(요약으로 저장하지 않고 30분 뒤·「다시 정리」로 다시) — askOnce 가 is_error 를 못 본 경우까지
    const ask = async (system: string, prompt: string) => {
      const t = await raw(system, prompt);
      if (isModelFailureText(t)) throw new Error(`모델 실패 글: ${t.replace(/\s+/g, " ").trim().slice(0, 120)}`); // i18n-ignore — 서버 기록(정리 실패 로그)
      return t;
    };
    const t0 = this.now();
    let summary: string | null = null;
    let insights: TalkInsights | null = null;
    let ok = false;
    try {
      if (plan.kind === "single") ({ summary, insights } = parseInsights(await ask(this.system, plan.prompt), plan.refs, plan.truncated));
      else {
        // 긴 묶음: 조각마다 차례로 묻고(가운데를 버리지 않음), 조각 정리들을 합쳐 한 번 더. 하나라도 실패하면 이번 시도 전체가 실패(30분 뒤 다시)
        const parts: ChunkResult[] = [];
        for (const c of plan.chunks) parts.push({ chunk: c, ...parseInsights(await ask(this.system, c.prompt), c.refs) });
        if (parts.every((p) => !p.summary && !p.insights)) throw new Error("조각 정리가 모두 빈 답"); // i18n-ignore — 서버 기록(정리 실패 로그)
        ({ summary, insights } = parseInsights(await ask(this.system, plan.mergePrompt(parts)), plan.refs, false));
      }
      if (!summary && !insights) throw new Error("빈 답"); // i18n-ignore — 서버 기록(정리 실패 로그)
      ok = true;
      const n = insights ? insights.points.length + insights.decisions.length + insights.todos.length + insights.questions.length : 0;
      const how = plan.kind === "chunks" ? `(조각 ${plan.chunks.length}개 + 합치기)` : plan.truncated ? "(가운데 생략)" : ""; // i18n-ignore — 서버 기록(정리 실패 로그)
      this.log(`대화 묶음 ${g.id} 정리: ${g.chars}자 → 요약 ${summary?.length ?? 0}자·항목 ${insights ? n : "못 읽음"}${how}, ${((this.now() - t0) / 1000).toFixed(1)}초`);
    } catch (e) {
      this.log(`대화 묶음 ${g.id} 정리 실패: ${e instanceof Error ? e.message : String(e)}`);
    }
    const last = g.conversationIds.at(-1)!;
    const before = this.repo.getTalkSummary(g.id);
    if (before && before.lastConversationId === last) {
      // 다시 만든 정리: 같은 글의 할 일엔 올린 승인 번호를 잇는다
      const old = readInsights(before.insights)?.todos ?? [];
      for (const t of insights?.todos ?? []) {
        const id = old.find((x) => x.approvalId && x.text === t.text)?.approvalId;
        if (id) t.approvalId = id;
      }
      // 이번에 요약을 못 받아도 규칙 문장이 섞인 옛 요약은 그대로 두지 않는다(그 문장만 뺀 것으로)
      if (!summary && before.summary && isInstructionLeak(before.summary)) summary = cleanSummary(before.summary) || null;
    }
    this.repo.saveTalkSummary(
      { firstConversationId: g.id, lastConversationId: last, startedAt: g.startedAt, endedAt: g.endedAt, summary, model: this.model, insights: insights && JSON.stringify(insights) },
      new Date(this.now()).toISOString(),
    );
    // 받은 정리가 저장됐을 때만 알린다(실패해 시도 수만 센 것은 안 알림) — 화면 요청·저절로 정리·다시 정리 모두
    if (ok) this.onSaved(g.id);
  }
}

// ── 한 장 ─────────────────────────────

export interface GlanceTalk extends Omit<TalkGroup, "conversationIds" | "deviceId"> {
  conversations: number;
  summary: string | null;
  summaryState: SummaryState;
}
