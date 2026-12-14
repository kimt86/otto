// 오늘 — 「오늘호」(#/today, docs/design.md §5.1·§6-2·§6-3). 매일 아침 나 한 사람을 위해 발행되는 조용한 잡지의 첫 장.
// 위 → 아래: 제호(365 눈금) → 리드(아침판·저녁판) → 사다리 줄 → 하루 줄(일정 + 할 일 한 시간축, 지금 선) → 후보 → 작업실 소식.
// 넓은 본문 단(≥760px)이면 두 단: 왼 「하루」(리드·하루 줄·후보) + 오른 「사다리·작업실」.
// 저녁 정리 판이면 지면이 종이 → 먹지로 넘어간다(turn). 테마를 손으로 정했으면 색은 두고 label·리드만 바뀐다.
// 몸(TodayBody)은 상태 없는 부품(시험은 정적 그림), 단추 일은 todayActions(시험은 가짜 API 로 부른다).
// 자료: today-api.ts(한 장) · todos-api.ts(할 일) · candidates-api.ts(후보). 계산: today-model.ts·todo-model.ts.
import { localHm } from "@otto/shared/tz";
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { api as coreApi } from "../api.ts";
import { candidateActions, type CandidateActions } from "../candidates/candidate-box.tsx";
import { candidatesApi, type Candidate, type CandidatesApi } from "../candidates/candidates-api.ts";
import { Button, Lead, Masthead, OttoDot, Receipt, SlotLine, WordLinks, MOTION, prefersReducedMotion } from "../design/index.ts";
import { language, t as tr, useT } from "../i18n.ts";
import { liveRefresh, TODAY_LIVE, type LiveOptions, type LiveRefresh } from "../live-data.ts";
import { fillLine, showDeskReceipt, type DeskReceiptOpen } from "../shell/line-events.ts";
import { DailyCard } from "./daily-card.tsx";
import { monthDay } from "./dates.ts";
import { FoldedDay, foldDay, useDayFold } from "./day-fold.tsx";
import { DayLine, emptyDayUi, type DayActions, type DayUi } from "./day-line.tsx";
import { LadderLine, type ReachNote } from "./ladder-line.tsx";
import { todayApi, type BriefingKind, type Level, type TodayApi, type TodayStrip, type TodayTodo, type TodayView } from "./today-api.ts";
import {
  candidateLine,
  editionLabel,
  goalOf,
  keepDoneInPlace,
  kstDate,
  leadSentences,
  mastheadOf,
  monthStarts,
  nextDay,
  planEmpty,
  reviewLinks,
  stripSwapTarget,
  todoBefore,
  withoutCandidates,
  withSuggestions,
} from "./today-model.ts";
import { withCreated, withDone, withUpdated, upcomingOf } from "./todo-model.ts";
import { todosApi, type TodosApi, type TodoSuggestion } from "./todos-api.ts";
import { WorkshopNews } from "./workshop-news.tsx";
import "./today.css";

/** 오늘 화면을 다시 받는 간격 */
export const TODAY_REFRESH_MS = 60_000;
/** 지금 선을 옮기는 간격 */
const TICK_MS = 30_000;

// ── 화면 상태 ─────────────────────────────

export interface TodayUi {
  day: DayUi;
  /** 펼친 사다리 층 */
  level: Level | null;
  /** 닿음 한 줄 */
  reach: ReachNote | null;
  /** 후보 펼침·받은 후보(받는 중 null)·누르는 중 */
  candOpen: boolean;
  cands: Candidate[] | null;
  candBusy: number | null;
  quietOpen: boolean;
  /** 「내일부터」 펼침·받은 목록 */
  upOpen: boolean;
  upcoming: { id: number; title: string; dueDate: string | null; dueTime: string | null }[] | null;
  upcomingCount: number | null;
  /** 제자리 영수증 — 데스크가 없을 때만(시험 등). 데스크가 있으면 늘 null 이고 영수증은 데스크 윗단 한 자리에 뜬다 */
  receipt: { key: number; what: string; where?: string; undo?: () => void; fail?: boolean } | null;
}

export const emptyUi = (): TodayUi => ({
  day: emptyDayUi(),
  level: null,
  reach: null,
  candOpen: false,
  cands: null,
  candBusy: null,
  quietOpen: false,
  upOpen: false,
  upcoming: null,
  upcomingCount: null,
  receipt: null,
});

// ── 영수증 ─────────────────────────────

/** 오늘 화면 영수증이 데스크에 머무는 시간(§5.1 — 본문을 덜 가리게 4초) */
export const RECEIPT_TTL_MS = 4000;
/** 「어디」에 붙은 목표 글은 이만큼까지(「끝냄」「내일로」 같은 앞말은 늘 다 보인다) */
const GOAL_MAX = 12;
/** 앞에서부터 n 자(넘치면 끝을 「…」로) */
const clip = (s: string, n: number): string => {
  const c = [...s];
  return c.length > n ? `${c.slice(0, Math.max(1, n - 1)).join("").trimEnd()}…` : s;
};

/**
 * 데스크 영수증 두 토막 「무엇」「어디」. OTTO 줄 영수증과 같은 위계로 그리도록 나눠 넘긴다.
 * 제목 말줄임은 데스크가 실제 폭으로 한다(제목만 ellipsis, 「어디」는 다 보임) — 여기서 글자 수로 자르지 않는다.
 * 「어디」가 목표 글을 품으면(「끝냄 ↑ 목표」) 목표 글만 12자쯤으로 줄인다.
 */
export function receiptLine(what: string, where?: string): { what: string; where?: string } {
  const t = what.trim();
  if (!where?.trim()) return { what: t };
  const m = /^(.*↑ )(.+?)(에 묶었어요)?$/.exec(where.trim());
  return { what: t, where: m ? `${m[1]}${clip(m[2]!, GOAL_MAX)}${m[3] ?? ""}` : where.trim() };
}

// ── 단추 일(시험이 가짜 API 로 부른다) ─────────────────────────────

export interface TodayActions extends DayActions {
  accept(key: string): Promise<void>;
  acceptAll(): Promise<void>;
  bulk(ids: number[], action: "accept" | "drop"): Promise<void>;
  swap(): void;
  level(l: Level): void;
  quiet(): void;
  cands(): void;
  upcoming(): void;
  /** 「밀린 것 N」: 하루 줄의 밀린 것 묶음을 펼치고 그 자리로 가서 인주 물로 표시 */
  late(): void;
  cand: CandidateActions;
  closeReceipt(): void;
  reload(): void;
}

