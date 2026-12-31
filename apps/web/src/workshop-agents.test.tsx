// 다른 회사 에이전트(O-55) 웹 시험 — DOM 없이: 상태 글·고르기·칸 줄·주소·ANSI 읽기·설정 안내·화면 보기 첫 그리기. 지어낸 맥 이름·경로만 쓴다.
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AGENTS, agentSpec } from "@otto/shared/agents";
import type { AgentHost, AgentPaneView } from "./api.ts";
import { parseHash } from "./nav.ts";
import { workshopBare, workshopPane } from "./workshop.tsx";
import { agentChoices, agentGuideHash, agentPaneHash, agentRowValue, paneState, paneTitle, probeWord } from "./workshop-agents.ts";
import { applySgr, color256, parseAnsi, spanCss, ANSI16, type Ansi16Palette } from "./cc-screen/ansi-screen.ts";
import { cliActs, cliRows } from "./machines/clis.tsx";
import { AgentGuide } from "./me/agent-row.tsx";
import { AgentPaneScreen } from "./cc-screen/agent-pane.tsx";
import { agentFace, SessionsPage } from "./projects/sessions-page.tsx";
import { rowFromQuery } from "./me/me.tsx";

const PAL = Object.fromEntries(ANSI16.map((k, i) => [k, `#0000${i.toString(16).padStart(2, "0")}`])) as Ansi16Palette;
const host = (agents: AgentHost["agents"], o: Partial<AgentHost> = {}): AgentHost => ({ host: "mac-a", connected: true, ready: true, at: "2026-12-15T00:00:00Z", agents, ...o });
const AGY_YES = { id: "agy", installed: true, version: "1.5.30", login: "yes" as const };
const PANE: AgentPaneView = { host: "mac-a", pane: "w2:p1", tabId: "w2:t1", agent: "agy", name: "Antigravity CLI", vendor: "Google", status: "blocked", cwd: "/Users/someone/work/demo", title: "" };

describe("상태 글", () => {
  it("설치·로그인·판", () => {
    const h = host([]);
    expect(probeWord({ ...AGY_YES }, h)).toEqual({ word: "v1.5.30 · 로그인됨", tone: "ink" });
    expect(probeWord({ ...AGY_YES, login: "no" }, h)).toEqual({ word: "v1.5.30 · 로그인 필요", tone: "seal" });
    expect(probeWord({ ...AGY_YES, login: "unknown" }, h)).toEqual({ word: "v1.5.30", tone: "plain" });
    expect(probeWord({ id: "codex", installed: false, version: null, login: "unknown" }, h).word).toBe("설치 안 됨");
    expect(probeWord(undefined, host([], { ready: false, at: null })).word).toBe("relay 업데이트 필요");
    expect(probeWord(undefined, host([], { ready: false, at: null, connected: false })).word).toBe("아직 못 살폈어요");
  });

  it("줄 값: 맥 하나는 그 상태, 여럿은 설치 수", () => {
    expect(agentRowValue("agy", null).word).toBe("");
    expect(agentRowValue("agy", []).word).toBe("붙은 맥 없음");
    expect(agentRowValue("agy", [host([AGY_YES])]).word).toBe("v1.5.30 · 로그인됨");
    const two = [host([AGY_YES]), host([{ ...AGY_YES, login: "no" }], { host: "mac-b" })];
    expect(agentRowValue("agy", two)).toEqual({ word: "설치 2/2곳", tone: "seal" });
    expect(agentRowValue("codex", two).word).toBe("설치 안 됨");
  });
});

