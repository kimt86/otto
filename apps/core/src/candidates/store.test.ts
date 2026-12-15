// 후보함 시험(U27): 대화 정리 → 후보(pending·talk_ref), 넣기(todo → 할 일·회의 프로젝트 물려받음, promise → 날짜 붙은 할 일, record → 한 줄 갈라 넣기), 버리기.
// 시각 고정: 2026-12-08(화) 10:00 한국 시각. 시험 자료는 모두 가짜.
import { beforeEach, describe, expect, it } from "vitest";
import { openDb } from "../db/db.ts";
import { Repo } from "../db/repo.ts";
import { EventBus } from "../events/bus.ts";
import type { TalkInsights } from "../talk-insights.ts";
import { TodoStore } from "../todos/store.ts";
import { CandidateError, CandidateStore, candidatesFromInsights, talkRefOf, whenFromText } from "./store.ts";

const NOW = Date.parse("2026-12-08T10:00:00+09:00");
let repo: Repo;
let todos: TodoStore;
let store: CandidateStore;
let events: string[];

beforeEach(() => {
  repo = new Repo(openDb(":memory:"));
  const bus = new EventBus(repo);
  events = [];
  bus.subscribe((e) => void events.push(e.type));
  todos = new TodoStore({ repo, bus, now: () => NOW });
  store = new CandidateStore({ repo, todos, bus, now: () => NOW });
});

const ins = (o: Partial<TalkInsights> = {}): TalkInsights => ({ v: 2, kind: "meeting", title: "가짜 주간 회의", points: [], decisions: [], todos: [], questions: [], truncated: false, events: [], theirs: [], nanalog: [], ...o });

/** 가짜 대화 묶음 하나 + 정리 저장 — 묶음 번호(첫 대화 번호) */
function talk(insights: TalkInsights, startedAt = "2026-12-08T00:30:00.000Z"): number {
  const c = repo.createConversation("dev-test0001", startedAt);
  repo.addSegment(c.id, { startAt: startedAt, endAt: startedAt, text: "가짜 문장", speaker: "1", stream: 1, lang: "ko" });
  repo.closeConversation(c.id, startedAt);
  repo.saveTalkSummary({ firstConversationId: c.id, lastConversationId: c.id, startedAt, endedAt: startedAt, summary: "가짜 요약", model: "fake", insights: JSON.stringify(insights) }, startedAt);
  return c.id;
}

function project(id: string, name: string): void {
  repo.db.prepare("INSERT INTO projects (id, name, kind, created_by, created_at) VALUES (?, ?, 'manual', 'user', ?)").run(id, name, new Date(NOW).toISOString());
}

describe("대화 정리 → 후보함", () => {
  it("할 일 항목 둘이 든 정리를 넣으면 pending 두 줄이 talk_ref 와 함께 생기고, 다시 넣어도 늘지 않는다", () => {
    const g = talk(ins({ todos: [{ text: "견적서 보내기", who: "me", due: null, refs: [1] }, { text: "회의실 예약하기", who: "me", due: "2026-12-10", time: "14:00", refs: [1] }] }));
    const made = store.ingestTalk(g);
    expect(made).toHaveLength(2);
    const rows = repo.db.prepare("SELECT kind, text, status, talk_ref, due_date, due_time FROM candidates ORDER BY id").all();
    expect(rows).toEqual([
      { kind: "todo", text: "견적서 보내기", status: "pending", talk_ref: talkRefOf(g), due_date: null, due_time: null },
      { kind: "todo", text: "회의실 예약하기", status: "pending", talk_ref: talkRefOf(g), due_date: "2026-12-10", due_time: "14:00" },
    ]);
    expect(store.ingestTalk(g)).toHaveLength(0);
    expect(store.pendingCount()).toBe(2);
    expect(store.list()[0]!.talk).toMatchObject({ id: g, title: "가짜 주간 회의" });
    expect(events.filter((e) => e === "candidates.changed")).toHaveLength(2);
    // 감사 로그엔 글이 없다
    expect(JSON.stringify(repo.listAudit().filter((a) => a.action.startsWith("candidates.")))).not.toContain("견적서");
  });

  it("약속(일정 후보)은 promise, 나날로그 재료는 record, 남의 할 일은 넣지 않는다", () => {
    const out = candidatesFromInsights(
      ins({
        todos: [{ text: "남이 할 일", who: "other", due: null, refs: [1] }],
        events: [{ text: "치과 예약", date: "2026-12-12", time: "15:00", estimated: false, refs: [1] }],
        nanalog: [{ text: "점심 김치찌개 먹었어", kindHint: "가계부", refs: [1] }],
      }),
    );
    expect(out).toEqual([
      { kind: "promise", text: "치과 예약", dueDate: "2026-12-12", dueTime: "15:00", quoteSegId: 1, tentative: false },
      { kind: "record", text: "점심 김치찌개 먹었어", dueDate: null, dueTime: null, quoteSegId: 1, tentative: false },
    ]);
  });
});

