import { cleanHerdrTitle as cleanTitle, type HerdrPane } from "@otto/shared";
import { describe, expect, it } from "vitest";
import { applyHerdr, applyHook, applyPermissionRequest, endSession, HERDR_REVIVE_GRACE_MS, isStaleOffHerdr, OFF_HERDR_STALE_MS } from "./session-state.ts";

const T = (s: number) => new Date(Date.UTC(2026, 9, 18, 3, 0, s)).toISOString();
const pane = (status: HerdrPane["status"], extra: Partial<Omit<HerdrPane, "sessionId">> = {}): HerdrPane & { sessionId: string } => ({
  pane: "w1:p1",
  tabId: "w1:t1",
  sessionId: "s1",
  status,
  cwd: "/p/momo",
  title: "◐ 모모 개발",
  ...extra,
});

describe("세션 상태", () => {
  it("요청 → 작업 중 → 끝남, 요청·마지막 답을 기억한다", () => {
    let s = applyHook(undefined, "mbp", { hook: "SessionStart", sessionId: "s1", pane: "w1:p1", cwd: "/p", source: "startup" }, T(1));
    expect(s.state).toBe("waiting_input");
    s = applyHook(s, "mbp", { hook: "UserPromptSubmit", sessionId: "s1", pane: "w1:p1", cwd: "/p", prompt: "테스트 돌려줘" }, T(2));
    expect(s).toMatchObject({ state: "working", lastPrompt: "테스트 돌려줘" });
    s = applyHook(s, "mbp", { hook: "Stop", sessionId: "s1", pane: "w1:p1", cwd: "/p", lastMessage: "27개 통과" }, T(9));
    expect(s).toMatchObject({ state: "done", lastMessage: "27개 통과", pane: "w1:p1" });
    s = applyHook(s, "mbp", { hook: "SessionEnd", sessionId: "s1", pane: null, cwd: null }, T(20));
    expect(s).toMatchObject({ state: "ended", endedAt: T(20), cwd: "/p" });
  });

  it("맥락 압축의 SessionStart 는 상태도 도는 시간도 바꾸지 않는다(O-104 — 서브 에이전트의 압축도 본 세션 번호로 온다)", () => {
    const start = (source: string) => ({ hook: "SessionStart" as const, sessionId: "s1", pane: "w1:p1", cwd: "/p", source });
    let s = applyHook(undefined, "mbp", { hook: "UserPromptSubmit", sessionId: "s1", pane: "w1:p1", cwd: "/p", prompt: "일해" }, T(2));
    s = applyHook(s, "mbp", start("compact"), T(30));
    expect(s).toMatchObject({ state: "working", stateAt: T(2) });
    s = applyPermissionRequest(s, "mbp", { sessionId: "s1", pane: "w1:p1", cwd: "/p" }, T(31));
    expect(applyHook(s, "mbp", start("compact"), T(32)).state).toBe("needs_attention");
    expect(applyHook(s, "mbp", start("clear"), T(33)).state).toBe("waiting_input");
    // 처음 보는 세션이면 압축이라도 살아 있는 것으로
    expect(applyHook(undefined, "mbp", start("compact"), T(1)).state).toBe("waiting_input");
  });

  it("늦게 도착한 오래된 이벤트는 상태를 되돌리지 않는다(버퍼 재전송)", () => {
    let s = applyHook(undefined, "mbp", { hook: "Stop", sessionId: "s1", pane: null, cwd: null, lastMessage: "끝" }, T(10));
    s = applyHook(s, "mbp", { hook: "UserPromptSubmit", sessionId: "s1", pane: null, cwd: null, prompt: "옛 요청" }, T(5));
    expect(s.state).toBe("done");
    // 요청 자체는 더 새로운 요청이 없으니 기록한다
    expect(s.lastPrompt).toBe("옛 요청");
    s = applyHook(s, "mbp", { hook: "Stop", sessionId: "s1", pane: null, cwd: null, lastMessage: "더 옛 답" }, T(3));
    expect(s.lastMessage).toBe("끝");
  });

  it("herdr 상태가 hooks 와 합쳐지고, 제목 앞 진행 표시를 뗀다", () => {
    let s = applyHerdr(undefined, "mbp", pane("working"), T(1));
    expect(s).toMatchObject({ state: "working", title: "모모 개발", viaHerdr: true, pane: "w1:p1" });
    s = applyHerdr(s, "mbp", pane("blocked"), T(2));
    expect(s.state).toBe("needs_attention");
    s = applyHerdr(s, "mbp", pane("idle", { title: "✳ 모모 개발" }), T(3));
    expect(s).toMatchObject({ state: "waiting_input", title: "모모 개발" });
    // unknown 은 상태를 덮지 않는다
    s = applyHerdr(s, "mbp", pane("unknown"), T(4));
    expect(s.state).toBe("waiting_input");
  });

  it("relay 가 붙여 온 세션 이름(/rename)을 기억하고, 이름 없는 갱신에는 지우지 않는다", () => {
    let s = applyHerdr(undefined, "mbp", pane("idle", { name: "wakka-bot-builder" }), T(1));
    expect(s).toMatchObject({ name: "wakka-bot-builder", title: "모모 개발" });
    s = applyHerdr(s, "mbp", pane("working"), T(2));
    expect(s.name).toBe("wakka-bot-builder");
    s = applyHerdr(s, "mbp", pane("idle", { name: "새 이름" }), T(3));
    expect(s.name).toBe("새 이름");
    // herdr 가 이 세션을 모르는 경우(이어 하기 등)를 위해 hook 에도 실려 온다
    s = applyHook(s, "mbp", { hook: "Stop", sessionId: "s1", pane: "w1:p1", cwd: null, name: "hook 이름" }, T(4));
    expect(s.name).toBe("hook 이름");
    s = applyHook(s, "mbp", { hook: "UserPromptSubmit", sessionId: "s1", pane: "w1:p1", cwd: null, prompt: "x" }, T(5));
    expect(s.name).toBe("hook 이름");
  });

  it("권한 요청·알림은 응답 필요, 실패는 오류", () => {
    let s = applyPermissionRequest(undefined, "mbp", { sessionId: "s1", pane: null, cwd: "/p" }, T(1));
    expect(s.state).toBe("needs_attention");
    s = applyHook(s, "mbp", { hook: "Notification", sessionId: "s1", pane: null, cwd: null, notificationType: "idle_prompt" }, T(2));
    expect(s.state).toBe("waiting_input");
    s = applyHook(s, "mbp", { hook: "Notification", sessionId: "s1", pane: null, cwd: null, notificationType: "auth_success" }, T(3));
    expect(s.state).toBe("waiting_input");
    s = applyHook(s, "mbp", { hook: "StopFailure", sessionId: "s1", pane: null, cwd: null, error: "rate_limit" }, T(4));
    expect(s).toMatchObject({ state: "error", lastError: "rate_limit" });
    s = applyHook(s, "mbp", { hook: "UserPromptSubmit", sessionId: "s1", pane: null, cwd: null, prompt: "다시" }, T(5));
    expect(s).toMatchObject({ state: "working", lastError: null });
  });

  it("끝낸 세션도 더 새로운 이벤트(resume)가 오면 살아난다", () => {
    let s = applyHook(undefined, "mbp", { hook: "SessionEnd", sessionId: "s1", pane: null, cwd: null }, T(1));
    s = endSession(s, T(2));
    expect(s.state).toBe("ended");
    s = applyHook(s, "mbp", { hook: "SessionStart", sessionId: "s1", pane: null, cwd: null, source: "resume" }, T(3));
    expect(s).toMatchObject({ state: "waiting_input", endedAt: null });
  });

  it("/clear 직후 herdr 가 이전 세션 ID 로 보낸 늦은 상태는 끝난 세션을 되살리지 않는다", () => {
    let s = applyHook(undefined, "mbp", { hook: "Stop", sessionId: "s1", pane: "w1:p1", cwd: "/p", lastMessage: "안녕" }, T(1));
    s = applyHook(s, "mbp", { hook: "SessionEnd", sessionId: "s1", pane: "w1:p1", cwd: "/p" }, T(10));
    expect(applyHerdr(s, "mbp", pane("done"), T(15))).toBe(s);
    expect(applyHerdr(s, "mbp", pane("idle"), T(59))).toBe(s);
    // 한참 뒤에도 herdr 가 이 세션을 보여 주면(다른 길로 resume) 살아 있는 것
    expect(applyHerdr(s, "mbp", pane("idle"), new Date(Date.parse(T(10)) + HERDR_REVIVE_GRACE_MS).toISOString()).state).toBe("waiting_input");
  });

  it("hook 이 오는 세션: herdr 의 done 은 쓰지 않고, hook 이 못 보는 변화만 받는다", () => {
    let s = applyHook(undefined, "mbp", { hook: "SessionStart", sessionId: "s1", pane: "w1:p1", cwd: "/p", source: "startup" }, T(1));
    // herdr 는 막 시작한 세션도 done 으로 보고한다 → 완료로 보이면 안 된다
    s = applyHerdr(s, "mbp", pane("done"), T(2));
    expect(s).toMatchObject({ state: "waiting_input", viaHerdr: true, title: "모모 개발" });
    s = applyHook(s, "mbp", { hook: "UserPromptSubmit", sessionId: "s1", pane: "w1:p1", cwd: "/p", prompt: "고쳐줘" }, T(3));
    // 요청 직후 늦게 온 herdr 상태(직전 차례의 done·idle)는 3초 동안 무시
    s = applyHerdr(s, "mbp", pane("idle"), T(4));
    expect(s.state).toBe("working");
    s = applyPermissionRequest(s, "mbp", { sessionId: "s1", pane: "w1:p1", cwd: "/p" }, T(10));
    // 터미널에서 권한에 답함 → herdr 가 다시 working
    s = applyHerdr(s, "mbp", pane("working"), T(14));
    expect(s.state).toBe("working");
    s = applyHook(s, "mbp", { hook: "Stop", sessionId: "s1", pane: "w1:p1", cwd: "/p", lastMessage: "고침" }, T(20));
    // Stop 뒤에 늦게 온 working·done 은 완료를 덮지 않는다
    s = applyHerdr(s, "mbp", pane("working"), T(24));
    s = applyHerdr(s, "mbp", pane("done"), T(25));
    expect(s.state).toBe("done");
    // 사용자가 봤다(idle)
    s = applyHerdr(s, "mbp", pane("idle"), T(26));
    expect(s.state).toBe("waiting_input");
  });

  it("hook 이 오는 세션을 중단(Esc·권한 대화상자에서 No)하면 Stop 이 없다 → herdr done 으로 입력 대기", () => {
    let s = applyHook(undefined, "mbp", { hook: "UserPromptSubmit", sessionId: "s1", pane: "w1:p1", cwd: "/p", prompt: "touch" }, T(1));
    s = applyPermissionRequest(s, "mbp", { sessionId: "s1", pane: "w1:p1", cwd: "/p" }, T(3));
    s = applyHerdr(s, "mbp", pane("done"), T(9));
    expect(s.state).toBe("waiting_input");
  });

  it("hook 이 없는 예전 세션은 herdr 상태를 그대로 따른다", () => {
    const s = applyHerdr(undefined, "mbp", pane("done"), T(1));
    expect(s).toMatchObject({ state: "done", hooked: false });
  });

  it("백그라운드 작업 알림 같은 시스템 차례는 작업 중으로만, 마지막 요청은 그대로", () => {
    let s = applyHook(undefined, "mbp", { hook: "UserPromptSubmit", sessionId: "s1", pane: null, cwd: null, prompt: "테스트 돌려줘" }, T(1));
    s = applyHook(s, "mbp", { hook: "Stop", sessionId: "s1", pane: null, cwd: null, lastMessage: "기다리는 중" }, T(2));
    s = applyHook(s, "mbp", { hook: "UserPromptSubmit", sessionId: "s1", pane: null, cwd: null, prompt: "<task-notification>\n<task-id>b1</task-id>" }, T(3));
    expect(s).toMatchObject({ state: "working", lastPrompt: "테스트 돌려줘" });
  });

  it("서브에이전트 보고·세션 사이 메시지는 마지막 요청이 아니다", () => {
    let s = applyHook(undefined, "mbp", { hook: "UserPromptSubmit", sessionId: "s1", pane: null, cwd: null, prompt: "홈 고쳐줘" }, T(1));
    s = applyHook(s, "mbp", { hook: "UserPromptSubmit", sessionId: "s1", pane: null, cwd: null, prompt: '<agent-message from="a1">\n[Subagent hand-back] 보고' }, T(2));
    s = applyHook(s, "mbp", { hook: "UserPromptSubmit", sessionId: "s1", pane: null, cwd: null, prompt: "<cross-session-message from=\"x\">안녕" }, T(3));
    expect(s).toMatchObject({ state: "working", lastPrompt: "홈 고쳐줘" });
  });

  it("백그라운드 서브에이전트가 남은 채 턴이 끝나면 완료가 아니라 작업 중, 다 끝난 Stop 에서 완료", () => {
    const stop = (t: number, background?: { type: string; status: string }[]) =>
      ({ hook: "Stop", sessionId: "s1", pane: "w1:p1", cwd: "/p", lastMessage: "에이전트 띄움", ...(background ? { background } : {}) }) as const;
    let s = applyHook(undefined, "mbp", { hook: "UserPromptSubmit", sessionId: "s1", pane: "w1:p1", cwd: "/p", prompt: "조사해줘" }, T(1));
    s = applyHook(s, "mbp", stop(2, [{ type: "subagent", status: "running" }, { type: "subagent", status: "running" }, { type: "shell", status: "running" }]), T(2));
    expect(s).toMatchObject({ state: "working", background: 2 });
    // herdr 는 메인 턴만 보고 done·idle 을 보내지만 바꾸지 않는다
    s = applyHerdr(s, "mbp", pane("done"), T(10));
    s = applyHerdr(s, "mbp", pane("idle"), T(11));
    expect(s.state).toBe("working");
    // 에이전트가 끝나면 Claude 가 깨어나 차례를 돌고(시스템 알림), 다 끝난 Stop 이 온다
    s = applyHook(s, "mbp", { hook: "UserPromptSubmit", sessionId: "s1", pane: "w1:p1", cwd: "/p", prompt: "<task-notification>" }, T(20));
    s = applyHook(s, "mbp", stop(21, [{ type: "subagent", status: "completed" }]), T(21));
    expect(s).toMatchObject({ state: "done", background: 0 });
  });

  it("끝나지 않는 백그라운드 셸(개발 서버 등)만 남았으면 완료", () => {
    let s = applyHook(undefined, "mbp", { hook: "UserPromptSubmit", sessionId: "s1", pane: null, cwd: null, prompt: "서버 띄워줘" }, T(1));
    s = applyHook(s, "mbp", { hook: "Stop", sessionId: "s1", pane: null, cwd: null, background: [{ type: "shell", status: "running" }] }, T(2));
    expect(s).toMatchObject({ state: "done", background: 0 });
  });

  it("herdr 밖 세션이 6시간 넘게 소식이 없으면 끝난 것으로(놓친 Stop·SessionEnd), herdr 세션은 아니다", () => {
    const s = applyHook(undefined, "mbp", { hook: "UserPromptSubmit", sessionId: "s1", pane: null, cwd: "/run", prompt: "글 써줘" }, T(0));
    const later = (ms: number) => new Date(Date.parse(T(0)) + ms).toISOString();
    expect(isStaleOffHerdr(s, later(OFF_HERDR_STALE_MS - 1000))).toBe(false);
    expect(isStaleOffHerdr(s, later(OFF_HERDR_STALE_MS + 1000))).toBe(true);
    expect(isStaleOffHerdr({ ...s, viaHerdr: true }, later(OFF_HERDR_STALE_MS + 1000))).toBe(false);
    const ended = endSession(s, later(OFF_HERDR_STALE_MS + 1000));
    expect(isStaleOffHerdr(ended, later(2 * OFF_HERDR_STALE_MS))).toBe(false);
    // 진짜 살아 있었으면 다음 hook 이 되살린다
    expect(applyHook(ended, "mbp", { hook: "Stop", sessionId: "s1", pane: null, cwd: "/run" }, later(OFF_HERDR_STALE_MS + 5000)).state).toBe("done");
  });

  it("제목 정리", () => {
    expect(cleanTitle("◑ 조사 요청")).toBe("조사 요청");
    expect(cleanTitle("✳ nanalog")).toBe("nanalog");
    expect(cleanTitle("nanalog")).toBe("nanalog");
    expect(cleanTitle("handoff.md 프로젝트 파악")).toBe("handoff.md 프로젝트 파악");
  });
});

