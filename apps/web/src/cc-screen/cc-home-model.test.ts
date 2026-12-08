// 코드 첫 화면·왼쪽 목록의 계산(2026-11-12 리디자인 A ② R9·R10): 첫 문장(0 조합) · 맨 위 줄 · 묶음과 차례 · 줄 글.
import { describe, expect, it } from "vitest";
import type { Approval } from "../api.ts";
import { askText, ccByProject, ccRows, lastLineOf, shortAgo } from "./cc-home-model.ts";
import { ses } from "./test-fixtures.ts";

const now = Date.parse("2026-10-21T01:05:00Z");
const card = (id: string, o: Partial<Approval> = {}): Approval =>
  ({
    id,
    source: "cc",
    threadId: null,
    action: "claude_code.permission",
    summary: "Claude Code 권한 · 리뷰: Bash git push origin main",
    detail: "",
    status: "pending",
    payload: { host: "mbp", sessionId: "ask", toolName: "Bash" },
    createdAt: "2026-10-21T01:00:00Z",
    expiresAt: "2026-10-21T02:00:00Z",
    ...o,
  }) as Approval;

describe("세션 줄 묶음(답을 기다림 → 일하는 중 → 쉬는 것)", () => {
  const sessions = [
    ses("work", "working", { name: "빌드", workspace: "momo", taskLine: "시험을 돌리는 중", stateAt: "2026-10-21T00:59:30Z" }),
    ses("ask", "needs_attention", { name: "리뷰", workspace: "momo", lastMessage: "push 전에 확인합니다" }),
    ses("busy-ask", "working", { name: "질문", workspace: "atelier" }),
    ses("idle-old", "waiting_input", { name: "오래", workspace: "soom", updatedAt: "2026-10-21T00:00:00Z", lastMessage: "다 했습니다" }),
    ses("idle-new", "done", { name: "방금", workspace: "soom", updatedAt: "2026-10-21T01:04:00Z", lastPrompt: "정리해 줘" }),
    ses("bad", "error", { name: "멈춤", workspace: "zeta", updatedAt: "2026-10-20T00:00:00Z", lastError: "API Error: 529" }),
    ses("gone", "ended", { name: "끝", endedAt: "2026-10-21T00:30:00Z" }),
  ];
  const pending = [card("p1"), card("q1", { action: "claude_code.ask", summary: "Claude Code 질문 · 질문: 자막 줄 수", payload: { host: "mbp", sessionId: "busy-ask", questions: [{ question: "자막은 몇 줄까지 보일까요?" }] } })];
  const rows = ccRows(sessions, pending, new Map([["mbp/ask", 1], ["mbp/busy-ask", 1]]), now, false);
  const keys = (rs: { key: string }[]) => rs.map((r) => r.key);

  it("세션은 한 묶음에만: 기다리는 카드가 있으면 일하는 중이어도 답을 기다림", () => {
    expect(keys(rows.waiting)).toEqual(["mbp/busy-ask", "mbp/ask"]);
    expect(keys(rows.working)).toEqual(["mbp/work"]);
    expect(keys(rows.idle)).toEqual(["mbp/bad", "mbp/idle-new", "mbp/idle-old"]);
    expect(rows.ended.map((s) => s.sessionId)).toEqual(["gone"]);
    const all = [...rows.waiting, ...rows.working, ...rows.idle];
    expect(new Set(keys(all)).size).toBe(all.length);
  });
  it("답 기다림: 물음은 그 세션의 첫 카드(질문 글 · 「… 를 실행해도 될까요?」), 오른쪽 「답하기」, 누르면 그 세션", () => {
    const [q, p] = rows.waiting;
    expect([q!.name, q!.sub, q!.text, q!.end, q!.dot, q!.href]).toEqual(["질문", "atelier", "자막은 몇 줄까지 보일까요?", "답하기", "warn", "#/workshop/session/mbp/busy-ask"]);
    expect(p!.text).toBe("git push origin main 를 실행해도 될까요?");
    expect(p!.small).toBe("momo");
    // 카드가 없는 승인 대기(화면에서 묻는 중)는 Claude 마지막 말
    expect(ccRows([sessions[1]!], [], new Map(), now, false).waiting[0]!.text).toBe("push 전에 확인합니다");
  });
  it("일하는 중: 지금 하는 일 + 경과, 쉬는 것: 마지막 말 + 지난 시간 — 오류로 멈춘 세션이 빨간 점으로 맨 위", () => {
    const [w] = rows.working;
    expect([w!.text, w!.end, w!.small, w!.dot]).toEqual(["시험을 돌리는 중", "5분 30초", "5분", "spin"]);
    const [bad, fresh, old] = rows.idle;
    expect([bad!.dot, bad!.text, bad!.small]).toEqual(["bad", "오류로 멈췄습니다 — API Error: 529", "오류"]);
    expect([fresh!.dot, fresh!.text, fresh!.end, fresh!.small]).toEqual([null, "정리해 줘", "1분 전", "1분"]);
    expect([old!.text, old!.end]).toEqual(["다 했습니다", "1시간 전"]);
  });
  it("줄마다 워크스페이스 이름, 호스트는 여럿일 때만, 서브 에이전트·보기 전용·relay 끊김도 아래 줄에", () => {
    expect(rows.idle.map((r) => r.sub)).toEqual(["zeta", "soom", "soom"]);
    const s = ses("x", "working", { name: "main", workspace: "momo", viaHerdr: false, hostConnected: false, subagents: [{ id: "a", state: "running", startedAt: "2026-10-21T01:00:00Z" }] });
    expect(ccRows([s], [], new Map(), now, true).working[0]!.sub).toBe("momo, mbp, 서브 에이전트 1, 보기 전용, relay 끊김");
  });
  it("세션 목록에 없는 카드(새 세션 신뢰 질문 등)는 답을 기다림 끝에 줄로 — 누르면 승인함의 그 카드, 세션 메뉴 없음", () => {
    const orphan = card("o1", { payload: { host: "mbp", sessionId: "없는-세션", toolName: "Bash" } });
    const r = ccRows(sessions, [...pending, orphan], new Map([["mbp/ask", 1]]), now, false).waiting.at(-1)!;
    expect([r.key, r.s, r.end, r.href]).toEqual(["a:o1", null, "답하기", "#/workshop/approvals?card=o1"]);
    // OTTO 승인(source agent)·이미 결정된 카드는 줄이 아니다
    expect(ccRows([], [card("m1", { source: "agent" }), card("d1", { status: "approved" })], new Map(), now, false).waiting).toEqual([]);
  });
  it("한 줄 목록 이름: 같은 이름이 여럿이면 「워크스페이스 · 이름」", () => {
    const two = [ses("a", "done", { name: "main", workspace: "momo" }), ses("b", "done", { name: "main", workspace: "soom", cwd: "/x/soom" }), ses("c", "done", { name: "혼자", workspace: "momo" })];
    expect(ccRows(two, [], new Map(), now, false).idle.map((r) => r.listName).sort()).toEqual(["momo · main", "soom · main", "혼자"]);
  });
  it("왼쪽 목록용 프로젝트 묶음: 이름 순, 묶음 안은 답을 기다림 → 일하는 중 → 쉬는 것, 세션은 한 번씩", () => {
    const ps = ccByProject(rows);
    expect(ps.map((p) => p.name)).toEqual([...ps.map((p) => p.name)].sort((a, b) => Number(a === "그 밖") - Number(b === "그 밖") || a.localeCompare(b, "ko")));
    const all = ps.flatMap((p) => p.rows);
    expect(all.length).toBe(rows.waiting.length + rows.working.length + rows.idle.length);
    expect(new Set(all.map((r) => r.key)).size).toBe(all.length);
    for (const p of ps) {
      const order = p.rows.map((r) => ["waiting", "working", "idle"].indexOf(r.group));
      expect(order).toEqual([...order].sort((a, b) => a - b));
      expect(p.waiting).toBe(p.rows.filter((r) => r.group === "waiting").length);
      for (const r of p.rows) if (r.group === "waiting") expect(r.small).toBe("답하기");
    }
  });
});