type ViewFn = (f: (v: TodayView) => TodayView) => void;
type UiFn = (f: (u: TodayUi) => TodayUi) => void;

export interface TodayDeps {
  today: Pick<TodayApi, "acceptSuggestion" | "bulkCandidates">;
  todos: Pick<TodosApi, "create" | "update" | "done" | "reopen" | "link" | "suggest" | "open">;
  candidates: Pick<CandidatesApi, "pending" | "accept" | "drop">;
}

export const defaultDeps: TodayDeps = { today: todayApi, todos: todosApi, candidates: candidatesApi };

/** 끝낸 줄 기억을 지운다(되살림·실패) */
const forget = (x: DayUi, id: number): DayUi => {
  const { [id]: _done, ...done } = x.done;
  const { [id]: _after, ...after } = x.after;
  return { ...x, done, after };
};

export function todayActions(
  d: TodayDeps,
  o: {
    view: ViewFn;
    ui: UiFn;
    /** 지금 받아 둔 한 장(없으면 null) */
    get: () => TodayView | null;
    /** 다시 받기. 끝나면 get() 이 새 한 장을 돌려준다 */
    reload: () => Promise<void> | void;
    swap?: (k: BriefingKind | null) => void;
    onError: (e: unknown) => void;
    /** 끝낸 할 일이 목표에 닿으면 — 인주 점이 그 층으로 land(화면만) */
    land?: (todoId: number, level: Level) => Promise<void> | void;
    /** 데스크 윗단 영수증(OTTO 줄 영수증과 같은 한 자리). 받았으면 true — 없거나 false 면 제자리에 그린다 */
    desk?: (r: DeskReceiptOpen) => boolean;
  },
): TodayActions {
  let rk = 0;
  // 끝낸 줄의 바로 앞 할 일(ui.day.after 와 같은 값) — 되살릴 때 받은 목록에서 그 자리에 다시 넣으려고 바로 읽는다
  const anchors = new Map<number, number | null>();
  const day = (f: (x: DayUi) => DayUi) => o.ui((u) => ({ ...u, day: f(u.day) }));
  const receipt = (r: Omit<NonNullable<TodayUi["receipt"]>, "key">) => {
    const sent = o.desk?.({ ...receiptLine(r.what, r.where), ttl: RECEIPT_TTL_MS, ...(r.fail ? { fail: true } : {}), ...(r.undo ? { onUndo: r.undo } : {}) });
    o.ui((u) => ({ ...u, receipt: sent ? null : { key: ++rk, ...r } }));
  };
  const fail = (e: unknown) => o.onError(e);
  const date = () => o.get()?.date ?? kstDate();

  const self: TodayActions = {
    async accept(key) {
      const s = o.get()?.strip;
      if (!s) return;
      try {
        const r = await d.today.acceptSuggestion(s.id, key);
        o.view((v) => withSuggestions(v, r.briefing.suggestions));
        day((x) => ({ ...x, fresh: [...x.fresh, r.todo.id] }));
        receipt({ what: r.todo.title, where: tr("today.rcAddedToday") });
        o.reload();
      } catch (e) {
        fail(e);
      }
    },
    async acceptAll() {
      const s = o.get()?.strip;
      if (!s) return;
      for (const x of s.suggestions) if (!x.todoId) await self.accept(x.key);
    },
    async bulk(ids, action) {
      if (!ids.length) return;
      try {
        const r = await d.today.bulkCandidates(ids, action);
        o.view((v) => withoutCandidates(v, r.results.filter((x) => x.ok).map((x) => x.id), r.pending));
        receipt({ what: candidateLine(ids.length) ?? "", where: action === "accept" ? tr("today.rcAdded") : tr("today.rcDropped") });
        o.reload();
      } catch (e) {
        fail(e);
      }
    },
    swap() {
      const s = o.get()?.strip;
      if (s) o.swap?.(stripSwapTarget(s));
    },
    level(l) {
      o.ui((u) => ({ ...u, level: u.level === l ? null : l }));
    },
    quiet() {
      o.ui((u) => ({ ...u, quietOpen: !u.quietOpen }));
    },
    cands() {
      let opening = false;
      o.ui((u) => {
        opening = !u.candOpen;
        return { ...u, candOpen: !u.candOpen };
      });
      if (opening)
        d.candidates
          .pending()
          .then((r) => {
            o.ui((u) => ({ ...u, cands: r.candidates }));
            o.view((v) => (v.ladder ? { ...v, ladder: { ...v.ladder, candidates: r.pending } } : v));
          })
          .catch(fail);
    },
    upcoming() {
      o.ui((u) => ({ ...u, upOpen: !u.upOpen }));
    },
    late() {
      const ids = (o.get()?.ladder?.todos ?? []).filter((t) => t.overdue).map((t) => t.id);
      day((x) => ({ ...x, lateOpen: true, fresh: [...x.fresh, ...ids] }));
      if (typeof document === "undefined") return;
      requestAnimationFrame(() =>
        document.querySelector("[data-group=late]")?.scrollIntoView({ block: "start", behavior: prefersReducedMotion() ? "auto" : "smooth" }),
      );
    },
    cand: candidateActions(d.candidates, {
      onDecided: (c, todo) => {
        o.ui((u) => ({ ...u, cands: (u.cands ?? []).filter((x) => x.id !== c.id) }));
        o.view((v) => withoutCandidates(v, [c.id], Math.max(0, (v.ladder?.candidates ?? 1) - 1)));
        receipt({ what: c.text, where: todo ? tr("today.rcAddedToday") : tr("today.rcDropped") });
        if (todo) {
          day((x) => ({ ...x, fresh: [...x.fresh, todo.id] }));
          o.reload();
        }
      },
      onError: fail,
      busy: (id) => o.ui((u) => ({ ...u, candBusy: id })),
    }),
    closeReceipt() {
      o.ui((u) => ({ ...u, receipt: null }));
    },
    reload: () => o.reload(),

    // ── 하루 줄 ──
    async done(t: TodayTodo) {
      let skip = false;
      day((x) => {
        skip = x.busy === t.id || !!x.done[t.id];
        if (skip) return x;
        // 끝낸 줄이 그어진 채 제자리에 남게 지금 보이는 차례에서 바로 앞 할 일을 기억한다
        const after = todoBefore(keepDoneInPlace(o.get()?.ladder?.todos ?? [], x.done, x.after), t.id);
        anchors.set(t.id, after);
        return { ...x, busy: t.id, done: { ...x.done, [t.id]: t }, after: { ...x.after, [t.id]: after }, open: x.open === t.id ? null : x.open };
      });
      if (skip) return;
      const before = o.get();
      const hit = before?.ladder ? goalOf(before.ladder.levels, t.goalId) : null;
      try {
        const r = await d.todos.done(t.id);
        o.view((v) => withDone(v, t.id, r.next));
        if (hit) {
          // 진행값은 화면에서 셈하지 않는다 — 다시 받은 core 셈이 올랐을 때만 닿음을 그린다(기록으로 세는 목표는 할 일 끝냄으로 오르지 않는다)
          await o.reload();
          const now = o.get();
          const after = now?.ladder ? goalOf(now.ladder.levels, t.goalId) : null;
          const old = hit.goal.progress;
          if (after && after.goal.progress !== old) {
            const reach = { key: t.id, level: hit.level.level, goalId: hit.goal.id, goalText: hit.goal.text, from: old, landed: false };
            o.ui((u) => ({ ...u, reach }));
            // 인주 점이 닿음 한 줄의 숫자에 앉은 뒤 숫자가 굴러 오른다
            await o.land?.(t.id, hit.level.level);
            o.ui((u) => (u.reach?.key === t.id ? { ...u, reach: { ...u.reach, landed: true } } : u));
          }
        }
        receipt({ what: t.title, where: hit ? tr("today.rcDoneGoal", { goal: hit.goal.text }) : tr("today.todoDone"), undo: () => void self.undo(t.id) });
        if (!hit) void o.reload();
      } catch (e) {
        day((x) => forget(x, t.id));
        fail(e);
      } finally {
        day((x) => ({ ...x, busy: x.busy === t.id ? null : x.busy }));
      }
    },
    async undo(id) {
      try {
        const r = await d.todos.reopen(id);
        // 되살린 줄도 그어졌던 그 자리에 선만 지워진 채 남는다(맨 뒤로 튀지 않게)
        const at = anchors.get(id) ?? null;
        anchors.delete(id);
        day((x) => forget(x, id));
        o.view((v) => {
          const w = withUpdated(v, r.todo);
          const back = w.ladder?.todos.find((x) => x.id === id);
          if (!w.ladder || !back) return w;
          const rest = w.ladder.todos.filter((x) => x.id !== id);
          return { ...w, ladder: { ...w.ladder, todos: keepDoneInPlace(rest, { [id]: back }, { [id]: at }) } };
        });
        o.ui((u) => ({ ...u, receipt: null, reach: u.reach?.key === id ? null : u.reach }));
        o.reload();
      } catch (e) {
        fail(e);
      }
    },
    tomorrow(t) {
      return self.setDate(t, nextDay(date()));
    },
    async setDate(t, to) {
      try {
        const r = await d.todos.update(t.id, { dueDate: to });
        o.view((v) => withUpdated(v, r.todo));
        day((x) => ({ ...x, dating: null, open: r.todo.dueDate && r.todo.dueDate > date() ? null : x.open }));
        receipt({
          what: t.title,
          where: to === nextDay(date()) ? tr("today.toTomorrow") : tr("today.rcMovedTo", { date: monthDay(Number(to.slice(5, 7)), Number(to.slice(8, 10))) }),
          // 되돌리기 = 옮기기 전 날짜로(날짜가 없던 할 일은 다시 없음으로)
          undo: () =>
            void d.todos
              .update(t.id, { dueDate: t.dueDate })
              .then((b) => {
                o.view((v) => withUpdated(v, b.todo));
                self.closeReceipt();
                o.reload();
              })
              .catch(fail),
        });
        o.reload();
      } catch (e) {
        fail(e);
      }
    },
    open(id) {
      day((x) => ({ ...x, open: id, dating: null, reach: null }));
    },
    dating(id) {
      day((x) => ({ ...x, dating: id }));
    },
    reach(t) {
      let closing = false;
      day((x) => {
        closing = x.reach?.id === t.id;
        return { ...x, reach: closing ? null : { id: t.id, items: t.goalId ? [] : null } };
      });
      if (closing || t.goalId) return;
      d.todos
        .suggest(t.id)
        .then((r) => day((x) => (x.reach?.id === t.id ? { ...x, reach: { id: t.id, items: r.goals.slice(0, 1) } } : x)))
        .catch(() => day((x) => (x.reach?.id === t.id ? { ...x, reach: { id: t.id, items: [] } } : x)));
    },
    async link(t, s: TodoSuggestion) {
      try {
        const r = await d.todos.link(t.id, s.kind === "goal" ? { goalId: s.id } : { projectId: s.id });
        o.view((v) => withUpdated(v, r.todo));
        day((x) => ({ ...x, reach: { id: t.id, items: [] } }));
        receipt({ what: t.title, where: tr("today.rcLinked", { text: s.text }) });
        o.reload();
      } catch (e) {
        fail(e);
      }
    },
    adding(on) {
      day((x) => ({ ...x, adding: on }));
    },
    allAnytime() {
      day((x) => ({ ...x, allAnytime: true }));
    },
    lateOpen() {
      day((x) => ({ ...x, lateOpen: !x.lateOpen }));
    },
    async add(raw) {
      const title = raw.replace(/\s+/g, " ").trim().slice(0, 300);
      if (!title) return false;
      day((x) => ({ ...x, busy: "add" }));
      try {
        const r = await d.todos.create(title);
        o.view((v) => withCreated(v, r.todo));
        day((x) => ({ ...x, fresh: [...x.fresh, r.todo.id] }));
        o.reload();
        return true;
      } catch (e) {
        fail(e);
        return false;
      } finally {
        day((x) => ({ ...x, busy: null }));
      }
    },
  };
  return self;
}