describe("S2a 계약 1·2: 브랜치·서브 에이전트", () => {
  const sub = (hook: "SubagentStart" | "SubagentStop", id: string, extra: object = {}) => ({ hook, sessionId: "s1", pane: "w1:p1", cwd: "/p", agentId: id, ...extra });

  it("브랜치: hook·herdr 가 준 값으로 바뀌고, 없으면 그대로", () => {
    let s = applyHook(undefined, "mbp", { hook: "SessionStart", sessionId: "s1", pane: "w1:p1", cwd: "/p", branch: "main" }, T(1));
    expect(s.branch).toBe("main");
    s = applyHook(s, "mbp", { hook: "UserPromptSubmit", sessionId: "s1", pane: "w1:p1", cwd: "/p", prompt: "x" }, T(2));
    expect(s.branch).toBe("main");
    s = applyHerdr(s, "mbp", pane("working", { branch: "feat/x" }), T(10));
    expect(s.branch).toBe("feat/x");
    expect(applyHook(undefined, "mbp", { hook: "SessionStart", sessionId: "s2", pane: null, cwd: "/q" }, T(1)).branch).toBeUndefined();
  });

  it("저장소 맨 위 폴더(F2-4): 준 값으로, 같은 폴더의 칸 없는 소식엔 그대로, 다른 폴더로 옮겼는데 칸이 없으면 지움", () => {
    let s = applyHook(undefined, "mbp", { hook: "SessionStart", sessionId: "s1", pane: "w1:p1", cwd: "/p/foo/apps/web", repoRoot: "/p/foo" }, T(1));
    expect(s.repoRoot).toBe("/p/foo");
    s = applyHerdr(s, "mbp", pane("working", { cwd: "/p/foo/apps/web" }), T(10));
    expect(s.repoRoot).toBe("/p/foo");
    s = applyHerdr(s, "mbp", pane("working", { cwd: "/p/bar", repoRoot: "/p/bar" }), T(20));
    expect(s.repoRoot).toBe("/p/bar");
    s = applyHook(s, "mbp", { hook: "UserPromptSubmit", sessionId: "s1", pane: "w1:p1", cwd: "/tmp/plain", prompt: "x" }, T(30));
    expect(s).not.toHaveProperty("repoRoot");
    expect(applyHook(undefined, "mbp", { hook: "SessionStart", sessionId: "s2", pane: null, cwd: "/q" }, T(1))).not.toHaveProperty("repoRoot");
    // 원격 주소는 저장소를 따라간다: 같은 저장소면 안 와도 그대로, 저장소가 바뀌었는데 안 오면·저장소를 떠나면 지운다
    const at = (p: Partial<HerdrPane>, n: number) => (s = applyHerdr(s, "mbp", pane("working", p), T(n)));
    expect(at({ cwd: "/p/foo", repoRoot: "/p/foo", remote: "github.com/o/foo" }, 40).remote).toBe("github.com/o/foo");
    expect(at({ cwd: "/p/foo", repoRoot: "/p/foo" }, 41).remote).toBe("github.com/o/foo");
    expect(at({ cwd: "/p/foo", repoRoot: "/p/foo", remote: null }, 42).remote).toBeNull();
    expect(at({ cwd: "/p/foo", repoRoot: "/p/foo", remote: "github.com/o/foo" }, 43).remote).toBe("github.com/o/foo");
    expect(at({ cwd: "/p/bar", repoRoot: "/p/bar" }, 44)).not.toHaveProperty("remote");
    at({ cwd: "/p/foo", repoRoot: "/p/foo", remote: "github.com/o/foo" }, 45);
    expect(at({ cwd: "/tmp/x" }, 46)).not.toHaveProperty("remote");
  });

  it("SubagentStart → running, SubagentStop → done(종류·설명·시각), 세션 상태는 그대로", () => {
    let s = applyHook(undefined, "mbp", { hook: "UserPromptSubmit", sessionId: "s1", pane: "w1:p1", cwd: "/p", prompt: "조사해" }, T(1));
    s = applyHook(s, "mbp", sub("SubagentStart", "a1", { agentType: "Explore", agentDescription: "hook 사양 조사" }), T(2));
    s = applyHook(s, "mbp", sub("SubagentStart", "a2", { agentType: "general-purpose" }), T(3));
    expect(s.state).toBe("working");
    expect(s.subagents).toEqual([
      { id: "a1", type: "Explore", description: "hook 사양 조사", state: "running", startedAt: T(2) },
      { id: "a2", type: "general-purpose", state: "running", startedAt: T(3) },
    ]);
    s = applyHook(s, "mbp", sub("SubagentStop", "a1", { agentType: "Explore" }), T(8));
    expect(s.subagents![0]).toEqual({ id: "a1", type: "Explore", description: "hook 사양 조사", state: "done", startedAt: T(2), endedAt: T(8) });
    expect(s.state).toBe("working");
    // 끝난 뒤 늦게 온 시작은 무시, 다시 시작(resume)하면 running
    s = applyHook(s, "mbp", sub("SubagentStart", "a1"), T(5));
    expect(s.subagents![0]!.state).toBe("done");
    s = applyHook(s, "mbp", sub("SubagentStart", "a1"), T(9));
    expect(s.subagents![0]).toMatchObject({ state: "running", startedAt: T(9), description: "hook 사양 조사" });
  });

  it("메인 턴이 끝나고 백그라운드도 없으면 남은 running 은 done, 백그라운드가 돌면 그대로. 세션 끝에도 done", () => {
    let s = applyHook(undefined, "mbp", sub("SubagentStart", "a1"), T(1));
    s = applyHook(s, "mbp", { hook: "Stop", sessionId: "s1", pane: null, cwd: null, background: [{ type: "subagent", status: "running" }] }, T(5));
    expect(s.subagents![0]!.state).toBe("running");
    s = applyHook(s, "mbp", { hook: "Stop", sessionId: "s1", pane: null, cwd: null, background: [] }, T(9));
    expect(s.subagents![0]).toMatchObject({ state: "done", endedAt: T(9) });
    s = applyHook(s, "mbp", sub("SubagentStart", "a2"), T(10));
    s = applyHook(s, "mbp", { hook: "SessionEnd", sessionId: "s1", pane: null, cwd: null }, T(12));
    expect(s.subagents![1]).toMatchObject({ state: "done", endedAt: T(12) });
  });

  it("끝을 먼저 받으면(설명 있음) done 으로 넣고, 50개를 넘으면 오래된 끝난 것부터 버린다", () => {
    let s = applyHook(undefined, "mbp", sub("SubagentStop", "x", { agentDescription: "먼저 끝남" }), T(1));
    expect(s.subagents).toEqual([{ id: "x", description: "먼저 끝남", state: "done", startedAt: T(1), endedAt: T(1) }]);
    s = applyHook(s, "mbp", sub("SubagentStart", "keep"), T(2));
    for (let i = 0; i < 60; i++) s = applyHook(s, "mbp", sub("SubagentStop", `d${i}`, { agentDescription: `일 ${i}` }), T(3));
    expect(s.subagents).toHaveLength(50);
    expect(s.subagents!.some((a) => a.id === "keep" && a.state === "running")).toBe(true);
    expect(s.subagents!.some((a) => a.id === "x")).toBe(false);
  });
});

