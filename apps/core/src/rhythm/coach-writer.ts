// 코치 자리 글쓴이(U31): 브리핑·정리 재료로 OTTO 소식 줄 대화에 코치 턴(kind briefing — 턴 머리 <coach>, O-18)을 열고 답 글을 받는다.
//  - 답은 대화에 보고로 남는다(meta.briefing·coach). otto.report 는 push:false — 푸시는 리듬 스케줄러가 rhythm:<종류>:<날짜> 로 한 번만.
//  - 모델 호출이 실패한 턴(401 등 — runtime 이 저장·보고 안 함)은 throw → 브리핑 서비스가 규칙 글로 대신한다.
//  - 사용자가 말하는 중(턴 진행 중)이면 끝날 때까지 기다린다(busyWaitMs 까지, 넘으면 throw).
//  - 저녁 정리도 코치 자리 「브리핑」으로 연다(COACH_SEATS 에 정리 자리가 따로 없음 — docs/open-items/U31.md).
import type { AgentRuntime } from "../agent/runtime.ts";
import { turnFailure, type TurnEvent } from "../agent/session.ts";
import type { Repo } from "../db/repo.ts";
import type { BriefingKind, CoachWriter } from "./briefing.ts";

export interface CoachTurnDeps {
  /** 부를 때 찾는다(agent 런타임은 처음 쓸 때 만든다 — NOTES 함정) */
  line: () => { runtime: Pick<AgentRuntime, "send" | "isBusy">; threadId: string } | null;
  repo: Pick<Repo, "getThread">;
  timeoutMs?: number;
  busyWaitMs?: number;
  sleep?: (ms: number) => Promise<void>;
}

export class CoachTurnWriter implements CoachWriter {
  private readonly d: CoachTurnDeps;
  constructor(d: CoachTurnDeps) {
    this.d = d;
  }

  async write(_kind: BriefingKind, prompt: string): Promise<string> {
    const l = this.d.line();
    if (!l) throw new Error("비서가 없어요"); // i18n-ignore — 서버 기록(규칙 글로 넘어감)
    const sleep = this.d.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
    const waitUntil = Date.now() + (this.d.busyWaitMs ?? 120_000);
    while (l.runtime.isBusy(l.threadId)) {
      if (Date.now() > waitUntil) throw new Error("thread_busy");
      await sleep(2_000);
    }
    const thread = this.d.repo.getThread(l.threadId);
    if (!thread) throw new Error("소식 줄 대화가 없어요"); // i18n-ignore — 서버 기록
    const turn = l.runtime.send(thread, prompt, { kind: "briefing", push: false });
    const e = await new Promise<TurnEvent>((resolve, reject) => {
      const t = setTimeout(() => reject(new Error("코치 턴 시간 넘김")) /* i18n-ignore — 서버 기록 */, this.d.timeoutMs ?? 180_000);
      t.unref?.();
      turn.subscribe((ev) => {
        if (ev.type !== "done" && ev.type !== "error") return;
        clearTimeout(t);
        resolve(ev);
      });
    });
    const failure = turnFailure(e);
    if (failure !== null) throw new Error(failure.slice(0, 300));
    return e.type === "done" ? e.content : "";
  }
}