describe("넣기·버리기", () => {
  it("프로젝트가 붙은 회의의 후보를 넣기 하면 todos 에 같은 project_id 로 들어가고 후보는 accepted", async () => {
    project("p-fake", "가짜 프로젝트");
    const g = talk(ins({ todos: [{ text: "설계 문서 고치기", who: "me", due: null, refs: [1] }] }));
    // 회의에 프로젝트를 고른 뒤 정리가 들어온 경우와, 후보가 먼저 있고 나중에 고른 경우 둘 다
    repo.db.prepare("UPDATE listen_talk_summaries SET project_id = ? WHERE first_conversation_id = ?").run("p-fake", g);
    const [c] = store.ingestTalk(g);
    expect(c!.projectId).toBe("p-fake");
    const r = await store.accept(c!.id);
    expect(r.todo).toMatchObject({ title: "설계 문서 고치기", projectId: "p-fake", projectName: "가짜 프로젝트", source: "candidate", sourceRef: `candidate:${c!.id}` });
    expect(r.candidate).toMatchObject({ status: "accepted", todoId: r.todo!.id });
    expect(r.candidate.decidedAt).toBe(new Date(NOW).toISOString());
    await expect(store.accept(c!.id)).rejects.toMatchObject({ code: "conflict" });
    expect(() => store.drop(c!.id)).toThrow(CandidateError);

    const g2 = talk(ins({ title: "두 번째 회의", todos: [{ text: "자료 모으기", who: "me", due: null, refs: [1] }] }), "2026-12-08T03:00:00.000Z");
    const [c2] = store.ingestTalk(g2);
    expect(c2!.projectId).toBeNull();
    repo.db.prepare("UPDATE listen_talk_summaries SET project_id = ? WHERE first_conversation_id = ?").run("p-fake", g2);
    expect((await store.accept(c2!.id)).todo!.projectId).toBe("p-fake");
  });

  it("promise '금요일에 자료 보내기' 를 넣기 하면 due_date 가 그 금요일인 할 일, 날짜 없는 약속은 오늘", async () => {
    const fri = store.add({ kind: "promise", text: "금요일에 자료 보내기" }).candidate;
    const t1 = (await store.accept(fri.id)).todo!;
    expect(t1).toMatchObject({ title: "금요일에 자료 보내기", dueDate: "2026-12-11", dueTime: null, source: "candidate" });
    const plain = store.add({ kind: "promise", text: "자료 보내 주기로 함" }).candidate;
    expect((await store.accept(plain.id)).todo!.dueDate).toBe("2026-12-08");
    const timed = store.add({ kind: "promise", text: "다음 주 월요일 3시에 전화하기" }).candidate;
    expect((await store.accept(timed.id)).todo).toMatchObject({ dueDate: "2026-12-14", dueTime: "15:00" });
    // 정리가 준 날짜가 있으면 그것
    const given = store.add({ kind: "promise", text: "치과 예약", dueDate: "2026-12-20", dueTime: "09:30" }).candidate;
    expect((await store.accept(given.id)).todo).toMatchObject({ dueDate: "2026-12-20", dueTime: "09:30" });
  });

  it("대화에서 나온 약속은 그 대화 날짜를 기준으로 푼다", async () => {
    // 대화는 12-05(토), 넣기는 12-08 — 「월요일」은 12-07
    const g = talk(ins({ events: [] }), "2026-12-05T01:00:00.000Z");
    const c = store.add({ kind: "promise", text: "월요일에 보고하기", talkRef: talkRefOf(g) }).candidate;
    expect((await store.accept(c.id)).todo!.dueDate).toBe("2026-12-07");
  });

  it("todo 후보는 날짜가 없으면 날짜 없는 할 일", async () => {
    const c = store.add({ kind: "todo", text: "책상 정리" }).candidate;
    expect((await store.accept(c.id)).todo).toMatchObject({ dueDate: null, projectId: null });
  });

  it("버리기는 dropped, 할 일은 안 생긴다", () => {
    const c = store.add({ kind: "todo", text: "버릴 후보" }).candidate;
    expect(store.drop(c.id)).toMatchObject({ status: "dropped", decidedAt: new Date(NOW).toISOString() });
    expect(todos.listOpen()).toHaveLength(0);
    expect(store.list()).toHaveLength(0);
    expect(store.list({ status: "dropped" }).map((x) => x.id)).toEqual([c.id]);
  });

  it("record 넣기는 한 줄 갈라 넣기(U28)가 없으면 unavailable, 달면 그 줄 번호와 accepted", async () => {
    const c = store.add({ kind: "record", text: "커피 4,500원" }).candidate;
    await expect(store.accept(c.id)).rejects.toMatchObject({ code: "unavailable" });
    expect(store.get(c.id)!.status).toBe("pending");
    const got: string[] = [];
    store.setRecordSink((text) => (got.push(text), { lineId: 77 }));
    const r = await store.accept(c.id);
    expect(got).toEqual(["커피 4,500원"]);
    expect(r).toMatchObject({ todo: null, recordLineId: 77, candidate: { status: "accepted", recordLineId: 77 } });
  });

  it("record 넣기 중 후보가 다른 길로 바뀌면 conflict 이고 방금 만든 줄을 되돌린다", async () => {
    const c = store.add({ kind: "record", text: "커피 4,500원" }).candidate;
    const undone: number[] = [];
    store.setRecordSink(() => {
      // 그 사이 다른 프로세스가 후보를 버린 셈
      repo.db.prepare("UPDATE candidates SET status = 'dropped' WHERE id = ?").run(c.id);
      return { lineId: 88, undo: () => undone.push(88) };
    });
    await expect(store.accept(c.id)).rejects.toMatchObject({ code: "conflict" });
    expect(undone).toEqual([88]);
  });

  it("없는 후보·잘못된 입력", async () => {
    await expect(store.accept(999)).rejects.toMatchObject({ code: "not_found" });
    expect(() => store.add({ kind: "todo", text: "  " })).toThrow(/글이 없어요/);
    expect(() => store.add({ kind: "todo", text: "x", projectId: "없는거" })).toThrow(/없는 프로젝트/);
    expect(() => store.add({ kind: "todo", text: "x", dueDate: "12/11" })).toThrow(/YYYY-MM-DD/);
  });

  it("대화 묶음에 프로젝트를 고르면 그 묶음의 기다리는 후보만 옮긴다", async () => {
    project("p-a", "가짜 A");
    const g = talk(ins({ todos: [{ text: "하나", who: "me", due: null, refs: [1] }, { text: "둘", who: "me", due: null, refs: [1] }] }));
    const [a, b] = store.ingestTalk(g);
    store.drop(a!.id);
    expect(store.setTalkProject(g, "p-a")).toBe(1);
    expect(store.get(b!.id)!.projectId).toBe("p-a");
    expect(store.get(a!.id)!.projectId).toBeNull();
  });
});

