// 리듬 2 모듈(U32): 주 중반 점검·일정 전 준비·주/월 돌아보기·알게 된 것.
//  - 주 중반 점검: rhythm 스케줄러의 초안 제공자를 감싸 draft/compose("midweek") 만 MidweekCheck 가 맡는다(나머지는 앞 제공자 — U31 브리핑).
//  - 일정 전 준비: 스케줄러 한 차례마다(addTask — OTTO_BACKGROUND=off 면 안 돎) PreEventWatcher.tick → 일정 10분 전 pre_event 예약.
//    캘린더는 google 서비스(기본 캘린더)를 부를 때 찾고, 기록 캘린더(rec_calendar) 시각 있는 번도 더한다(G2-1 preEventSource).
//  - 돌아보기: 서비스 "reviews"(ReviewService) + /api/plan/reviews. 저녁 정리(U31)의 돌아보기 자리는 briefings 가 이 서비스를 부를 때 찾는다.
//  - 「알게 된 것」 저장은 agent 서비스의 기억(FactMemory)으로, 없으면 같은 표에 쓰는 FactMemory 를 만든다.
//  - 비서 도구 review_read(F1-3)를 plan 묶음에 addTools 로 더한다.
// rhythm·briefings·plan 뒤에 등록한다.
import type { CalendarEvent } from "@otto/connector-google";
import { reviewRoutes } from "../api/reviews.ts";
import type { CalItem } from "../calendar-pick.ts";
import type { OttoModule } from "../core.ts";
import { FactMemory } from "../memory/facts.ts";
import { PLAN_GROUP, reviewTools } from "../plan/tools.ts";
import type { DraftProvider } from "../notify/drafts.ts";
import { MidweekCheck } from "../rhythm/midweek.ts";
import { PreEventWatcher, type CalEvent } from "../rhythm/pre-event.ts";
import { ReviewService } from "../rhythm/review.ts";
import { recordItemsIn, type RecordCalItem } from "../records/calendar-items.ts";
import { t } from "../i18n.ts";

declare module "../core.ts" {
  interface ServiceMap {
    /** 주·월 돌아보기(U32) */
    reviews: ReviewService;
    /** 주 중반 점검(U32) */
    midweek: MidweekCheck;
    /** 일정 전 준비(U32) */
    pre_event: PreEventWatcher;
  }
}

type PreItem = Omit<CalItem, "attendees"> & { attendees?: { email?: string; self?: boolean }[] };

/**
 * Google 일정·기록 일정 → 일정 전 준비 줄(종일·취소 빼고, 참석자는 나 빼고), 시작 순.
 * 기록 일정(G2-1)의 id 는 record-<기록 번호>-<번 시작일>(records/calendar-items) — 알림 ref 가 event:<출처·id>:<시작 ISO> 라
 * 같은 번은 한 번만 예약되고(여러 날에 걸친 시각 일정을 날마다 펼쳐도 같은 id·시작), 반복의 지난 번은 다른 id 라 지난 회의록 찾기에 든다.
 */
export function calEvents(items: (CalendarEvent | RecordCalItem)[]): CalEvent[] {
  const out: CalEvent[] = [];
  for (const raw of items) {
    const e = raw as PreItem;
    if (e.status === "cancelled" || !e.start?.dateTime) continue;
    const start = Date.parse(e.start.dateTime);
    if (Number.isNaN(start)) continue;
    const end = e.end?.dateTime ? Date.parse(e.end.dateTime) : NaN;
    out.push({
      id: e.id ?? "",
      title: (e.summary ?? "").trim() || t("coreApi.untitled"),
      start,
      end: Number.isNaN(end) ? null : end,
      attendees: (e.attendees ?? []).filter((a) => !a.self && a.email).map((a) => a.email!),
    });
  }
  return out.sort((a, b) => a.start - b.start);
}

