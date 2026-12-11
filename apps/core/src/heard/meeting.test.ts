// 들은 것 개편 시험(U27): 기본은 일상(회의록 쓰기 끔 — 회의록 생성 함수가 안 불림), 회의 같은 대화면 meeting.suggest 한 번,
// 켬 → 회의록 쓰기 켜짐, 끝 → 프로젝트 후보가 붙고 회의록 쓰기는 다시 끔, 프로젝트 고르기 → listen_talk_summaries.project_id·후보 옮김.
// 시험 값: 10분·화자 2명. 시험 자료는 모두 가짜.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CandidateStore } from "../candidates/store.ts";
import { openDb } from "../db/db.ts";
import { Repo } from "../db/repo.ts";
import { EventBus } from "../events/bus.ts";
import { LiveNotesTeller } from "../g2/live-notes.ts";
import { G2Service } from "../g2/service.ts";
import { TodoStore } from "../todos/store.ts";
import { MeetingWatcher, speakerCount, type LiveNotesSwitch } from "./meeting.ts";

const T0 = Date.parse("2026-12-08T01:00:00.000Z");
let now = T0;
let repo: Repo;
let bus: EventBus;
let events: { type: string; data: Record<string, unknown> }[];
let kv: { on: boolean };
let notes: LiveNotesSwitch;

