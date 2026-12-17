// OTTO 대화의 계산(otto-chat.ts)과 새 얼굴(otto/turn.tsx — D2-8, docs/design.md §5.6): 도구 이름·오류·계약 7 칸·흘러오는 답·@·# 고르기,
// 그리고 말풍선 없는 조판(내 말 칩 · OTTO 명조 + 인주 점 · 그 아래 쓴 도구·만든 것·영수증).
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { CcSession, Message } from "./api.ts";
import { ses } from "./cc-screen/test-fixtures.ts";
import { applyTurnEvent, artifactsOf, atQuery, ccSentOf, dropAt, errorOf, hashQuery, matchProjects, matchSessions, needsGoogle, newDraft, safeUrl, sendableSessions, shortTool, toolInfo, toolRunning, toolsOf } from "./otto-chat.ts";
import { DraftLine, MeLine, OttoLine, StreamingSays, thinkingText, toolsLine } from "./otto/turn.tsx";
import { SessionsContext } from "./sessions.tsx";

const html = (el: ReactElement) => renderToStaticMarkup(el);
const msg = (o: Partial<Message> = {}): Message => ({
  id: "m1",
  threadId: "t1",
  role: "assistant",
  content: "답입니다",
  status: "complete",
  model: "claude-sonnet",
  meta: null,
  createdAt: "2026-10-21T03:00:00.000Z",
  ...o,
});
/** 태그·React 주석을 뺀 글 */
const text = (h: string) => h.replace(/<!-- -->/g, "").replace(/<[^>]+>/g, "");

describe("도구 이름 → 줄 모양", () => {
  it("Google 읽기는 「살펴봄」, 쓰기는 「승인 요청」(쓰기는 모두 승인 카드), 서버 이름은 떼고 본다", () => {
    expect(shortTool("mcp__google__calendar_list_events")).toBe("calendar_list_events");
    expect(shortTool("calendar_list")).toBe("calendar_list");
    expect(toolInfo("mcp__google__calendar_list_events")).toMatchObject({ label: "일정 살펴봄", running: "일정 살펴보는 중", icon: "calendar", google: true, raw: false });
    expect(toolInfo("mcp__google__gmail_search")).toMatchObject({ label: "메일 살펴봄", icon: "search", google: true });
    expect(toolInfo("mcp__google__calendar_create_event")).toMatchObject({ label: "일정 승인 요청", running: "일정 승인 요청 만드는 중", google: true });
    expect(toolInfo("mcp__google__docs_read")).toMatchObject({ label: "문서 살펴봄", google: true });
    expect(toolInfo("mcp__google__docs_write_tab")).toMatchObject({ label: "문서 승인 요청", google: true });
    expect(toolInfo("mcp__google__drive_update_file").label).toBe("Drive 승인 요청");
    expect(toolInfo("mcp__google__tasks_complete_task").label).toBe("할 일 승인 요청");
    // 미리보기 가짜 이름(서버 없음)도 같은 규칙
    expect(toolInfo("tasks_list")).toMatchObject({ label: "할 일 살펴봄", google: true });
  });

  it("기억·Claude Code 도구는 정한 글, 모르는 도구는 이름 그대로(고정폭)", () => {
    expect(toolInfo("mcp__memory__memory_remember")).toMatchObject({ label: "기억함", running: "기억하는 중", google: false });
    expect(toolInfo("mcp__memory__memory_list").label).toBe("기억 찾아봄");
    expect(toolInfo("mcp__claude_code__cc_send_prompt").label).toBe("Claude Code 승인 요청");
    expect(toolInfo("mcp__org__org_list")).toMatchObject({ label: "org_list", raw: true, icon: "code", running: "작업 중", google: false });
    expect(toolInfo("mcp__google__weird")).toMatchObject({ raw: true, google: true });
    // 예전 「…하는 중」 글 그대로(답을 기다리는 동안 한 줄)
    expect(toolRunning("mcp__memory__memory_append")).toBe("기억하는 중");
    expect(toolRunning("mcp__claude_code__cc_start_session")).toBe("새 세션 승인 요청 만드는 중");
    expect(toolRunning("mcp__google__gmail_read_thread")).toBe("메일 살펴보는 중");
    expect(toolRunning("Bash")).toBe("작업 중");
  });
});

