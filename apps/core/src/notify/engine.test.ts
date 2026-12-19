// 알림 엔진·정책·스케줄러 시험(U30). 시계는 고정(한국 시각 문자열로 정함). 시험 자료는 가짜.
import { mkdtempSync, readdirSync, readFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { openDb } from "../db/db.ts";
import { Repo, type StoredEvent } from "../db/repo.ts";
import { EventBus } from "../events/bus.ts";
import type { PushMessage } from "../push/service.ts";
import { TodoStore } from "../todos/store.ts";
import type { DraftProvider } from "./drafts.ts";
import { NotificationEngine, type PushPort } from "./engine.ts";
import { DEFAULT_RHYTHM, firedKey, isQuiet, nextRhythm, quietEnd, readRhythm, rhythmAt, RHYTHM_KV, writeRhythm } from "./policy.ts";
import { RhythmScheduler } from "./scheduler.ts";
import { rhythmRoutes } from "../api/rhythm.ts";
import { setLanguage } from "../i18n.ts";

const KST = (s: string) => Date.parse(`${s}+09:00`);

function setup(start = "2026-12-08T14:00:00", o: { provider?: DraftProvider; messageFor?: PushPort["messageFor"] } = {}) {
  let now = KST(start);
  const repo = new Repo(openDb(path.join(mkdtempSync(path.join(tmpdir(), "otto-notify-")), "otto.db")));
  const bus = new EventBus(repo);
  const pushed: PushMessage[] = [];
  const push: PushPort = {
    notify: async (m) => (pushed.push(m), { sent: 1, failed: 0 }),
    messageFor: o.messageFor ?? (() => null),
  };
  const engine = new NotificationEngine({ repo, push, now: () => now });
  const todos = new TodoStore({ repo, bus, now: () => now });
  const provider: DraftProvider = o.provider ?? { draft: (k, day) => ({ title: k === "briefing" ? "아침 브리핑" : "저녁 정리", body: `${day} 초안` }) };
  const scheduler = new RhythmScheduler({ repo, engine, provider, todos: () => todos });
  return {
    repo,
    bus,
    engine,
    todos,
    scheduler,
    pushed,
    set: (s: string) => void (now = KST(s)),
    advance: (ms: number) => void (now += ms),
  };
}

describe("정책 값(kv)", () => {
  it("기본값: 평일 07:30·21:30, 주말 09:00·21:30, 조용 22:30~07:00, 하루 권유 3개", () => {
    const s = setup();
    expect(readRhythm(s.repo)).toEqual(DEFAULT_RHYTHM);
    expect(DEFAULT_RHYTHM).toMatchObject({ weekday: { briefing: "07:30", wrap: "21:30" }, weekend: { briefing: "09:00", wrap: "21:30" }, quiet: { from: "22:30", to: "07:00" }, suggestCap: 3 });
  });

  it("토요일의 브리핑 예정 시각은 09:00, 월요일은 07:30", () => {
    const r = DEFAULT_RHYTHM;
    // 2026-12-12 토요일, 2026-12-14 월요일
    expect(rhythmAt("briefing", "2026-12-12", r)).toBe(KST("2026-12-12T09:00:00"));
    expect(rhythmAt("briefing", "2026-12-14", r)).toBe(KST("2026-12-14T07:30:00"));
    expect(rhythmAt("wrap", "2026-12-13", r)).toBe(KST("2026-12-13T21:30:00"));
    // 금요일 밤에서 다음 브리핑 = 토요일 09:00, 일요일 낮에서 = 월요일 07:30
    expect(nextRhythm("briefing", KST("2026-12-11T22:00:00"), r)).toBe(KST("2026-12-12T09:00:00"));
    expect(nextRhythm("briefing", KST("2026-12-13T12:00:00"), r)).toBe(KST("2026-12-14T07:30:00"));
    // 주 중반 점검은 수요일만
    expect(rhythmAt("midweek", "2026-12-09", r)).toBe(KST("2026-12-09T12:00:00"));
    expect(rhythmAt("midweek", "2026-12-10", r)).toBeNull();
  });

  it("kv 로 평일 브리핑을 08:00 으로 바꾸면 다음 예정이 따라 바뀐다", () => {
    const s = setup();
    const from = KST("2026-12-08T22:00:00"); // 화요일 밤
    expect(nextRhythm("briefing", from, readRhythm(s.repo))).toBe(KST("2026-12-09T07:30:00"));
    s.repo.setKv(RHYTHM_KV.weekdayBriefing, "08:00");
    expect(nextRhythm("briefing", from, readRhythm(s.repo))).toBe(KST("2026-12-09T08:00:00"));
    // writeRhythm 도 같은 kv
    writeRhythm(s.repo, { weekday: { briefing: "06:45" } });
    expect(s.repo.getKv(RHYTHM_KV.weekdayBriefing)).toBe("06:45");
    expect(() => writeRhythm(s.repo, { weekday: { briefing: "25:00" } })).toThrow();
    expect(() => writeRhythm(s.repo, { suggestCap: -1 })).toThrow();
    // 틀린 kv 값은 기본값으로 읽는다
    s.repo.setKv(RHYTHM_KV.weekendWrap, "밤");
    s.repo.setKv(RHYTHM_KV.suggestCap, "많이");
    expect(readRhythm(s.repo)).toMatchObject({ weekend: { wrap: "21:30" }, suggestCap: 3 });
  });

  it("조용 시간: 22:30 부터 07:00 전까지, 끝나는 때는 다음 07:00", () => {
    const r = DEFAULT_RHYTHM;
    expect(isQuiet(KST("2026-12-08T22:29:00"), r)).toBe(false);
    expect(isQuiet(KST("2026-12-08T22:30:00"), r)).toBe(true);
    expect(isQuiet(KST("2026-12-09T06:59:00"), r)).toBe(true);
    expect(isQuiet(KST("2026-12-09T07:00:00"), r)).toBe(false);
    expect(quietEnd(KST("2026-12-08T23:00:00"), r)).toBe(KST("2026-12-09T07:00:00"));
    expect(quietEnd(KST("2026-12-09T03:00:00"), r)).toBe(KST("2026-12-09T07:00:00"));
    expect(isQuiet(KST("2026-12-09T03:00:00"), { quiet: { from: "07:00", to: "07:00" } })).toBe(false);
  });
});

describe("알림 엔진", () => {
  it("23:00 에 만든 suggest 알림은 푸시되지 않고 다음 날 07:00 에 나간다", async () => {
    const s = setup("2026-12-08T23:00:00");
    const r = await s.engine.notify({ kind: "suggest", title: "산책 어때요?" });
    expect(r.status).toBe("held");
    expect(r.notification.deliverAt).toBe(new Date(KST("2026-12-09T07:00:00")).toISOString());
    expect(s.pushed).toHaveLength(0);
    s.set("2026-12-09T03:00:00");
    await s.scheduler.tick();
    expect(s.pushed).toHaveLength(0);
    s.set("2026-12-09T06:59:30");
    await s.scheduler.tick();
    expect(s.pushed).toHaveLength(0);
    s.set("2026-12-09T07:00:00");
    await s.scheduler.tick();
    expect(s.pushed).toEqual([expect.objectContaining({ title: "산책 어때요?", url: "/#/today" })]);
    expect(s.engine.get(r.notification.id)).toMatchObject({ status: "sent", deliveredAt: new Date(KST("2026-12-09T07:00:00")).toISOString() });
    s.advance(30_000);
    await s.scheduler.tick();
    expect(s.pushed).toHaveLength(1);
  });

  it("밤사이 모은 알림이 여럿이면 07:00 뒤 한 줄로 묶어 한 번에", async () => {
    const s = setup("2026-12-08T23:10:00");
    await s.engine.notify({ kind: "suggest", title: "물 마시기" });
    await s.engine.notify({ kind: "my_turn", title: "세션이 끝났어요" });
    s.set("2026-12-09T07:00:30");
    expect(await s.engine.flush()).toBe(2);
    expect(s.pushed).toHaveLength(1);
    expect(s.pushed[0]).toMatchObject({ title: "OTTO · 알림 2개", body: "물 마시기 · 세션이 끝났어요" });
  });

  it("조용 시간에도 command(명령 결과)·live(승인 카드)는 바로", async () => {
    const s = setup("2026-12-08T23:30:00");
    expect((await s.engine.notify({ kind: "command", title: "할 일에 넣었어요" })).status).toBe("sent");
    expect((await s.engine.notify({ kind: "my_turn", title: "Claude Code 권한 요청", live: true })).status).toBe("sent");
    expect((await s.engine.notify({ kind: "my_turn", title: "보고" })).status).toBe("held");
    expect(s.pushed.map((m) => m.title)).toEqual(["할 일에 넣었어요", "Claude Code 권한 요청"]);
  });

  it("같은 날 suggest 4번째는 capped 되어 그날 저녁 정리로 미뤄진다 — 정리 알림이 묶는다", async () => {
    const s = setup("2026-12-08T10:00:00");
    for (let i = 1; i <= 3; i++) expect((await s.engine.notify({ kind: "suggest", title: `권유 ${i}` })).status).toBe("sent");
    const fourth = await s.engine.notify({ kind: "suggest", title: "권유 4" });
    expect(fourth.status).toBe("capped");
    expect(fourth.notification).toMatchObject({ capped: true, deferredTo: "2026-12-08", deliveredAt: null });
    // midweek 도 같은 상한
    expect((await s.engine.notify({ kind: "midweek", title: "주 중반" })).status).toBe("capped");
    expect(s.pushed).toHaveLength(3);
    // 저녁 정리(21:30)가 미뤄 둔 권유를 묶는다
    s.set("2026-12-08T21:30:00");
    await s.scheduler.tick();
    expect(s.pushed).toHaveLength(4);
    expect(s.pushed[3]).toMatchObject({ title: "저녁 정리" });
    expect(s.pushed[3]!.body).toContain("미뤄 둔 권유 2개");
    const wrap = s.engine.byRef("rhythm:wrap:2026-12-08")!;
    expect(s.engine.get(fourth.notification.id)).toMatchObject({ status: "folded", foldedInto: wrap.id });
    expect(s.engine.deferredFor("2026-12-08")).toHaveLength(0);
    // 다음 날은 다시 3개
    s.set("2026-12-09T10:00:00");
    expect((await s.engine.notify({ kind: "suggest", title: "새 날" })).status).toBe("sent");
  });

  it("저녁 정리가 이미 나간 뒤 넘친 권유는 다음 날 정리로", async () => {
    const s = setup("2026-12-08T21:40:00");
    s.repo.setKv(firedKey("wrap"), "2026-12-08");
    s.repo.setKv(RHYTHM_KV.suggestCap, "0");
    expect((await s.engine.notify({ kind: "suggest", title: "늦은 권유" })).notification.deferredTo).toBe("2026-12-09");
  });

  it("my_turn 은 10개를 보내도 막히지 않는다(조용 시간 밖), command 도 상한에 세지 않는다", async () => {
    const s = setup("2026-12-08T15:00:00");
    for (let i = 0; i < 10; i++) expect((await s.engine.notify({ kind: "my_turn", title: `내 차례 ${i}` })).status).toBe("sent");
    for (let i = 0; i < 5; i++) expect((await s.engine.notify({ kind: "command", title: `명령 ${i}` })).status).toBe("sent");
    expect(s.pushed).toHaveLength(15);
    expect(s.engine.cappedCount("2026-12-08")).toBe(0);
    expect((await s.engine.notify({ kind: "suggest", title: "권유" })).status).toBe("sent");
  });

  it("같은 ref 는 한 번만", async () => {
    const s = setup();
    expect((await s.engine.notify({ kind: "pre_event", title: "a", ref: "todo:1:x" })).status).toBe("sent");
    expect((await s.engine.notify({ kind: "pre_event", title: "a", ref: "todo:1:x" })).status).toBe("duplicate");
    expect(s.pushed).toHaveLength(1);
  });

  it("버스: otto.report → my_turn(조용 시간이면 모아 둠), 코치 자리는 그 종류, push:false 는 없음. 바탕 푸시 이벤트는 live my_turn", async () => {
    const approvalMsg: PushMessage = { title: "OTTO 승인 요청", body: "메일 보내기", url: "/#/approvals", tag: "a1" };
    const s = setup("2026-12-08T23:00:00", { messageFor: (e) => (e.type === "approval.created" ? approvalMsg : null) });
    const ev = (type: string, data: unknown): StoredEvent => ({ id: 0, ts: "", type, data });
    expect(s.engine.inputFor(ev("otto.report", { preview: "작업 #5 끝냈어요", messageId: "m1" }))).toMatchObject({ kind: "my_turn", title: "OTTO", body: "작업 #5 끝냈어요", ref: "msg:m1", url: "/#/today" });
    expect(s.engine.inputFor(ev("otto.report", { preview: "브리핑", coach: "briefing" }))).toMatchObject({ kind: "briefing" });
    // 공유(O-60): openThread 면 누를 때 그 대화
    expect(s.engine.inputFor(ev("otto.report", { preview: "이건 …", threadId: "t 1", openThread: true }))).toMatchObject({ url: "/#/today?thread=t%201" });
    expect(s.engine.inputFor(ev("otto.report", { preview: "돌아보기", coach: "review" }))).toMatchObject({ kind: "review" });
    expect(s.engine.inputFor(ev("otto.report", { preview: "조용히", push: false }))).toBeNull();
    expect(s.engine.inputFor(ev("approval.created", { approvalId: "x" }))).toMatchObject({ kind: "my_turn", live: true, title: "OTTO 승인 요청" });
    // 영상 → 글(O-61): 링크로 맡긴 글이 끝나면 그 글로, 실패면 까닭과 도구로(조용 시간이면 모아 둠 — live 아님)
    expect(s.engine.inputFor(ev("videos.post_ready", { videoId: "u-0123456ab", title: "가짜 글", folder: "fake user", file: "2026-12-10_가짜.md", finishedAt: "t1" }))).toEqual({
      kind: "my_turn",
      title: "글 다 됐어요",
      body: "가짜 글",
      url: "/#/tools/youtube/p/fake%20user/2026-12-10_%EA%B0%80%EC%A7%9C.md",
      tag: "otto-video-u-0123456ab",
      ref: "video:u-0123456ab:t1",
    });
    expect(s.engine.inputFor(ev("videos.post_failed", { videoId: "u-0123456ab", title: "가짜 글", error: "Soniox 키가 없습니다" }))).toMatchObject({ kind: "my_turn", title: "영상을 글로 못 만들었어요", body: "가짜 글 — Soniox 키가 없습니다", url: "/#/tools/youtube" });
    expect(s.engine.inputFor(ev("videos.post_failed", {}))).toBeNull();

    s.engine.attach(s.bus);
    s.bus.publish("otto.report", { preview: "밤 보고", messageId: "m2" });
    s.bus.publish("approval.created", { approvalId: "x", status: "pending" });
    await new Promise((r) => setTimeout(r, 0));
    expect(s.pushed.map((m) => m.title)).toEqual(["OTTO 승인 요청"]);
    expect(s.engine.byRef("msg:m2")).toMatchObject({ kind: "my_turn", status: "held" });
  });
});

describe("리듬 스케줄러", () => {
  it("브리핑·정리 시각에 그날 한 번, 오래 지나 core 가 떴으면 그날 것은 안 냄", async () => {
    const s = setup("2026-12-08T07:29:30");
    await s.scheduler.tick();
    expect(s.pushed).toHaveLength(0);
    s.set("2026-12-08T07:30:00");
    await s.scheduler.tick();
    s.advance(30_000);
    await s.scheduler.tick();
    expect(s.pushed).toEqual([expect.objectContaining({ title: "아침 브리핑", body: "2026-12-08 초안", tag: "otto-briefing" })]);
    expect(s.engine.byRef("rhythm:briefing:2026-12-08")).toMatchObject({ kind: "briefing", status: "sent" });
    // 다음 날(목요일) core 가 12:00 에 처음 돌면(3시간 넘김) 그날 브리핑은 안 냄
    s.set("2026-12-10T12:00:00");
    await s.scheduler.tick();
    expect(s.pushed).toHaveLength(1);
  });

  it("싣는 것(매일 질문 O-29): 정한 시각의 리듬 푸시 맨 앞에 싣고, 초안이 없으면 혼자, 「바로 한 번」에는 싣지 않는다", async () => {
    const s = setup("2026-12-08T07:30:10", { provider: { draft: (k) => (k === "wrap" ? null : { title: "아침 브리핑", body: "할 일 3개" }) } });
    const calls: string[] = [];
    s.scheduler.addRider("질문", async (kind, day) => {
      calls.push(`${kind} ${day}`);
      return kind === "midweek" ? null : { lead: `${kind} 질문?`, alone: { kind: "question", title: "질문", body: `${kind} 질문?`, ref: `daily:${kind}:${day}` } };
    });
    await s.scheduler.tick();
    expect(s.pushed.map((m) => m.body)).toEqual(["briefing 질문? · 할 일 3개"]);
    s.set("2026-12-08T21:30:10");
    await s.scheduler.tick();
    // 저녁 정리 초안이 없는 날 → 질문 알림만 혼자
    expect(s.pushed.map((m) => m.body)).toEqual(["briefing 질문? · 할 일 3개", "wrap 질문?"]);
    await s.scheduler.fire("briefing", "2026-12-08");
    expect(calls).toEqual(["briefing 2026-12-08", "wrap 2026-12-08"]);
  });

  it("토요일 아침: 07:30 엔 아무것도, 09:00 에 브리핑", async () => {
    const s = setup("2026-12-12T07:30:00");
    await s.scheduler.tick();
    expect(s.pushed).toHaveLength(0);
    s.set("2026-12-12T09:00:00");
    await s.scheduler.tick();
    expect(s.pushed.map((m) => m.title)).toEqual(["아침 브리핑"]);
  });

  it("kv 로 평일 브리핑을 08:00 으로 바꾸면 07:30 엔 안 나가고 08:00 에", async () => {
    const s = setup("2026-12-08T07:00:00");
    s.repo.setKv(RHYTHM_KV.weekdayBriefing, "08:00");
    s.set("2026-12-08T07:30:00");
    await s.scheduler.tick();
    expect(s.pushed).toHaveLength(0);
    s.set("2026-12-08T08:00:00");
    await s.scheduler.tick();
    expect(s.pushed).toHaveLength(1);
  });

  it("주 중반 점검: 초안 제공자가 null 이면 안 냄, 있으면 수요일 12:00 에 midweek(상한에 셈)", async () => {
    const s = setup("2026-12-09T12:00:00", { provider: { draft: (k) => (k === "midweek" ? { title: "주 중반 점검", body: "운동 목표가 늦어요" } : null) } });
    await s.scheduler.tick();
    expect(s.engine.byRef("rhythm:midweek:2026-12-09")).toMatchObject({ kind: "midweek", status: "sent" });
    expect(s.engine.cappedCount("2026-12-09")).toBe(1);
    const n = setup("2026-12-09T12:00:00", { provider: { draft: () => null } });
    await n.scheduler.tick();
    expect(n.pushed).toHaveLength(0);
  });

  it("remind_at 10:00 인 할 일이 있으면 10:00 에 그 할 일 알림이 하나 나간다", async () => {
    const s = setup("2026-12-08T09:50:00");
    s.repo.setKv(firedKey("briefing"), "2026-12-08"); // 아침 브리핑은 이미 나감
    await s.scheduler.tick(); // 확인 위치를 둔다
    const { todo } = s.todos.create({ title: "보고서 보내기", remindAt: new Date(KST("2026-12-08T10:00:00")).toISOString() });
    s.todos.create({ title: "알림 없는 일" });
    s.set("2026-12-08T09:59:30");
    await s.scheduler.tick();
    expect(s.pushed).toHaveLength(0);
    s.set("2026-12-08T10:00:00");
    await s.scheduler.tick();
    s.advance(30_000);
    await s.scheduler.tick();
    s.advance(30_000);
    await s.scheduler.tick();
    expect(s.pushed).toEqual([expect.objectContaining({ title: "할 일 · 보고서 보내기", tag: `todo-${todo.id}` })]);
    expect(s.engine.listDay("2026-12-08").filter((n) => n.kind === "pre_event")).toHaveLength(1);
  });

  it("시각 있는 할 일(말 명령 출처)은 알림 시각을 안 줘도 그 시각에 pre_event 알림 하나가 나간다(G3-3)", async () => {
    const s = setup("2026-12-08T14:50:00");
    s.repo.setKv(firedKey("briefing"), "2026-12-08");
    await s.scheduler.tick();
    const { todo } = s.todos.create({ title: "치과", dueDate: "2026-12-08", dueTime: "15:00" }, { source: "command" });
    expect(todo.remindAt).toBe(new Date(KST("2026-12-08T15:00:00")).toISOString());
    s.set("2026-12-08T15:00:00");
    await s.scheduler.tick();
    s.advance(30_000);
    await s.scheduler.tick();
    expect(s.pushed).toEqual([expect.objectContaining({ title: "할 일 · 치과", tag: `todo-${todo.id}` })]);
    expect(s.engine.listDay("2026-12-08").filter((n) => n.kind === "pre_event")).toHaveLength(1);
  });

  it("주인 언어를 따른다(O-51 ②-2a): ko 는 지금 글 그대로, en 은 영어 — 사람이 적은 제목은 그대로", async () => {
    const run = async () => {
      const s = setup("2026-12-08T14:50:00");
      s.repo.setKv(firedKey("briefing"), "2026-12-08");
      await s.scheduler.tick();
      s.todos.create({ title: "치과", dueDate: "2026-12-08", dueTime: "15:00" }, { source: "command" });
      s.set("2026-12-08T15:00:00");
      await s.scheduler.tick();
      return s.pushed[0]!;
    };
    try {
      expect(await run()).toMatchObject({ title: "할 일 · 치과", body: "알림 시각이에요 · 마감 2026-12-08 15:00." });
      setLanguage("en");
      expect(await run()).toMatchObject({ title: "To-do · 치과", body: "It's time · due 2026-12-08 15:00." });
    } finally {
      setLanguage("ko");
    }
  });
});

describe("모든 알림은 엔진만 거쳐 push 를 부른다", () => {
  it("push.notify 를 부르는 곳은 notify/engine.ts 와 설정 「시험 알림」(api/push.ts) 뿐", () => {
    const root = path.join(import.meta.dirname, "..");
    const hits: string[] = [];
    const walk = (dir: string) => {
      for (const f of readdirSync(dir)) {
        const p = path.join(dir, f);
        if (statSync(p).isDirectory()) walk(p);
        else if (p.endsWith(".ts") && !p.endsWith(".test.ts") && /\bpush\.notify\(/.test(readFileSync(p, "utf8"))) hits.push(path.relative(root, p));
      }
    };
    walk(root);
    expect(hits.sort()).toEqual(["api/push.ts", "notify/engine.ts"]);
  });
});

describe("알림함(O-32)", () => {
  it("나간 것과 미룬 것만, 새 것 먼저 · 커서로 앞 날까지 · 안 본 수는 연 뒤 나간 것", async () => {
    const s = setup("2026-12-08T09:00:00");
    for (let i = 0; i < 5; i++) {
      await s.engine.notify({ kind: "command", title: `명령 ${i}`, ref: `c${i}` });
      s.advance(3600_000 * 7);
    }
    // 때가 안 된 예약은 알림함에 없다
    await s.engine.notify({ kind: "pre_event", title: "나중 일정", at: s.engine.now() + 3600_000 });
    const p1 = s.engine.inbox({ limit: 2 });
    expect(p1.items.map((n) => n.title)).toEqual(["명령 4", "명령 3"]);
    expect(p1.next).toBeTruthy();
    const p2 = s.engine.inbox({ before: p1.next, limit: 10 });
    expect(p2.items.map((n) => n.title)).toEqual(["명령 2", "명령 1", "명령 0"]);
    expect(p2.next).toBeNull();
    // 깨진 커서는 첫 쪽
    expect(s.engine.inbox({ before: "x|y", limit: 1 }).items[0]!.title).toBe("명령 4");
    // 한 번도 안 열었으면 최근 하루치만 센다(명령은 7시간 간격, 지금은 마지막 뒤 7시간 — 24시간 안은 명령 4·3·2)
    expect(s.engine.inboxUnseen()).toBe(3);
    s.engine.markInboxSeen();
    expect(s.engine.inboxUnseen()).toBe(0);
    s.advance(60_000);
    await s.engine.notify({ kind: "command", title: "새 명령", ref: "c9" });
    expect(s.engine.inboxUnseen()).toBe(1);
    expect(s.engine.inbox({ limit: 1 }).items[0]).toMatchObject({ title: "새 명령", kind: "command" });
  });
});

describe("알림함 API(O-32)", () => {
  it("GET inbox → items·next·unseen, POST seen → 0, GET unseen", async () => {
    const s = setup("2026-12-08T09:00:00");
    await s.engine.notify({ kind: "command", title: "명령 하나", ref: "a1" });
    s.advance(60_000);
    const app = rhythmRoutes({ repo: s.repo, engine: s.engine, scheduler: s.scheduler });
    const r = (await (await app.request("/notifications/inbox?limit=5")).json()) as { items: { title: string; at: string }[]; next: string | null; unseen: number; seenAt: string };
    expect(r.items.map((n) => n.title)).toEqual(["명령 하나"]);
    expect(r.next).toBeNull();
    expect(r.unseen).toBe(1);
    expect(r.seenAt < r.items[0]!.at).toBe(true);
    const seen = (await (await app.request("/notifications/seen", { method: "POST" })).json()) as { unseen: number };
    expect(seen.unseen).toBe(0);
    expect(await (await app.request("/notifications/unseen")).json()).toEqual({ unseen: 0 });
  });
});

describe("Claude Code 세션 알림 줄이기(2026-12-19 사용자 「알림이 너무너무 자주 와」)", () => {
  const S = (id: string) => `/#/workshop/session/mbp/${id}`;
  const done = (id: string) => ({ kind: "my_turn" as const, live: true, title: "Claude Code 완료 · 가짜", body: "끝", url: S(id), tag: `cc-${id}` });
  const ask = (id: string, n: number) => ({ kind: "my_turn" as const, live: true, title: "Claude Code 질문", body: "고를까요?", url: S(id), tag: `ap-${id}-${n}` });

  it("같은 세션: 완료는 1시간에 한 번, 질문 바로 뒤의 완료도 소리 없이 — 표에는 남는다", async () => {
    const s = setup();
    expect((await s.engine.notify(done("a"))).status).toBe("sent");
    s.advance(20 * 60_000);
    expect((await s.engine.notify(done("a"))).status).toBe("muted");
    s.advance(45 * 60_000);
    expect((await s.engine.notify(ask("a", 1))).status).toBe("sent");
    s.advance(10_000);
    expect((await s.engine.notify(done("a"))).status).toBe("muted");
    expect(s.pushed).toHaveLength(2);
    expect(s.repo.db.prepare("SELECT COUNT(*) AS n FROM notifications").get()).toEqual({ n: 4 });
  });

  it("같은 세션 질문은 15분에 한 번", async () => {
    const s = setup();
    await s.engine.notify(ask("b", 1));
    s.advance(5 * 60_000);
    expect((await s.engine.notify(ask("b", 2))).status).toBe("muted");
    s.advance(11 * 60_000);
    expect((await s.engine.notify(ask("b", 3))).status).toBe("sent");
  });

  it("여러 세션은 15분에 푸시 하나 — 그 사이 것은 모았다가 한 줄로", async () => {
    const s = setup();
    await s.engine.notify(done("a"));
    s.advance(60_000);
    expect((await s.engine.notify(ask("b", 1))).status).toBe("held");
    expect((await s.engine.notify(done("c"))).status).toBe("held");
    expect((await s.engine.notify(done("b"))).status).toBe("muted"); // b 는 미뤄 둔 것이 있다
    expect(s.pushed).toHaveLength(1);
    s.advance(14 * 60_000);
    expect(await s.engine.flush()).toBe(2);
    expect(s.pushed).toHaveLength(2);
    expect(s.pushed[1]!.tag).toBe("otto-bundle");
  });

  it("Claude Code 가 아닌 알림은 그대로", async () => {
    const s = setup();
    await s.engine.notify(done("a"));
    expect((await s.engine.notify({ kind: "my_turn", live: true, title: "OTTO 승인 요청", url: "/#/workshop/approvals", tag: "x" })).status).toBe("sent");
  });
});