describe("줄 글 부품", () => {
  it("물음: 권한(Bash 아님)은 「… — 허용할까요?」, 그 밖은 요약", () => {
    expect(askText(card("e", { summary: "Claude Code 권한 · 리뷰: Edit apps/web/src/App.tsx" }))).toBe("Edit apps/web/src/App.tsx — 허용할까요?");
  });
  it("쉬는 세션 한 줄: 오류 → Claude 마지막 답 → 내 마지막 요청 → 없음(여러 줄은 한 줄로)", () => {
    expect(lastLineOf(ses("e", "error"))).toBe("오류로 멈췄습니다");
    expect(lastLineOf(ses("m", "done", { lastMessage: "끝났습니다.\n\n다음은", lastPrompt: "해" }))).toBe("끝났습니다. 다음은");
    expect(lastLineOf(ses("p", "done", { lastPrompt: "해" }))).toBe("해");
    expect(lastLineOf(ses("n", "done"))).toBe("아직 대화가 없습니다");
  });
  it("짧은 시간: 방금 · n분 · n시간 · n일", () => {
    const ago = (s: number) => shortAgo(new Date(now - s * 1000).toISOString(), now);
    expect([ago(10), ago(300), ago(7200), ago(200000)]).toEqual(["방금", "5분", "2시간", "2일"]);
  });
});
