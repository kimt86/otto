// 리듬 스케줄러(U30): 30초마다(rhythm 모듈 background — OTTO_BACKGROUND=off 면 안 돎)
//  1) 브리핑·정리·주 중반 점검 시각이 지났고 그날 아직 안 냈으면 초안 제공자 → 알림 엔진(저녁 정리는 미뤄진 권유를 묶음)
//  2) 할 일 알림 시각(todos.remind_at)이 된 열린 할 일 → pre_event 알림 하나(ref 로 두 번 막음)
//  3) 조용 시간에 모아 둔 알림 중 때가 된 것 보내기
// 리듬 푸시에 싣는 것(addRider — 매일 질문 O-29): 정한 시각에 낼 때 탈 것의 글을 본문 맨 앞에 둔다(푸시를 따로 늘리지 않음).
// 리듬 초안이 없으면 탈 것이 준 알림을 혼자 보낸다.
// 시계는 주입(시험이 고정). 시각·개수 값은 kv(notify/policy.ts) — 바꾸면 다음 tick 부터 따른다.
import type { Repo } from "../db/repo.ts";
import { t } from "../i18n.ts";
import type { DraftProvider } from "./drafts.ts";
import type { NotificationEngine, NotifyInput } from "./engine.ts";
import { firedKey, kstDay, readRhythm, rhythmAt, type RhythmKind } from "./policy.ts";

/** 예정 시각을 이만큼 넘겨 core 가 떴으면 그날 것은 내지 않는다(오후에 아침 브리핑이 오지 않게) */
export const RHYTHM_GRACE_MS = 3 * 3600_000;
/** 할 일 알림을 어디까지 거슬러 보나(core 가 꺼져 있던 동안 놓친 것) */
export const REMINDER_LOOKBACK_MS = 6 * 3600_000;
export const REMINDER_CHECKED_KEY = "notify.todo.checked_at";

export interface ReminderPort {
  reminders(fromIso: string, toIso: string): { id: number; title: string; remindAt: string | null; dueDate: string | null; dueTime: string | null }[];
}

/** 리듬 푸시에 실을 글(lead), 리듬 초안이 없으면 혼자 보낼 알림(alone) */
export interface RideOut {
  lead: string;
  alone: NotifyInput;
}
export type RhythmRider = (kind: RhythmKind, day: string) => Promise<RideOut | null>;

export const RHYTHM_KINDS: RhythmKind[] = ["briefing", "midweek", "wrap"];

/** 리듬 알림 이름 — 주인 언어(O-51 ②-2a). getter 라 읽을 때마다 지금 언어 */
const TITLE: Record<RhythmKind, string> = {
  get briefing() {
    return t("coreNotify.rhythmBriefing");
  },
  get wrap() {
    return t("coreNotify.rhythmWrap");
  },
  get midweek() {
    return t("coreNotify.rhythmMidweek");
  },
};

export class RhythmScheduler {
  private readonly repo: Repo;
  private readonly engine: NotificationEngine;
  private readonly todos: () => ReminderPort | undefined;
  private provider: DraftProvider;
  private readonly log: (m: string) => void;
  private running = false;
  /** 한 차례마다 더 돌릴 일(U32 일정 전 준비 등) — 알림을 만든 뒤 flush 전에 */
  private readonly tasks: { name: string; run: () => Promise<void> | void }[] = [];
  /** 리듬 푸시에 싣는 것(매일 질문) */
  private readonly riders: { name: string; ride: RhythmRider }[] = [];

  constructor(d: { repo: Repo; engine: NotificationEngine; provider: DraftProvider; todos: () => ReminderPort | undefined; log?: (m: string) => void }) {
    this.repo = d.repo;
    this.engine = d.engine;
    this.provider = d.provider;
    this.todos = d.todos;
    this.log = d.log ?? (() => {});
  }

  get now(): number {
    return this.engine.now();
  }

  setProvider(p: DraftProvider): void {
    this.provider = p;
  }

  draftProvider(): DraftProvider {
    return this.provider;
  }

  /** 한 차례마다 돌릴 일을 더한다(뒤 단위 — 일정 전 준비). 실패는 로그만 */
  addTask(name: string, run: () => Promise<void> | void): void {
    this.tasks.push({ name, run });
  }