// ── 그리기 ─────────────────────────────

/** 365 눈금: 지난 날 먹 · 오늘 인주 점 · 남은 날 괘선. 달 첫날마다 가는 마디 */
export function YearRule({ date }: { date: string }) {
  const t = useT();
  const m = mastheadOf(date);
  const past = ((m.dayOfYear - 0.5) / m.daysInYear) * 100;
  return (
    <div className="today-year" role="img" aria-label={t("today.yearLabel", { y: m.year, total: m.daysInYear, n: m.dayOfYear })} style={{ "--past": `${past}%` } as CSSProperties}>
      <span className="today-year__rest" />
      <span className="today-year__past" />
      {monthStarts(m.year).map((d, i) => (
        <i key={i} className={`today-year__month${d < m.dayOfYear ? " is-past" : ""}`} style={{ left: `${(d / m.daysInYear) * 100}%` }} />
      ))}
      <span className="today-year__today" />
      <span className="today-year__left t-caption">{t("today.daysLeft", { count: m.daysInYear - m.dayOfYear })}</span>
    </div>
  );
}

function MorningLead({ s, time, act }: { s: TodayStrip; time: string | null; act: TodayActions }) {
  const t = useT();
  const lines = leadSentences(s.body);
  const open = s.suggestions.filter((x) => !x.todoId);
  return (
    <section className="today-lead" data-part="lead" data-edition="morning">
      <button type="button" className="today-lead__edition t-label" onClick={act.swap} aria-label={t("today.peekEvening")}>
        {editionLabel("morning", time)}
        <span className="today-lead__peek">{t("today.peekEvening")}</span>
      </button>
      {lines.length > 0 && <Lead>{[lines[0], lines.slice(1).join(" ")]}</Lead>}
      {open.length > 0 && (
        <div className="today-lead__suggest" data-group="suggest">
          <ul className="today-lead__offers">
            {open.slice(0, 3).map((x) => (
              <li key={x.key}>
                <button type="button" className="today-offer" data-suggest={x.key} onClick={() => void act.accept(x.key)}>
                  <span className="today-offer__ring" aria-hidden="true" />
                  <span className="t-body">{x.title}</span>
                </button>
              </li>
            ))}
          </ul>
          <WordLinks
            items={[{ label: open.length > 1 ? (open.length === 2 ? t("today.acceptTwo") : t("today.acceptThree")) : t("today.acceptOne"), seal: true, onClick: () => void act.acceptAll() }]}
          />
        </div>
      )}
    </section>
  );
}

