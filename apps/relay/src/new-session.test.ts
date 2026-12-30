import { mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { TRUST_ACCEPT_KEY, trustScreenPath, type TrustAsk } from "@otto/shared";
import { agentAsks, agentName, folderChoices, isTrusted, SessionStarter, startScreen, trustedRoots, trustWaitMessage, type StartHerdr, type StartOutcome } from "./new-session.ts";

const INPUT_BOX = "Claude Code\n───────────────────────\n❯ \n───────────────────────\n  ⏵⏵ auto mode on";
/** 실제 Claude Code 2.1.310 신뢰 화면 견본(읽기 전용으로 띄워 잡음 — 사용자 이름·세션 ID 는 가림) */
const TRUST_FIXTURE = readFileSync(new URL("../../../packages/shared/src/fixtures/cc-trust/plain.screen.txt", import.meta.url), "utf8");
const FIXTURE_PATH = "/private/tmp/claude-501/-Users-tkuser-Projects-momo/00000000-0000-4000-8000-000000000000/scratchpad/trustcap/plain";
/** 견본 화면의 경로 줄을 dir 로 바꾼 것(화면 폭 100칸: 앞 공백 1칸 + 98자씩 끊김) */
function trustScreenFor(dir: string): string {
  const lines = TRUST_FIXTURE.split("\n");
  const at = lines.findIndex((l) => l.includes("Accessing workspace:"));
  const wrapped = dir.match(/.{1,98}/g)!.map((x) => ` ${x}`);
  return [...lines.slice(0, at + 2), ...wrapped, ...lines.slice(at + 4)].join("\n");
}
const TRUST = trustScreenFor("/nowhere");

describe("새 세션: herdr agent 이름", () => {
  it("소문자로 시작하는 소문자·숫자·-·_ 32자 안으로", () => {
    expect(agentName("Projects")).toBe("projects");
    expect(agentName("tkuser-trader")).toBe("tkuser-trader");
    expect(agentName("2026 My Notes")).toBe("my-notes");
    expect(agentName("한글폴더")).toBe("claude");
    expect(agentName("a".repeat(40))).toHaveLength(32);
  });
});

describe("새 세션: 신뢰한 폴더", () => {
  it("~/.claude.json 에서 신뢰한 폴더와 그 아래 — Claude Code 2.1.310 처럼 위 폴더 신뢰를 이어받는다(팀원 worktree 도)", () => {
    const home = "/Users/a";
    const roots = trustedRoots({ projects: { "/Users/a": { hasTrustDialogAccepted: false }, "/Users/a/Projects": { hasTrustDialogAccepted: true }, rel: { hasTrustDialogAccepted: true } } });
    expect(roots).toEqual(["/Users/a/Projects"]);
    expect(isTrusted("/Users/a/Projects", roots, home)).toBe(true);
    // 위 폴더 신뢰 → 하위 폴더도(soom: ~/Projects 만 true, 자기는 false)
    expect(isTrusted("/Users/a/Projects/soom", roots, home)).toBe(true);
    expect(isTrusted("/Users/a/Projects/soom/apps/web", roots, home)).toBe(true);
    expect(isTrusted("/Users/a/Projects/.momo-worktrees/team-t1-a", roots, home)).toBe(true);
    expect(isTrusted("/Users/a/Projects/x/.momo-worktrees/team-t1-a", roots, home)).toBe(true);
    // 신뢰 기록 끝에 / 가 붙어 있어도 같다
    expect(isTrusted("/Users/a/Projects/soom", ["/Users/a/Projects/"], home)).toBe(true);
    // 이름만 비슷한 옆 폴더는 아니다(경로 조각 단위)
    expect(isTrusted("/Users/a/Projects-old", roots, home)).toBe(false);
    expect(isTrusted("/Users/a/Projects-old/soom", roots, home)).toBe(false);
    // 신뢰가 없는 곳: 위 폴더, 다른 갈래
    expect(isTrusted("/Users/a", roots, home)).toBe(false);
    expect(isTrusted("/Users/a/Documents/x", roots, home)).toBe(false);
    expect(isTrusted("/Users/a/Projects/soom", [], home)).toBe(false);
    expect(trustedRoots(null)).toEqual([]);
  });

  it("홈 위(/, /Users)의 신뢰는 하위로 이어 주지 않는다 — 그 폴더 자체면 된다. 홈 자체 신뢰는 이어 준다", () => {
    const home = "/Users/a";
    expect(isTrusted("/Users/a/Projects/soom", ["/"], home)).toBe(false);
    expect(isTrusted("/Users/a", ["/"], home)).toBe(false);
    expect(isTrusted("/opt/x", ["/"], home)).toBe(false);
    expect(isTrusted("/Users/a/Projects/soom", ["/Users"], home)).toBe(false);
    expect(isTrusted("/Users/b", ["/Users/"], home)).toBe(false);
    expect(isTrusted("/", ["/"], home)).toBe(true);
    expect(isTrusted("/Users", ["/Users"], home)).toBe(true);
    // 홈 자체와 홈 옆 갈래(홈의 조상이 아님)는 이어 준다
    expect(isTrusted("/Users/a/Projects/soom", ["/Users/a"], home)).toBe(true);
    expect(isTrusted("/opt/work/x", ["/opt/work"], home)).toBe(true);
  });

  it("고를 폴더: 최근 세션 폴더(신뢰한 것만 — 위 폴더 신뢰 포함) 먼저, 그다음 신뢰한 폴더. 임시 폴더·하위 폴더 훑기는 없음", () => {
    const dirs: Record<string, string[]> = { "/Users/a/Projects": ["momo", ".git", "node_modules", "acmeco"], "/private/tmp/x": ["y"] };
    const isDir = (p: string) => p !== "/Users/a/Gone";
    const f = folderChoices(["/Users/a/Projects", "/Users/a/Projects/momo", "/private/tmp/x", "/Users/a/Gone"], ["/Users/a/Projects/momo", "/Users/b/secret", "/Users/a/Projects/acmeco", "/Users/a/Projects/momo", "/Users/a/Projects/momo/.momo-worktrees/team-t1-a", "/private/tmp/x/y"], (p) => dirs[p] ?? [], isDir);
    expect(f).toEqual([
      { path: "/Users/a/Projects/momo", recent: true },
      { path: "/Users/a/Projects/acmeco", recent: true },
      { path: "/Users/a/Projects", recent: false },
    ]);
  });

  it("화면 읽기: 신뢰 질문 / 입력칸 / 아직", () => {
    expect(startScreen(TRUST)).toBe("trust");
    expect(startScreen(TRUST_FIXTURE)).toBe("trust");
    // 견본 화면의 경로(두 줄로 끊긴 것)를 이어 읽는다
    expect(trustScreenPath(TRUST_FIXTURE)).toBe(FIXTURE_PATH);
    expect(trustScreenPath(TRUST)).toBe("/nowhere");
    expect(startScreen(INPUT_BOX)).toBe("ready");
    expect(startScreen("Starting…")).toBe("starting");
  });
});

class FakeHerdr implements StartHerdr {
  calls: string[] = [];
  screens: string[];
  constructor(screens: string[]) {
    this.screens = screens;
  }
  async createTab(cwd: string, label: string) {
    this.calls.push(`tab ${cwd} ${label}`);
    return { tabId: "w1:t9", pane: "w1:p9" };
  }
  async startClaude(pane: string, name: string) {
    this.calls.push(`claude ${pane} ${name}`);
  }
  async closeTab(tabId: string) {
    this.calls.push(`close ${tabId}`);
  }
  async closeWorkspace(id: string) {
    this.calls.push(`close-ws ${id}`);
  }
  async createWorktree(repo: string, branch: string, base: string | undefined, wt: string, label: string) {
    this.calls.push(`worktree ${repo} ${branch} ${base ?? "-"} ${wt} ${label}`);
    return { workspace: "w7", pane: "w7:p1" };
  }
  async removeWorktree(workspace: string) {
    this.calls.push(`remove ${workspace}`);
  }
  async readVisible() {
    return this.screens.length > 1 ? this.screens.shift()! : (this.screens[0] ?? "");
  }
  /** herdr 준비가 몇 번째 확인부터 되는지 */
  readyAfter = 0;
  async agentReady() {
    return this.readyAfter-- <= 0;
  }
  keys: string[][] = [];
  /** 키를 누르면 바뀔 화면(수락 뒤 입력칸 등) */
  afterKeys: string[] | null = null;
  async sendKeys(pane: string, keys: string[]) {
    this.keys.push(keys);
    this.calls.push(`keys ${pane} ${keys.join(" ")}`);
    if (this.afterKeys) this.screens = this.afterKeys;
  }
}

const isTrust = (r: StartOutcome): r is { trust: TrustAsk } => "trust" in r;

describe("새 세션 띄우기", () => {
  const root = mkdtempSync(path.join(tmpdir(), "otto-start-"));
  const work = path.join(root, "work");
  mkdirSync(work);
  const fast = { readyTimeoutMs: 300, pollMs: 5 };
  const trustJson = () => ({ projects: { [work]: { hasTrustDialogAccepted: true }, [path.join(root, "repo")]: { hasTrustDialogAccepted: true } } });

  it("신뢰한 폴더: 새 탭 → claude → 입력칸이 뜨면 첫 요청", async () => {
    const h = new FakeHerdr(["", INPUT_BOX]);
    const sent: string[] = [];
    const s = new SessionStarter(h, { send: async (pane, text) => void sent.push(`${pane} ${text}`) }, trustJson, fast);
    await expect(s.start(work, "테스트 돌려줘")).resolves.toEqual({ pane: "w1:p9" });
    expect(h.calls[0]).toMatch(/^tab \/.*\/work work$/);
    expect(h.calls[1]).toBe("claude w1:p9 work");
    expect(sent).toEqual(["w1:p9 테스트 돌려줘"]);
  });

  it("셸이 claude 를 찾지 못하면 바로 그렇게 말하고 빈 칸을 닫는다(화면이 늦었다고 하지 않는다)", async () => {
    const h = new FakeHerdr(["", "$ claude\nzsh: command not found: claude\n$ "]);
    const sent: string[] = [];
    const s = new SessionStarter(h, { send: async (_p, text) => void sent.push(text) }, trustJson, fast);
    await expect(s.start(work, "테스트 돌려줘")).rejects.toThrow("이 칸의 셸이 claude 명령을 찾지 못했습니다");
    expect(h.calls.at(-1)).toBe("close w1:t9");
    expect(sent).toEqual([]);
  });

  it("이름이 있으면 첫 요청 전에 /rename — 이름이 붙은 게 화면에 보인 뒤 첫 요청", async () => {
    const h = new FakeHerdr(["", INPUT_BOX, INPUT_BOX, `${INPUT_BOX}\n  ⎿  Session renamed to: momo-g2-plugin`]);
    const sent: string[] = [];
    const s = new SessionStarter(h, { send: async (_p, text) => void sent.push(text) }, trustJson, fast);
    await expect(s.start(work, "G2 작업 맡아 줘", "momo-g2-plugin")).resolves.toEqual({ pane: "w1:p9" });
    expect(sent).toEqual(["/rename momo-g2-plugin", "G2 작업 맡아 줘"]);
    // 이름만
    const h2 = new FakeHerdr([INPUT_BOX]);
    const sent2: string[] = [];
    await new SessionStarter(h2, { send: async (_p, text) => void sent2.push(text) }, trustJson, fast).start(work, undefined, "solo");
    expect(sent2).toEqual(["/rename solo"]);
  });

  it("herdr agent 이름이 겹치면 -2, -3 을 붙여 다시(같은 폴더 두 번째 세션). 이름을 주면 그 이름으로", async () => {
    const h = new FakeHerdr([INPUT_BOX]);
    const taken = new Set(["work", "work-2"]);
    h.startClaude = async (pane: string, n: string) => {
      h.calls.push(`claude ${pane} ${n}`);
      if (taken.has(n)) throw new Error(`agent_name_taken: agent name ${n} is already used`);
    };
    await new SessionStarter(h, { send: async () => {} }, trustJson, fast).start(work);
    expect(h.calls.filter((c) => c.startsWith("claude"))).toEqual(["claude w1:p9 work", "claude w1:p9 work-2", "claude w1:p9 work-3"]);
    const h2 = new FakeHerdr([INPUT_BOX, `${INPUT_BOX}\nSession renamed`]);
    await new SessionStarter(h2, { send: async () => {} }, trustJson, fast).start(work, undefined, "Momo G2 Plugin");
    expect(h2.calls[1]).toBe("claude w1:p9 momo-g2-plugin");
  });

  it("화면에 입력칸이 떠도 herdr 가 준비될 때까지 첫 요청을 기다린다", async () => {
    const h = new FakeHerdr([INPUT_BOX]);
    h.readyAfter = 3;
    const sent: string[] = [];
    const s = new SessionStarter(h, { send: async (_p, t) => void sent.push(`${h.readyAfter} ${t}`) }, trustJson, fast);
    await s.start(work, "안녕");
    // 준비 확인 4번째(readyAfter 가 0 이 된 뒤)에 보냄
    expect(sent).toEqual(["-1 안녕"]);
  });

  it("R8 미리 확인 없음: 신뢰 기록이 없는 폴더도 탭을 만들어 띄우고, 신뢰 질문이 안 뜨면 그냥 열린다", async () => {
    const h = new FakeHerdr([INPUT_BOX]);
    const sent: string[] = [];
    const s = new SessionStarter(h, { send: async (_p, t) => void sent.push(t) }, () => ({ projects: {} }), fast);
    await expect(s.start(work, "안녕")).resolves.toEqual({ pane: "w1:p9" });
    expect(h.calls[0]).toMatch(/^tab \/.*\/work work$/);
    expect(sent).toEqual(["안녕"]);
    expect(h.keys).toEqual([]);
  });

  it("위 폴더만 신뢰해도 띄운다(그 폴더 자체 기록은 false)", async () => {
    const h = new FakeHerdr([INPUT_BOX]);
    const s = new SessionStarter(h, { send: async () => {} }, () => ({ projects: { [root]: { hasTrustDialogAccepted: true }, [work]: { hasTrustDialogAccepted: false } } }), fast);
    await expect(s.start(work)).resolves.toEqual({ pane: "w1:p9" });
    expect(h.calls[0]).toMatch(/^tab \/.*\/work work$/);
  });

  it("R1 신뢰 질문이 뜨면 아무 키도 누르지 않고 탭을 둔 채 대기(폴더 실제 경로·pane·살펴본 것)를 돌려준다", async () => {
    const h = new FakeHerdr([trustScreenFor(realpathSync(work))]);
    const sent: string[] = [];
    const s = new SessionStarter(h, { send: async (_p, t) => void sent.push(t) }, trustJson, fast);
    const r = await s.start(work, "안녕");
    expect(isTrust(r)).toBe(true);
    if (!isTrust(r)) return;
    expect(r.trust.cwd).toBe(realpathSync(work));
    expect(r.trust.pane).toBe("w1:p9");
    expect(r.trust.id).toMatch(/^[A-Za-z0-9_-]{8,64}$/);
    expect(Date.parse(r.trust.expiresAt)).toBeGreaterThan(Date.now());
    expect(r.trust.spots[0]!.dir).toBe(realpathSync(work));
    // 화면 원문은 싣지 않는다
    expect(JSON.stringify(r)).not.toContain("Quick safety check");
    expect(h.calls.some((c) => c.startsWith("close"))).toBe(false);
    expect(h.keys).toEqual([]);
    expect(sent).toEqual([]);
    expect(s.pendingTrusts).toBe(1);
    // 옛 core 에 보일 글
    expect(trustWaitMessage()).toContain("신뢰 질문");
  });

  it("R2 수락: 화면이 그대로면 수락 키 하나만 보내고, 입력칸이 뜨면 이름·첫 요청을 잇는다", async () => {
    const h = new FakeHerdr([trustScreenFor(realpathSync(work))]);
    const sent: string[] = [];
    const s = new SessionStarter(h, { send: async (_p, t) => void sent.push(t) }, trustJson, fast);
    const r = await s.start(work, "첫 일", "my-name");
    if (!isTrust(r)) throw new Error("신뢰 대기가 아님");
    h.afterKeys = [INPUT_BOX, `${INPUT_BOX}\n  ⎿  Session renamed to: my-name`];
    await expect(s.answerTrust(r.trust.id, true)).resolves.toEqual({ outcome: "accepted", pane: "w1:p9" });
    expect(h.keys).toEqual([["down", "enter"]]);
    expect(TRUST_ACCEPT_KEY).toBe("down+enter");
    expect(sent).toEqual(["/rename my-name", "첫 일"]);
    expect(h.calls.some((c) => c.startsWith("close"))).toBe(false);
    // 같은 대기에 두 번 답할 수 없다
    await expect(s.answerTrust(r.trust.id, true)).resolves.toEqual({ outcome: "gone" });
    expect(h.keys).toHaveLength(1);
    expect(s.pendingTrusts).toBe(0);
  });

  it("R3 거절: 키 없이 탭을 닫는다", async () => {
    const h = new FakeHerdr([trustScreenFor(realpathSync(work))]);
    const s = new SessionStarter(h, { send: async () => {} }, trustJson, fast);
    const r = await s.start(work);
    if (!isTrust(r)) throw new Error("신뢰 대기가 아님");
    await expect(s.answerTrust(r.trust.id, false)).resolves.toEqual({ outcome: "declined", pane: "w1:p9" });
    expect(h.keys).toEqual([]);
    expect(h.calls.at(-1)).toBe("close w1:t9");
  });

  it("R3 거절: 이 세션 때문에 새로 연 워크스페이스면 워크스페이스째 닫는다", async () => {
    const h = new FakeHerdr([trustScreenFor(realpathSync(work))]);
    h.createTab = async (cwd: string, label: string) => {
      h.calls.push(`tab ${cwd} ${label}`);
      return { tabId: "w2:t1", pane: "w2:p1", newWorkspace: "w2" };
    };
    const s = new SessionStarter(h, { send: async () => {} }, trustJson, fast);
    const r = await s.start(work);
    if (!isTrust(r)) throw new Error("신뢰 대기가 아님");
    await s.answerTrust(r.trust.id, false);
    expect(h.calls.at(-1)).toBe("close-ws w2");
  });

  it("R3 만료: 기다릴 시간이 다 되면 화면이 그대로일 때 키 없이 탭을 닫는다. 그 뒤 답은 gone", async () => {
    const h = new FakeHerdr([trustScreenFor(realpathSync(work))]);
    const s = new SessionStarter(h, { send: async () => {} }, trustJson, { ...fast, trustWaitMs: 60 });
    const r = await s.start(work);
    if (!isTrust(r)) throw new Error("신뢰 대기가 아님");
    await new Promise((res) => setTimeout(res, 150));
    expect(h.calls.at(-1)).toBe("close w1:t9");
    expect(h.keys).toEqual([]);
    expect(s.pendingTrusts).toBe(0);
    await expect(s.answerTrust(r.trust.id, true)).resolves.toEqual({ outcome: "gone" });
    expect(h.keys).toEqual([]);
  });

  it("만료 때 화면이 바뀌어 있으면(터미널에서 먼저 답함) 탭을 그대로 둔다", async () => {
    const h = new FakeHerdr([trustScreenFor(realpathSync(work))]);
    const s = new SessionStarter(h, { send: async () => {} }, trustJson, { ...fast, trustWaitMs: 60 });
    const r = await s.start(work);
    if (!isTrust(r)) throw new Error("신뢰 대기가 아님");
    h.screens = [INPUT_BOX];
    await new Promise((res) => setTimeout(res, 150));
    expect(h.calls.some((c) => c.startsWith("close"))).toBe(false);
    expect(s.pendingTrusts).toBe(0);
  });

  it("R4 수락 전에 화면이 바뀌었으면(다른 화면·다른 폴더의 신뢰 질문) 키 0개, 탭도 그대로, mismatch", async () => {
    for (const other of [INPUT_BOX, trustScreenFor("/somewhere/else"), "Starting…", ""]) {
      const h = new FakeHerdr([trustScreenFor(realpathSync(work))]);
      const s = new SessionStarter(h, { send: async () => {} }, trustJson, fast);
      const r = await s.start(work, "안녕");
      if (!isTrust(r)) throw new Error("신뢰 대기가 아님");
      h.screens = [other];
      await expect(s.answerTrust(r.trust.id, true)).resolves.toEqual({ outcome: "mismatch", pane: "w1:p9" });
      expect(h.keys).toEqual([]);
      expect(h.calls.some((c) => c.startsWith("close"))).toBe(false);
    }
    // 거절 때도 화면이 바뀌어 있으면 닫지 않는다
    const h = new FakeHerdr([trustScreenFor(realpathSync(work))]);
    const s = new SessionStarter(h, { send: async () => {} }, trustJson, fast);
    const r = await s.start(work);
    if (!isTrust(r)) throw new Error("신뢰 대기가 아님");
    h.screens = [INPUT_BOX];
    await expect(s.answerTrust(r.trust.id, false)).resolves.toEqual({ outcome: "mismatch", pane: "w1:p9" });
    expect(h.calls.some((c) => c.startsWith("close"))).toBe(false);
  });

  it("수락 키를 보냈는데도 신뢰 질문이 그대로면 탭을 닫고 실패", async () => {
    const h = new FakeHerdr([trustScreenFor(realpathSync(work))]);
    const s = new SessionStarter(h, { send: async () => {} }, trustJson, fast);
    const r = await s.start(work);
    if (!isTrust(r)) throw new Error("신뢰 대기가 아님");
    await expect(s.answerTrust(r.trust.id, true)).rejects.toThrow("신뢰 질문이 그대로");
    expect(h.keys).toEqual([["down", "enter"]]);
    expect(h.calls.at(-1)).toBe("close w1:t9");
  });

  it("모르는 대기 ID 는 gone(키 없음)", async () => {
    const h = new FakeHerdr([INPUT_BOX]);
    const s = new SessionStarter(h, { send: async () => {} }, trustJson, fast);
    await expect(s.answerTrust("nope-nope-nope", true)).resolves.toEqual({ outcome: "gone" });
    expect(h.keys).toEqual([]);
  });

  it("입력칸이 끝내 안 보이면 세션은 두고 첫 요청은 보내지 않는다", async () => {
    const h = new FakeHerdr(["Starting…"]);
    const sent: string[] = [];
    const s = new SessionStarter(h, { send: async (_p, t) => void sent.push(t) }, trustJson, fast);
    const r = await s.start(work, "안녕");
    if (isTrust(r)) throw new Error("신뢰 대기");
    expect(r.pane).toBe("w1:p9");
    expect(r.note).toContain("첫 요청은 보내지 않았습니다");
    expect(sent).toEqual([]);
    expect(h.calls.some((c) => c.startsWith("close"))).toBe(false);
  });

  it("worktree: 저장소 안 .momo-worktrees/<브랜치>에 새 작업 공간, git 은 그 폴더를 무시. 실패하면 작업 공간째 지운다", async () => {
    const repo = path.join(root, "repo");
    mkdirSync(path.join(repo, ".git", "info"), { recursive: true });
    writeFileSync(path.join(repo, ".git", "info", "exclude"), "# git ls-files --others --exclude-from=.git/info/exclude");
    const h = new FakeHerdr([INPUT_BOX, `${INPUT_BOX}\nSession renamed`]);
    const r = await new SessionStarter(h, { send: async () => {} }, trustJson, fast).start(repo, "일해", "momo-t3-a", { branch: "momo/t3-a", base: "main" });
    if (isTrust(r)) throw new Error("신뢰 대기");
    expect(r).toEqual({ pane: "w7:p1", workspace: "w7", worktreePath: path.join(realpathSync(repo), ".momo-worktrees", "momo-t3-a") });
    expect(h.calls[0]).toBe(`worktree ${realpathSync(repo)} momo/t3-a main ${r.worktreePath} momo-t3-a`);
    expect(h.calls.some((c) => c.startsWith("tab"))).toBe(false);
    const ex = readFileSync(path.join(repo, ".git", "info", "exclude"), "utf8");
    expect(ex).toBe("# git ls-files --others --exclude-from=.git/info/exclude\n.momo-worktrees/\n");
    // 두 번째에도 한 줄만
    await new SessionStarter(new FakeHerdr([INPUT_BOX]), { send: async () => {} }, trustJson, fast).start(repo, undefined, undefined, { branch: "b2" });
    expect(readFileSync(path.join(repo, ".git", "info", "exclude"), "utf8").match(/momo-worktrees/g)).toHaveLength(1);
    // 신뢰 질문이 뜨면 기다리고, 거절하면 작업 공간째 지운다
    const wt3 = path.join(realpathSync(repo), ".momo-worktrees", "b3");
    const h3 = new FakeHerdr([trustScreenFor(wt3)]);
    const s3 = new SessionStarter(h3, { send: async () => {} }, trustJson, fast);
    const r3 = await s3.start(repo, undefined, undefined, { branch: "b3" });
    if (!isTrust(r3)) throw new Error("신뢰 대기가 아님");
    expect(r3.trust.cwd).toBe(wt3);
    await expect(s3.answerTrust(r3.trust.id, false)).resolves.toEqual({ outcome: "declined", pane: "w7:p1" });
    expect(h3.calls.at(-1)).toBe("remove w7");
    expect(h3.keys).toEqual([]);
  });

  it("~/ 는 그 호스트의 홈으로", async () => {
    const s = new SessionStarter(new FakeHerdr([]), { send: async () => {} }, () => ({ projects: {} }), fast);
    await expect(s.start("~/__momo_none__")).rejects.toThrow("그 폴더가 없습니다");
  });

  it("없는 폴더·파일은 거절", async () => {
    const s = new SessionStarter(new FakeHerdr([]), { send: async () => {} }, trustJson, fast);
    await expect(s.start(path.join(root, "nope"))).rejects.toThrow("그 폴더가 없습니다");
  });
});

describe("새 세션: 다른 회사 에이전트(O-55)", () => {
  const root = mkdtempSync(path.join(tmpdir(), "otto-start-agent-"));
  const work = path.join(root, "work");
  mkdirSync(work);
  const fast = { readyTimeoutMs: 300, pollMs: 5, settleMs: 20 };
  const noTrust = () => ({ projects: {} });
  class AgentHerdr extends FakeHerdr {
    status = "idle";
    prompts: string[] = [];
    async startAgent(pane: string, name: string, kind: string) {
      this.calls.push(`agent ${kind} ${pane} ${name}`);
    }
    /** 몇 번째 물음부터 herdr 가 에이전트를 알아보나(실측: 바로는 agent null) */
    seenAfter = 2;
    async agentState() {
      return this.seenAfter-- > 0 ? { agent: null, ready: false, status: "unknown" } : { agent: "agy", ready: true, status: this.status };
    }
    async prompt(pane: string, text: string) {
      this.prompts.push(`${pane} ${text}`);
    }
  }

  it("agy: 새 탭 → herdr agent.start --kind agy → 첫 요청은 agent.prompt. Claude 단계(/rename·화면 기다림)는 없다", async () => {
    const h = new AgentHerdr([]);
    const sent: string[] = [];
    const s = new SessionStarter(h, { send: async (_p, text) => void sent.push(text) }, noTrust, fast);
    await expect(s.start(work, "README 읽어 줘", "My Notes", undefined, "agy")).resolves.toEqual({ pane: "w1:p9" });
    expect(h.calls.filter((c) => !c.startsWith("tab"))).toEqual(["agent agy w1:p9 my-notes"]);
    expect(h.prompts).toEqual(["w1:p9 README 읽어 줘"]);
    expect(sent).toEqual([]);
  });

  it("에이전트가 묻는 창(blocked)이면 첫 요청을 보내지 않고 메모, 아무 키도 누르지 않는다", async () => {
    const h = new AgentHerdr([]);
    h.status = "blocked";
    const r = await new SessionStarter(h, { send: async () => {} }, noTrust, fast).start(work, "안녕", undefined, undefined, "agy");
    expect(r).toMatchObject({ pane: "w1:p9", note: expect.any(String) });
    expect(h.prompts).toEqual([]);
    expect(h.keys).toEqual([]);
    const r2 = await new SessionStarter(h, { send: async () => {} }, noTrust, fast).start(work, undefined, undefined, undefined, "agy");
    expect(r2).toMatchObject({ note: expect.any(String) });
  });

  it("준비된 뒤 상태는 idle 이어도 화면이 고르기 창이면 묻는 것으로", async () => {
    const h = new AgentHerdr(["Do you trust the contents of this project?\n> Yes, I trust this folder\n  No, exit\n  ↑/↓ Navigate · enter Confirm"]);
    const r = await new SessionStarter(h, { send: async () => {} }, noTrust, fast).start(work, "hi", undefined, undefined, "agy");
    expect(r).toMatchObject({ note: expect.any(String) });
    expect(h.prompts).toEqual([]);
    expect(agentAsks("> Ready for input")).toBe(false);
  });

  it("herdr 가 끝내 알아보지 못하면 첫 요청을 보내지 않고 메모(탭은 둔다)", async () => {
    const h = new AgentHerdr([]);
    h.seenAfter = 1e9;
    const r = await new SessionStarter(h, { send: async () => {} }, noTrust, { readyTimeoutMs: 40, pollMs: 5 }).start(work, "x", undefined, undefined, "agy");
    expect(r).toMatchObject({ pane: "w1:p9", note: expect.any(String) });
    expect(h.prompts).toEqual([]);
    expect(h.calls.some((c) => c.startsWith("close"))).toBe(false);
  });

  it("띄우기 실패면 탭을 닫고 실패로", async () => {
    const h = new AgentHerdr([]);
    h.startAgent = async () => {
      throw new Error("agent_start_failed: timeout");
    };
    await expect(new SessionStarter(h, { send: async () => {} }, noTrust, fast).start(work, undefined, undefined, undefined, "codex")).rejects.toThrow(/timeout/);
    expect(h.calls.some((c) => c.startsWith("close"))).toBe(true);
  });

  it("agent 가 claude 거나 없으면 원래 흐름 그대로", async () => {
    const h = new AgentHerdr([INPUT_BOX]);
    const trust = () => ({ projects: { [work]: { hasTrustDialogAccepted: true } } });
    await expect(new SessionStarter(h, { send: async () => {} }, trust, fast).start(work, undefined, undefined, undefined, "claude")).resolves.toEqual({ pane: "w1:p9" });
    expect(h.calls[1]).toBe("claude w1:p9 work");
  });
});
