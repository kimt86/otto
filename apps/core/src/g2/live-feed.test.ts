import { describe, expect, it } from "vitest";
import { openDb } from "../db/db.ts";
import { Repo } from "../db/repo.ts";
import { hintKey, LiveFeed, THROTTLE_MS, WAIT_FORGET_MS, type LiveEvent } from "./live-feed.ts";
import { SuggestionJudge } from "./suggestions.ts";

/** 시계·타이머를 손으로 돌리는 feed */
function setup() {
  let clock = 1_000_000;
  const timers: { at: number; fn: () => void; id: number }[] = [];
  let seq = 0;
  const feed = new LiveFeed({
    now: () => clock,
    setTimer: (fn, ms) => {
      const id = ++seq;
      timers.push({ at: clock + ms, fn, id });
      return id;
    },
    clearTimer: (id) => {
      const i = timers.findIndex((t) => t.id === id);
      if (i >= 0) timers.splice(i, 1);
    },
  });
  const advance = (ms: number) => {
    clock += ms;
    for (;;) {
      const due = timers.filter((t) => t.at <= clock).sort((a, b) => a.at - b.at)[0];
      if (!due) break;
      timers.splice(timers.indexOf(due), 1);
      due.fn();
    }
  };
  return { feed, advance, timers };
}
const cap = (id: number, text: string, final = false): LiveEvent => ({ t: "caption", deviceId: "d1", c: { id, at: "2026-11-12T05:00:00.000Z", text, final } });

describe("앱 실시간 보기 내보내기(LiveFeed)", () => {
  it("보는 화면이 없으면 아무것도 내보내지 않고 타이머도 걸지 않는다 — 기억만 한다", () => {
    const { feed, timers } = setup();
    feed.emit(cap(1, "안녕"));
    feed.emit(cap(1, "안녕하세요"));
    feed.emit({ t: "recap", deviceId: "d1", lines: ["요점 하나"], at: "2026-11-12T05:00:00.000Z" });
    expect(timers).toHaveLength(0);
    expect(feed.remembered("d1")).toMatchObject({ interim: { id: 1, text: "안녕하세요" }, recap: { lines: ["요점 하나"] } });
  });

  it("말하는 중 자막은 THROTTLE_MS 에 한 번 마지막 것만, 확정은 바로 — 확정이 오면 미뤄 둔 말하는 중 자막은 버린다", () => {
    const { feed, advance } = setup();
    const got: LiveEvent[] = [];
    feed.subscribe((e) => got.push(e));
    feed.emit(cap(1, "가"));
    feed.emit(cap(1, "가나"));
    feed.emit(cap(1, "가나다"));
    expect(got.map((e) => (e.t === "caption" ? e.c.text : ""))).toEqual(["가"]); // 첫 것은 바로
    advance(THROTTLE_MS);
    expect(got.map((e) => (e.t === "caption" ? e.c.text : ""))).toEqual(["가", "가나다"]); // 사이 것은 건너뜀
    feed.emit(cap(1, "가나다라"));
    feed.emit(cap(1, "가나다라마.", true));
    advance(THROTTLE_MS * 2);
    expect(got.map((e) => (e.t === "caption" ? `${e.c.text}${e.c.final ? "!" : ""}` : ""))).toEqual(["가", "가나다", "가나다라마.!"]);
    expect(feed.remembered("d1").interim).toBeNull();
  });

  it("말하는 중 번역(partial)도 줄이고, 다듬은 번역은 바로", () => {
    const { feed, advance } = setup();
    const got: LiveEvent[] = [];
    feed.subscribe((e) => got.push(e));
    const tr = (ko: string, stage: string): LiveEvent => ({ t: "translation", deviceId: "d1", id: 1, at: "x", ko, stage });
    feed.emit(tr("안", "partial"));
    feed.emit(tr("안녕", "partial"));
    feed.emit(tr("안녕하세요.", "polished"));
    expect(got.map((e) => (e.t === "translation" ? e.ko : ""))).toEqual(["안", "안녕하세요."]);
    advance(THROTTLE_MS);
    expect(got).toHaveLength(3); // 미뤄 둔 partial 은 그 뒤에 나간다(웹이 확정된 줄엔 partial 을 안 씀)
  });

  it("화면을 모두 닫으면 미뤄 둔 것을 버리고 타이머를 치운다", () => {
    const { feed, timers } = setup();
    const off = feed.subscribe(() => {});
    feed.emit(cap(1, "가"));
    feed.emit(cap(1, "가나"));
    expect(timers).toHaveLength(1);
    off();
    expect(timers).toHaveLength(0);
    expect(feed.size).toBe(0);
  });

  it("차례 기다리는 힌트는 기억해 두었다가 같은 열쇠의 힌트가 기록되면 지우고, 오래되면 잊는다", () => {
    const { feed, advance } = setup();
    const w = (title: string): LiveEvent => ({ t: "hint_wait", deviceId: "d1", w: { key: hintKey("curious", title), scene: "curious", kind: "answer", title, quote: "q", saidAt: "x" } });
    feed.emit(w("광합성: 빛으로 양분"));
    feed.emit(w("광합성: 빛으로 양분")); // 겹침은 하나
    feed.emit(w("다른 답"));
    expect(feed.remembered("d1").waits.map((x) => x.title)).toEqual(["광합성: 빛으로 양분", "다른 답"]);
    feed.emit({
      t: "hint",
      deviceId: "d1",
      key: hintKey("curious", "광합성 : 빛으로 양분!"),
      h: { id: 9, scene: "curious", kind: "answer", title: "광합성 : 빛으로 양분!", quote: "q", due: null, dueTime: null, saidAt: "x", createdAt: "x", shown: "glasses", shownAt: "x" },
    });
    expect(feed.remembered("d1").waits.map((x) => x.title)).toEqual(["다른 답"]);
    advance(WAIT_FORGET_MS);
    expect(feed.remembered("d1").waits).toEqual([]);
  });

  it("연결이 끊기면 말하는 중 자막을 잊는다(요점·상황은 남김)", () => {
    const { feed } = setup();
    feed.emit(cap(1, "가"));
    feed.emit({ t: "situation", deviceId: "d1", text: "회의 중", at: "x" });
    feed.dropped("d1");
    expect(feed.remembered("d1")).toMatchObject({ interim: null, situation: { text: "회의 중" } });
  });
});

describe("차례 기다리는 힌트 알림(SuggestionJudge onQueued)", () => {
  it("카드 간격 안이라 줄에 세운 힌트는 기록 전에 onQueued 로 한 번 알린다(같은 제목은 한 번)", () => {
    const now = Date.parse("2026-11-12T05:00:00.000Z");
    const queued: string[] = [];
    const judge = new SuggestionJudge({
      repo: new Repo(openDb(":memory:")),
      ask: null,
      now: () => now,
      show: () => true,
      setTimer: () => 0,
      onQueued: (v, saidAt) => queued.push(`${v.deviceId}:${v.scene}:${v.title}:${v.quote}:${saidAt}`),
    });
    const d = (title: string, key: string) => ({ title, quote: "근거", rule: "l1:0", kind: "leave", key });
    const said = new Date(now).toISOString();
    judge.offer("g2", "leave", d("떠나기 전: 주차", "a"), said); // 바로 안경
    judge.offer("g2", "leave", d("떠나기 전: 우산", "b"), said); // 줄
    expect(queued).toEqual([`g2:leave:떠나기 전: 우산:근거:${said}`]);
    expect(judge.waitingCount("g2")).toBe(1);
  });
});
