// 리듬 2 모듈(U32): 주 중반 점검·일정 전 준비·주/월 돌아보기·알게 된 것.
//  - 주 중반 점검: rhythm 스케줄러의 초안 제공자를 감싸 draft/compose("midweek") 만 MidweekCheck 가 맡는다(나머지는 앞 제공자 — U31 브리핑).
//  - 일정 전 준비: 스케줄러 한 차례마다(addTask — OTTO_BACKGROUND=off 면 안 돎) PreEventWatcher.tick → 일정 10분 전 pre_event 예약.
//    캘린더는 google 서비스(기본 캘린더)를 부를 때 찾는다 — 없으면 하지 않음.
//  - 돌아보기: 서비스 "reviews"(ReviewService) + /api/plan/reviews. 저녁 정리(U31)의 돌아보기 자리는 briefings 가 이 서비스를 부를 때 찾는다.
//  - 「알게 된 것」 저장은 agent 서비스의 기억(FactMemory)으로, 없으면 같은 표에 쓰는 FactMemory 를 만든다.
//  - 비서 도구 review_read(F1-3)를 plan 묶음에 addTools 로 더한다.
// rhythm·briefings·plan 뒤에 등록한다.
import type { CalendarEvent } from "@otto/connector-google";
import { reviewRoutes } from "../api/reviews.ts";
import type { OttoModule } from "../core.ts";
import { FactMemory } from "../memory/facts.ts";
import { PLAN_GROUP, reviewTools } from "../plan/tools.ts";
import type { DraftProvider } from "../notify/drafts.ts";
import { MidweekCheck } from "../rhythm/midweek.ts";
import { PreEventWatcher, type CalEvent } from "../rhythm/pre-event.ts";
import { ReviewService } from "../rhythm/review.ts";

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

/** Google 일정 → 일정 전 준비 줄(종일·취소 빼고, 참석자는 나 빼고) */
export function calEvents(items: CalendarEvent[]): CalEvent[] {
  const out: CalEvent[] = [];
  for (const e of items) {
    if (e.status === "cancelled" || !e.start?.dateTime) continue;
    const start = Date.parse(e.start.dateTime);
    if (Number.isNaN(start)) continue;
    const end = e.end?.dateTime ? Date.parse(e.end.dateTime) : NaN;
    out.push({
      id: e.id,
      title: (e.summary ?? "").trim() || "(제목 없음)",
      start,
      end: Number.isNaN(end) ? null : end,
      attendees: (e.attendees ?? []).filter((a) => !a.self).map((a) => a.email),
    });
  }
  return out.sort((a, b) => a.start - b.start);
}

export function createReviewsModule(): OttoModule {
  let reviews: ReviewService | null = null;
  return {
    name: "reviews",
    setup(ctx) {
      const { services, repo } = ctx;
      const rhythm = services.get("rhythm");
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
        events: async (from, to, max) => {
          const g = services.get("google");
          if (!g) return [];
          return calEvents(await g.events(from, to, max));
        },
        log: ctx.log,
      });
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