  /** 리듬 푸시(정한 시각)에 글을 싣는다. 실패는 로그만(리듬 푸시는 그대로 나간다) */
  addRider(name: string, ride: RhythmRider): void {
    this.riders.push({ name, ride });
  }

  /** 한 차례. 겹쳐 부르면(앞 차례가 초안을 기다리는 중) 건너뛴다 */
  async tick(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      for (const k of RHYTHM_KINDS) await this.rhythm(k);
      await this.reminders();
      for (const task of this.tasks) {
        try {
          await task.run();
        } catch (e) {
          this.log(`${task.name} 실패: ${e instanceof Error ? e.message : String(e)}`);
        }
      }
      await this.engine.flush();
    } finally {
      this.running = false;
    }
  }

  private async rhythm(kind: RhythmKind): Promise<void> {
    const now = this.now;
    const day = kstDay(now);
    const at = rhythmAt(kind, day, readRhythm(this.repo));
    if (at === null || now < at || now - at >= RHYTHM_GRACE_MS) return;
    if (this.repo.getKv(firedKey(kind)) === day) return;
    // 먼저 적는다 — 초안이 실패해도 30초마다 되풀이하지 않게(사용자는 띠에서 초안을 본다)
    this.repo.setKv(firedKey(kind), day);
    await this.fire(kind, day, { ride: true });
  }

  /** 리듬 알림 하나(시험·「바로 한 번」도 부른다). ride = 탈 것(매일 질문)을 싣는다 — 정한 시각에 낼 때만 */
  async fire(kind: RhythmKind, day: string, o: { ride?: boolean } = {}): Promise<void> {
    const rides: RideOut[] = [];
    if (o.ride) {
      for (const r of this.riders) {
        try {
          const got = await r.ride(kind, day);
          if (got) rides.push(got);
        } catch (e) {
          this.log(`${r.name} 싣기 실패: ${e instanceof Error ? e.message : String(e)}`);
        }
      }
    }
    let draft;
    try {
      draft = this.provider.compose ? await this.provider.compose(kind, day) : await this.provider.draft(kind, day);
    } catch (e) {
      this.log(`${TITLE[kind]} 초안 실패: ${e instanceof Error ? e.message : String(e)}`);
      draft = null;
    }
    const deferred = kind === "wrap" ? this.engine.deferredFor(day) : [];
    if (!draft && !deferred.length) {
      // 리듬 푸시가 없는 날: 탈 것만 혼자
      for (const x of rides) await this.engine.notify(x.alone);
      if (kind !== "midweek" && !rides.length) this.log(`${TITLE[kind]}: 초안 없음 — 알림 안 냄`);
      return;
    }
    const more = deferred.length ? t("coreNotify.deferredMore", { count: deferred.length }) : "";
    const lead = rides.map((x) => x.lead).join(" ");
    const r = await this.engine.notify({
      kind,
      title: draft?.title ?? TITLE[kind],
      // 실은 질문이 맨 앞(O-29 — 푸시 한 줄에서 먼저 보이게)
      body: [lead, `${draft?.body ?? ""}${more}`.trim()].filter(Boolean).join(" · "),
      ref: `rhythm:${kind}:${day}`,
      tag: `otto-${kind}`,
      ...(rides.length ? { url: "/#/today" } : {}),
    });
    if (deferred.length) this.engine.fold(deferred.map((n) => n.id), r.notification.id);
  }

  private async reminders(): Promise<void> {
    const todos = this.todos();
    if (!todos) return;
    const now = this.now;
    const last = Date.parse(this.repo.getKv(REMINDER_CHECKED_KEY) ?? "");
    const from = Math.max(Number.isFinite(last) ? last : now - 10 * 60_000, now - REMINDER_LOOKBACK_MS);
    const to = now + 1; // remind_at == now 도 넣는다([from, to))
    for (const x of todos.reminders(new Date(from).toISOString(), new Date(to).toISOString())) {
      const due = [x.dueDate, x.dueTime].filter(Boolean).join(" ");
      const when = due ? t("coreNotify.todoDue", { due }) : "";
      await this.engine.notify({ kind: "pre_event", title: t("coreNotify.todoTitle", { title: x.title }), body: t("coreNotify.todoBody", { when }), ref: `todo:${x.id}:${x.remindAt}`, tag: `todo-${x.id}`, url: "/#/today" });
    }
    this.repo.setKv(REMINDER_CHECKED_KEY, new Date(to).toISOString());
  }
}
