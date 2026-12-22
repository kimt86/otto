// 화면 안 알림 토스트(실시간 이벤트 → 토스트) 규칙과 머리줄 연결 점.
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { describe, expect, it } from "vitest";
import type { Approval } from "./api.ts";
import { ses } from "./cc-screen/test-fixtures.ts";
import { StatusDotView } from "./shell/status-dot.tsx";
import { approvalToast, sessionName, sessionToast, type Viewing } from "./live-toasts.ts";

const nowhere: Viewing = { session: null, momoChat: false };
const ev = (state: string, prevState: string | null = "working") => ({ host: "mbp", sessionId: "s1", state, prevState });

describe("세션 상태 → 토스트", () => {
  it("끝남(done)·오류·세션 종료만, 바뀌었을 때만", () => {
    const s = ses("s1", "done", { name: "리디자인" });
    expect(sessionToast(ev("done"), s, nowhere)).toEqual({
      title: "otto · 리디자인",
      body: "mbp, 작업을 마치고 다음 지시를 기다립니다",
      tone: "success",
      href: "#/workshop/session/mbp/s1",
      key: "cc:mbp/s1",
    });
    expect(sessionToast(ev("error"), ses("s1", "error", { lastError: "API Error: 529" }), nowhere)).toMatchObject({ tone: "error", body: "mbp, 오류로 멈췄습니다 — API Error: 529" });
    expect(sessionToast(ev("ended"), s, nowhere)?.tone).toBe("info");
    // 승인 대기는 승인 카드 토스트가, 작업 중·입력 대기는 알리지 않는다
    expect(sessionToast(ev("needs_attention"), s, nowhere)).toBeNull();
    expect(sessionToast(ev("working", "done"), s, nowhere)).toBeNull();
    expect(sessionToast(ev("waiting_input"), s, nowhere)).toBeNull();
    // 상태가 그대로면(이름만 바뀜 등) 안 알림
    expect(sessionToast(ev("done", "done"), s, nowhere)).toBeNull();
    // 모양이 틀린 이벤트
    expect(sessionToast({ host: 1 }, s, nowhere)).toBeNull();
  });

  it("그 세션을 보고 있으면 안 알림, 이름은 워크스페이스 · (바꾼 이름 → 제목 → 폴더), 같으면 한 번", () => {
    expect(sessionToast(ev("done"), undefined, { session: { host: "mbp", sessionId: "s1" }, momoChat: false })).toBeNull();
    expect(sessionToast(ev("done"), undefined, nowhere)?.title).toBe("세션");
    expect(sessionName({ sessionId: "s1", name: "", title: "", cwd: "/Users/a/Projects/momo/" })).toBe("momo");
    expect(sessionName({ sessionId: "s1", name: "main", title: "", cwd: "/Users/a/Projects/momo/", workspace: "momo" })).toBe("momo · main");
    expect(sessionName({ sessionId: "s1", name: "main", title: "", cwd: "/Users/a/Projects/momo/", workspace: null })).toBe("momo · main");
    expect(sessionName({ sessionId: "s1", title: "✳ 제목", cwd: "/x/nanalog" })).toBe("nanalog · ✳ 제목");
  });
});

const ap = (o: Partial<Approval>): Approval => ({
  id: "a1",
  source: "cc",
  threadId: null,
  action: "claude_code.permission",
  summary: "Claude Code 권한 · 리디자인: Bash git push",
  detail: "",
  status: "pending",
  decidedBy: null,
  payload: { host: "mbp", sessionId: "s1", danger: false },
  createdAt: "",
  expiresAt: "",
  decidedAt: null,
  execStatus: null,
  execResult: null,
  executedAt: null,
  ...o,
});

describe("새 승인 → 토스트", () => {
  it("Claude Code 권한·위험·질문, 누르면 그 세션", () => {
    expect(approvalToast(ap({}), nowhere)).toEqual({ title: "Claude Code 권한 요청", body: "리디자인: Bash git push", tone: "warn", href: "#/workshop/session/mbp/s1", key: "ap:a1" });
    expect(approvalToast(ap({ payload: { host: "mbp", sessionId: "s1", danger: true } }), nowhere)).toMatchObject({ title: "Claude Code 권한 요청, 주의", tone: "error" });
    expect(approvalToast(ap({ summary: "Claude Code 질문 · 설계: 몇 줄?", payload: { host: "mbp", sessionId: "s1", questions: [{}] } }), nowhere)).toMatchObject({ title: "Claude Code 질문", body: "설계: 몇 줄?" });
  });

  it("그 세션을 보고 있거나, 모모 대화 카드인데 대화가 보이면 안 알림. 결정된 것도 안 알림", () => {
    expect(approvalToast(ap({}), { session: { host: "mbp", sessionId: "s1" }, momoChat: false })).toBeNull();
    const momo = ap({ source: "agent", threadId: "t1", summary: "일정 추가: 치과", payload: undefined });
    expect(approvalToast(momo, { session: null, momoChat: true })).toBeNull();
    expect(approvalToast(momo, nowhere)).toMatchObject({ title: "승인 요청", href: "#/t/t1" });
    // 여러 대화(2026-10-27): 그 카드가 붙은 대화를 보고 있을 때만 안 알림
    expect(approvalToast(momo, { session: null, momoChat: true, thread: "t1" })).toBeNull();
    expect(approvalToast(momo, { session: null, momoChat: true, thread: "main" })).toMatchObject({ href: "#/t/t1" });
    expect(approvalToast(ap({ status: "approved" }), nowhere)).toBeNull();
    expect(approvalToast(ap({ source: "ingest", threadId: null, summary: "할 일" }), nowhere)?.href).toBe("#/today");
  });
});

describe("상태 점(연결) — docs/design.md §4.1", () => {
  it("상태마다 data-conn·이름(화면 읽기·툴팁)은 낱말: 이어짐 · 붙는 중 · 끊김", () => {
    for (const [st, word] of [
      ["open", "이어짐"],
      ["connecting", "붙는 중"],
      ["reconnecting", "끊김 · 다시 붙는 중"],
    ] as const) {
      const h = renderToStaticMarkup(createElement(StatusDotView, { state: st }));
      expect(h).toContain(`data-conn="${st}"`);
      expect(h).toContain(`aria-label="전체 메뉴 열기 — ${word}"`);
      expect(h).toContain('aria-haspopup="dialog"');
    }
  });
});