// i18n-ignore — 한국어 고유어 수(「세 가지」). 영어는 eveningLetter 가 today.thingCount 로
const NATIVE = ["", "한", "두", "세", "네", "다섯", "여섯", "일곱", "여덟", "아홉"];
/** 「가지」 앞 수: 1~99 는 고유어(한·두·…·열두·스무·서른…), 그 위는 숫자 */
export function nativeCount(n: number): string {
  if (n < 1 || n > 99 || !Number.isInteger(n)) return String(n);
  // i18n-ignore
  const TENS = ["", "열", "스물", "서른", "마흔", "쉰", "예순", "일흔", "여든", "아흔"];
  const t = Math.floor(n / 10);
  const o = n % 10;
  if (t === 2 && o === 0) return "스무"; // i18n-ignore
  return `${TENS[t]}${NATIVE[o]}`;
}

/** 저녁판 리드 — 규칙으로 쓴 셈 나열(「끝낸 일 2개 — …」) 대신 화면이 편지처럼 세 문장 안으로 쓴다.
 *  0 은 말하지 않는다: 닿은 일이 없으면 「목표에 닿은 일은 없었고」, 남은 일이 없으면 그 문장을 뺀다. 후보·빈 기록은 아래 줄이 따로 말한다. */
export function eveningLetter(o: { reached: number; notReached: number; left: number }): string[] {
  const done = o.reached + o.notReached;
  // 한국어는 1~99 를 고유어(「세 가지」), 그 밖과 영어는 today.thingCount(「140가지」·「3 things」)
  const n = (k: number) => (language() === "ko" && k >= 1 && k <= 99 ? `${nativeCount(k)} 가지` /* i18n-ignore */ : tr("today.thingCount", { count: k }));
  const out: string[] = [];
  if (done === 0) out.push(o.left > 0 ? tr("today.letNoneDone") : tr("today.letQuiet"));
  else if (o.reached === done) out.push(tr("today.letAllReached", { n: n(done) }));
  else out.push(tr("today.letDone", { n: n(done) }));
  const leftWords = o.left > 0 ? tr("today.letLeft", { n: n(o.left) }) : "";
  if (done > 0 && o.reached === 0) out.push(leftWords ? tr("today.letNoneReachedLeft", { left: leftWords }) : tr("today.letNoneReached"));
  else {
    if (done > 0 && o.reached < done) out.push(tr("today.letSomeReached", { n: n(o.reached) }));
    if (leftWords) out.push(done === 0 ? tr("today.letPickUp", { n: n(o.left) }) : leftWords);
  }
  if (done > 0 && o.left === 0) out.push(tr("today.letClean"));
  return out.slice(0, 3);
}

/** 저녁판 리드 문장: 모델이 쓴 글이면 그 글, 규칙 글(셈 나열)이면 화면이 쓴 편지 */
export function eveningLines(s: TodayStrip, view: TodayView): string[] {
  if (s.by === "model") {
    const lines = leadSentences(s.body);
    if (lines.length) return lines;
  }
  const m = /남은 할 일 (\d+)개/.exec(s.body);
  const left = m ? Number(m[1]) : (view.ladder?.todos.length ?? 0);
  return eveningLetter({ reached: s.reached.length, notReached: s.notReached.length, left });
}