// 2026-10-22 배포 뒤 확인: 시작 없는 SubagentStop 이 약 30초마다 새 ID 로 왔다(그 ID 의 subagents/ 에 jsonl·meta.json 없음).
// 이벤트 모양은 relay 가 실제 hook 입력(Claude Code 2.1.306: agent_type 은 빈 문자열)을 바꾼 것과 같게 — relay 쪽은 apps/relay/src/agent-meta.test.ts
describe("지시문 12: 시작 없는 가짜 SubagentStop", () => {
  // relay 가 만드는 모양: 빈 agent_type 은 빠지고, meta.json 을 읽은 때만 agentDescription(·agentType)
  const fake = (id: string) => ({ hook: "SubagentStop" as const, sessionId: "94f9ee7f", pane: "w1:pT", cwd: "/Users/tkuser/Projects/momo", agentId: id });
  const real = (hook: "SubagentStart" | "SubagentStop", id: string, extra: object = {}) => ({ hook, sessionId: "94f9ee7f", pane: "w1:pT", cwd: "/Users/tkuser/Projects/momo", agentId: id, ...extra });

  it("시작 없는 끝 + meta.json 없음(설명 없음) → 목록에 넣지 않는다(목록·상태 그대로)", () => {
    let s = applyHook(undefined, "mbp", { hook: "UserPromptSubmit", sessionId: "94f9ee7f", pane: "w1:pT", cwd: "/p", prompt: "배포해" }, T(1));
    s = applyHook(s, "mbp", fake("afc12ebe2d71ad525"), T(2));
    expect(s.subagents).toBeUndefined();
    expect(s.state).toBe("working");
    s = applyHook(s, "mbp", real("SubagentStart", "aef58c21cb6190c70", { agentType: "general-purpose" }), T(3));
    const before = s.subagents;
    s = applyHook(s, "mbp", fake("a0156821df50bd28a"), T(4));
    expect(s.subagents).toBe(before);
    expect(s.subagents).toEqual([{ id: "aef58c21cb6190c70", type: "general-purpose", state: "running", startedAt: T(3) }]);
  });

  it("시작 없는 끝 + meta.json 있음(설명 옴) → done + 설명", () => {
    // hook 설치 전에 시작한 서브 에이전트(실제: ae459629… 배포 에이전트)
    const s = applyHook(undefined, "mbp", real("SubagentStop", "ae459629a13ecbc78", { agentType: "general-purpose", agentDescription: "Deploy redesign to production" }), T(5));
    expect(s.subagents).toEqual([{ id: "ae459629a13ecbc78", type: "general-purpose", description: "Deploy redesign to production", state: "done", startedAt: T(5), endedAt: T(5) }]);
  });

  it("시작 때 설명이 없으면(meta.json 아직 없음) 끝 때 온 설명으로 채운다", () => {
    let s = applyHook(undefined, "mbp", real("SubagentStart", "aef58c21cb6190c70", { agentType: "general-purpose" }), T(1));
    expect(s.subagents![0]!.description).toBeUndefined();
    s = applyHook(s, "mbp", real("SubagentStop", "aef58c21cb6190c70", { agentType: "general-purpose", agentDescription: "Post-deploy verification" }), T(9));
    expect(s.subagents).toEqual([{ id: "aef58c21cb6190c70", type: "general-purpose", description: "Post-deploy verification", state: "done", startedAt: T(1), endedAt: T(9) }]);
    // 시작은 봤는데 끝 때도 meta.json 을 못 읽었으면: 버리지 않고 done(설명 없이)
    s = applyHook(s, "mbp", real("SubagentStart", "b1"), T(10));
    s = applyHook(s, "mbp", real("SubagentStop", "b1"), T(11));
    expect(s.subagents![1]).toEqual({ id: "b1", state: "done", startedAt: T(10), endedAt: T(11) });
  });

  it("50개 상한: 가짜 끝이 아무리 와도 진짜 항목은 밀려나지 않는다", () => {
    let s = applyHook(undefined, "mbp", real("SubagentStart", "run0", { agentType: "Explore" }), T(0));
    for (let i = 1; i < 50; i++) {
      s = applyHook(s, "mbp", real("SubagentStart", `r${i}`, { agentType: "general-purpose" }), T(i));
      s = applyHook(s, "mbp", real("SubagentStop", `r${i}`, { agentType: "general-purpose", agentDescription: `일 ${i}` }), T(i));
    }
    expect(s.subagents).toHaveLength(50);
    const realIds = s.subagents!.map((a) => a.id);
    for (let i = 0; i < 200; i++) s = applyHook(s, "mbp", fake(`a${String(i).padStart(16, "0")}`), T(50 + (i % 9)));
    expect(s.subagents!.map((a) => a.id)).toEqual(realIds);
  });

  it("예전 코드가 쌓아 둔 가짜(종류·설명 없음, 시작 = 끝)는 다음 서브 에이전트 이벤트 때 걷어 낸다", () => {
    const legacy = { id: "afc12ebe2d71ad525", state: "done" as const, startedAt: T(1), endedAt: T(1) };
    const kept = { id: "ae459629a13ecbc78", type: "general-purpose", description: "Deploy redesign to production", state: "done" as const, startedAt: T(2), endedAt: T(2) };
    let s = applyHook(undefined, "mbp", { hook: "SessionStart", sessionId: "94f9ee7f", pane: "w1:pT", cwd: "/p" }, T(0));
    s = { ...s, subagents: [legacy, kept] };
    s = applyHook(s, "mbp", fake("a0156821df50bd28a"), T(3));
    expect(s.subagents).toEqual([kept]);
    s = { ...s, subagents: [legacy, kept] };
    s = applyHook(s, "mbp", real("SubagentStart", "n1", { agentType: "Explore" }), T(4));
    expect(s.subagents!.map((a) => a.id)).toEqual(["ae459629a13ecbc78", "n1"]);
  });
});
