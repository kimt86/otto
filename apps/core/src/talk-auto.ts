// 대화가 끝나면 저절로 정리(research/2026-10-24-대화기록/계획.md R-D2): 화면이 안 불러도 끝난(done) 묶음마다 요약·항목을 한 번 만든다.
//   - 알아채기: 버스 g2.conversation_closed·g2.conversation_judged 를 받으면 10분(+15초) 뒤 다시 본다 — 묶음이 done 이 되는 때
//     (마지막 대화가 끝나고 10분 + 판단 끝, glance.ts groupTalks). 닫힘은 대화가 끝나고 2분 뒤라 그때 보면 늘 10분이 지나 있다.
//     그 사이 다음 대화가 이어지면 그 묶음은 live·settling 이라 안 부르고, 이어진 대화가 닫힐 때 다시 본다.
//   - 5분마다도 본다: 실패한 묶음의 30분 뒤 재시도(지금 규칙 그대로 — TalkSummarizer.view), 놓친 알림(재시작 등) 메우기.
//   - core 를 켤 때 한 번: 지난 24시간 안에 끝난 done 묶음 중 정리 없는 것.
//   - 부르기·거르기는 TalkSummarizer.request(…, "insights") 그대로 — 짧은 묶음(60자 미만)·버림만 있는 묶음(groupTalks 가 뺌)·두 번 실패는 안 부르고,
//     줄에 선 묶음·정리 있는 묶음은 다시 안 부른다(화면 요청과 같은 줄·같은 캐시라 함께 걸려도 모델은 한 번).
//   - 정리가 저장되면 TalkSummarizer onSaved → 버스 g2.talk_summarized { groupId }(main.ts).
import type { Repo, StoredEvent } from "./db/repo.ts";
import { GROUP_GAP_MS, groupTalks, type TalkSummarizer } from "./heard/day-view.ts";

const DAY_MS = 86_400_000;
/** 이만큼 안에 끝난 묶음만 저절로 정리(켤 때·5분마다) */
export const AUTO_WINDOW_MS = 24 * 3600_000;
/** 닫힘·판단 알림 뒤 다시 보기까지(묶음이 done 이 되는 10분 + 여유) */
export const AUTO_DELAY_MS = GROUP_GAP_MS + 15_000;
/** 주기 점검 */
export const AUTO_SWEEP_MS = 5 * 60_000;
/** 한 번에 읽는 대화 수(insights.ts 와 같음) */
const MAX_CONVERSATIONS = 5000;
const WATCH = new Set(["g2.conversation_closed", "g2.conversation_judged"]);

export interface TalkAutoDeps {
  repo: Repo;
  summarizer: Pick<TalkSummarizer, "request">;
  /** 닫힘·판단 알림(없으면 주기 점검만) */
  bus?: { subscribe(l: (e: StoredEvent) => void): () => void };
  log?: (m: string) => void;
  now?: () => number;
}

export class TalkAutoSummary {
  private readonly d: TalkAutoDeps;
  private readonly now: () => number;
  private readonly log: (m: string) => void;
  private readonly timers = new Set<ReturnType<typeof setTimeout>>();
  private sweep: ReturnType<typeof setInterval> | null = null;
  private unsubscribe: (() => void) | null = null;

  constructor(d: TalkAutoDeps) {
    this.d = d;
    this.now = d.now ?? Date.now;
    this.log = d.log ?? (() => {});
  }

  /** 알림 받기·5분 점검을 켜고, 지난 24시간의 정리 없는 done 묶음을 바로 줄에 세운다 — 세운 수 */
  start(): number {
    if (!this.unsubscribe && this.d.bus) {
      this.unsubscribe = this.d.bus.subscribe((e) => {
        if (WATCH.has(e.type)) this.later();
      });
    }
    if (!this.sweep) {
      this.sweep = setInterval(() => this.safe(""), AUTO_SWEEP_MS);
      this.sweep.unref?.();
    }
    return this.safe("켤 때 지난 24시간 "); // i18n-ignore — 로그 머리
  }

  stop(): void {
    this.unsubscribe?.();
    this.unsubscribe = null;
    if (this.sweep) clearInterval(this.sweep);
    this.sweep = null;
    for (const t of this.timers) clearTimeout(t);
    this.timers.clear();
  }

  /** 지금 done 이고 24시간 안에 끝난 묶음 중 정리가 필요한 것을 줄에 세운다 — 세운 수 */
  check(): number {
    const t = this.now();
    const convs = this.d.repo.listConversations(new Date(t - AUTO_WINDOW_MS - DAY_MS).toISOString(), new Date(t + DAY_MS).toISOString(), MAX_CONVERSATIONS);
    const done = groupTalks(convs, t).filter((g) => g.state === "done" && Date.parse(g.endedAt) >= t - AUTO_WINDOW_MS);
    return this.d.summarizer.request(done, "insights");
  }

  /** check + 기록, 실패해도 core 를 멈추지 않는다 */
  private safe(when: string): number {
    try {
      const n = this.check();
      if (n) this.log(`저절로 정리: ${when}묶음 ${n}개를 줄에 세움`);
      return n;
    } catch (e) {
      this.log(`저절로 정리 점검 실패: ${e instanceof Error ? e.message : String(e)}`);
      return 0;
    }
  }

  /** 알림 하나마다 10분 뒤 한 번(같은 묶음은 줄·캐시가 거름) */
  private later(): void {
    const h = setTimeout(() => {
      this.timers.delete(h);
      this.safe("");
    }, AUTO_DELAY_MS);
    h.unref?.();
    this.timers.add(h);
  }
}