describe("whenFromText", () => {
  it("요일·내일·날짜, 날짜 말 없음은 null", () => {
    expect(whenFromText("금요일에 자료 보내기", NOW)).toEqual({ date: "2026-12-11", time: null });
    expect(whenFromText("내일 견적서", NOW)).toEqual({ date: "2026-12-09", time: null });
    expect(whenFromText("오늘 보내기", NOW)).toEqual({ date: "2026-12-08", time: null });
    expect(whenFromText("자료 보내기", NOW)).toBeNull();
    expect(whenFromText("어제 보낸 것", NOW)).toBeNull();
  });
});

describe("O-59 결정·알게 된 것·질문·나중에", () => {
  /** 가짜 묶음: 문장 둘(근거로 쓸 id) */
  function talkWithSegs(o: Partial<TalkInsights> & { segs?: string[] } = {}): { g: number; segIds: number[] } {
    const at = "2026-12-08T00:30:00.000Z";
    const c = repo.createConversation("dev-test0001", at);
    const segIds = (o.segs ?? ["가짜 첫 문장", "주차는 두 시간까지 무료래요 정말 긴 문장이 이어지는데 여든 글자를 넘으면 잘라서 보여 줘야 하니까 이렇게 길게 늘여 쓴 가짜 문장입니다 하나 둘 셋"]).map(
      (text) => repo.addSegment(c.id, { startAt: at, endAt: at, text, speaker: "2", stream: 1, lang: "ko" }).id,
    );
    repo.closeConversation(c.id, at);
    const { segs: _s, ...rest } = o;
    const insights = ins(rest);
    repo.saveTalkSummary({ firstConversationId: c.id, lastConversationId: c.id, startedAt: at, endedAt: at, summary: "가짜 요약", model: "fake", insights: JSON.stringify(insights) }, at);
    return { g: c.id, segIds };
  }

  it("정리의 결정·알게 된 것·질문도 후보가 되고, 근거 문장·잠정이 붙는다(할 일·약속·기록은 그대로)", () => {
    const { g, segIds } = talkWithSegs();
    const [s1, s2] = segIds as [number, number];
    repo.saveTalkSummary(
      {
        firstConversationId: g,
        lastConversationId: g,
        startedAt: "2026-12-08T00:30:00.000Z",
        endedAt: "2026-12-08T00:30:00.000Z",
        summary: "가짜 요약",
        model: "fake",
        insights: JSON.stringify(
          ins({
            todos: [{ text: "견적서 보내기", who: "me", due: "2026-12-12", estimated: true, refs: [s1] }],
            events: [{ text: "가짜 점검 예약", date: "2026-12-20", time: null, estimated: false, refs: [s2, s1] }],
            decisions: [{ text: "다음 회의는 화요일", refs: [s1] }],
            facts: [{ text: "주차 두 시간 무료", refs: [s2] }],
            questions: [
              { text: "자료는 누가 보내나?", answer: null, refs: [s1], answerRefs: [] },
              { text: "비용은?", answer: "가짜 3만 원", refs: [s1], answerRefs: [s2] },
            ],
          }),
        ),
      },
      "2026-12-08T00:31:00.000Z",
    );
    const made = store.ingestTalk(g);
    expect(made.map((c) => [c.kind, c.text, c.tentative, c.quote?.segId])).toEqual([
      ["todo", "견적서 보내기", true, s1],
      ["promise", "가짜 점검 예약", false, s2],
      ["decision", "다음 회의는 화요일", false, s1],
      ["fact", "주차 두 시간 무료", false, s2],
      ["question", "자료는 누가 보내나?", false, s1],
      ["question", "비용은? → 가짜 3만 원", false, s1],
    ]);
    const fact = made.find((c) => c.kind === "fact")!;
    expect(fact.quote).toMatchObject({ segId: s2, speaker: "2", at: "2026-12-08T00:30:00.000Z" });
    expect(fact.quote!.text.length).toBeLessThanOrEqual(80);
    expect(fact.quote!.text.endsWith("…")).toBe(true);
    expect(made[0]!.laterUntil).toBeNull();
    // 다시 넣어도 늘지 않는다
    expect(store.ingestTalk(g)).toHaveLength(0);
    // 근거 문장이 지워지면(보관 기한) quote 는 null
    repo.db.prepare("DELETE FROM listen_segments WHERE id = ?").run(s2);
    expect(store.get(fact.id)!.quote).toBeNull();
  });

  it("결정·알게 된 것 넣기는 기록 길(없으면 unavailable), 질문 넣기는 기한 없는 할 일", async () => {
    const d = store.add({ kind: "decision", text: "가짜 결정" }).candidate;
    await expect(store.accept(d.id)).rejects.toMatchObject({ code: "unavailable" });
    const got: string[] = [];
    store.setRecordSink((text) => (got.push(text), { lineId: 5 }));
    expect((await store.accept(d.id)).recordLineId).toBe(5);
    const f = store.add({ kind: "fact", text: "가짜 사실" }).candidate;
    expect((await store.accept(f.id)).candidate).toMatchObject({ status: "accepted", recordLineId: 5 });
    expect(got).toEqual(["가짜 결정", "가짜 사실"]);
    const q = store.add({ kind: "question", text: "금요일에 뭐 가져가지?" }).candidate;
    const r = await store.accept(q.id);
    expect(r.todo).toMatchObject({ title: "금요일에 뭐 가져가지?", dueDate: null, dueTime: null, source: "candidate" });
    // 기록 줄 되돌리기가 없으면 결정 넣기도 되돌릴 수 없다
    expect(store.canUnaccept(d.id)).toBe(false);
    expect(store.canUnaccept(q.id)).toBe(true);
  });

  it("나중에: pending → later(다음 날 07:00), 되돌리면 pending, 나중에서도 넣기·버리기", async () => {
    const c = store.add({ kind: "todo", text: "나중에 볼 할 일" }).candidate;
    const l = store.later(c.id);
    expect(l).toMatchObject({ status: "later", laterUntil: new Date("2026-12-09T07:00:00+09:00").toISOString(), decidedAt: new Date(NOW).toISOString() });
    expect(store.pendingCount()).toBe(0);
    expect(store.listLater().map((x) => x.id)).toEqual([c.id]);
    expect(store.decidedBetween("2026-12-08T00:00:00.000Z", "2026-12-09T00:00:00.000Z")).toBe(1);
    await expect(store.reopen(c.id, "dropped")).rejects.toMatchObject({ code: "conflict" });
    const back = await store.reopen(c.id, "later");
    expect(back).toMatchObject({ status: "pending", laterUntil: null, decidedAt: null });
    store.later(c.id);
    expect((await store.accept(c.id)).candidate).toMatchObject({ status: "accepted", laterUntil: null });
    expect(() => store.later(c.id)).toThrow(CandidateError);
    const d = store.add({ kind: "fact", text: "버릴 사실" }).candidate;
    store.later(d.id);
    expect(store.drop(d.id)).toMatchObject({ status: "dropped", laterUntil: null });
    expect(JSON.stringify(repo.listAudit().filter((a) => a.action === "candidates.later"))).not.toContain("나중에 볼");
  });
});