describe("Google 연결 문제로 보이는 오류", () => {
  it("core 문구(Google 다시 연결 필요)·invalid_grant·끊김은 맞고, 다른 오류는 아니다", () => {
    expect(needsGoogle("Google 다시 연결 필요: invalid_grant")).toBe(true);
    expect(needsGoogle("Google 연결이 끊겼습니다")).toBe(true);
    expect(needsGoogle("token refresh failed: invalid_grant")).toBe(true);
    expect(needsGoogle("Google 이 연결되지 않았습니다")).toBe(true);
    expect(needsGoogle("API Error: 529 overloaded")).toBe(false);
    expect(needsGoogle("할 일 목록을 읽지 못함")).toBe(false);
    expect(needsGoogle(null)).toBe(false);
  });

  it("끊긴 답의 오류 글은 meta.error(없으면 null)", () => {
    expect(errorOf(msg({ status: "error", meta: { error: " x " } }))).toBe("x");
    expect(errorOf(msg({ status: "error", meta: null }))).toBeNull();
    expect(errorOf(msg({ status: "complete", meta: { error: "x" } }))).toBeNull();
  });
});

describe("계약 7 칸 거르기", () => {
  it("tools·artifacts 가 없거나 모양이 틀리면 빈 목록, 모르는 결과물 종류는 뺀다", () => {
    expect(toolsOf(msg())).toEqual([]);
    expect(toolsOf({ tools: "x" })).toEqual([]);
    expect(toolsOf({ tools: [{ name: "a", summary: "", ok: true }, { name: 1 }, null] })).toEqual([{ name: "a", summary: "", ok: true }]);
    expect(artifactsOf({ artifacts: [{ kind: "doc", title: "보고" }, { kind: "video", title: "x" }] })).toEqual([{ kind: "doc", title: "보고" }]);
  });

  it("여는 버튼 주소는 https 만", () => {
    expect(safeUrl("https://docs.google.com/document/d/1")).toBe("https://docs.google.com/document/d/1");
    expect(safeUrl("http://example.com")).toBeNull();
    expect(safeUrl("javascript:alert(1)")).toBeNull();
    expect(safeUrl(undefined)).toBeNull();
  });
});


