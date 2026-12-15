// 후보함 + 들은 것 개편 모듈(U27): 후보함(CandidateStore, "candidates")과 회의록 권함(MeetingWatcher, "meetings")을 내주고 /api/candidates·/api/heard/* 를 붙인다.
// O-59: 오늘 고를 것(GET /api/heard/picks — heard/picks.ts)도 여기. 결정·알게 된 것·질문 후보, 「나중에」·되돌리기 경로.
// - 대화 정리가 저장되면(버스 g2.talk_summarized — 화면 요청·저절로 정리·다시 정리 모두) 그 묶음의 할 일·약속·기록 후보를 바로 후보함에 넣는다.
//   버스 구독은 setup 에서(모델·타이머를 부르지 않고 저장된 정리만 읽는다 — OTTO_BACKGROUND=off 여도 화면이 부른 정리는 후보가 된다).
// - 회의 알아채기(자막 g2.caption)·회의 끝(g2.conversation_closed)은 background 에서만 붙인다(OTTO_BACKGROUND=off 면 권하지 않음 — 시험은 check() 를 직접).
// - 회의록 쓰기 스위치는 안경 서비스(g2)의 kv g2.liveNotes(기본 끔 = 일상). 안경 서비스가 없으면 권함만 하고 켜기는 503.
// 비서 도구 묶음 "candidates"(F1-3): candidate_list·candidate_accept·candidate_drop(쓰기는 승인 카드 — candidates.accept·candidates.drop).
// todos·g2 서비스를 쓰므로 그 뒤(modules/index.ts). U28 은 services.get("candidates").setRecordSink 로 kind=record 넣기를 단다.
import type { CoreCtx, OttoModule } from "../core.ts";
import { candidateRoutes } from "../api/candidates.ts";
import { CandidateStore } from "../candidates/store.ts";
import { MeetingWatcher, type LiveNotesSwitch } from "../heard/meeting.ts";
import { HeardPicks } from "../heard/picks.ts";
import { candidateActions, candidateTools, CANDIDATES_GROUP, CANDIDATES_GUIDE } from "../plan/tools.ts";

declare module "../core.ts" {
  interface ServiceMap {
    /** 후보함(U27) — 대화에서 나온 할 일·약속·기록 후보 */
    candidates: CandidateStore;
    /** 회의록 권함·회의 끝 프로젝트 권하기(U27) */
    meetings: MeetingWatcher;
  }
}

/** 안경 서비스의 회의록 스위치(없으면 null) */
function liveNotesOf(ctx: CoreCtx): LiveNotesSwitch | null {
  const g2 = ctx.services.get("g2");
  if (!g2) return null;
  return {
    on: () => g2.liveNotesOn(),
    set: (on, actor) => g2.setLiveNotes(on, actor),
    text: (deviceId) => {
      const n = g2.liveNotes(deviceId);
      if (!n) return null;
      return [n.title, n.summary, ...n.topics.flatMap((t) => [t.title, ...t.points]), ...n.decisions, ...n.todos.map((t) => t.what)].filter(Boolean).join("\n");
    },
  };
}

export function createCandidatesModule(): OttoModule {
  const stops: (() => void)[] = [];
  return {
    name: "candidates",
    setup(ctx) {
      const todos = ctx.services.get("todos");
      // i18n-ignore — 모듈 차례 불변식(로그)
      if (!todos) throw new Error("candidates 모듈은 todos 모듈 뒤에 와야 한다");
      const store = new CandidateStore({ repo: ctx.repo, todos, bus: ctx.bus, now: ctx.now });
      const meetings = new MeetingWatcher({
        repo: ctx.repo,
        bus: ctx.bus,
        liveNotes: liveNotesOf(ctx),
        onProject: (groupId, projectId) => store.setTalkProject(groupId, projectId),
        log: ctx.log,
      });
      ctx.services.provide("candidates", store);
      ctx.services.provide("meetings", meetings);
      // 비서 도구 묶음 candidates(F1-3) — 읽기 + 넣기·버리기(write → 승인 카드). setup 에서는 등록만
      for (const a of candidateActions(store)) ctx.approvals.register(a);
      ctx.services.get("agent")?.tools.registerTools(CANDIDATES_GROUP, candidateTools(store), { guide: CANDIDATES_GUIDE });
      stops.push(
        ctx.bus.subscribe((e) => {
          if (e.type !== "g2.talk_summarized") return;
          const groupId = (e.data as { groupId?: unknown } | null)?.groupId;
          if (typeof groupId !== "number") return;
          try {
            const made = store.ingestTalk(groupId);
            if (made.length) ctx.log(`후보함: 대화 묶음 ${groupId} 에서 후보 ${made.length}개`);
          } catch (err) {
            ctx.log(`후보함 넣기 실패(묶음 ${groupId}): ${err instanceof Error ? err.message : String(err)}`);
          }
        }),
      );
    },
    routes: {
      web(ctx) {
        // 오늘 고를 것(O-59)은 대화 묶음(talks — 이 모듈보다 앞)과 후보함을 함께 읽는다. routes 는 모든 setup 뒤라 talks 가 이미 있다
        const store = ctx.services.get("candidates")!;
        const talks = ctx.services.get("talks");
        const picks = talks ? new HeardPicks({ store, insights: talks.insights, now: ctx.now }) : null;
        return candidateRoutes(store, ctx.services.get("meetings")!, picks);
      },
    },
    background(ctx) {
      return ctx.services.get("meetings")!.attachBus();
    },
    close() {
      for (const s of stops.splice(0)) s();
    },
  };
}

export const candidatesModule = createCandidatesModule();
