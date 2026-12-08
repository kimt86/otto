// OTTO 대화(리디자인 S2c): 도구 줄·결과물 카드(서버 계약 7)·오류 상자 「설정 열기」·예시 칩·답을 기다리는 동안의 초안.
import { isValidElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { CcSession, Message } from "./api.ts";
import { ses } from "./cc-screen/test-fixtures.ts";
import { applyTurnEvent, artifactsOf, atQuery, ccSentOf, dropAt, errorOf, hashQuery, matchProjects, matchSessions, needsGoogle, newDraft, safeUrl, sendableSessions, shortTool, SUGGESTIONS, toolInfo, toolRunning, toolsOf } from "./otto-chat.ts";
import { ArtifactCards, ChatError, Composer, Conversation, DraftReply, OttoMessage, SentLine, Suggestions, ToolLines } from "./otto-chat.tsx";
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

/** 태그·React 주석을 뺀 글 */
const text = (h: string) => h.replace(/<!-- -->/g, "").replace(/<[^>]+>/g, "");

describe("OTTO 답 그리기", () => {
  it("도구 줄(2개 이상은 한 줄로 접음 — 2026-10-30 K4) → 본문 → 결과물 카드", () => {
    const h = html(
      <OttoMessage
        m={msg({
          tools: [
            { name: "mcp__google__calendar_list_events", summary: "이번 주 일정 5개", ok: true },
            { name: "mcp__google__tasks_list_tasks", summary: "할 일 목록을 읽지 못함", ok: false },
          ],
          artifacts: [{ kind: "draft", title: "견적 회신", url: "https://mail.google.com/x" }],
        })}
      />,
    );
    // 12-04 대화방 문법: 도구 묶음은 공통 칩(접힌 details — 누르면 도구 줄)
    expect(h.indexOf("ccs-tools__chip")).toBeLessThan(h.indexOf("답입니다"));
    expect(h.indexOf("답입니다")).toBeLessThan(h.indexOf("mo-results"));
    expect(h).toContain('<details class="ccs-tools ccs-tools--failed"><summary');
    expect(text(h)).toContain("도구 2개를 썼습니다, 실패 1개");
    // 접힌 칩 안에 도구 줄이 들어 있다(누르면 보인다), 칩에는 쓴 도구 이름
    expect(h).toContain('<span class="ccs-tools__names">일정 살펴봄, 할 일 살펴봄</span>');
    expect(h.indexOf('aria-label="사용한 도구"')).toBeGreaterThan(h.indexOf("ccs-tools__rows"));
    // Google 연결 문제가 아닌 실패엔 「설정 열기」 없음
    expect(h).not.toContain("설정 열기");
    // 결과물: 종류 · 제목 · 메일 초안 메모 · 여는 버튼(새 창)
    expect(h).toContain("메일 초안");
    expect(h).toContain("견적 회신");
    expect(h).toContain("아직 보내지 않았습니다");
    expect(h).toMatch(/href="https:\/\/mail\.google\.com\/x" target="_blank" rel="noopener noreferrer"[^>]*>.*Gmail에서 열기/);
  });

  it("도구가 1개여도 묶음 칩(6단위): 칩 글은 그 도구 말, 펼치면 그 줄(실패는 「실패」 배지, 요약은 title 로도)", () => {
    const h = html(<ToolLines tools={[{ name: "mcp__google__tasks_list_tasks", summary: "할 일 목록을 읽지 못함", ok: false }]} />);
    expect(h).toContain('aria-label="사용한 도구"');
    expect(h).toContain('<span class="ccs-tools__label">할 일 살펴봄, 실패</span>');
    expect(h).not.toContain("ccs-tools__names");
    expect(h.match(/mo-tool--fail/g)).toHaveLength(1);
    expect(h).toContain(">실패<");
    expect(h).toContain('title="할 일 목록을 읽지 못함"');
    expect(html(<ToolLines tools={[{ name: "mcp__google__calendar_list_events", summary: "이번 주 일정 5개", ok: true }]} />)).toContain("일정 살펴봄");
  });

  it("실패 없는 접힌 줄엔 「실패」가 없다, 접혀 있어도 Google 다시 연결이 필요한 실패면 「설정 열기」", () => {
    const ok = { name: "mcp__google__calendar_list_events", summary: "", ok: true };
    const h = html(<ToolLines tools={[ok, ok, ok]} />);
    expect(text(h)).toContain("도구 3개");
    expect(h).not.toContain("실패");
    expect(h).not.toMatch(/<details[^>]* open/);
    const broken = { name: "mcp__google__sheets_read", summary: "Google 다시 연결 필요: invalid_grant", ok: false };
    const f = html(<ToolLines tools={[ok, broken]} />);
    expect(f).toMatch(/<summary class="ccs-tools__chip">.*href="#\/settings\/connect".*<\/summary>/);
    expect(html(<ToolLines tools={[ok, { ...broken, summary: "찾을 수 없음" }]} />)).not.toContain("설정 열기");
  });

  it("옛 답(tools·artifacts 없음)은 도구 줄·결과물 카드를 숨긴다", () => {
    const h = html(<OttoMessage m={msg()} />);
    expect(h).not.toContain("mo-tools");
    expect(h).not.toContain("mo-results");
  });

  it("Google 도구 실패: 오류가 연결 문제이거나 지금 Google 이 끊겼으면 「설정 열기」(#/settings/connect)", () => {
    const fail = { name: "mcp__google__calendar_list_events", summary: "Google 다시 연결 필요: invalid_grant", ok: false };
    expect(html(<ToolLines tools={[fail]} />)).toContain('href="#/settings/connect"');
    const plain = { ...fail, summary: "찾을 수 없음(404)" };
    expect(html(<ToolLines tools={[plain]} />)).not.toContain("설정 열기");
    expect(html(<ToolLines tools={[plain]} googleBroken />)).toContain("설정 열기");
    // Google 이 아닌 도구는 끊김과 상관없음
    expect(html(<ToolLines tools={[{ name: "mcp__memory__memory_list", summary: "", ok: false }]} googleBroken />)).not.toContain("설정 열기");
  });

  it("주소가 없거나 https 가 아닌 결과물은 여는 버튼 없이", () => {
    const h = html(<ArtifactCards items={[{ kind: "event", title: "금요일 치과" }, { kind: "link", title: "x", url: "javascript:alert(1)" }]} />);
    expect(h).toContain("금요일 치과");
    expect(h).not.toContain("<a");
  });

  it("끊긴 답: 빨간 상자(role=alert) + 오류 글, Google 연결 문제면 「설정 열기」", () => {
    const g = html(<OttoMessage m={msg({ status: "error", content: "(응답 실패)", meta: { error: "Google 다시 연결 필요: invalid_grant" } })} />);
    expect(g).toContain('role="alert"');
    expect(g).toContain("응답이 중간에 끊겼습니다");
    expect(g).toContain("Google 다시 연결 필요: invalid_grant");
    expect(g).toContain('href="#/settings/connect"');
    // 자리 글 "(응답 실패)" 는 본문으로 안 보인다
    expect(g).not.toContain("(응답 실패)");
    const other = html(<ChatError error="API Error: 529" />);
    expect(other).toContain("API Error: 529");
    expect(other).not.toContain("설정 열기");
  });

  it("보고 배지, 참고한 기억 칩은 없다(2026-10-27 K5). 소식에선 보고에 「이걸로 대화」, 옮겨 온 보고는 「소식에서」", () => {
    const m = msg({ meta: { report: true, recalled: [{ id: 7, text: "치과는 금요일 오후가 편하다" }] } });
    const h = html(<OttoMessage m={m} />);
    expect(h).toContain(">보고<");
    expect(h).not.toContain("#/memory?fact=7");
    expect(h).not.toContain("recalled");
    expect(h).not.toContain("이걸로 대화");
    const onContinue = vi.fn();
    expect(html(<OttoMessage m={m} onContinue={onContinue} />)).toContain("이걸로 대화");
    // 보고가 아닌 답·실패한 답엔 없다
    expect(html(<OttoMessage m={msg()} onContinue={onContinue} />)).not.toContain("이걸로 대화");
    expect(html(<OttoMessage m={msg({ status: "error", meta: { report: true } })} onContinue={onContinue} />)).not.toContain("이걸로 대화");
    const copied = html(<OttoMessage m={msg({ meta: { fromReport: { threadId: "t0", messageId: "m0" } } })} />);
    expect(copied).toContain(">소식에서<");
  });
});

/** 요소 나무에서 button 을 모두 찾는다(훅 없는 컴포넌트라 함수로 불러 펼칠 수 있다) */
function buttons(node: ReactNode): ReactElement<{ onClick: () => void; children: ReactNode }>[] {
  if (Array.isArray(node)) return node.flatMap(buttons);
  if (!isValidElement(node)) return [];
  const el = node as ReactElement<{ children?: ReactNode; onClick: () => void }>;
  return [...(el.type === "button" ? [el as ReactElement<{ onClick: () => void; children: ReactNode }>] : []), ...buttons(el.props.children)];
}

describe("예시 칩", () => {
  it("OTTO 요청 4개(일정·할 일·메일), 누르면 그 글을 넘긴다(보내지 않음)", () => {
    expect(SUGGESTIONS.map((s) => s.title)).toEqual(["오늘 일정", "일정 넣기", "할 일 정리", "메일 확인"]);
    const onPick = vi.fn();
    const bs = buttons(Suggestions({ onPick }));
    expect(bs).toHaveLength(4);
    bs[2]!.props.onClick();
    expect(onPick).toHaveBeenCalledWith("오늘까지 할 일 정리해 줘");
    expect(html(<Suggestions onPick={onPick} />)).toContain('aria-label="예시"');
  });

  it("빈 대화: 안내 글 + (입력칸 위에 없을 때만) 예시 칩, 불러오기 전엔 자리 상자", () => {
    const base = { messages: [], approvals: [], hasMore: false, loadingOlder: false, onOlder: () => {}, onApprovalChange: () => {}, draft: null, reporting: false };
    const empty = html(<Conversation {...base} loaded onPick={() => {}} />);
    expect(empty).toContain("일정, 메일, 할 일, 개발 일, 기억해 둘 것을 말해 보세요.");
    expect(html(<Conversation {...base} loaded emptyText="아직 소식이 없습니다." />)).toContain("아직 소식이 없습니다.");
    expect(empty).toContain("mo-suggest");
    expect(html(<Conversation {...base} loaded />)).not.toContain("mo-suggest");
    const loading = html(<Conversation {...base} loaded={false} />);
    expect(loading).toContain("ui-skeleton");
    expect(loading).not.toContain("불러오는 중…");
    expect(html(<Conversation {...base} loaded agentMissing />)).toContain("구독 토큰이 설정되지 않아");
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

  it("그리기: 도구 하나면 스피너 줄, 둘 이상이면 접힌 한 줄에 지금 도구(「…하는 중 · 도구 N개」), 글은 마크다운", () => {
    let d = newDraft("t1", "x");
    d = applyTurnEvent(d, { type: "tool", name: "mcp__google__calendar_list_events" });
    const one = html(<DraftReply draft={d} />);
    expect(one).toContain("mo-tool--run");
    expect(one).toContain('aria-label="진행 중"');
    d = applyTurnEvent(d, { type: "delta", text: "**오늘**" });
    d = applyTurnEvent(d, { type: "tool", name: "mcp__memory__memory_remember" });
    const h = html(<DraftReply draft={d} />);
    expect(h).toContain("ccs-tools--running");
    expect(text(h)).toContain("기억하는 중, 도구 2개를 쓰는 중");
    expect(h).toContain('aria-label="진행 중"');
    expect(h).toContain("<strong>오늘</strong>");
    expect(html(<DraftReply draft={newDraft("t1", "x")} />)).toContain("생각하는 중");
    expect(html(<DraftReply draft={{ ...d, phase: "lost" }} />)).toContain("연결이 끊겼습니다");
  });
});

describe("OTTO 탭(2026-10-23): 브리핑 카드·@ 보내기", () => {
  it("브리핑(meta.briefing): 보고 배지 그대로 + 카드(라벨 굵게 + 한 줄). 라벨 줄이 없으면 마크다운 그대로", () => {
    const h = html(<OttoMessage m={msg({ content: "**일정** 10시 회의\n**사용자 필요** 승인 2건", meta: { report: true, briefing: true } })} />);
    expect(h).toContain(">보고<");
    expect(h).toContain("msg--briefing");
    expect(h).toContain('class="mo-brief"');
    expect(h).toMatch(/<b class="mo-brief__label">일정<\/b><span class="mo-brief__text">10시 회의</);
    expect(h).toMatch(/<b class="mo-brief__label">사용자 필요</);
    const plainMd = html(<OttoMessage m={msg({ content: "그냥 *보고*", meta: { report: true, briefing: true } })} />);
    expect(plainMd).not.toContain("mo-brief__label");
    expect(plainMd).toContain("<em>보고</em>");
  });

  it("「브리핑」 칩은 onBriefing 이 있을 때만 맨 앞에, 누르면 글을 채우지 않고 바로 부른다", () => {
    const onPick = vi.fn();
    const onBriefing = vi.fn();
    const bs = buttons(Suggestions({ onPick, onBriefing }));
    expect(bs).toHaveLength(5);
    bs[0]!.props.onClick();
    expect(onBriefing).toHaveBeenCalledOnce();
    expect(onPick).not.toHaveBeenCalled();
    expect(buttons(Suggestions({ onPick }))).toHaveLength(4);
  });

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

  it("세션에 보낸 말(meta.ccSent): 「→ 워크스페이스 · 이름 에 보냄」 + 글, 누르면 그 세션 화면. 모양이 틀리면 보통 내 말", () => {
    expect(ccSentOf({ ccSent: { host: "mbp", sessionId: "s1", name: "otto · main" } })).toEqual({ host: "mbp", sessionId: "s1", name: "otto · main" });
    expect(ccSentOf({ ccSent: { host: "mbp" } })).toBeNull();
    expect(ccSentOf(null)).toBeNull();
    const m = msg({ role: "user", content: "시험 돌려 줘", meta: { ccSent: { host: "mbp", sessionId: "s1", name: "옛 이름" } } });
    const live = ses("s1", "working", { name: "main", workspace: "otto" });
    const h = html(<SentLine m={m} session={live} />);
    expect(h).toContain('href="#/workshop/session/mbp/s1"');
    expect(h).toContain("→ otto · main 에 보냄");
    expect(h).toContain("시험 돌려 줘");
    expect(html(<SentLine m={m} session={null} />)).toContain("→ 옛 이름 에 보냄");
    // 대화 안: SessionsContext 의 세션 이름으로
    const conv = html(
      <SessionsContext.Provider value={[live]}>
        <Conversation messages={[m]} approvals={[]} hasMore={false} loadingOlder={false} loaded onOlder={() => {}} onApprovalChange={() => {}} draft={null} reporting={false} />
      </SessionsContext.Provider>,
    );
    expect(conv).toContain("msg--sent");
    expect(conv).toContain("→ otto · main 에 보냄");
  });

  it("입력칸: @ 보내기가 되면(새 core) 자리 글·단축키 안내에 @, 옛 core 면 그대로", () => {
    const handle = { current: null };
    const on = html(<Composer handle={handle} draftKey="t" disabled={false} suggest onSend={() => {}} onStop={() => {}} onFocus={() => {}} onSendTo={async () => null} onBriefing={() => {}} />);
    expect(on).toContain("OTTO 에게 말하기, @ 로 세션에 보내기");
    expect(on).toContain('aria-autocomplete="list"');
    expect(on).toContain(">브리핑<");
    const off = html(<Composer handle={handle} draftKey="t" disabled={false} suggest onSend={() => {}} onStop={() => {}} onFocus={() => {}} />);
    expect(off).toContain('placeholder="OTTO 에게 말하기"');
    expect(off).not.toContain("aria-autocomplete");
    expect(off).not.toContain(">브리핑<");
  });
});

describe("# 프로젝트 고르기(12-05)", () => {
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
  it("입력칸: 프로젝트를 주면 자리 글에 「#프로젝트」, 안 주면 그대로", () => {
    const handle = { current: null };
    const on = html(<Composer handle={handle} draftKey="t" disabled={false} suggest={false} home onSend={() => {}} onStop={() => {}} onFocus={() => {}} onSendTo={async () => null} projects={[{ key: "otto", name: "otto" }]} onSendProject={() => {}} />);
    expect(on).toContain("「@세션」·「#프로젝트」에 시키기");
    const off = html(<Composer handle={handle} draftKey="t" disabled={false} suggest={false} home onSend={() => {}} onStop={() => {}} onFocus={() => {}} onSendTo={async () => null} />);
    expect(off).toContain("「@세션」으로 세션에 바로 보내기");
  });
});