describe("OTTO 말 조판(말풍선 없음)", () => {
  it("OTTO 말: 명조 본문 + 왼쪽 인주 점, 말풍선·얼굴 동그라미·배지 없음, 마크다운 굵게는 살림", () => {
    const h = html(<OttoLine m={msg({ content: "오늘은 **일정 다섯 개**예요.\n\n- 11시 리뷰\n- 3시 치과" })} />);
    expect(h).toContain("otto-says__dot");
    expect(h).toContain('class="d-otto"');
    expect(h).toContain("<strong>일정 다섯 개</strong>");
    expect(h).toContain("<li>11시 리뷰</li>");
    for (const old of ["ccs-bubble", "ccs-avatar", "msg--momo", "ui-badge", "mo-tool"]) expect(h).not.toContain(old);
  });
  it("쓴 도구는 답 아래 caption 한 줄(같은 것은 한 번), 옛 답(tools 없음)은 줄 없음", () => {
    const m = msg({ tools: [{ name: "mcp__google__calendar_list_events", summary: "", ok: true }, { name: "mcp__google__calendar_list_events", summary: "", ok: true }, { name: "mcp__memory__memory_search", summary: "", ok: true }] });
    expect(toolsLine(m)).toBe("일정 살펴봄 · 기억 찾아봄");
    expect(html(<OttoLine m={m} />)).toContain("일정 살펴봄 · 기억 찾아봄");
    expect(toolsLine(msg())).toBe("");
    expect(html(<OttoLine m={msg()} />)).not.toContain("otto-says__aside");
  });
  it("만든 것은 영수증 꼴 「문서 만듦 · 제목 — 열기」, https 가 아니면 열기 없음", () => {
    const h = html(<OttoLine m={msg({ artifacts: [{ kind: "doc", title: "회의록", url: "https://docs.google.com/x" }, { kind: "link", title: "나쁜", url: "javascript:alert(1)" }] })} />);
    expect(text(h)).toContain("문서 만듦 · 회의록");
    expect(h).toContain('href="https://docs.google.com/x"');
    expect(h).not.toContain("javascript:");
  });
  it("끊긴 답: 붉은 상자 없이 인주 눈썹 글 「확인 필요」, Google 연결 문제면 「다시 연결」(#/settings/connect)", () => {
    const bad = msg({ status: "error", content: "(응답 실패)", meta: { error: "Google 다시 연결 필요: invalid_grant" } });
    const h = html(<OttoLine m={bad} />);
    expect(h).toContain("확인 필요");
    expect(h).toContain('href="#/settings/connect"');
    expect(h).not.toContain("(응답 실패)");
    expect(h).not.toContain('role="alert"');
    expect(html(<OttoLine m={msg({ status: "error", meta: { error: "시간 초과" } })} />)).not.toContain("다시 연결");
  });
  it("브리핑은 위에 label 「브리핑 · 07:30」", () => {
    expect(text(html(<OttoLine m={msg({ meta: { briefing: true }, createdAt: "2026-12-08T22:30:00.000Z" })} />))).toContain("브리핑 · 07:30");
  });
  it("내 말: 오른쪽 칩 + 시각, 세션에 보낸 말은 칩 아래 「→ 세션 에 보냄」", () => {
    const live = ses("s1", "working", { name: "main", workspace: "otto" });
    const m = msg({ role: "user", content: "시험 돌려 줘", meta: { ccSent: { host: "mbp", sessionId: "s1", name: "옛 이름" } } });
    const h = html(
      <SessionsContext.Provider value={[live]}>
        <MeLine m={m} />
      </SessionsContext.Provider>,
    );
    expect(h).toContain('class="otto-me__chip">시험 돌려 줘<');
    expect(h).toContain("12:00");
    expect(text(h)).toContain("→ otto · main 에 보냄");
    expect(text(html(<MeLine m={m} />))).toContain("→ 옛 이름 에 보냄");
  });
  it("「오토야」로 말해 보낸 말(meta.voice, O-67)은 칩 아래 「말로」, 보통 말은 표시 없음", () => {
    const h = html(<MeLine m={msg({ role: "user", content: "일정 알려 줘", meta: { voice: true } })} />);
    expect(h).toContain('class="otto-me__spoken">말로<');
    expect(html(<MeLine m={msg({ role: "user", content: "일정 알려 줘" })} />)).not.toContain("otto-me__note");
  });
});

describe("답을 기다리는 동안(스트리밍)", () => {
  it("도구 → 글 → 도구: 부른 도구를 차례로 모으고, 글이 오면 지금 도구는 끝난 것으로", () => {
    let d = newDraft("t1", "오늘 일정");
    expect(d).toMatchObject({ phase: "waiting", text: "", tool: null, tools: [] });
    d = applyTurnEvent(d, { type: "tool", name: "mcp__google__calendar_list_events" });
    expect(d).toMatchObject({ phase: "waiting", tool: "mcp__google__calendar_list_events", tools: ["mcp__google__calendar_list_events"] });
    d = applyTurnEvent(d, { type: "delta", text: "오늘은 " });
    d = applyTurnEvent(d, { type: "delta", text: "두 개" });
    expect(d).toMatchObject({ phase: "streaming", text: "오늘은 두 개", tool: null });
    d = applyTurnEvent(d, { type: "tool", name: "mcp__memory__memory_remember" });
    expect(d.tools).toHaveLength(2);
    expect(d.tool).toBe("mcp__memory__memory_remember");
    // done·error·user 는 초안을 그대로 둔다(저장된 답을 다시 읽어 바꾼다)
    expect(applyTurnEvent(d, { type: "done", content: "x" })).toBe(d);
  });
  it("생각 중: OTTO 점 thinking + 한 줄 글(도는 도구가 있으면 그 일), 점 세 개·스피너 없음", () => {
    const wait = html(<DraftLine draft={newDraft("t1", "x")} />);
    expect(wait).toContain('data-state="thinking"');
    expect(text(wait)).toContain("생각하는 중");
    expect(wait).not.toMatch(/…|\.\.\.|spinner|ui-spin/);
    const d = applyTurnEvent(newDraft("t1", "x"), { type: "tool", name: "mcp__google__calendar_list_events" });
    expect(thinkingText(d)).toBe("일정 살펴보는 중");
    expect(thinkingText({ ...d, phase: "lost" })).toContain("연결이 잠깐 끊겼어요");
    expect(html(<DraftLine draft={d} onStop={() => {}} />)).toContain(">그만<");
  });
  it("글이 오면 문장마다 따로 페이드(문장 하나 = otto-sentence 하나), 굵게만 살림", () => {
    const h = html(<StreamingSays text="오늘은 **두 개**예요. 11시 리뷰가 먼저고 3시엔 치" />);
    expect(h.match(/class="otto-sentence"/g)).toHaveLength(2);
    expect(h).toContain("<strong>두 개</strong>");
  });
});