beforeEach(() => {
  now = T0;
  repo = new Repo(openDb(":memory:"));
  bus = new EventBus(repo);
  events = [];
  bus.subscribe((e) => void events.push(e as never));
  kv = { on: false };
  notes = { on: () => kv.on, set: (on) => void (kv.on = on) };
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const iso = (ms: number) => new Date(ms).toISOString();

/** 열린 대화 하나: minutes 분 동안 1분마다 한 문장, 화자는 speakers 를 돌아가며 */
function liveTalk(minutes: number, speakers: string[], text = (i: number) => `가짜 말 ${i}`, device = "dev-meet0001"): number {
  const c = repo.createConversation(device, iso(now - minutes * 60_000));
  for (let i = 0; i <= minutes; i++) {
    const at = now - (minutes - i) * 60_000;
    repo.addSegment(c.id, { startAt: iso(at - 5_000), endAt: iso(at), text: text(i), speaker: speakers[i % speakers.length]!, stream: 1, lang: "ko" });
  }
  return c.id;
}

const watcher = (o: { liveNotes?: LiveNotesSwitch | null; onProject?: (g: number, p: string | null) => void } = {}) =>
  new MeetingWatcher({ repo, bus, now: () => now, liveNotes: o.liveNotes === undefined ? notes : o.liveNotes, minMs: 10 * 60_000, minSpeakers: 2, ...(o.onProject ? { onProject: o.onProject } : {}) });

function project(id: string, name: string, repoPath?: string): void {
  repo.db.prepare("INSERT INTO projects (id, name, kind, created_by, created_at) VALUES (?, ?, 'manual', 'user', ?)").run(id, name, iso(now));
  if (repoPath) repo.db.prepare("INSERT INTO project_repos (project_id, host, path, added_at) VALUES (?, 'mac', ?, ?)").run(id, repoPath, iso(now));
}

describe("회의 알아채기", () => {
  it("같은 화자들 대화가 10분·2명을 넘으면 meeting.suggest 가 한 번만 나간다", () => {
    const id = liveTalk(11, ["1", "2"]);
    const w = watcher();
    expect(w.mode()).toEqual({ mode: "daily", liveNotes: false });
    expect(w.check().map((m) => m.groupId)).toEqual([id]);
    now += 60_000;
    repo.addSegment(id, { startAt: iso(now - 1000), endAt: iso(now), text: "더 하는 말", speaker: "2", stream: 1, lang: "ko" });
    expect(w.check()).toEqual([]);
    const sug = events.filter((e) => e.type === "meeting.suggest");
    expect(sug).toHaveLength(1);
    expect(sug[0]!.data).toMatchObject({ groupId: id, deviceId: "dev-meet0001", speakers: 2, minutes: 11 });
    expect(w.get(id)).toMatchObject({ acceptedAt: null, endedAt: null, speakers: 2 });
  });

  it("10분이 안 되거나 화자가 하나면, 닫힌 대화면 권하지 않는다", () => {
    liveTalk(9, ["1", "2"], (i) => `짧은 ${i}`, "dev-short001");
    liveTalk(15, ["1"], (i) => `혼잣말 ${i}`, "dev-alone001");
    const closed = liveTalk(15, ["1", "2"], (i) => `닫힌 ${i}`, "dev-close001");
    repo.closeConversation(closed, iso(now));
    expect(watcher().check()).toEqual([]);
    expect(events.filter((e) => e.type === "meeting.suggest")).toHaveLength(0);
  });

  it("화자 번호는 연결마다 새로 매겨지므로 연결마다 센 것 중 큰 값", () => {
    expect(speakerCount([{ speaker: "1", stream: 1 }, { speaker: "1", stream: 2 }, { speaker: null, stream: 2 }])).toBe(1);
    expect(speakerCount([{ speaker: "1", stream: 1 }, { speaker: "2", stream: 1 }, { speaker: "1", stream: 2 }])).toBe(2);
    expect(speakerCount([])).toBe(0);
  });

  it("회의록 쓰기가 이미 켜져 있으면 권하지 않고 받아들인 것으로 적으며, 끝나도 끄지 않는다", () => {
    kv.on = true;
    const id = liveTalk(12, ["1", "2"]);
    const w = watcher();
    expect(w.check()).toHaveLength(1);
    expect(events.filter((e) => e.type === "meeting.suggest")).toHaveLength(0);
    expect(w.get(id)).toMatchObject({ turnedOn: false });
    expect(w.get(id)!.acceptedAt).not.toBeNull();
    repo.closeConversation(id, iso(now));
    w.onConversationClosed(id);
    expect(kv.on).toBe(true);
  });
});

describe("회의록 켬 → 끝 → 프로젝트", () => {
  it("켬은 회의록 쓰기를 켜고, 끝나면 프로젝트 후보가 붙고 회의록 쓰기는 다시 꺼진다(일상으로)", () => {
    project("p-pay", "결제 개편", "/Users/fake/code/billing-api");
    project("p-garden", "주말 텃밭");
    const id = liveTalk(12, ["1", "2"], (i) => (i % 3 === 0 ? "결제 화면 오류를 이번 주에 고치자" : i % 3 === 1 ? "billing 쪽 배포는 금요일" : "네 좋아요"));
    const w = watcher();
    w.check();
    const m = w.accept(id);
    expect(kv.on).toBe(true);
    expect(w.mode().mode).toBe("meeting");
    expect(m).toMatchObject({ turnedOn: true });
    expect(events.some((e) => e.type === "meeting.accepted")).toBe(true);

    now += 3 * 60_000;
    repo.closeConversation(id, iso(now));
    const ended = w.onConversationClosed(id)!;
    expect(ended.endedAt).toBe(iso(now));
    expect(ended.projectSuggestions.map((p) => p.id)).toEqual(["p-pay"]);
    expect(ended.projectSuggestions[0]!.why).toEqual(expect.arrayContaining(["결제", "billing"]));
    expect(kv.on).toBe(false);
    expect(w.mode().mode).toBe("daily");
    expect(events.find((e) => e.type === "meeting.ended")!.data).toEqual({ groupId: id, projects: [{ id: "p-pay", name: "결제 개편" }] });
    // 두 번 끝나도 그대로
    expect(w.end(id).endedAt).toBe(ended.endedAt);
  });

  it("권하지 않은(받아들이지 않은) 대화는 닫히면 권함만 닫히고 프로젝트 권함·meeting.ended 가 없다", () => {
    project("p-pay", "결제 개편");
    const id = liveTalk(12, ["1", "2"], () => "결제 이야기");
    const w = watcher();
    w.check();
    repo.closeConversation(id, iso(now));
    expect(w.onConversationClosed(id)).toBeNull();
    expect(w.get(id)!.projectSuggestions).toEqual([]);
    expect(w.get(id)!.endedAt).toBe(iso(now));
    expect(events.some((e) => e.type === "meeting.ended")).toBe(false);
  });

  it("권함 뒤 대화가 닫히면 active 목록에서 빠지고, 그 뒤 켜기는 실패하며 회의록 쓰기는 꺼진 채(일상)", () => {
    const id = liveTalk(12, ["1", "2"]);
    const w = watcher();
    w.check();
    expect(w.list({ active: true }).map((m) => m.groupId)).toEqual([id]);
    repo.closeConversation(id, iso(now));
    w.onConversationClosed(id);
    now += 5 * 3_600_000;
    expect(w.list({ active: true })).toEqual([]);
    expect(() => w.accept(id)).toThrow(expect.objectContaining({ code: "invalid" }));
    expect(kv.on).toBe(false);
    now += 86_400_000;
    expect(w.mode().mode).toBe("daily");
    expect(repo.db.prepare("SELECT COUNT(*) AS n FROM audit_log WHERE action = 'meeting.accept'").get()).toEqual({ n: 0 });
  });

  it("닫힘 알림을 놓쳐도 이어지는 중이 아닌 묶음은 켤 수 없다", () => {
    const id = liveTalk(12, ["1", "2"]);
    const w = watcher();
    w.check();
    repo.closeConversation(id, iso(now));
    expect(() => w.accept(id)).toThrow(/이미 끝난 대화/);
    expect(kv.on).toBe(false);
  });

  it("거절은 받아들인·끝난·거절한 회의에서는 invalid 이고 감사 로그를 적지 않는다", () => {
    const a = liveTalk(12, ["1", "2"], (i) => `가 ${i}`, "dev-meetA001");
    const b = liveTalk(12, ["1", "2"], (i) => `나 ${i}`, "dev-meetB001");
    const w = watcher();
    w.check();
    w.accept(a);
    expect(() => w.dismiss(a)).toThrow(expect.objectContaining({ code: "invalid" }));
    expect(w.dismiss(b).dismissedAt).toBe(iso(now));
    expect(() => w.dismiss(b)).toThrow(expect.objectContaining({ code: "invalid" }));
    expect(repo.db.prepare("SELECT COUNT(*) AS n FROM audit_log WHERE action = 'meeting.dismiss'").get()).toEqual({ n: 1 });
  });

  it("프로젝트를 고르면 정리 줄(나중에 생겨도)·회의 줄·그 묶음의 기다리는 후보가 그 프로젝트를 갖는다", async () => {
    project("p-pay", "결제 개편");
    const todos = new TodoStore({ repo, now: () => now });
    const cands = new CandidateStore({ repo, todos, now: () => now });
    const id = liveTalk(12, ["1", "2"], () => "결제 이야기");
    const w = watcher({ onProject: (g, p) => cands.setTalkProject(g, p) });
    w.check();
    w.accept(id);
    repo.closeConversation(id, iso(now));
    w.onConversationClosed(id);
    // 정리 줄이 생기기 전에 고름 → 회의 줄에
    expect(w.setProject(id, "p-pay")).toEqual({ groupId: id, projectId: "p-pay", projectName: "결제 개편" });
    expect(w.get(id)!.projectId).toBe("p-pay");
    // 정리가 저장되면 정리 줄로 옮기고, 후보는 그 프로젝트를 물려받는다
    const ins = { v: 2, kind: "meeting", title: "결제 회의", points: [], decisions: [], todos: [{ text: "결제 오류 고치기", who: "me", due: null, refs: [1] }], questions: [], truncated: false };
    repo.saveTalkSummary({ firstConversationId: id, lastConversationId: id, startedAt: iso(now), endedAt: iso(now), summary: "결제", model: "fake", insights: JSON.stringify(ins) }, iso(now));
    w.onTalkSummarized(id);
    expect(repo.db.prepare("SELECT project_id FROM listen_talk_summaries WHERE first_conversation_id = ?").get(id)).toEqual({ project_id: "p-pay" });
    const [c] = cands.ingestTalk(id);
    expect(c!.projectId).toBe("p-pay");
    expect((await cands.accept(c!.id)).todo!.projectId).toBe("p-pay");
    // 없는 프로젝트·없는 대화
    expect(() => w.setProject(id, "nope")).toThrow(/없는 프로젝트/);
    expect(() => w.setProject(99_999, null)).toThrow(/없는 대화/);
  });

  it("안경 서비스(회의록 스위치)가 없으면 켜기는 unavailable", () => {
    const id = liveTalk(12, ["1", "2"]);
    const w = watcher({ liveNotes: null });
    w.check();
    expect(() => w.accept(id)).toThrow(expect.objectContaining({ code: "unavailable" }));
  });

  it("버스: 자막 알림으로 알아채고 대화 닫힘으로 끝낸다", () => {
    const id = liveTalk(12, ["1", "2"]);
    const w = watcher();
    const stop = w.attachBus();
    bus.publish("g2.caption", { deviceId: "dev-meet0001", at: iso(now) });
    bus.publish("g2.caption", { deviceId: "dev-meet0001", at: iso(now) });
    expect(events.filter((e) => e.type === "meeting.suggest")).toHaveLength(1);
    w.accept(id);
    repo.closeConversation(id, iso(now));
    bus.publish("g2.conversation_closed", { id, deviceId: "dev-meet0001" });
    expect(w.get(id)!.endedAt).not.toBeNull();
    stop();
  });
});

describe("기본은 일상 — 회의록 생성 함수가 안 불린다", () => {
  it("모델이 있어도 기본 설정(kv g2.liveNotes 없음)에서는 회의록 쓰기 tick 이 안 불리고, 권함을 켜면 불린다", () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "setTimeout", "clearTimeout"] });
    const tick = vi.spyOn(LiveNotesTeller.prototype, "tick");
    const asked: string[] = [];
    const dir = mkdtempSync(path.join(tmpdir(), "otto-meet-"));
    const g2 = new G2Service({
      repo,
      bus,
      dataDir: dir,
      latestBuildFile: path.join(dir, "g2-version.json"),
      ask: async (_s, p) => (asked.push(p), "{}"),
      notesAsk: async (_s, p) => (asked.push(`notes:${p}`), "{}"),
      hintScenes: [],
      situation: false,
      recap: false,
      replyPhrases: false,
      start: false,
      now: () => now,
    });
    try {
      g2.start();
      vi.advanceTimersByTime(60_000);
      expect(g2.liveNotesOn()).toBe(false);
      expect(tick).not.toHaveBeenCalled();
      expect(asked.filter((a) => a.startsWith("notes:"))).toEqual([]);

      const id = liveTalk(12, ["1", "2"]);
      const w = watcher({ liveNotes: { on: () => g2.liveNotesOn(), set: (on, actor) => g2.setLiveNotes(on, actor) } });
      expect(w.check()).toHaveLength(1);
      w.accept(id);
      expect(g2.liveNotesOn()).toBe(true);
      vi.advanceTimersByTime(5_000);
      expect(tick).toHaveBeenCalled();
      // 끝나면 다시 일상
      repo.closeConversation(id, iso(now));
      w.onConversationClosed(id);
      expect(g2.liveNotesOn()).toBe(false);
    } finally {
      g2.close();
    }
  });
});