describe("새 세션 고르기", () => {
  it("옛 relay(ready=false)면 Claude 만 — 고르는 줄을 그리지 않는다", () => {
    expect(agentChoices(host([AGY_YES], { ready: false })).map((c) => c.spec.id)).toEqual(["claude"]);
    expect(agentChoices(null).map((c) => c.spec.id)).toEqual(["claude"]);
  });

  it("설치·로그인된 것만 고를 수 있고, 나머지는 까닭과 함께", () => {
    const c = agentChoices(host([AGY_YES, { id: "gemini", installed: true, version: "1.0.0", login: "no" }, { id: "opencode", installed: true, version: "2.2.5", login: "unknown" }]));
    expect(c.filter((x) => x.ok).map((x) => x.spec.id)).toEqual(["claude", "agy", "opencode"]);
    expect(c.find((x) => x.spec.id === "gemini")?.why).toBe("needsLogin");
    expect(c.find((x) => x.spec.id === "codex")?.why).toBe("notInstalled");
  });
});

describe("칸 줄·주소", () => {
  it("상태·이름·줄", () => {
    expect(paneState("blocked")).toBe("ask");
    expect(paneState("working")).toBe("running");
    expect(paneState("unknown")).toBe("unknown");
    expect(paneTitle(PANE)).toBe("Antigravity CLI · demo");
    expect(agentFace(PANE, false)).toMatchObject({ title: "Antigravity CLI · demo", href: "#/workshop/agent/mac-a/w2%3Ap1", state: "ask", ask: true, last: "Google · ~/work/demo" });
    expect(agentFace(PANE, true).last).toBe("Google · mac-a · ~/work/demo");
  });

  it("#/workshop/agent/<맥>/<칸> → 화면 보기 칸(머리 없이)", () => {
    const r = parseHash(agentPaneHash("mac-a", "w2:p1")).route;
    const p = workshopPane(r);
    expect(p).toEqual({ kind: "agent", host: "mac-a", pane: "w2:p1" });
    expect(workshopBare(p)).toBe(true);
    expect(workshopPane(parseHash("#/workshop/agent/mac-a").route)).toEqual({ kind: "unknown" });
  });

  it("설치 안내 주소는 설정의 그 줄을 펼친다(모르는 id 는 아님)", () => {
    const q = parseHash(agentGuideHash("codex")).route;
    expect(q.view).toBe("settings");
    if (q.view === "settings") expect(rowFromQuery(q.query)).toBe("agent-codex");
    expect(rowFromQuery(new URLSearchParams("row=agent-nope"))).toBe(null);
    expect(rowFromQuery(new URLSearchParams("section=account"))).toBe("agent-claude");
  });
});

describe("ANSI 읽기", () => {
  it("SGR 색·굵기, 커서·OSC 는 버림, 끝 빈 줄 뺌", () => {
    const lines = parseAnsi("\u001b]0;title\u0007\u001b[2J\u001b[1;31mNo\u001b[0m, exit\r\n\u001b[38;5;196mx\u001b[38;2;1;2;3my\n\n", PAL);
    expect(lines).toHaveLength(2);
    expect(lines[0]).toEqual([
      { text: "No", style: expect.objectContaining({ bold: true, fg: PAL.red }) },
      { text: ", exit", style: expect.objectContaining({ bold: false, fg: null }) },
    ]);
    expect(lines[1]!.map((s) => s.style.fg)).toEqual(["#ff0000", "#010203"]);
  });

  it("256색·뒤집기·밝은 색", () => {
    expect(color256(1, PAL)).toBe(PAL.red);
    expect(color256(232, PAL)).toBe("#080808");
    expect(color256(300, PAL)).toBe(null);
    expect(applySgr(applySgr(applySgr({ fg: null, bg: null, bold: false, dim: false, italic: false, underline: false, inverse: false }, [92], PAL), [7], PAL), [], PAL).fg).toBe(null);
    expect(spanCss({ fg: "#111111", bg: null, bold: false, dim: false, italic: false, underline: false, inverse: true }, { fg: "#000000", bg: "#ffffff" })).toEqual({ color: "#ffffff", backgroundColor: "#111111" });
  });
});

