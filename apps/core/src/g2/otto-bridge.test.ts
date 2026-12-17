import { describe, expect, it } from "vitest";
import type { TurnEvent } from "../agent/session.ts";
import { openDb } from "../db/db.ts";
import { Repo, type Thread } from "../db/repo.ts";
import { G2OttoBridge, stripWake, VOICE_NOTE, WAIT_MS, type OttoRuntime } from "./otto-bridge.ts";

const done = (content: string): TurnEvent => ({ type: "done", content, model: "m", meta: { warm: true, ttftMs: 1, durationMs: 1 } });

function setup(reply: TurnEvent, o: { busy?: () => boolean; now?: () => number } = {}) {
  const repo = new Repo(openDb(":memory:"));
  const main = repo.createThread("기본 대화");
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
    isBusy: o.busy ?? (() => false),
  };
  const logs: string[] = [];
  const b = new G2OttoBridge({ repo, runtime, mainThreadId: () => main.id, log: (m) => logs.push(m), ...(o.now ? { now: o.now } : {}) });
  return { repo, b, sent, main, logs };
}

describe("듣는 기기 → OTTO 기본 대화(O-67 — 예전 전용 「음성 대화」 대신)", () => {
  it("부름을 떼고 기본 대화에 사용자 말(meta.voice)로 넣고, 턴 글엔 음성 지침. 옛 전용 대화 kv·대화는 건드리지 않는다", async () => {
    const { repo, b, sent, main } = setup(done("세션 3개 중 soom 이 테스트 중이에요."));
    const old = repo.createThread("음성 대화");
    repo.setKv("g2.momo_thread", old.id);
    await b.send("g2-a", "오토야, 개발 상황 알려 줘");
    expect(repo.listMessages(main.id).map((m) => [m.role, m.content, m.meta])).toEqual([["user", "개발 상황 알려 줘", { voice: true }]]);
    expect(sent[0]!.text).toBe(`개발 상황 알려 줘\n${VOICE_NOTE}`);
    await b.send("g2-a", "오토야 soom 에 테스트 다시 돌려 달라고 해");
    expect(sent.map((x) => x.thread.id)).toEqual([main.id, main.id]);
    expect(repo.getThread(main.id)!.title).toBe("기본 대화");
    // 옛 것은 그대로(지우지도 쓰지도 않음)
    expect(repo.getKv("g2.momo_thread")).toBe(old.id);
    expect(repo.listMessages(old.id)).toEqual([]);
    expect(repo.getThread(old.id)!.archived).toBeFalsy();
  });

  it("「오토야」 말 명령 턴(U29)이면 wake 를 런타임에 넘긴다, 보통 말은 안 넘김", async () => {
    const { b, sent } = setup(done("메일 확인 카드 올림"));
    await b.send("g2-a", "오토야 김 대리한테 메일 보내", { wake: { utterance: "오토야 김 대리한테 메일 보내", via: "glass" } });
    await b.send("g2-a", "일정 알려 줘, 오토");
    expect(sent[0]!.wake).toEqual({ utterance: "오토야 김 대리한테 메일 보내", via: "glass" });
    expect(sent[1]!.wake).toBeUndefined();
  });

  it("기본 대화가 답하는 중이면 기다렸다 보내고, WAIT_MS 가 지나도 바쁘면 넣지 않는다", async () => {
    const clock = { t: 0 };
    let busy = true;
    const { repo, b, sent, main, logs } = setup(done("네"), { busy: () => busy, now: () => clock.t });
    const p = b.send("g2-a", "오토야 일정");
    await new Promise((r) => setTimeout(r, 10));
    expect(sent).toHaveLength(0);
    busy = false;
    await p;
    expect(sent).toHaveLength(1);

    busy = true;
    clock.t = 0;
    const q = b.send("g2-a", "오토야 또");
    await new Promise((r) => setTimeout(r, 10));
    clock.t = WAIT_MS + 1;
    await q;
    expect(sent).toHaveLength(1);
    expect(repo.listMessages(main.id)).toHaveLength(1);
    expect(logs.some((l) => l.includes("못 보냄"))).toBe(true);
  }, 10_000);

  it("stripWake", () => {
    expect(stripWake("오토야, 일정 알려 줘")).toBe("일정 알려 줘");
    expect(stripWake("어 오토야 오늘 날씨")).toBe("오늘 날씨");
    expect(stripWake("오토야")).toBe("오토야");
    expect(stripWake("オトヤ。내일 날씨")).toBe("내일 날씨");
  });
});