/**
 * 일정 전 준비 캘린더 입구(G2-1): Google(기본 캘린더) + 기록 캘린더 번(records/calendar-items — 오늘 탭과 같은 펼침).
 * Google 이 없으면 기록만. Google 을 못 읽으면 기록이 있을 땐 기록만(로그), 없을 땐 오류를 그대로(PreEventWatcher 가 로그).
 * 같은 번을 두 번 넣지 않게 기록 줄은 (id, 시작) 으로 한 번만.
 */
export async function preEventSource(
  from: string,
  to: string,
  max: number,
  src: { google: ((timeMin: string, timeMax: string, max: number) => Promise<CalendarEvent[]>) | null; records: (fromMs: number, toMs: number) => RecordCalItem[]; log?: (m: string) => void },
): Promise<CalEvent[]> {
  const fromMs = Date.parse(from);
  const toMs = Date.parse(to);
  let records: CalEvent[] = [];
  try {
    const seen = new Set<string>();
    records = calEvents(src.records(fromMs, toMs)).filter((e) => {
      const k = `${e.id}:${e.start}`;
      if (seen.has(k) || e.start < fromMs || e.start >= toMs) return false;
      seen.add(k);
      return true;
    });
  } catch (e) {
    src.log?.(`일정 전 준비: 기록 일정을 못 읽었어요 — ${e instanceof Error ? e.message : String(e)}`);
  }
  let google: CalEvent[] = [];
  if (src.google)
    try {
      google = calEvents(await src.google(from, to, max));
    } catch (e) {
      if (!records.length) throw e;
      src.log?.(`일정 전 준비: Google 일정을 못 읽어 기록 일정만 — ${e instanceof Error ? e.message : String(e)}`);
    }
  return [...google, ...records].sort((a, b) => a.start - b.start);
}

export function createReviewsModule(): OttoModule {
  let reviews: ReviewService | null = null;
  return {
    name: "reviews",
    setup(ctx) {
      const { services, repo } = ctx;
      const rhythm = services.get("rhythm");
      // i18n-ignore — 모듈 차례 불변식(로그)
      if (!rhythm) throw new Error("reviews 모듈은 rhythm 모듈 뒤에 와야 한다");
      const midweek = new MidweekCheck({ repo, now: ctx.now, goals: () => services.get("plan") });
      const base = rhythm.scheduler.draftProvider();
      const provider: DraftProvider = {
        draft: (kind, day) => (kind === "midweek" ? midweek.draft(day) : base.draft(kind, day)),
        compose: (kind, day) => (kind === "midweek" ? midweek.draft(day) : base.compose ? base.compose(kind, day) : base.draft(kind, day)),
      };
      rhythm.setDraftProvider(provider);

      const pre = new PreEventWatcher({
        repo,
        now: ctx.now,
        notify: (n) => ctx.notify.notify(n),
        hasRef: (ref) => !!ctx.notify.byRef(ref),
        events: (from, to, max) => {
          const g = services.get("google");
          return preEventSource(from, to, max, {
            google: g ? (a, b, m) => g.events(a, b, m) : null,
            records: (a, b) => recordItemsIn(services, a, b),
            log: ctx.log,
          });
        },
        log: ctx.log,
      });
      // i18n-ignore — 일정 작업 이름(로그)
      rhythm.scheduler.addTask("일정 전 준비", async () => void (await pre.tick()));

      let ownFacts: FactMemory | null = null;
      reviews = new ReviewService({
        repo,
        now: ctx.now,
        plan: () => services.get("plan"),
        facts: () => services.get("agent")?.facts ?? (ownFacts ??= new FactMemory(repo, ctx.bus, ctx.now)),
        log: ctx.log,
      });
      services.provide("reviews", reviews);
      // 돌아보기 읽기 도구(F1-3)를 plan 묶음에(plan 모듈이 등록한 묶음 — 없으면 건너뜀)
      const tools = services.get("agent")?.tools;
      if (tools?.names().includes(PLAN_GROUP)) tools.addTools(PLAN_GROUP, reviewTools(reviews));
      services.provide("midweek", midweek);
      services.provide("pre_event", pre);
    },
    routes: {
      web() {
        return reviewRoutes(reviews!);
      },
    },
  };
}

export const reviewsModule = createReviewsModule();