describe("@ 보내기·# 프로젝트 고르기", () => {
  it("@ 조각: 글 맨 앞이나 빈칸 뒤의 @ 만(메일 주소 아님), 커서 앞까지", () => {
    expect(atQuery("@", 1)).toEqual({ start: 0, query: "" });
    expect(atQuery("이거 @mo", 7)).toEqual({ start: 3, query: "mo" });
    expect(atQuery("@오토 탭", 3)).toEqual({ start: 0, query: "오토" });
    expect(atQuery("a@b.com", 7)).toBeNull();
    expect(atQuery("@mo 다음", 7)).toBeNull(); // 빈칸을 지나면 닫힘
    expect(dropAt("이거 @mo 고쳐", 3, 6)).toEqual({ text: "이거 고쳐", caret: 3 });
    expect(dropAt("@mo", 0, 3)).toEqual({ text: "", caret: 0 });
  });

  it("@ 목록: 살아 있고 herdr 안·호스트 붙은 세션만(끝난 세션·보기 전용·끊긴 호스트 빼고), 최근 차례, 「워크스페이스 · 이름」·폴더로 거름", () => {
    const list: CcSession[] = [
      ses("a", "working", { name: "main", workspace: "otto", updatedAt: "2026-10-21T05:00:00.000Z" }),
      ses("b", "ended", { name: "끝남" }),
      ses("c", "waiting_input", { viaHerdr: false, pane: null }),
      ses("d", "done", { hostConnected: false }),
      ses("e", "needs_attention", { name: "빌드", workspace: "nanalog", updatedAt: "2026-10-21T05:30:00.000Z" }),
    ];
    const ok = sendableSessions(list);
    expect(ok.map((s) => s.sessionId)).toEqual(["e", "a"]);
    expect(matchSessions(ok, "OTTO · MAIN").map((s) => s.sessionId)).toEqual(["a"]);
    expect(matchSessions(ok, "nanalog · 빌드").map((s) => s.sessionId)).toEqual(["e"]);
    expect(matchSessions(ok, "")).toHaveLength(2);
  });
  it("세션에 보낸 말(meta.ccSent): 모양이 맞을 때만", () => {
    expect(ccSentOf({ ccSent: { host: "mbp", sessionId: "s1", name: "otto · main" } })).toEqual({ host: "mbp", sessionId: "s1", name: "otto · main" });
    expect(ccSentOf({ ccSent: { host: "mbp" } })).toBeNull();
    expect(ccSentOf(null)).toBeNull();
  });
  it("hashQuery: 맨 앞·빈칸 뒤의 #, 빈칸을 지나면 닫힘, 글 속 # 은 아님", () => {
    expect(hashQuery("#", 1)).toEqual({ start: 0, query: "" });
    expect(hashQuery("이거 #mo", 7)).toEqual({ start: 3, query: "mo" });
    expect(hashQuery("#오토 탭", 3)).toEqual({ start: 0, query: "오토" });
    expect(hashQuery("a#b", 3)).toBeNull();
    expect(hashQuery("#mo 다음", 7)).toBeNull();
  });
  it("matchProjects: 대소문자 무시, 앞에서 맞는 것이 먼저", () => {
    const ps = [{ key: "a", name: "nanalog-otto" }, { key: "b", name: "Otto" }, { key: "c", name: "soom" }];
    expect(matchProjects(ps, "ot").map((p) => p.key)).toEqual(["b", "a"]);
    expect(matchProjects(ps, "").map((p) => p.key)).toEqual(["a", "b", "c"]);
    expect(matchProjects(ps, "zz")).toEqual([]);
  });
});