describe("그리기", () => {
  it("설정 안내: 기기마다 상태와 할 일 단추, 되는 것·공식 문서. 칠 명령은 보이지 않는다", () => {
    const no = (x: typeof AGY_YES) => ({ ...x, login: "no" as const });
    const agy = renderToStaticMarkup(<AgentGuide spec={agentSpec("agy")!} hosts={[host([no(AGY_YES)])]} onHosts={() => {}} onError={() => {}} />);
    for (const s of [">로그인</", "OTTO 에서 되는 것", "공식 문서", "다시 살피기", "https://antigravity.google/docs/getting-started", "mac-a"]) expect(agy).toContain(s);
    for (const s of ["curl", "agy login"]) expect(agy).not.toContain(s);
    const cursor = renderToStaticMarkup(<AgentGuide spec={agentSpec("cursor")!} hosts={[]} onHosts={() => {}} onError={() => {}} />);
    expect(cursor).toContain("설치 방법은 공식 문서를 보세요.");
    expect(cursor).not.toContain(">다시 살피기<");
  });

  it("CLI 마다 할 일: 없으면 설치, 로그인이 필요하면 로그인, Claude Code 는 낡았으면 올리기", () => {
    const at = (over: Partial<AgentHost["agents"][number]>, id = "claude") => ({ connected: true, ready: true, agents: [{ ...AGY_YES, id, ...over }] });
    const cc = (way: "native" | null) => ({ claude: { installed: "2.1.287", latest: "2.1.358", way, at: "" } });
    const claude = agentSpec("claude")!;
    expect(cliActs(claude, at({ installed: false, login: "unknown" }), undefined)).toEqual(["install"]);
    expect(cliActs(claude, at({ login: "no" }), cc("native"))).toEqual(["login", "update"]);
    expect(cliActs(claude, at({ login: "yes" }), cc(null))).toEqual([]);
    expect(cliActs(claude, { ...at({ login: "no" }), connected: false }, cc("native"))).toEqual([]);
    expect(cliActs(agentSpec("cursor")!, at({ installed: false }, "cursor"), undefined)).toEqual([]);
  });

  it("기기의 코딩 CLI: 안 깔린 것도 모두, 깔린 것 먼저", () => {
    const ids = cliRows(host([AGY_YES, { id: "claude", installed: false, version: null, login: "unknown" }])).map((x) => x.id);
    expect(ids[0]).toBe("agy");
    expect([...ids].sort()).toEqual(AGENTS.map((x) => x.id).sort());
  });

  it("화면 보기: ANSI 색 글, 키 단추, 입력, 닫기 — Claude 전용 탭 없음", () => {
    const h = renderToStaticMarkup(<AgentPaneScreen host="mac-a" pane="w2:p1" onBack={() => {}} onError={() => {}} initial={{ screen: "\u001b[1mDo you trust the contents of this project?\u001b[0m\n> No, exit", info: PANE }} />);
    for (const s of ["Antigravity CLI · demo", "Google · Antigravity CLI", "Do you trust the contents", "font-weight:600", "↑", "↓", "Enter", "Esc", ">1<", ">3<", "보내기", "닫기", "에이전트가 묻고 있어요"]) expect(h).toContain(s);
    for (const s of ["대화", "승인함", "모델"]) expect(h).not.toContain(`>${s}<`);
  });

  it("세션 목록: 다른 CLI 도 상태에 맞는 장에 선다(O-120 — 따로 둔 장 없음)", () => {
    const h = renderToStaticMarkup(
      <SessionsPage agentPanes={[{ ...PANE, status: "idle" }]} sessions={[]} hosts={[{ name: "mac-a", createdAt: "", lastConnectedAt: null, lastSeenAt: null, version: null, connected: true }]} pending={[]} pendingBySession={new Map()} loaded now={Date.now()} onNewSession={() => {}} onRefresh={async () => {}} onReload={() => {}} onError={() => {}} />,
    );
    expect(h).toContain("쉬는 중");
    expect(h).not.toContain("다른 에이전트");
    expect(h).toContain("Antigravity CLI · demo");
    expect(h).toContain("#/workshop/agent/mac-a/w2%3Ap1");
  });
});
