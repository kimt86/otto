import { describe, expect, it } from "vitest";
import type { TurnEvent } from "../agent/session.ts";
import { openDb } from "../db/db.ts";
import { Repo, type Thread } from "../db/repo.ts";
import { EventBus } from "../events/bus.ts";
import { G2_NOTE, G2OttoBridge, glassLine, stripWake, THREAD_KEY, THREAD_TITLE, type OttoRuntime } from "./otto-bridge.ts";

const done = (content: string): TurnEvent => ({ type: "done", content, model: "m", meta: { warm: true, ttftMs: 1, durationMs: 1 } });

function setup(reply: TurnEvent | ((text: string) => TurnEvent), o: { ask?: (s: string, p: string) => Promise<string> } = {}) {
  const repo = new Repo(openDb(":memory:"));
  const bus = new EventBus(repo);
  const sent: { thread: Thread; text: string; wake?: unknown }[] = [];
  const hints: [string, string, string][] = [];
  let busy = false;
  const runtime: OttoRuntime = {
    send: (thread, text, o) => {
      sent.push({ thread, text, ...(o?.wake ? { wake: o.wake } : {}) });
      return {
        subscribe: (fn) => {
          queueMicrotask(() => fn(typeof reply === "function" ? reply(text) : reply));
          return () => {};
        },
      };
    },
    isBusy: () => busy,
  };
  const b = new G2OttoBridge({ repo, bus, runtime, hint: (d, title, quote, key) => hints.push([d, title, key.split(":").at(-1)!]), ...(o.ask ? { ask: o.ask } : {}) });
  return { repo, b, sent, hints, setBusy: (v: boolean) => (busy = v) };
}

describe("안경 → OTTO 대화(10-30 사용자 「오토야 하면 OTTO 대화에 바로, 안경 대화는 따로, 안경엔 늘 짧게 요약」)", () => {
  it("부름을 떼고 전용 대화 「안경 대화」에 사용자 말로 넣고, 턴 글엔 안경 지침, 「알아보는 중」 힌트 → 「안경:」 줄 힌트", async () => {
    const { repo, b, sent, hints } = setup(done("세션 3개 중 soom 이 테스트 중이에요.\n\n안경: soom 테스트 중, 나머지 둘 쉼"));
    await b.send("g2-a", "오토야, 개발 상황 알려 줘");
    const id = repo.getKv(THREAD_KEY)!;
    expect(repo.getThread(id)!.title).toBe(THREAD_TITLE);
    expect(repo.listMessages(id).map((m) => [m.role, m.content])).toEqual([["user", "개발 상황 알려 줘"]]);
    expect(sent[0]!.text).toBe(`개발 상황 알려 줘\n${G2_NOTE}`);
    expect(hints).toEqual([
      ["g2-a", "「개발 상황 알려 줘」 알아보는 중입니다.", "ack"],
      ["g2-a", "soom 테스트 중, 나머지 둘 쉼", "done"],
    ]);
    // 다음 말도 같은 대화
    await b.send("g2-a", "오토야 soom 에 테스트 다시 돌려 달라고 해");
    expect(repo.getKv(THREAD_KEY)).toBe(id);
    expect(sent.map((x) => x.thread.id)).toEqual([id, id]);
  });

  it("「오토야」 말 명령 턴(U29)이면 wake 를 런타임에 넘긴다(그 턴의 쓰기는 말 명령 서비스로), 보통 말은 안 넘김", async () => {
    const { b, sent } = setup(done("안경: 메일 확인 카드 올림"));
    await b.send("g2-a", "오토야 김 대리한테 메일 보내", { wake: { utterance: "오토야 김 대리한테 메일 보내", via: "glass" } });
    await b.send("g2-a", "일정 알려 줘, 오토");
    expect(sent[0]!.wake).toEqual({ utterance: "오토야 김 대리한테 메일 보내", via: "glass" });
    expect(sent[1]!.wake).toBeUndefined();
  });

  it("「안경:」 줄이 없으면 가벼운 모델 요약, 그것도 실패하면 첫 문장. 대화를 지웠으면 새 대화", async () => {
    const a = setup(done("승인 카드를 올렸어요. soom 세션에 보낼게요."), { ask: async () => "승인 카드 올림 — soom 테스트 지시" });
    await a.b.send("g2-a", "오토야 테스트 돌려");
    expect(a.hints.at(-1)![1]).toBe("승인 카드 올림 — soom 테스트 지시");
    const c = setup(done("승인 카드를 올렸어요. soom 세션에 보낼게요."), { ask: async () => Promise.reject(new Error("x")) });
    await c.b.send("g2-a", "오토야 테스트 돌려");
    expect(c.hints.at(-1)![1]).toBe("승인 카드를 올렸어요.");
    const old = c.repo.getKv(THREAD_KEY)!;
    c.repo.archiveThread(old);
    await c.b.send("g2-a", "오토야 또");
    expect(c.repo.getKv(THREAD_KEY)).not.toBe(old);
  });

  it("턴이 실패하면 안경에 실패 힌트", async () => {
    const { b, hints } = setup({ type: "error", error: "x", content: "", model: null, meta: { warm: true, ttftMs: null, durationMs: 1 } });
    await b.send("g2-a", "오토야 일정");
    expect(hints.at(-1)![1]).toContain("OTTO 답 실패");
  });

  it("glassLine·stripWake", () => {
    expect(glassLine("본문\n**안경:** 3개 중 1개 실패\n")).toBe("3개 중 1개 실패");
    expect(glassLine("안경: 첫\n본문\n안경： 마지막")).toBe("마지막");
    expect(glassLine("요약 없음")).toBeNull();
    expect(stripWake("오토야, 일정 알려 줘")).toBe("일정 알려 줘");
    expect(stripWake("어 오토야 오늘 날씨")).toBe("오늘 날씨");
    expect(stripWake("오토야")).toBe("오토야");
    expect(stripWake("オトヤ。내일 날씨")).toBe("내일 날씨");
  });
});