function EveningLead({ s, view, time, act, onClose }: { s: TodayStrip; view: TodayView; time: string | null; act: TodayActions; onClose?: (() => void) | undefined }) {
  const t = useT();
  const lines = eveningLines(s, view);
  const reviews = reviewLinks(s, view.ladder?.levels ?? []);
  const ids = s.candidates.items.map((c) => c.id);
  return (
    <section className="today-lead" data-part="lead" data-edition="evening">
      <button type="button" className="today-lead__edition t-label" onClick={act.swap} aria-label={t("today.toMorning")}>
        {editionLabel("evening", time)}
        <span className="today-lead__peek">{t("today.morningEd")}</span>
      </button>
      {lines.length > 0 && <Lead>{[lines[0], lines.slice(1).join(" ")]}</Lead>}
      {(s.reached.length > 0 || s.notReached.length > 0) && (
        <div className="today-lead__groups">
          {s.reached.length > 0 && (
            <div className="today-lead__group" data-group="reached">
              <p className="t-label">{t("today.reachedHead")}</p>
              <ul>
                {s.reached.map((d) => (
                  <li key={d.id} className="t-body">
                    {d.title}
                    {d.goalText && <span className="t-caption"> · ↑ {d.goalText}</span>}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {s.notReached.length > 0 && (
            <div className="today-lead__group" data-group="not-reached">
              <p className="t-label">{t("today.notReachedHead")}</p>
              <ul>
                {s.notReached.map((d) => (
                  <li key={d.id} className="t-body today-lead__quiet">
                    {d.title}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
      {s.gaps.length > 0 && (
        <div className="today-lead__gaps" data-group="gaps">
          {s.gaps.map((g) => (
            <SlotLine key={g.app} label={g.label} onFill={fillLine} />
          ))}
        </div>
      )}
      {s.candidates.count > 0 && (
        <p className="today-lead__left" data-group="candidates">
          <span className="t-ui">{t("today.candLeft", { count: s.candidates.count })}</span>
          <WordLinks
            items={[
              { label: t("today.addAll"), onClick: () => void act.bulk(ids, "accept") },
              { label: t("today.dropAll"), onClick: () => void act.bulk(ids, "drop") },
            ]}
          />
        </p>
      )}
      {reviews.length > 0 && <WordLinks className="today-lead__review" items={reviews.map((r) => ({ label: r.level === "week" ? t("today.reviewWeekStart") : t("today.reviewMonthStart"), href: r.href, seal: true }))} />}
      {onClose && <WordLinks className="today-lead__close" items={[{ label: t("today.closeToday"), onClick: onClose, seal: true }]} />}
    </section>
  );
}

/** 접힌 장의 요약 한 줄: 일정·끝낸 일·내일로 넘긴 일 수(리드와 겹치지 않게 숫자만) */
export const foldLine = (view: TodayView, doneCount: number): string => {
  const events = view.events?.length ?? 0;
  const left = view.ladder?.todos.length ?? 0;
  // 끝낸 일: 저녁판 리드가 센 것(닿은 일 + 안 닿은 일)과 이 화면에서 방금 끝낸 것 중 큰 쪽 — 리드 「끝낸 일 1개」와 어긋나지 않게
  const stripDone = (view.strip?.reached?.length ?? 0) + (view.strip?.notReached?.length ?? 0);
  const parts = [events ? tr("today.foldEvents", { count: events }) : "", tr("today.foldDone", { count: Math.max(doneCount, stripDone) }), left ? tr("today.foldTomorrow", { count: left }) : ""].filter(Boolean);
  return `${parts.join(" · ")}.`;
};

function Candidates({ n, ui, act }: { n: number; ui: TodayUi; act: TodayActions }) {
  const t = useT();
  if (n <= 0) return null;
  const hm = (iso: string) => localHm(Date.parse(iso));
  return (
    <section className="today-cands" data-part="candidates">
      <button type="button" className="today-cands__head" aria-expanded={ui.candOpen} onClick={act.cands}>
        <span className="t-ui">{t("today.candFromTalks")}</span>
        <span className="today-cands__n">{n}</span>
      </button>
      {ui.candOpen && ui.cands && (
        <ul className="today-cands__list">
          {ui.cands.map((c) => (
            <li key={c.id} className="today-cand" data-candidate={c.id}>
              <p className="t-body today-cand__text">{c.text}</p>
              <p className="t-caption today-cand__from">
                {c.talk ? t("today.candFrom", { time: hm(c.talk.startedAt), title: c.talk.title ?? t("today.talk") }) : t("today.candByHand")}
                {c.dueDate ? ` · ${Number(c.dueDate.slice(5, 7))}.${Number(c.dueDate.slice(8, 10))}${c.dueTime ? ` ${c.dueTime}` : ""}` : ""}
              </p>
              <WordLinks
                items={[
                  { label: t("today.candAdd"), seal: true, onClick: () => void act.cand.accept(c.id), disabled: ui.candBusy === c.id },
                  { label: t("today.candDrop"), onClick: () => void act.cand.drop(c.id), disabled: ui.candBusy === c.id },
                ]}
              />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function BottomLinks({ view, ui, act }: { view: TodayView; ui: TodayUi; act: TodayActions }) {
  const tt = useT();
  const late = view.ladder?.todos.filter((t) => t.overdue).length ?? 0;
  const up = ui.upcomingCount ?? 0;
  if (!late && !up) return null;
  const items = [
    ...(up ? [{ label: tt("today.fromTomorrow", { count: up }), onClick: act.upcoming, ...(ui.upOpen ? { current: true } : {}) }] : []),
    ...(late
      ? [
          {
            label: tt("today.lateCount", { count: late }),
            onClick: act.late,
            ...(ui.day.lateOpen ? { current: true } : {}),
          },
        ]
      : []),
  ];
  return (
    <div className="today-later">
      <WordLinks items={items} />
      {ui.upOpen && ui.upcoming && (
        <ul className="today-later__list">
          {ui.upcoming.slice(0, 12).map((t) => (
            <li key={t.id}>
              <span className="today-time">{t.dueDate ? `${Number(t.dueDate.slice(5, 7))}.${Number(t.dueDate.slice(8, 10))}` : ""}</span>
              <span className="t-body">{t.title}</span>
              {t.dueTime && <span className="t-caption"> · {t.dueTime.slice(0, 5)}</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function TodayBody({
  view,
  ui = emptyUi(),
  act,
  nowMs,
  rhythm = null,
  turning = false,
  fold = null,
  daily = null,
}: {
  view: TodayView;
  ui?: TodayUi;
  act: TodayActions;
  nowMs: number;
  /** 오늘 판 시각 { morning, evening } */
  rhythm?: { morning: string; evening: string } | null;
  /** 판이 막 바뀜(turn 을 그린다) */
  turning?: boolean;
  /** 하루 접기(§6-4) — 저녁판에서만 「오늘 닫기」 */
  fold?: { closed: boolean; close(): void; open(): void } | null;
  /** 매일 질문 자리(O-29 — 스스로 받아 오는 부품을 화면이 넘긴다) */
  daily?: ReactNode;
}) {
  const t = useT();
  const m = mastheadOf(view.date);
  const levels = view.ladder?.levels ?? [];
  const todos = view.ladder?.todos ?? [];
  const events = view.events ?? [];
  const projects = view.board?.projects.length ?? 0;
  const noPlan = planEmpty(view);
  const blank = noPlan && !todos.length && !events.length && !projects && !Object.keys(ui.day.done).length && !(view.ladder?.candidates ?? 0);
  const kind = view.strip?.kind;
  const evening = kind === "evening";

  // 계획이 비어도 오늘은 제 판(아침판·저녁판)을 낸다. 인터뷰로 계획 세우기 권함은 계획 화면 빈 상태로 옮겼다(O-42)
  const lead = view.strip ? (
    evening ? (
      <EveningLead s={view.strip} view={view} time={rhythm?.evening ?? null} act={act} onClose={fold && !fold.closed ? fold.close : undefined} />
    ) : (
      <MorningLead s={view.strip} time={rhythm?.morning ?? null} act={act} />
    )
  ) : view.errors.strip ? (
    <section className="today-lead" data-part="lead">
      <p className="t-caption">{t("today.briefingUnread")}</p>
    </section>
  ) : blank ? (
    <section className="today-lead today-lead--empty" data-part="lead">
      <Lead>{[t("today.dayEmpty")]}</Lead>
    </section>
  ) : null;

  return (
    <div className={`today${turning ? " today--turning" : ""}`} data-edition={kind ?? "none"}>
      <main className="d-page today__page" aria-label={t("today.todayOf", { date: m.label })}>
        <div data-part="masthead" className="today-masthead">
          <Masthead eyebrow={m.eyebrow} title={m.numeral} titleLabel={m.label} below={<YearRule date={view.date} />} />
        </div>
        {blank ? (
          <>
            {daily}
            {lead}
          </>
        ) : (
          <div className="today__cols">
            <div className="today__col today__col--day">
              {lead}
              {daily}
              {fold?.closed ? (
                <FoldedDay head={t("today.foldHead", { date: m.label })} line={foldLine(view, Object.keys(ui.day.done).length)} onOpen={fold.open} />
              ) : (
              <DayLine
                events={events}
                todos={todos}
                levels={levels}
                nowMs={nowMs}
                ui={ui.day}
                act={act}
                error={view.events === null ? (view.errors.events ?? "") || t("today.notRead") : undefined}
                onRetry={act.reload}
              />
              )}
              <Candidates n={view.ladder?.candidates ?? 0} ui={ui} act={act} />
            </div>
            <div className="today__col today__col--side">
              {/* 넓은 두 단에서는 제호가 오른 단 맨 위에 붙어 늘 보인다(§5.1 여는 자리). 폰에서는 숨는다 */}
              <div className="today-masthead today-masthead--side" aria-hidden="true">
                <Masthead eyebrow={m.eyebrow} title={m.numeral} titleLabel={m.label} below={<YearRule date={view.date} />} />
              </div>
              <LadderLine levels={levels} date={view.date} open={ui.level} onToggle={act.level} reach={ui.reach} />
              {view.board ? (
                <WorkshopNews board={view.board} quietOpen={ui.quietOpen} onQuiet={act.quiet} />
              ) : view.errors.board ? (
                <p className="t-caption today-ws__error" data-part="workshop">
                  {t("today.wsUnread")}
                </p>
              ) : null}
            </div>
            <BottomLinks view={view} ui={ui} act={act} />
          </div>
        )}
        {/* 데스크가 없을 때만(시험 등) 제자리 한 줄 — 떠 있는 알약이 아니라 괘선 사이 줄로 흐름 끝에 놓인다 */}
        {ui.receipt && (
          <div className="today-receipt">
            <Receipt
              key={ui.receipt.key}
              floating
              ttlMs={RECEIPT_TTL_MS}
              what={ui.receipt.what}
              {...(ui.receipt.where ? { where: ui.receipt.where } : {})}
              {...(ui.receipt.fail ? { fail: true } : {})}
              {...(ui.receipt.undo ? { onUndo: ui.receipt.undo } : {})}
              onExpire={act.closeReceipt}
            />
          </div>
        )}
      </main>
    </div>
  );
}

/** 받기 전: 제호와 괘선만 먼저(글자 로딩 없음 — §2.4) */
export function TodaySkeleton({ nowMs }: { nowMs: number }) {
  const t = useT();
  const date = kstDate(nowMs);
  const m = mastheadOf(date);
  return (
    <div className="today">
      <main className="d-page today__page" aria-label={t("today.todayOf", { date: m.label })} aria-busy="true">
        <div data-part="masthead" className="today-masthead">
          <Masthead eyebrow={m.eyebrow} title={m.numeral} titleLabel={m.label} below={<YearRule date={date} />} />
        </div>
        <div className="today-skeleton" aria-hidden="true">
          <OttoDot state="thinking" size={10} label="" />
        </div>
      </main>
    </div>
  );
}

// ── 받기 ─────────────────────────────

/**
 * 오늘 한 장 받기 + 판 바꾸기(F2-5). 고른 판(null 이면 저절로)을 들고 있다가 받을 때마다 넘긴다. 늦게 온 옛 응답은 seq 로 버린다.
 * pick 을 넘기면 고른 판을 그 칸에 둔다 — 화면은 모듈 칸을 넘겨, 자리를 다녀와도 미리 보기 판이 이어진다(J5-2: 먼저 그린 판과 받은 판의 색이 같아야 자리 바꿈이 한 방향으로 넘어간다).
 */
export function todayLoader(
  api: Pick<TodayApi, "today">,
  o: { seq: { current: number }; onView: (v: TodayView) => void; onError: (e: unknown) => void; pick?: { current: BriefingKind | null } },
) {
  const pick = o.pick ?? { current: null };
  const reload = (): Promise<void> => {
    const n = ++o.seq.current;
    return api
      .today(pick.current ?? undefined)
      .then((v) => {
        if (n !== o.seq.current) return;
        o.onView(v);
      })
      .catch(o.onError);
  };
  return {
    reload,
    swap(k: BriefingKind | null) {
      pick.current = k;
      void reload();
    },
  };
}

/** 열린 오늘 화면이 core 변경 이벤트(할 일·목표·기록·후보·「오토야」)와 돌아오기에 다시 읽기. 누르는 중이면 끝난 뒤로 미룬다 */
export function todayLive(o: { reload: () => unknown; busy: () => boolean } & Pick<LiveOptions, "target" | "visibility" | "setTimer" | "clearTimer" | "wait">): LiveRefresh {
  const { reload, busy, ...rest } = o;
  return liveRefresh({ ...rest, types: TODAY_LIVE, busy, run: reload });
}

/** 지난번 받은 한 장(다시 열면 이것을 먼저 그린다) */
let lastToday: TodayView | null = null;
/** 고른 판(미리 보기). lastToday 와 짝 — 다시 열어 받는 판이 먼저 그린 판과 같도록 화면이 닫혀도 남긴다 */
const todayPick: { current: BriefingKind | null } = { current: null };
export const rememberToday = (v: TodayView | null) => void (lastToday = v);

/** 판 시각(리듬 설정) — 한 번 받아 둔다 */
let rhythmCache: { weekday: { briefing: string; wrap: string }; weekend: { briefing: string; wrap: string } } | null = null;

/**
 * 여는 자리: 지금 선이 화면 위 1/3 에 오게 하는 scrollTop 을 장 경계(덩어리·하루 줄 줄의 윗선)에 맞춘다. 움직일 필요가 없으면 null.
 * 넓은 두 단(오른 단이 옆에 있음)은 지금 선이 첫 화면 안에 있으면 움직이지 않는다.
 */
export function openingStop(box: HTMLElement, line: HTMLElement): number | null {
  const base = box.getBoundingClientRect().top - box.scrollTop;
  const top = (el: Element) => el.getBoundingClientRect().top - base;
  const h = box.clientHeight;
  const nowTop = top(line);
  const side = document.querySelector(".today__col--side");
  const twoCols = !!side && getComputedStyle(side).display !== "contents";
  if (twoCols && nowTop < h * 0.8) return null;
  const want = nowTop - h / 3;
  if (want <= 0) return null;
  const marks = [...box.querySelectorAll(".today__col--day > [data-part], .today-day__list > li, .today-day__allday")].map(top).filter((y) => y <= nowTop - 48);
  if (!marks.length) return null;
  const best = marks.reduce((a, b) => (Math.abs(b - want) < Math.abs(a - want) ? b : a));
  const to = Math.max(0, best - 12);
  return to > 8 ? to : null;
}

/** --m-turn(700ms, cubic-bezier(.65,0,.35,1) ≈ easeInOutCubic)으로 scrollTop 을 옮긴다. 손이 닿으면 멈춘다 */
function glide(box: HTMLElement, to: number, stopped: () => boolean) {
  if (prefersReducedMotion()) {
    box.scrollTop = to;
    return;
  }
  const from = box.scrollTop;
  const t0 = performance.now();
  const ease = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2);
  const step = (t: number) => {
    if (stopped()) return;
    const k = Math.min(1, (t - t0) / MOTION.turn.ms);
    box.scrollTop = from + (to - from) * ease(k);
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

const frame = () => new Promise<void>((r) => requestAnimationFrame(() => r()));

/** 인주 점 하나가 할 일 고리에서 닿음 한 줄의 숫자(사다리 줄 자리)로 날아가 앉는다(§6-3). 움직임 줄이기·숫자가 화면 밖이면 건너뛴다 */
export async function landDot(todoId: number, level: Level): Promise<void> {
  if (typeof document === "undefined" || prefersReducedMotion()) return;
  // 닿음 한 줄이 그려지고 교차 페이드가 시작된 뒤
  await frame();
  await frame();
  const from = document.querySelector(`[data-todo="${todoId}"] .today-ring`);
  const to = document.querySelector(".today-ladder__reach .today-ladder__reach-num") ?? document.querySelector(`[data-ladder="${level}"] .today-ladder__num`);
  if (!from || !to) return;
  const a = from.getBoundingClientRect();
  const b = to.getBoundingClientRect();
  if (b.bottom < 0 || b.top > window.innerHeight) return;
  const dot = document.createElement("span");
  dot.className = "today-flying";
  const x0 = a.left + a.width / 2;
  const y0 = a.top + a.height / 2;
  const x1 = b.left + b.width / 2;
  const y1 = b.top + b.height / 2;
  dot.style.left = `${x0}px`;
  dot.style.top = `${y0}px`;
  document.body.appendChild(dot);
  const dx = x1 - x0;
  const dy = y1 - y0;
  // 위로 휘는 길(가운데에서 살짝 떠오름)
  const lift = Math.min(80, Math.abs(dy) * 0.25 + 24);
  const anim = dot.animate(
    [
      { transform: "translate(-50%,-50%) scale(1)", opacity: 1 },
      { transform: `translate(calc(-50% + ${dx * 0.5}px), calc(-50% + ${dy * 0.5 - lift}px)) scale(1.25)`, opacity: 1, offset: 0.5 },
      { transform: `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px)) scale(0.6)`, opacity: 0.9 },
    ],
    { duration: MOTION.land.ms, easing: MOTION.land.ease, fill: "forwards" },
  );
  return new Promise((done) => {
    anim.onfinish = () => {
      dot.remove();
      const target = to.closest<HTMLElement>(".today-ladder__reach, .today-ladder__word");
      target?.classList.remove("is-landed");
      void target?.offsetWidth;
      target?.classList.add("is-landed");
      done();
    };
  });
}

export function TodayScreen({ onError = () => {}, api = todayApi, deps = defaultDeps }: { onError?: (e: unknown) => void; api?: TodayApi; deps?: TodayDeps }) {
  const [view, setView] = useState<TodayView | null>(lastToday);
  const [ui, setUi] = useState<TodayUi>(emptyUi);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [rhythm, setRhythm] = useState(rhythmCache);
  const seq = useRef(0);
  const err = useRef(onError);
  err.current = onError;
  const onErr = useCallback((e: unknown) => err.current(e), []);
  const viewRef = useRef(view);
  viewRef.current = view;
  const uiRef = useRef(ui);
  uiRef.current = ui;

  const loader = useMemo(
    () =>
      todayLoader(api, {
        seq,
        onView: (v) => {
          rememberToday(v);
          // 끝냄 뒤 「다시 받은 진행값」을 바로 읽을 수 있게(닿음) — 그리기를 기다리지 않는다
          viewRef.current = v;
          setView(v);
        },
        onError: onErr,
        pick: todayPick,
      }),
    [api, onErr],
  );
  const reload = loader.reload;

  useEffect(() => {
    void reload();
    const t = setInterval(() => void reload(), TODAY_REFRESH_MS);
    const tick = setInterval(() => setNowMs(Date.now()), TICK_MS);
    return () => {
      clearInterval(t);
      clearInterval(tick);
    };
  }, [reload]);

  useEffect(() => {
    if (rhythmCache) return;
    coreApi
      .rhythm()
      .then((r) => {
        rhythmCache = { weekday: r.settings.weekday, weekend: r.settings.weekend };
        setRhythm(rhythmCache);
      })
      .catch(() => {});
  }, []);

  // 「내일부터 N」: 열린 할 일 중 마감이 오늘 다음인 것
  const date = view?.date;
  useEffect(() => {
    if (!date) return;
    deps.todos
      .open()
      .then((r) => {
        const up = upcomingOf(r.todos, date);
        setUi((u) => ({ ...u, upcoming: up, upcomingCount: up.length }));
      })
      .catch(() => {});
  }, [date, deps, view?.ladder?.todos.length]);

  const act = useMemo(
    () =>
      todayActions(deps, {
        view: (f) =>
          setView((v) => {
            const next = v ? f(v) : v;
            rememberToday(next);
            viewRef.current = next;
            return next;
          }),
        ui: setUi,
        get: () => viewRef.current,
        reload,
        swap: loader.swap,
        onError: onErr,
        land: landDot,
        desk: (r) => showDeskReceipt(r),
      }),
    [deps, reload, loader, onErr],
  );

  useEffect(() => {
    const r = todayLive({ reload, busy: () => uiRef.current.day.busy !== null || uiRef.current.candBusy !== null });
    return () => r.stop();
  }, [reload]);

  // 방금 넣은 줄의 인주 물은 4초 뒤 걷는다
  useEffect(() => {
    if (!ui.day.fresh.length) return;
    const t = setTimeout(() => setUi((u) => ({ ...u, day: { ...u.day, fresh: [] } })), 5000);
    return () => clearTimeout(t);
  }, [ui.day.fresh]);
  // 닿음 한 줄은 앉은 뒤 4초 머물고, 교차 페이드로 사다리 줄에 자리를 돌려준다
  useEffect(() => {
    if (!ui.reach?.landed || ui.reach.leaving) return;
    const k = ui.reach.key;
    const t = setTimeout(() => setUi((u) => (u.reach?.key === k ? { ...u, reach: { ...u.reach, leaving: true } } : u)), 4000);
    const t2 = setTimeout(() => setUi((u) => (u.reach?.key === k ? { ...u, reach: null } : u)), 4000 + MOTION.settle.ms + 40);
    return () => {
      clearTimeout(t);
      clearTimeout(t2);
    };
  }, [ui.reach?.key, ui.reach?.landed]);

  // 첫 화면(§5.1 「여는 자리」): 제호·리드가 rise 로 들어온 것을 보여 준 뒤, 폰은 --m-turn 으로 지금 선이 위 1/3 쯤 오게 내려간다.
  // 멈추는 자리는 덩어리·줄의 윗선(장 경계)이라 맨 위에 글이 잘려 걸리지 않는다. 넓은 두 단은 지금 선이 첫 화면에 보이면 움직이지 않는다(제호가 남는다).
  const scrolled = useRef(false);
  useEffect(() => {
    if (!view || scrolled.current || typeof document === "undefined") return;
    if (!document.querySelector(".today-now")) return;
    scrolled.current = true;
    let stop = false;
    const cancel = () => void (stop = true);
    const box = document.querySelector<HTMLElement>(".shell-main");
    box?.addEventListener("wheel", cancel, { passive: true, once: true });
    box?.addEventListener("touchstart", cancel, { passive: true, once: true });
    const t = setTimeout(() => {
      const line = document.querySelector<HTMLElement>(".today-now");
      if (stop || !box || !line) return;
      const to = openingStop(box, line);
      if (to !== null) glide(box, to, () => stop);
    }, MOTION.rise.ms + 700);
    return () => {
      clearTimeout(t);
      box?.removeEventListener("wheel", cancel);
      box?.removeEventListener("touchstart", cancel);
    };
  }, [view]);

  // 지면 색은 오늘이 따로 정하지 않는다 — 앱 전체가 「시간 따라」 빛을 받는다(O-44, §6-2). 저녁판은 내용(리드·하루 닫기)만 바뀐다
  // 아침판 ↔ 저녁판으로 넘어가는 순간(열려 있는 동안)만 지면 내용이 turn 으로 바뀐다(색은 바꾸지 않는다)
  const kind = view?.strip?.kind;
  const prevKind = useRef(kind);
  const [turning, setTurning] = useState(false);
  const dayFold = useDayFold(view?.date ?? kstDate(nowMs));
  useEffect(() => {
    if (prevKind.current && kind && prevKind.current !== kind && !prefersReducedMotion()) {
      setTurning(true);
      const t = setTimeout(() => setTurning(false), MOTION.turn.ms + 50);
      prevKind.current = kind;
      return () => clearTimeout(t);
    }
    prevKind.current = kind;
  }, [kind]);

  if (!view) return <TodaySkeleton nowMs={nowMs} />;
  const wd = new Date(`${view.date}T00:00:00Z`).getUTCDay();
  const weekend = wd === 6 || wd === 0;
  const r = rhythm ? (weekend ? rhythm.weekend : rhythm.weekday) : null;
  const fold = {
    closed: dayFold.closed,
    open: dayFold.open,
    close: () => {
      const day = document.querySelector<HTMLElement>(".today__col--day [data-part='day']") ?? document.querySelector<HTMLElement>(".today__col--day");
      const head = tr("today.foldHead", { date: mastheadOf(view.date).label });
      const line = foldLine(view, Object.keys(ui.day.done).length);
      void foldDay(day, { head, line }).then(() => dayFold.close(line));
    },
  };
  return <TodayBody view={view} ui={ui} act={act} nowMs={nowMs} rhythm={r ? { morning: r.briefing, evening: r.wrap } : null} turning={turning} fold={fold} daily={<DailyCard onError={onErr} />} />;
}
