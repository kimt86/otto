// 리듬 스케줄러(U30): 30초마다(rhythm 모듈 background — OTTO_BACKGROUND=off 면 안 돎)
//  1) 브리핑·정리·주 중반 점검 시각이 지났고 그날 아직 안 냈으면 초안 제공자 → 알림 엔진(저녁 정리는 미뤄진 권유를 묶음)
//  2) 할 일 알림 시각(todos.remind_at)이 된 열린 할 일 → pre_event 알림 하나(ref 로 두 번 막음)
//  3) 조용 시간에 모아 둔 알림 중 때가 된 것 보내기
// 시계는 주입(시험이 고정). 시각·개수 값은 kv(notify/policy.ts) — 바꾸면 다음 tick 부터 따른다.
import type { Repo } from "../db/repo.ts";
import type { DraftProvider } from "./drafts.ts";
import type { NotificationEngine } from "./engine.ts";
import { firedKey, kstDay, readRhythm, rhythmAt, type RhythmKind } from "./policy.ts";

/** 예정 시각을 이만큼 넘겨 core 가 떴으면 그날 것은 내지 않는다(오후에 아침 브리핑이 오지 않게) */
export const RHYTHM_GRACE_MS = 3 * 3600_000;
/** 할 일 알림을 어디까지 거슬러 보나(core 가 꺼져 있던 동안 놓친 것) */
export const REMINDER_LOOKBACK_MS = 6 * 3600_000;
export const REMINDER_CHECKED_KEY = "notify.todo.checked_at";

export interface ReminderPort {
  reminders(fromIso: string, toIso: string): { id: number; title: string; remindAt: string | null; dueDate: string | null; dueTime: string | null }[];
}

export const RHYTHM_KINDS: RhythmKind[] = ["briefing", "midweek", "wrap"];

const TITLE: Record<RhythmKind, string> = { briefing: "아침 브리핑", wrap: "저녁 정리", midweek: "주 중반 점검" };

export class RhythmScheduler {
  private readonly repo: Repo;
  private readonly engine: NotificationEngine;
  private readonly todos: () => ReminderPort | undefined;
  private provider: DraftProvider;
  private readonly log: (m: string) => void;
  private running = false;
  /** 한 차례마다 더 돌릴 일(U32 일정 전 준비 등) — 알림을 만든 뒤 flush 전에 */
  private readonly tasks: { name: string; run: () => Promise<void> | void }[] = [];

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

  /** 한 차례. 겹쳐 부르면(앞 차례가 초안을 기다리는 중) 건너뛴다 */
  async tick(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      for (const k of RHYTHM_KINDS) await this.rhythm(k);
      await this.reminders();
      for (const t of this.tasks) {
        try {
          await t.run();
        } catch (e) {
          this.log(`${t.name} 실패: ${e instanceof Error ? e.message : String(e)}`);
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
    await this.fire(kind, day);
  }

  /** 리듬 알림 하나(시험·「바로 한 번」도 부른다) */
  async fire(kind: RhythmKind, day: string): Promise<void> {
    let draft;
    try {
      draft = this.provider.compose ? await this.provider.compose(kind, day) : await this.provider.draft(kind, day);
    } catch (e) {
      this.log(`${TITLE[kind]} 초안 실패: ${e instanceof Error ? e.message : String(e)}`);
      draft = null;
    }
    const deferred = kind === "wrap" ? this.engine.deferredFor(day) : [];
    if (!draft && !deferred.length) {
      if (kind !== "midweek") this.log(`${TITLE[kind]}: 초안 없음 — 알림 안 냄`);
      return;
    }
    const more = deferred.length ? ` 미뤄 둔 권유 ${deferred.length}개도 있어요.` : "";
    const r = await this.engine.notify({
      kind,
      title: draft?.title ?? TITLE[kind],
      body: `${draft?.body ?? ""}${more}`.trim(),
      ref: `rhythm:${kind}:${day}`,
      tag: `otto-${kind}`,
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
    for (const t of todos.reminders(new Date(from).toISOString(), new Date(to).toISOString())) {
      const due = [t.dueDate, t.dueTime].filter(Boolean).join(" ");
      const when = due ? ` · 마감 ${due}` : "";
      await this.engine.notify({ kind: "pre_event", title: `할 일 · ${t.title}`, body: `알림 시각이에요${when}.`, ref: `todo:${t.id}:${t.remindAt}`, tag: `todo-${t.id}`, url: "/#/today" });
    }
    this.repo.setKv(REMINDER_CHECKED_KEY, new Date(to).toISOString());
  }
}