describe("프로젝트 방 「회의록」 띠(U42b projectNotes)", () => {
  it("정리 줄·회의 줄을 묶음으로 합치고, 새것 먼저, 기다리는 후보 수(pending — O-30 차례 없음)", () => {
    project("p-a", "가짜 프로젝트");
    project("p-b", "다른 프로젝트");
    const ins = (g: number, at: string, summary: string | null, pid: string) =>
      repo.db
        .prepare("INSERT INTO listen_talk_summaries (first_conversation_id, last_conversation_id, started_at, ended_at, summary, model, created_at, updated_at, project_id) VALUES (?, ?, ?, ?, ?, 'm', ?, ?, ?)")
        .run(g, g, at, at, summary, at, at, pid);
    ins(11, "2026-12-01T01:00:00.000Z", "## 결제 화면 회의\n- 나머지", "p-a");
    ins(12, "2026-12-03T01:00:00.000Z", null, "p-a");
    ins(13, "2026-12-04T01:00:00.000Z", "다른 곳", "p-b");
    repo.db.prepare("INSERT INTO listen_meetings (group_id, device_id, started_at, speakers, suggested_at, project_id) VALUES (14, 'dev-x', '2026-12-05T01:00:00.000Z', 2, '2026-12-05T01:00:00.000Z', 'p-a')").run();
    repo.db.prepare("INSERT INTO candidates (kind, text, talk_ref, status, created_at) VALUES ('todo', '가짜 할 일', 'talk:11', 'pending', ?)").run(iso(now));
    const notes = watcher().projectNotes("p-a");
    expect(notes.map((n) => n.groupId)).toEqual([14, 12, 11]);
    expect(notes[2]).toMatchObject({ title: "결제 화면 회의", pending: 1, meeting: false });
    expect(notes[0]).toMatchObject({ meeting: true, live: true, title: null, pending: 0 });
    expect(notes[0]).not.toHaveProperty("myTurn");
    expect(watcher().projectNotes("p-none")).toEqual([]);
  });
});
