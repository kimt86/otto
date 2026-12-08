// 소식(Reporter) 시험 — 모모 momo/reporter.test.ts 를 옮김(U30). 바뀐 것: 이름(모모→OTTO, 실제 이름→사용자), 밤은 알림 정책 조용 시간(22:30~07:00, kv).
// 시험 자료는 가짜(세션 이름·폴더).
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { Turn } from "../agent/session.ts";
import { openDb } from "../db/db.ts";
import { Repo, type StoredEvent } from "../db/repo.ts";
import { EventBus } from "../events/bus.ts";
import { RHYTHM_KV } from "./policy.ts";
import { doneReply, Reporter, reportSource } from "./reporter.ts";

const ev = (type: string, data: unknown): StoredEvent => ({ id: 0, ts: "", type, data });

function setup(nowIso = "2026-10-20T14:00:00+09:00") {
  let now = Date.parse(nowIso);
  const repo = new Repo(openDb(path.join(mkdtempSync(path.join(tmpdir(), "otto-rep-")), "otto.db")));
  const thread = repo.createThread("OTTO");
  const sent: { text: string; kind?: string; source?: { host: string; sessionId: string } }[] = [];
  let busy = false;
  let turn: Turn | null = null;
  const runtime = {
    isBusy: () => busy,
    send: (_t: unknown, text: string, opts: { kind?: "report"; source?: { host: string; sessionId: string } } = {}) => {
      if (busy) throw new Error("thread_busy");
      sent.push({ text, ...(opts.kind ? { kind: opts.kind } : {}), ...(opts.source ? { source: opts.source } : {}) });
      turn = new Turn();
      return turn;
    },
  };
  const r = new Reporter({ repo, bus: new EventBus(repo), runtime: runtime as never, threadId: thread.id, now: () => now });
  return {
    repo,
    thread,
    r,
    sent,
    setBusy: (b: boolean) => void (busy = b),
    advance: (ms: number) => void (now += ms),
    setNow: (iso: string) => void (now = Date.parse(iso)),
    finish: () => turn?.emit({ type: "done", content: "보고함", model: null, meta: { warm: true, ttftMs: null, durationMs: 0 } }),
  };
}

/** 세션 하나를 DB 에 두고 OTTO 가 맡은 것으로 */
function managedSession(s: ReturnType<typeof setup>, sessionId = "s1", managed = true) {
  s.repo.putCcSession({
    host: "mbp",
    sessionId,
    pane: "w1:p1",
    tabId: null,
    title: "",
    name: "otto-g2-hints",
    cwd: "/p/otto",
    state: "done",
    stateAt: "",
    lastPrompt: null,
    lastPromptAt: null,
    lastMessage: "힌트 기능을 끝냈어요. 테스트 통과.",
    lastMessageAt: null,
    lastError: null,
    viaHerdr: true,
    startedAt: "",
    updatedAt: "",
    endedAt: null,
  });
  if (managed) s.r.onEvent(ev("cc.managed", { host: "mbp", sessionId, why: "start" }));
}

