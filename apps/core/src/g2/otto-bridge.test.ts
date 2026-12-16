import { describe, expect, it } from "vitest";
import type { TurnEvent } from "../agent/session.ts";
import { openDb } from "../db/db.ts";
import { Repo, type Thread } from "../db/repo.ts";
import { EventBus } from "../events/bus.ts";
import { G2OttoBridge, stripWake, THREAD_KEY, threadTitle, VOICE_NOTE, type OttoRuntime } from "./otto-bridge.ts";

const done = (content: string): TurnEvent => ({ type: "done", content, model: "m", meta: { warm: true, ttftMs: 1, durationMs: 1 } });

function setup(reply: TurnEvent) {
  const repo = new Repo(openDb(":memory:"));
  const bus = new EventBus(repo);
  const sent: { thread: Thread; text: string; wake?: unknown }[] = [];
  const runtime: OttoRuntime = {
    send: (thread, text, o) => {
      sent.push({ thread, text, ...(o?.wake ? { wake: o.wake } : {}) });
      return {
        subscribe: (fn) => {
          queueMicrotask(() => fn(reply));
          return () => {};
        },
      };
    },
    isBusy: () => false,
  };
  const b = new G2OttoBridge({ repo, bus, runtime });
  return { repo, b, sent };
}

describe("듣는 기기 → OTTO 대화(10-30 사용자 「오토야 하면 OTTO 대화에 바로, 그 대화는 따로」)", () => {
  it("부름을 떼고 전용 대화 「음성 대화」에 사용자 말로 넣고, 턴 글엔 음성 지침", async () => {
    const { repo, b, sent } = setup(done("세션 3개 중 soom 이 테스트 중이에요."));
    await b.send("g2-a", "오토야, 개발 상황 알려 줘");
    const id = repo.getKv(THREAD_KEY)!;
    expect(repo.getThread(id)!.title).toBe(threadTitle());
    expect(threadTitle()).toBe("음성 대화");
    expect(repo.listMessages(id).map((m) => [m.role, m.content])).toEqual([["user", "개발 상황 알려 줘"]]);
    expect(sent[0]!.text).toBe(`개발 상황 알려 줘\n${VOICE_NOTE}`);
    // 다음 말도 같은 대화
    await b.send("g2-a", "오토야 soom 에 테스트 다시 돌려 달라고 해");
    expect(repo.getKv(THREAD_KEY)).toBe(id);
    expect(sent.map((x) => x.thread.id)).toEqual([id, id]);
  });

  it("「오토야」 말 명령 턴(U29)이면 wake 를 런타임에 넘긴다(그 턴의 쓰기는 말 명령 서비스로), 보통 말은 안 넘김. 대화를 지웠으면 새 대화", async () => {
    const { repo, b, sent } = setup(done("메일 확인 카드 올림"));
    await b.send("g2-a", "오토야 김 대리한테 메일 보내", { wake: { utterance: "오토야 김 대리한테 메일 보내", via: "glass" } });
    await b.send("g2-a", "일정 알려 줘, 오토");
    expect(sent[0]!.wake).toEqual({ utterance: "오토야 김 대리한테 메일 보내", via: "glass" });
    expect(sent[1]!.wake).toBeUndefined();
    const old = repo.getKv(THREAD_KEY)!;
    repo.archiveThread(old);
    await b.send("g2-a", "오토야 또");
    expect(repo.getKv(THREAD_KEY)).not.toBe(old);
  });

  it("stripWake", () => {
    expect(stripWake("오토야, 일정 알려 줘")).toBe("일정 알려 줘");
    expect(stripWake("어 오토야 오늘 날씨")).toBe("오늘 날씨");
    expect(stripWake("오토야")).toBe("오토야");
    expect(stripWake("オトヤ。내일 날씨")).toBe("내일 날씨");
  });
});
