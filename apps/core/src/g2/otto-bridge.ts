// 듣는 기기 → OTTO 대화(2026-10-30 사용자 「"모모야~"(OTTO 에선 「오토야」) 하면 그냥 대화에 바로 보내 버려」):
//   - 「오토야 …」 문장(wake.ts 가 부름을 알아봄 — 안경·폰 마이크·Omi 등 듣는 기기 아무것이나)을 기본 대화(mainId — 웹 OTTO 탭 첫 대화,
//     agent 모듈의 line.threadId)에 사용자 말로 넣고 보통 OTTO 턴을 돌린다 — OTTO 가 가진 도구를 그대로 쓴다. 쓰기는 평소처럼 승인 카드.
//   - 2026-12-17(O-67, 사용자 「추천대로」): 예전엔 전용 대화 「음성 대화」(kv g2.momo_thread)에 넣었는데 사용자가 보지 않는 곳이었고,
//     힌트를 없앤 뒤로는 답이 어디에도 안 보였다. 그 대화와 kv 는 DB 에 그대로 두고(지우지 않음) 더는 쓰지 않는다.
//   - 저장되는 사용자 말은 말한 그대로(부름만 뗌) + meta.voice = true(웹이 「말로」 표시). 턴 글에는 음성 지침(VOICE_NOTE)을 붙인다(받아쓰기라 낱말이 틀릴 수 있다).
//   - OTTO 가 그 대화에서 답하는 중이면 끝날 때까지 기다렸다(최대 WAIT_MS) 차례로 보낸다.
//   - 기기 화면(안경 카드)에는 답을 띄우지 않는다(2026-12-17 힌트 전부 없앰).
// i18n-ignore-file — 남은 한글은 모델 지시문(VOICE_NOTE — 정책: 한국어 그대로 + withAnswerLanguage)과 서버 기록뿐.
import type { WakeContext } from "../agent/registry.ts";
import type { TurnEvent } from "../agent/session.ts";
import type { Repo, Thread } from "../db/repo.ts";
import { WAKE_LEAD } from "./wake.ts";

export const WAIT_MS = 120_000;

export const VOICE_NOTE = ["", "<voice>", "이 말은 사용자가 마이크에 대고 말로 보낸 것이다(받아쓰기라 낱말이 틀릴 수 있다). 할 일은 평소처럼 한다.", "</voice>"].join("\n");

/** 「오토야」 부름을 떼어 낸 말(부름 판별은 wake.ts 와 같은 규칙) */
export const stripWake = (text: string) => text.replace(WAKE_LEAD, "").replace(/^[\s,.~!。、]+/, "").trim() || text.trim();

export interface OttoRuntime {
  /** wake: 「오토야」로 시작한 말(U29) — 그 턴의 쓰기는 되돌릴 수 있으면 바로 실행 */
  send(thread: Thread, text: string, o?: { wake?: WakeContext }): { subscribe(fn: (e: TurnEvent) => void): () => void };
  isBusy(threadId: string): boolean;
}

export class G2OttoBridge {
  private readonly d: {
    repo: Repo;
    runtime: OttoRuntime;
    /** 기본 대화 번호(agent 모듈 line.threadId — chat.ts 의 mainId). 부를 때 묻는다 */
    mainThreadId: () => string;
    now?: () => number;
    log?: (m: string) => void;
  };
  private chain: Promise<void> = Promise.resolve();

  constructor(d: G2OttoBridge["d"]) {
    this.d = d;
  }

  /** 기본 대화(없으면 오류 — 기본 대화는 지울 수 없다) */
  thread(): Thread {
    const id = this.d.mainThreadId();
    const t = this.d.repo.getThread(id);
    if (!t) throw new Error(`기본 대화(${id})가 없음`);
    return t;
  }

  /** 「오토야 …」 한 문장을 보낸다(차례로). 끝날 때까지 기다리는 약속(시험용). wake: 「오토야」로 시작한 말 명령 턴(U29) */
  send(_deviceId: string, spoken: string, o: { wake?: WakeContext } = {}): Promise<void> {
    const text = stripWake(spoken);
    const run = this.chain.then(() => this.once(text, o.wake));
    this.chain = run.catch(() => {});
    return run;
  }

  private now(): number {
    return (this.d.now ?? Date.now)();
  }

  private async once(text: string, wake?: WakeContext): Promise<void> {
    const log = this.d.log ?? (() => {});
    let thread: Thread;
    try {
      thread = this.thread();
      const until = this.now() + WAIT_MS;
      while (this.d.runtime.isBusy(thread.id)) {
        if (this.now() > until) throw new Error("OTTO 가 앞 일을 하는 중");
        await new Promise((r) => setTimeout(r, 1000));
      }
    } catch (e) {
      log(`음성 → OTTO 대화 못 보냄: ${e instanceof Error ? e.message : String(e)}`);
      return;
    }
    this.d.repo.addMessage({ threadId: thread.id, role: "user", content: text, status: "complete", model: null, meta: { voice: true } });
    log(`음성 → OTTO 대화(${thread.id})`);
    const done = await new Promise<TurnEvent>((resolve) => {
      const turn = this.d.runtime.send(thread, `${text}\n${VOICE_NOTE}`, wake ? { wake } : {});
      const off = turn.subscribe((e) => {
        if (e.type === "done" || e.type === "error") {
          off();
          resolve(e);
        }
      });
    });
    if (done.type !== "done" || done.isError) log(`음성 → OTTO 대화 답 실패(${thread.id})`);
  }
}