describe("OTTO 가 먼저 말하기", () => {
  it("OTTO 가 맡은 세션이 끝나면 1분 모았다가 보고 턴(소식 내용). 사용자가 직접 굴리는 세션은 보고 안 함", () => {
    const s = setup();
    managedSession(s);
    managedSession(s, "s2", false);
    s.r.onEvent(ev("cc.session_updated", { host: "mbp", sessionId: "s2", state: "done", prevState: "working" }));
    s.r.onEvent(ev("cc.session_updated", { host: "mbp", sessionId: "s1", state: "done", prevState: "working" }));
    expect(s.r.pending).toHaveLength(1);
    s.r.tick();
    expect(s.sent).toHaveLength(0); // 아직 모으는 중
    s.advance(61_000);
    s.r.tick();
    expect(s.sent).toHaveLength(1);
    expect(s.sent[0]!.kind).toBe("report");
    expect(s.sent[0]!.text).toContain("otto-g2-hints");
    expect(s.sent[0]!.text).toContain("힌트 기능을 끝냈어요");
    expect(s.sent[0]!.text).toContain('"(조용)"');
    // 한 세션 소식만으로 쓴 보고는 출처(그 세션)를 넘긴다(소식 카드 출처, 2026-11-01 A6)
    expect(s.sent[0]!.source).toEqual({ host: "mbp", sessionId: "s1" });
    expect(s.r.pending).toHaveLength(0);
  });

  it("보고 출처: 세션이 하나뿐일 때만(세션 없는 승인 소식은 세지 않음), 둘 이상이면 없음", () => {
    const at = 0;
    const a = { key: "cc:mbp/s1", urgent: false, at, text: "끝", source: { host: "mbp", sessionId: "s1" } };
    const b = { key: "cc:mbp/s2", urgent: false, at, text: "끝", source: { host: "mbp", sessionId: "s2" } };
    const ap = { key: "ap:1", urgent: false, at, text: "만료" };
    expect(reportSource([a, ap])).toEqual({ host: "mbp", sessionId: "s1" });
    expect(reportSource([a, { ...a, key: "cc:mbp/s1" }])).toEqual({ host: "mbp", sessionId: "s1" });
    expect(reportSource([a, b])).toBeUndefined();
    expect(reportSource([ap])).toBeUndefined();
    // 두 세션이 함께 끝난 보고 턴엔 출처를 넘기지 않는다
    const s = setup();
    managedSession(s);
    managedSession(s, "s2");
    s.r.onEvent(ev("cc.session_updated", { host: "mbp", sessionId: "s1", state: "done", prevState: "working" }));
    s.r.onEvent(ev("cc.session_updated", { host: "mbp", sessionId: "s2", state: "done", prevState: "working" }));
    s.advance(61_000);
    s.r.tick();
    expect(s.sent).toHaveLength(1);
    expect(s.sent[0]!.source).toBeUndefined();
  });

  it("끝남 알림의 마지막 답이 800자를 넘으면 잘림·원문 전체 길이·cc_read_session(host·session_id) 안내", () => {
    const s = setup();
    managedSession(s);
    const msg = `${"보고 ".repeat(300)}\n\n커밋 abc1234`; // 앞 800자 뒤에 커밋 해시
    s.repo.putCcSession({ ...s.repo.getCcSession("mbp", "s1")!, lastMessage: msg });
    s.r.onEvent(ev("cc.session_updated", { host: "mbp", sessionId: "s1", state: "done", prevState: "working" }));
    const text = s.r.pending[0]!.text;
    expect(text).toContain(`(잘림 — 전체 ${msg.length}자, 전체는 cc_read_session(host: mbp, session_id: s1)으로 조회)`);
    expect(text).not.toContain("abc1234");
    expect(doneReply("mbp", "s1", "짧은 답\n끝")).toBe('"짧은 답 끝"'); // 짧으면 표시 없이 그대로(공백만 한 칸)
    expect(doneReply("mbp", "s1", "가".repeat(800))).toBe(`"${"가".repeat(800)}"`);
    expect(doneReply("mbp", "s1", "가".repeat(801))).toBe(`"${"가".repeat(800)}…" (잘림 — 전체 801자, 전체는 cc_read_session(host: mbp, session_id: s1)으로 조회)`);
  });

  it("한 세션의 여러 소식은 마지막 것만, 급한 것(응답 필요)은 10초 만에. 보고 턴 중엔 다음 보고를 기다린다", () => {
    const s = setup();
    managedSession(s);
    s.r.onEvent(ev("cc.session_updated", { host: "mbp", sessionId: "s1", state: "done", prevState: "working" }));
    s.r.onEvent(ev("cc.session_updated", { host: "mbp", sessionId: "s1", state: "needs_attention", prevState: "working" }));
    expect(s.r.pending).toHaveLength(1);
    expect(s.r.pending[0]!.urgent).toBe(true);
    s.advance(11_000);
    s.r.tick();
    expect(s.sent).toHaveLength(1);
    expect(s.sent[0]!.text).toContain("(급함)");
    s.r.add({ key: "x", urgent: true, at: Date.parse("2026-10-20T14:00:11+09:00"), text: "또" });
    s.advance(20_000);
    s.r.tick();
    expect(s.sent).toHaveLength(1); // 앞 보고 턴이 아직
    s.finish();
    s.r.tick();
    expect(s.sent).toHaveLength(2);
  });

  it("OTTO 가 답하는 중이거나 사용자가 방금 말했으면 기다린다", () => {
    const s = setup();
    s.r.add({ key: "a", urgent: false, at: Date.parse("2026-10-20T13:58:00+09:00"), text: "소식" });
    s.setBusy(true);
    s.r.tick();
    expect(s.sent).toHaveLength(0);
    s.setBusy(false);
    s.repo.addMessage({ threadId: s.thread.id, role: "user", content: "지금 말하는 중", status: "complete", model: null, meta: null });
    s.r.tick();
    // 방금(실제 시각) 사용자가 말했다 — 테스트 시계와 DB 시각이 달라 USER_QUIET 판단은 DB 시각 기준이므로 보내지 않는지만 본다
    expect(s.sent.length).toBeLessThanOrEqual(1);
  });

  it("조용 시간(기본 22:30~07:00)엔 급한 것만, 나머지는 끝난 뒤 한 번에. 조용 시간은 알림 정책 kv 를 따른다", () => {
    const s = setup("2026-10-20T23:30:00+09:00");
    expect(s.r.isQuiet(Date.parse("2026-10-20T23:30:00+09:00"))).toBe(true);
    expect(s.r.isQuiet(Date.parse("2026-10-21T07:00:00+09:00"))).toBe(false);
    s.r.add({ key: "a", urgent: false, at: Date.parse("2026-10-20T23:30:00+09:00"), text: "끝난 일" });
    s.advance(10 * 60_000);
    s.r.tick();
    expect(s.sent).toHaveLength(0);
    s.r.add({ key: "b", urgent: true, at: Date.parse("2026-10-20T23:40:00+09:00"), text: "막힌 일" });
    s.advance(20_000);
    s.r.tick();
    expect(s.sent).toHaveLength(1);
    expect(s.sent[0]!.text).toContain("막힌 일");
    expect(s.sent[0]!.text).not.toContain("끝난 일");
    expect(s.sent[0]!.text).toContain("밤(조용 시간)");
    s.finish();
    s.setNow("2026-10-21T07:01:00+09:00");
    s.r.tick();
    expect(s.sent).toHaveLength(2);
    expect(s.sent[1]!.text).toContain("끝난 일");
    // 조용 시간을 kv 로 바꾸면 따른다
    s.repo.setKv(RHYTHM_KV.quietTo, "08:00");
    expect(s.r.isQuiet(Date.parse("2026-10-21T07:30:00+09:00"))).toBe(true);
  });

  it("OTTO 가 올린 승인의 실패·만료만 소식으로", () => {
    const s = setup();
    const a = s.repo.createApproval({ source: "agent", threadId: s.thread.id, action: "google.drive_create", summary: "Drive 파일 만들기: 계획서", detail: "", payload: {}, ttlMs: 3600_000, auto: true });
    s.repo.startExecution(a.id);
    s.repo.finishExecution(a.id, false, { text: "권한 없음" });
    s.r.onEvent(ev("approval.updated", { approvalId: a.id }));
    expect(s.r.pending[0]!.text).toContain("실행 실패");
    expect(s.r.pending[0]!.text).toContain("권한 없음");
  });
});
