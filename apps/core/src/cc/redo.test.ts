// Claude Code 화면 다시(2026-11-01, research/2026-11-01-cc-화면-다시/계획.md) 서버 쪽:
// G2 카드 맥락 · G4 지금 한 줄 · G6 흐름 기록 · G7 서브 에이전트 지금 도구(core 쪽) · G8 현재 상태 요약 · G10 haiku 상한·하루 수 · DB v19.
// 진짜 모델은 부르지 않는다 — 가짜 ask 가 받은 글을 보고 답한다. 시계는 now 를 넣는다. 실제 WebSocket 가짜 relay 로 붙여 본다.
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { CcPolicyFile } from "@otto/connector-claude-code";
import { EMPTY_LIVE, type CoreToRelay, type RelayToCore } from "@otto/shared";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ApprovalService } from "../approvals/service.ts";
import { ccRoutes } from "../api/cc.ts";
import { migrate, MIGRATIONS, openDb } from "../db/db.ts";
import { Repo } from "../db/repo.ts";
import { EventBus } from "../events/bus.ts";
import { MemorySecrets } from "../memory-secrets.ts";
import { PolicyFile } from "../policy/policy.ts";
import { PushService } from "../push/service.ts";
import {
  CONTEXT_SYSTEM,
  docSummaryLines,
  extractLinks,
  fallbackTaskLine,
  taskPrompt,
  fallbackTimeline,
  parseContext,
  parseStatusLines,
  parseTaskLine,
  parseTimeline,
  fallbackSituation,
  parseSituation,
  SITUATION_SYSTEM,
  situationPrompt,
  skipPrompt,
  STATUS_SYSTEM,
  TASK_SYSTEM,
  TIMELINE_SYSTEM,
} from "./assist.ts";
import { hashToken, RelayHub } from "./hub.ts";
import { ACTION_DECIDE, ACTION_PERMISSION, CcService, type PermissionPayload } from "./service.ts";
import { ASSIST_GAP_MS, CcSummarizer } from "./summary.ts";

const TOKEN = "t".repeat(43);
const SID = "0b8f6a8e-1c2d-4e5f-8a9b-0c1d2e3f4a5b";
const CAPS = ["prompt.files", "prompt.anyfile", "status.doc", "refresh", "cc.live"];
const T = (s: number) => new Date(Date.UTC(2026, 10, 1, 3, 0, s)).toISOString();
const sleep = (ms = 30) => new Promise((r) => setTimeout(r, ms));
async function until(pred: () => boolean, ms = 2000) {
  const end = Date.now() + ms;
  while (!pred()) {
    if (Date.now() > end) throw new Error("기다려도 안 됨");
    await sleep(10);
  }
}

// ── 순수 함수 ─────────────────────────────

describe("assist — 코드로 하는 것", () => {
  it("답 글에서 주소·경로를 뽑는다: 마크다운 이름, 세션 폴더 안 경로는 상대로, 백틱 파일, 버전 숫자는 빼고, 중복 없이", () => {
    const text = [
      "조사했습니다. 자세한 건 [Hono 문서](https://hono.dev/docs/api/routing) 와 https://github.com/x/y/issues/12. 참고.",
      "고칠 곳: /Users/me/momo/apps/core/src/cc/service.ts:120 그리고 `CURRENT.md`, research/2026-11-01-cc-화면-다시/계획.md",
      "밖: ~/notes/todo.md · 버전 `2.1.310` · 같은 주소 https://github.com/x/y/issues/12",
    ].join("\n");
    expect(extractLinks(text, "/Users/me/momo")).toEqual([
      { label: "Hono 문서", url: "https://hono.dev/docs/api/routing" },
      { label: "github.com · 12", url: "https://github.com/x/y/issues/12" },
      { label: "CURRENT.md", path: "CURRENT.md" },
      { label: "service.ts", path: "apps/core/src/cc/service.ts" },
      { label: "계획.md", path: "research/2026-11-01-cc-화면-다시/계획.md" },
      { label: "todo.md", path: "~/notes/todo.md" },
    ]);
  });

  it("맥락: haiku 가 지어낸 주소·경로는 버리고, 답 글에 있는 것은 haiku 이름으로, 남은 칸은 뽑은 것으로 채운다(5개까지)", () => {
    const reply = "두 안을 비교했습니다. https://a.example/x 와 apps/web/src/cc.ts 를 봤습니다.";
    const haiku = JSON.stringify({
      why: "배포 방식을 정해야 다음 단계를 할 수 있어서 묻습니다.",
      found: ["A 안이 더 빠름", "B 안은 설정이 적음", "둘 다 시험 통과", "넷째는 버림"],
      links: [
        { label: "지어낸 문서", url: "https://made.up/page" },
        { label: "웹 화면 코드", path: "apps/web/src/cc.ts" },
        { label: "없는 파일", path: "nope/x.ts" },
      ],
    });
    const c = parseContext("```json\n" + haiku + "\n```", reply, "/p/momo", T(0))!;
    expect(c.why).toBe("배포 방식을 정해야 다음 단계를 할 수 있어서 묻습니다.");
    expect(c.found).toEqual(["A 안이 더 빠름", "B 안은 설정이 적음", "둘 다 시험 통과"]);
    expect(c.links).toEqual([
      { label: "웹 화면 코드", path: "apps/web/src/cc.ts" },
      { label: "a.example · x", url: "https://a.example/x" },
    ]);
    expect(c.at).toBe(T(0));
    // why 가 없으면 맥락 없음
    expect(parseContext(JSON.stringify({ found: ["x"] }), reply, null, T(0))).toBeNull();
    expect(parseContext("모르겠어요", reply, null, T(0))).toBeNull();
  });

  it("「## 요약」 칸: 다음 머리까지 3줄(머리표·빈 줄 뺌), 없거나 비면 null", () => {
    const doc = "지금 작업 상태\n\n## 요약\n- 승인 카드에 맥락을 붙였다.\n\n- 지금 사이드바를 고친다.\n- 사용자가 답할 것 2개.\n- 넷째 줄\n\n## 진행 중\n### 일 · 단계\n";
    expect(docSummaryLines(doc)).toEqual(["승인 카드에 맥락을 붙였다.", "지금 사이드바를 고친다.", "사용자가 답할 것 2개."]);
    expect(docSummaryLines("# 제목\n## 진행 중\n- 무엇")).toBeNull();
    expect(docSummaryLines("## 요약\n\n## 진행 중\n")).toBeNull();
  });

  it("지금 한 줄·흐름: 모델 답 다듬기, 못 만들 때 대신 글(40자·30자·60자)", () => {
    expect(parseTaskLine("- 「승인 카드 맥락을 붙이는 중」\n둘째 줄")).toBe("승인 카드 맥락을 붙이는 중");
    expect(parseTaskLine("   ")).toBeNull();
    const long = "가".repeat(100);
    expect(fallbackTaskLine(`<pasted_content id="ab">${long}</pasted_content id="ab">`)).toHaveLength(80);
    // 다른 세션 메시지·서브 에이전트 보고는 겉포장을 벗기고 보낸 쪽을 머리에(2026-11-01 — 「<cross-session-message …」가 그대로 보였다)
    expect(fallbackTaskLine('<cross-session-message from="uds:/tmp/cc-socks/1.sock" from-name="demo" from-mode="prompting">\n[메인 → 파트] 작업 폴더 규칙 공지\n둘째 줄\n</cross-session-message>')).toBe("demo: [메인 → 파트] 작업 폴더 규칙 공지");
    expect(fallbackTaskLine('<agent-message from="a1">\n[Subagent hand-back] … The report follows:\n  ## 결론\n</agent-message>')).toBe("서브 에이전트 보고: ## 결론");
    expect(fallbackTimeline('<cross-session-message from="x" from-name="demo">\n배포 끝\n</cross-session-message>', "받았습니다").title).toBe("demo: 배포 끝");
    expect(taskPrompt('<cross-session-message from="x" from-name="demo">\n배포 끝\n</cross-session-message>')).toContain("(demo 에서 온 메시지) 배포 끝");
    expect(taskPrompt('<cross-session-message from="x" from-name="demo">\n배포 끝\n</cross-session-message>')).not.toContain("cross-session-message");
    expect(parseTimeline('{"title":"사이드바 묶음 만듦","detail":"시험 통과, 폰 확인 남음"}')).toEqual({ title: "사이드바 묶음 만듦", detail: "시험 통과, 폰 확인 남음" });
    expect(parseTimeline('{"detail":"x"}')).toBeNull();
    expect(fallbackTimeline("이 버그 고쳐 줘", "## 끝냈습니다\n자세히…")).toEqual({ title: "이 버그 고쳐 줘", detail: "끝냈습니다" });
    expect(fallbackTimeline(null, "끝냈습니다")).toEqual({ title: "끝냈습니다", detail: null });
    expect(parseStatusLines("- 하나\n- 둘\n- 셋\n- 넷")).toEqual(["하나", "둘", "셋"]);
    expect([skipPrompt("/rename x"), skipPrompt("<task-notification>…"), skipPrompt("고쳐 줘")]).toEqual([true, true, false]);
    expect([skipPrompt('<agent-message from="a1">\n보고'), skipPrompt("<agent-messages>"), skipPrompt("<cross-session-message from=\"x\">")]).toEqual([true, false, true]);
  });
});

// ── DB v19 ─────────────────────────────

describe("상황 네 줄 — 순수 함수", () => {
  it("모델 답 다듬기(12-04 홈 보고판 — did·wait·next, asked 는 버림): 없음·null 은 비움, 기다림이 있으면 추천은 버림, did 가 없으면 null, 길이 상한", () => {
    expect(parseSituation('```json\n{"asked":"마이크 넣어 달라고 함","did":"배포 끝","wait":"없음","next":"폰에서 눌러 보기"}\n```')).toEqual({ asked: "", did: "배포 끝", wait: null, next: "폰에서 눌러 보기" });
    expect(parseSituation('{"did":"b","wait":"지울지 답하기","next":"딴 것"}')).toEqual({ asked: "", did: "b", wait: "지울지 답하기", next: null });
    expect(parseSituation('{"did":"b"}')).toEqual({ asked: "", did: "b", wait: null, next: null });
    expect(parseSituation('{"did":null,"wait":"x"}')).toBeNull();
    expect(parseSituation("모르겠음")).toBeNull();
    const long = parseSituation(JSON.stringify({ did: "나".repeat(100), wait: null, next: "다".repeat(100) }))!;
    expect([long.did.length, long.next!.length]).toEqual([60, 60]);
    // 묻는 글은 did·wait·next 를 달라고 하고 asked 는 묻지 않는다
    expect(SITUATION_SYSTEM).toContain('{"did":');
    expect(SITUATION_SYSTEM).toMatch(/"wait"/);
    expect(SITUATION_SYSTEM).toMatch(/"next"/);
    expect(SITUATION_SYSTEM).not.toMatch(/asked/);
  });

  it("묻는 글: 앞 차례는 최근 5개, 지시 겉포장 벗김, 비밀값 가림 / 대신 글: 답 첫 줄만", () => {
    const p = situationPrompt({
      history: Array.from({ length: 7 }, (_, i) => ({ title: `차례${i}`, detail: i === 6 ? "끝" : null })),
      prompt: "배포해 줘 sk-ant-api03-" + "x".repeat(40),
      message: "배포했습니다.",
    });
    expect(p).not.toContain("차례1");
    expect(p).toContain("- 차례2");
    expect(p).toContain("- 차례6 — 끝");
    expect(p).not.toContain("x".repeat(40));
    expect(fallbackSituation({ message: "## 다 했습니다\n옛 폴더를 지울까요?" })).toEqual({ asked: "", did: "다 했습니다", wait: null, next: null });
    expect(fallbackSituation({ message: "" })).toEqual({ asked: "", did: "답을 남김", wait: null, next: null });
  });
});

describe("DB v19 — 지금 한 줄 칸·흐름 기록·상태 요약 표", () => {
  it("v18 DB 를 올리면 세션 행은 그대로, 새 칸은 비어 있고, 세션을 다시 써도 한 줄은 남는다", () => {
    const db = new DatabaseSync(":memory:");
    db.exec(MIGRATIONS.slice(0, 18).join("\n"));
    db.exec("PRAGMA user_version = 18");
    const old = { host: "mbp", sessionId: SID, pane: "w1:p1", tabId: null, title: "t", cwd: "/p", state: "working", stateAt: T(0), lastPrompt: null, lastPromptAt: null, lastMessage: null, lastMessageAt: null, lastError: null, viaHerdr: true, startedAt: T(0), updatedAt: T(0), endedAt: null };
    db.prepare("INSERT INTO cc_sessions (host, session_id, pane, state, updated_at, data) VALUES (?, ?, ?, ?, ?, ?)").run("mbp", SID, "w1:p1", "working", T(0), JSON.stringify(old));
    migrate(db);
    expect((db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version).toBe(MIGRATIONS.length);
    expect(MIGRATIONS.length).toBeGreaterThanOrEqual(19);
    const repo = new Repo(db);
    const s = repo.getCcSession("mbp", SID)!;
    expect(s).toEqual(old);
    expect(s.taskLine).toBeUndefined();
    expect(repo.setCcTaskLine("mbp", SID, "고치는 중", T(1))).toBe(true);
    expect(repo.setCcTaskLine("mbp", "없음", "x", T(1))).toBe(false);
    // hook 으로 세션을 다시 써도(JSON) 한 줄 칸은 그대로, JSON 에는 들어가지 않는다
    repo.putCcSession({ ...repo.getCcSession("mbp", SID)!, state: "done" });
    expect(repo.getCcSession("mbp", SID)).toMatchObject({ state: "done", taskLine: "고치는 중", taskLineAt: T(1) });
    expect(JSON.parse((db.prepare("SELECT data FROM cc_sessions").get() as { data: string }).data)).not.toHaveProperty("taskLine");
    expect(repo.listCcSessions(T(0))[0]).toMatchObject({ taskLine: "고치는 중" });
    // 흐름 기록: 오래된 것부터, 세션당 keep 개
    for (let i = 0; i < 5; i++) repo.addCcTimeline("mbp", SID, { at: T(i), title: `t${i}`, detail: i % 2 ? null : `d${i}` }, 3);
    expect(repo.listCcTimeline("mbp", SID)).toEqual([
      { at: T(2), title: "t2", detail: "d2" },
      { at: T(3), title: "t3", detail: null },
      { at: T(4), title: "t4", detail: "d4" },
    ]);
    repo.putCcStatusSummary("mbp", "/p/CURRENT.md", { mtime: T(0), lines: ["a"], at: T(1) });
    repo.putCcStatusSummary("mbp", "/p/CURRENT.md", { mtime: T(5), lines: ["b", "c"], at: T(6) });
    expect(repo.getCcStatusSummary("mbp", "/p/CURRENT.md")).toEqual({ mtime: T(5), lines: ["b", "c"], at: T(6) });
    expect(repo.getCcStatusSummary("mbp", "/q/CURRENT.md")).toBeUndefined();
  });
});

// ── haiku 상한·하루 수(G10) ─────────────────────────────

describe("CcSummarizer — 같은 세션·같은 종류 1분에 1번, 하루 수 로그", () => {
  it("1분 안 두 번째는 부르지 않고 null, 다른 세션·다른 종류는 따로, 1분 지나면 다시. kv·로그에 오늘 수", async () => {
    const repo = new Repo(openDb(":memory:"));
    let now = Date.parse("2026-11-01T14:59:00Z"); // KST 11-01 23:59
    const calls: string[] = [];
    const logs: string[] = [];
    const sum = new CcSummarizer({
      repo,
      cc: { session: () => undefined, transcript: async () => ({ ok: false, error: "x" }) },
      ask: async (system) => {
        calls.push(system === TASK_SYSTEM ? "task" : system === TIMELINE_SYSTEM ? "timeline" : "other");
        return system === TASK_SYSTEM ? "고치는 중" : '{"title":"고침","detail":null}';
      },
      now: () => new Date(now),
      log: (m) => logs.push(m),
    });
    expect(await sum.taskLine("mbp", "s1", "고쳐")).toBe("고치는 중");
    expect(await sum.taskLine("mbp", "s1", "또 고쳐")).toBeNull();
    expect(await sum.taskLine("mbp", "s2", "고쳐")).toBe("고치는 중");
    expect(await sum.timelineItem("mbp", "s1", "고쳐", "고쳤습니다")).toEqual({ title: "고침", detail: null });
    expect(calls).toEqual(["task", "task", "timeline"]);
    expect(sum.daily()).toEqual({ date: "2026-11-01", counts: { task: 2, timeline: 1 } });
    expect(logs.at(-1)).toBe("Claude Code haiku 흐름 · mbp/s1 — 오늘(2026-11-01) 3번(지금 한 줄 2 · 흐름 1)");
    now += ASSIST_GAP_MS;
    expect(await sum.taskLine("mbp", "s1", "다시")).toBe("고치는 중");
    // KST 날짜가 바뀌어 새로 센다
    expect(sum.daily()).toEqual({ date: "2026-11-02", counts: { task: 1 } });
  });

  it("모델이 없거나 실패하면 null(실패는 로그, 다음 1분 안은 다시 부르지 않음)", async () => {
    const repo = new Repo(openDb(":memory:"));
    const logs: string[] = [];
    const none = new CcSummarizer({ repo, cc: { session: () => undefined, transcript: async () => ({ ok: false, error: "x" }) }, ask: null, log: (m) => logs.push(m) });
    expect(await none.context("mbp", "s1", "q", "r", null)).toBeNull();
    const bad = new CcSummarizer({
      repo,
      cc: { session: () => undefined, transcript: async () => ({ ok: false, error: "x" }) },
      ask: async () => {
        throw new Error("401");
      },
      log: (m) => logs.push(m),
    });
    expect(await bad.context("mbp", "s1", "q", "r", null)).toBeNull();
    expect(logs.some((l) => l.includes("맥락 실패(mbp/s1): 401"))).toBe(true);
  });
});

// ── CcService + 가짜 relay ─────────────────────────────

let repo: Repo;
let bus: EventBus;
let hub: RelayHub;
let approvals: ApprovalService;
let cc: CcService;
let port: number;
let asked: { system: string; prompt: string }[];
let answer: (system: string, prompt: string) => string | Promise<string>;
let sumNow: number;
let summarizer: CcSummarizer;
const open: WebSocket[] = [];

beforeEach(async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "momo-redo-"));
  writeFileSync(path.join(dir, "policy.yaml"), "auto_approve: []\n");
  writeFileSync(path.join(dir, "cc.yaml"), "auto_allow:\n  tools: [Read]\n");
  repo = new Repo(openDb(":memory:"));
  bus = new EventBus(repo);
  hub = new RelayHub(repo, () => {});
  approvals = new ApprovalService({ repo, bus, policy: new PolicyFile(path.join(dir, "policy.yaml")) });
  cc = new CcService({ repo, bus, hub, approvals, policy: new CcPolicyFile(path.join(dir, "cc.yaml")), contextRetryMs: 20, statusWaitMs: 500, situationDelayMs: 20 });
  asked = [];
  answer = () => "";
  sumNow = Date.parse(T(0));
  summarizer = new CcSummarizer({
    repo,
    cc,
    ask: async (system, prompt) => {
      asked.push({ system, prompt });
      return answer(system, prompt);
    },
    now: () => new Date(sumNow),
    log: () => {},
  });
  cc.setAssistant(summarizer);
  repo.createHost("mbp", hashToken(TOKEN));
  port = await hub.listen(0);
});

afterEach(() => {
  for (const ws of open.splice(0)) ws.close();
  cc.close();
  hub.close();
});

async function relay(caps = CAPS) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/relay`);
  open.push(ws);
  const got: CoreToRelay[] = [];
  ws.addEventListener("message", (e) => got.push(JSON.parse(String(e.data)) as CoreToRelay));
  await new Promise((r) => ws.addEventListener("open", r));
  const send = (m: RelayToCore) => ws.send(JSON.stringify(m));
  send({ t: "hello", protocol: 1, host: "mbp", token: TOKEN, version: "0.1.0", epoch: "epoch-aaaa", caps });
  await until(() => got.some((m) => m.t === "welcome"));
  let seq = 0;
  const hook = async (ev: Record<string, unknown>, at: string) => {
    const want = ++seq;
    send({ t: "event", seq: want, at, ev: { sessionId: SID, pane: "w1:p1", cwd: "/p/momo", ...ev } as never });
    await until(() => got.some((m) => m.t === "ack" && m.seq === want));
  };
  send({ t: "herdr", at: T(0), pane: { pane: "w1:p1", tabId: null, sessionId: SID, status: "idle", cwd: "/p/momo", title: "main", workspace: "momo" } });
  await until(() => !!repo.getCcSession("mbp", SID));
  return { got, send, hook };
}

const routes = () => ccRoutes({ repo, bus, cc, hub, summarizer });
const events = (type: string) => repo.eventsAfter(0).filter((e) => e.type === type);

describe("G4 지금 한 줄", () => {
  it("지시가 오면 앞 40자를 바로 두고, haiku 「~하는 중」으로 바꾼다 — 목록에 taskLine·taskLineAt, 이벤트 taskLine:true", async () => {
    const r = await relay();
    let release!: () => void;
    const gate = new Promise<void>((res) => (release = res));
    answer = async (system) => {
      if (system === TASK_SYSTEM) {
        await gate;
        return "승인 카드 맥락을 붙이는 중";
      }
      return "";
    };
    const prompt = "승인함 카드에 앞에 조사한 맥락이 있어야 결정할 수 있다. 맥락 칸을 붙여 줘. 아주 길게 이어지는 지시문입니다.";
    await r.hook({ hook: "UserPromptSubmit", prompt }, T(1));
    await until(() => repo.getCcSession("mbp", SID)?.taskLine !== undefined);
    expect(repo.getCcSession("mbp", SID)).toMatchObject({ taskLine: fallbackTaskLine(prompt), taskLineAt: T(1) });
    release();
    await until(() => repo.getCcSession("mbp", SID)?.taskLine === "승인 카드 맥락을 붙이는 중");
    const body = (await (await routes().request("/cc/sessions")).json()) as { sessions: { taskLine?: string; taskLineAt?: string }[] };
    expect(body.sessions[0]).toMatchObject({ taskLine: "승인 카드 맥락을 붙이는 중", taskLineAt: T(1) });
    expect(events("cc.session_updated").filter((e) => (e.data as { taskLine?: boolean }).taskLine)).toHaveLength(2);
    expect(asked.filter((a) => a.system === TASK_SYSTEM)[0]!.prompt).toContain("맥락 칸을 붙여 줘");
  });

  it("1분 안 두 번째 지시는 haiku 없이 앞 40자. 슬래시 명령은 한 줄을 바꾸지 않는다. 늦게 온 haiku 답은 새 지시를 덮지 않는다", async () => {
    const r = await relay();
    let release!: () => void;
    const gate = new Promise<void>((res) => (release = res));
    answer = async (system) => {
      if (system !== TASK_SYSTEM) return "";
      await gate;
      return "첫 일 하는 중";
    };
    await r.hook({ hook: "UserPromptSubmit", prompt: "첫 일" }, T(1));
    await r.hook({ hook: "UserPromptSubmit", prompt: "둘째 일을 해 줘" }, T(2));
    release();
    await sleep(60);
    expect(repo.getCcSession("mbp", SID)).toMatchObject({ taskLine: "둘째 일을 해 줘", taskLineAt: T(2) });
    await r.hook({ hook: "UserPromptSubmit", prompt: "/rename 새 이름" }, T(3));
    await sleep(30);
    expect(repo.getCcSession("mbp", SID)?.taskLine).toBe("둘째 일을 해 줘");
    expect(asked.filter((a) => a.system === TASK_SYSTEM)).toHaveLength(1);
  });
});

describe("G6 흐름 기록", () => {
  it("Stop 마다 그 차례를 haiku {title, detail} 로, GET timeline 은 오래된 것부터. 못 만들면 지시·답 앞부분. 백그라운드가 깨운 차례는 지시 없음", async () => {
    const r = await relay();
    answer = (system, prompt) => {
      if (system !== TIMELINE_SYSTEM) return "";
      if (prompt.includes("첫 일")) return '{"title":"첫 일을 끝냄","detail":"시험 통과"}';
      throw new Error("모델 실패");
    };
    await r.hook({ hook: "UserPromptSubmit", prompt: "첫 일 해 줘" }, T(1));
    await r.hook({ hook: "Stop", lastMessage: "다 했습니다. 시험 통과." }, T(2));
    await until(() => repo.listCcTimeline("mbp", SID).length === 1);
    sumNow += ASSIST_GAP_MS;
    await r.hook({ hook: "UserPromptSubmit", prompt: "둘째 일" }, T(3));
    await r.hook({ hook: "Stop", lastMessage: "## 둘째도 끝\n자세히" }, T(4));
    await until(() => repo.listCcTimeline("mbp", SID).length === 2);
    // 지시 없이 다시 끝남(백그라운드 작업이 깨움) — 1분 안이라 haiku 도 안 부름
    await r.hook({ hook: "Stop", lastMessage: "백그라운드 작업 결과를 정리했습니다" }, T(5));
    await until(() => repo.listCcTimeline("mbp", SID).length === 3);
    const res = await routes().request(`/cc/sessions/mbp/${SID}/timeline`);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      items: [
        { at: T(2), title: "첫 일을 끝냄", detail: "시험 통과" },
        { at: T(4), title: "둘째 일", detail: "둘째도 끝" },
        { at: T(5), title: "백그라운드 작업 결과를 정리했습니다", detail: null },
      ],
    });
    expect(asked.filter((a) => a.system === TIMELINE_SYSTEM)).toHaveLength(2);
    expect(asked.find((a) => a.system === TIMELINE_SYSTEM)!.prompt).toContain("첫 일 해 줘");
    expect(events("cc.session_updated").filter((e) => (e.data as { timeline?: boolean }).timeline)).toHaveLength(3);
    expect((await routes().request("/cc/sessions/mbp/1b8f6a8e-1c2d-4e5f-8a9b-0c1d2e3f4a5b/timeline")).status).toBe(404);
    expect((await routes().request("/cc/sessions/mbp/모름/timeline")).status).toBe(400);
  });
});

describe("상황 네 줄(2026-12-01)", () => {
  type Sit = { asked: string; did: string; wait: string | null; next: string | null; from: string; fallback?: boolean; doneAt?: string | null };
  const sit = () => repo.getCcSession("mbp", SID)?.situation as Sit | undefined;

  it("Stop 뒤 haiku 로 한 일·기다림·다음을 만들어 목록에 싣는다(from = 그 답) — 앞 차례 흐름·지시·답을 넘기고, 이벤트 situation:true", async () => {
    const r = await relay();
    answer = (system) =>
      system === SITUATION_SYSTEM ? '{"asked":"마이크 입력 넣어 달라고 함","did":"배포·정리 끝, 보고함","wait":null,"next":"폰에서 마이크 눌러 보기"}' : system === TIMELINE_SYSTEM ? '{"title":"받아쓰기 배포","detail":"끝"}' : "";
    await r.hook({ hook: "UserPromptSubmit", prompt: "마이크 입력 기능 넣어줘" }, T(1));
    await r.hook({ hook: "Stop", lastMessage: "배포했습니다. 진짜 폰 마이크는 아직 못 봤습니다." }, T(2));
    await until(() => !!sit());
    const at = repo.getCcSession("mbp", SID)!.lastMessageAt!;
    // asked 는 적어 와도 버린다
    expect(sit()).toMatchObject({ asked: "", did: "배포·정리 끝, 보고함", wait: null, next: "폰에서 마이크 눌러 보기", from: at });
    expect(sit()!.fallback).toBeUndefined();
    const q = asked.find((a) => a.system === SITUATION_SYSTEM)!.prompt;
    expect(q).toContain("마이크 입력 기능 넣어줘");
    expect(q).toContain("진짜 폰 마이크는 아직 못 봤습니다");
    expect(q).toContain("- 받아쓰기 배포 — 끝");
    const body = (await (await routes().request("/cc/sessions")).json()) as { sessions: { situation?: Sit }[] };
    expect(body.sessions[0]!.situation).toMatchObject({ did: "배포·정리 끝, 보고함", from: at });
    expect(events("cc.session_updated").filter((e) => (e.data as { situation?: boolean }).situation)).toHaveLength(1);
    // 세션 JSON 을 다시 써도(relay 상태 갱신) 상황 칸은 남는다
    r.send({ t: "herdr", at: T(3), pane: { pane: "w1:p1", tabId: null, sessionId: SID, status: "idle", cwd: "/p/momo", title: "main 2", workspace: "momo" } });
    await sleep(40);
    expect(sit()?.did).toBe("배포·정리 끝, 보고함");
  });

  it("1분 안 두 번째 답은 대신 글(답 첫 줄)을 먼저 두고, 상한이 풀리면 haiku 로 바꾼다", async () => {
    const r = await relay();
    let n = 0;
    answer = (system) => {
      if (system !== SITUATION_SYSTEM) return "";
      n++;
      return n === 1 ? '{"asked":"첫 일","did":"첫 일 끝","wait":null,"next":null}' : '{"asked":"둘째 일","did":"둘째 끝","wait":"지울지 답하기","next":null}';
    };
    await r.hook({ hook: "UserPromptSubmit", prompt: "첫 일" }, T(1));
    await r.hook({ hook: "Stop", lastMessage: "첫 일 끝" }, T(2));
    await until(() => sit()?.did === "첫 일 끝");
    await r.hook({ hook: "UserPromptSubmit", prompt: "둘째 일 해 줘" }, T(3));
    await r.hook({ hook: "Stop", lastMessage: "## 둘째 끝\n옛 폴더를 지울까요?" }, T(4));
    await until(() => sit()?.fallback === true);
    expect(sit()).toMatchObject({ asked: "", did: "둘째 끝", wait: null, next: null });
    expect(n).toBe(1);
    // 상한이 풀린 뒤(가짜 시계를 1분 넘기고) 다시 — 실제 타이머는 남은 ms 뒤라 여기서는 직접 다시 부른다
    sumNow += ASSIST_GAP_MS;
    await (cc as unknown as { makeSituation(h: string, s: string): Promise<void> }).makeSituation("mbp", SID);
    expect(sit()).toMatchObject({ did: "둘째 끝", wait: "지울지 답하기", next: null });
    expect(sit()!.fallback).toBeUndefined();
  });

  it("만드는 사이 세션이 새로 답했으면 버리고, 일하는 중이면 만들지 않는다", async () => {
    const r = await relay();
    let release!: () => void;
    const gate = new Promise<void>((res) => (release = res));
    answer = async (system) => {
      if (system !== SITUATION_SYSTEM) return "";
      await gate;
      return '{"asked":"옛 것","did":"옛 답","wait":null,"next":null}';
    };
    await r.hook({ hook: "Stop", lastMessage: "첫 답" }, T(1));
    await until(() => asked.some((a) => a.system === SITUATION_SYSTEM));
    await r.hook({ hook: "Stop", lastMessage: "둘째 답" }, T(2));
    release();
    await sleep(80);
    // 첫 답의 haiku 결과는 버려지고, 둘째 답은 상한 때문에 대신 글
    expect(sit()).toMatchObject({ did: "둘째 답", fallback: true });
    await r.hook({ hook: "UserPromptSubmit", prompt: "셋째 일" }, T(3));
    const before = sit();
    await (cc as unknown as { makeSituation(h: string, s: string): Promise<void> }).makeSituation("mbp", SID);
    expect(sit()).toEqual(before);
  });

  it("「했음」: doneAt 을 남기고(한 번만 감사 로그), 상황이 없으면 404, 새 답의 상황은 doneAt 없이", async () => {
    const r = await relay();
    expect((await routes().request(`/cc/sessions/mbp/${SID}/situation/done`, { method: "POST" })).status).toBe(404);
    answer = (system) => (system === SITUATION_SYSTEM ? '{"asked":"a","did":"b","wait":null,"next":"c 하기"}' : "");
    await r.hook({ hook: "Stop", lastMessage: "답" }, T(1));
    await until(() => !!sit());
    for (let i = 0; i < 2; i++) expect((await routes().request(`/cc/sessions/mbp/${SID}/situation/done`, { method: "POST" })).status).toBe(200);
    expect(sit()!.doneAt).toBeTruthy();
    expect(repo.listAudit().filter((a) => a.action === "cc.situation.done")).toHaveLength(1);
    sumNow += ASSIST_GAP_MS;
    await r.hook({ hook: "Stop", lastMessage: "새 답" }, T(2));
    await until(() => sit()?.from === repo.getCcSession("mbp", SID)!.lastMessageAt && !sit()!.doneAt);
    expect(sit()).toMatchObject({ did: "b", next: "c 하기" });
    expect((await routes().request(`/cc/sessions/mbp/x/situation/done`, { method: "POST" })).status).toBe(400);
  });
});

describe("G2 카드 맥락", () => {
  const QUESTION = { question: "어느 쪽으로 배포할까요?", header: "배포", multiSelect: false, options: [{ label: "A", description: "빠름" }, { label: "B", description: "안전" }] };
  const permReq = (reqId: string) =>
    ({
      t: "perm.request",
      reqId,
      at: new Date().toISOString(),
      sessionId: SID,
      pane: "w1:p1",
      cwd: "/p/momo",
      permissionMode: "default",
      toolName: "AskUserQuestion",
      toolInput: { questions: [QUESTION] },
      questions: [QUESTION],
      deadline: new Date(Date.now() + 600_000).toISOString(),
    }) as RelayToCore;
  const ctxAnswer = JSON.stringify({ why: "배포 방식을 정해야 이어 갈 수 있어서", found: ["A 가 2배 빠름"], links: [{ label: "비교 표", path: "/p/momo/research/비교.md" }, { label: "가짜", url: "https://nope.example" }] });
  const pendingCard = () => repo.listPendingCc("mbp").find((a) => a.action === ACTION_PERMISSION)!;

  it("질문 카드는 맥락 없이 먼저 뜨고, 화면 답 글(처음엔 없음 → 1.5초 뒤 다시)로 haiku 맥락을 채워 approval.updated 로 알린다", async () => {
    const r = await relay();
    answer = (system) => (system === CONTEXT_SYSTEM ? ctxAnswer : "");
    r.send(permReq("req-00000001"));
    await until(() => !!pendingCard());
    expect((pendingCard().payload as PermissionPayload).context).toBeUndefined();
    // 첫 화면 읽기: 답 글 없음
    await until(() => r.got.filter((m) => m.t === "live").length === 1);
    const q1 = r.got.find((m) => m.t === "live") as Extract<CoreToRelay, { t: "live" }>;
    expect(q1.pane).toBe("w1:p1");
    r.send({ t: "live.result", cmdId: q1.cmdId, ok: true, live: { ...EMPTY_LIVE, pendingReply: null } });
    await until(() => r.got.filter((m) => m.t === "live").length === 2);
    const q2 = r.got.filter((m) => m.t === "live")[1] as Extract<CoreToRelay, { t: "live" }>;
    r.send({ t: "live.result", cmdId: q2.cmdId, ok: true, live: { ...EMPTY_LIVE, pendingReply: "두 안을 비교해 research/비교.md 에 적었습니다. A 가 2배 빠릅니다." } });
    await until(() => !!(pendingCard().payload as PermissionPayload).context);
    expect((pendingCard().payload as PermissionPayload).context).toEqual({
      why: "배포 방식을 정해야 이어 갈 수 있어서",
      found: ["A 가 2배 빠름"],
      links: [{ label: "비교 표", path: "research/비교.md" }],
      at: T(0),
    });
    const ctxAsk = asked.find((a) => a.system === CONTEXT_SYSTEM)!;
    expect(ctxAsk.prompt).toContain("어느 쪽으로 배포할까요?");
    expect(ctxAsk.prompt).toContain("A 가 2배 빠릅니다");
    expect(events("approval.updated").some((e) => (e.data as { approvalId: string }).approvalId === pendingCard().id)).toBe(true);
    // 카드는 그대로 답할 수 있다(질문·reqId 그대로)
    expect(pendingCard().payload).toMatchObject({ reqId: "req-00000001", questions: [QUESTION] });
  });

  it("두 번 다 답 글이 없으면 haiku 를 부르지 않고 맥락 없음", async () => {
    const r = await relay();
    r.send(permReq("req-00000002"));
    for (let i = 1; i <= 2; i++) {
      await until(() => r.got.filter((m) => m.t === "live").length === i);
      const q = r.got.filter((m) => m.t === "live")[i - 1] as Extract<CoreToRelay, { t: "live" }>;
      r.send({ t: "live.result", cmdId: q.cmdId, ok: true, live: EMPTY_LIVE });
    }
    await sleep(80);
    expect(asked).toHaveLength(0);
    expect((pendingCard().payload as PermissionPayload).context).toBeUndefined();
    expect(r.got.filter((m) => m.t === "live")).toHaveLength(2);
  });

  it("결정 카드는 그 Stop 의 답 글로 맥락을 채운다", async () => {
    const r = await relay();
    answer = (system) => (system === CONTEXT_SYSTEM ? JSON.stringify({ why: "폭을 정해야 화면을 마무리해서", found: ["390px 에서 넘침"], links: [] }) : "");
    await r.hook({ hook: "Stop", lastMessage: "끝냈습니다. https://x.example/a 참고.\n\n**정해 주실 것**\n1. 폭은 몇 px 로 할까\n" }, T(1));
    await until(() => repo.listPendingCc("mbp").some((a) => a.action === ACTION_DECIDE && (a.payload as { context?: unknown }).context));
    const card = repo.listPendingCc("mbp").find((a) => a.action === ACTION_DECIDE)!;
    expect((card.payload as { context: unknown }).context).toEqual({ why: "폭을 정해야 화면을 마무리해서", found: ["390px 에서 넘침"], links: [{ label: "x.example · a", url: "https://x.example/a" }], at: T(0) });
    expect(asked.find((a) => a.system === CONTEXT_SYSTEM)!.prompt).toContain("폭은 몇 px 로 할까");
    expect(r.got.some((m) => m.t === "live")).toBe(false);
  });

  it("맥락을 만드는 사이 카드가 닫히면(터미널에서 답함) 건드리지 않는다", async () => {
    const r = await relay();
    let release!: () => void;
    const gate = new Promise<void>((res) => (release = res));
    answer = async () => {
      await gate;
      return ctxAnswer;
    };
    r.send(permReq("req-00000003"));
    await until(() => r.got.some((m) => m.t === "live"));
    const q = r.got.find((m) => m.t === "live") as Extract<CoreToRelay, { t: "live" }>;
    r.send({ t: "live.result", cmdId: q.cmdId, ok: true, live: { ...EMPTY_LIVE, pendingReply: "research/비교.md 를 봤습니다" } });
    await until(() => asked.length === 1);
    const id = pendingCard().id;
    r.send({ t: "perm.closed", reqId: "req-00000003", reason: "terminal" });
    await until(() => repo.getApproval(id)!.status === "withdrawn");
    release();
    await sleep(40);
    expect((repo.getApproval(id)!.payload as PermissionPayload).context).toBeUndefined();
  });
});

describe("G7 서브 에이전트 지금 도구(core 쪽)", () => {
  it("실행 중 서브 에이전트 id 를 live 명령에 싣고, relay 가 붙인 subagents 를 API 가 그대로 준다(끝난 것은 안 실음)", async () => {
    const r = await relay();
    await r.hook({ hook: "SubagentStart", agentId: "a1b2", agentType: "Explore" }, T(1));
    await r.hook({ hook: "SubagentStart", agentId: "c3d4", agentType: "Explore" }, T(2));
    await r.hook({ hook: "SubagentStop", agentId: "c3d4", agentDescription: "다 찾음" }, T(3));
    const p = routes().request(`/cc/sessions/mbp/${SID}/live`);
    await until(() => r.got.some((m) => m.t === "live"));
    const q = r.got.find((m) => m.t === "live") as Extract<CoreToRelay, { t: "live" }>;
    expect(q).toMatchObject({ pane: "w1:p1", sessionId: SID, agents: ["a1b2"] });
    const subagents = [{ id: "a1b2", tool: "Grep", summary: "toolSummary ~/momo", at: T(2) }];
    r.send({ t: "live.result", cmdId: q.cmdId, ok: true, live: { ...EMPTY_LIVE, busy: true, subagents } });
    const res = await p;
    expect(res.status).toBe(200);
    expect(((await res.json()) as { subagents?: unknown }).subagents).toEqual(subagents);
  });

  it("실행 중 서브 에이전트가 없으면 agents 없이 sessionId 만(도는 쉘 읽기 — 2026-11-02)", async () => {
    const r = await relay();
    void cc.live("mbp", SID);
    await until(() => r.got.some((m) => m.t === "live"));
    const q = r.got.find((m) => m.t === "live")!;
    expect(Object.keys(q).sort()).toEqual(["cmdId", "pane", "sessionId", "t"]);
  });
});

describe("G8 현재 상태 요약", () => {
  const doc = (text: string, mtime: string) => ({ path: "/p/momo/CURRENT.md", text, mtime });
  async function ask(r: Awaited<ReturnType<typeof relay>>, d: ReturnType<typeof doc>) {
    const before = r.got.filter((m) => m.t === "status.doc").length;
    const p = routes().request(`/cc/sessions/mbp/${SID}/status-doc`);
    await until(() => r.got.filter((m) => m.t === "status.doc").length === before + 1);
    const q = r.got.filter((m) => m.t === "status.doc")[before] as Extract<CoreToRelay, { t: "status.doc" }>;
    r.send({ t: "status.doc.result", cmdId: q.cmdId, ok: true, doc: d });
    const res = await p;
    expect(res.status).toBe(200);
    return (await res.json()) as { doc: unknown; summary: unknown };
  }

  it("「## 요약」 칸이 있으면 그 글(source doc, haiku 안 부름), 없으면 haiku 3줄을 저장하고 같은 mtime 은 다시 안 부름, mtime 이 바뀌면 새로", async () => {
    const r = await relay();
    answer = (system) => (system === STATUS_SYSTEM ? "- 카드 맥락을 붙였다\n- 사이드바를 고치는 중\n- 답할 것 1개" : "");
    const own = await ask(r, doc("지금 작업 상태\n\n## 요약\n- 맥락 붙임\n- 사이드바 중\n\n## 진행 중\n", T(9)));
    expect(own.summary).toEqual({ lines: ["맥락 붙임", "사이드바 중"], source: "doc", at: T(9) });
    expect(asked).toHaveLength(0);

    const first = await ask(r, doc("## 진행 중\n- 무엇(…): 하는 중\n", T(10)));
    expect(first.summary).toEqual({ lines: ["카드 맥락을 붙였다", "사이드바를 고치는 중", "답할 것 1개"], source: "haiku", at: T(0) });
    expect(asked).toHaveLength(1);
    expect(asked[0]!.prompt).toContain("무엇(…): 하는 중");
    const again = await ask(r, doc("## 진행 중\n- 무엇(…): 하는 중\n", T(10)));
    expect(again.summary).toEqual(first.summary);
    expect(asked).toHaveLength(1);

    // 문서가 바뀜 — 1분 안이면 상한에 걸려 지난 요약, 1분 지나면 새로
    const limited = await ask(r, doc("## 진행 중\n- 새 일\n", T(20)));
    expect(limited.summary).toEqual(first.summary);
    expect(asked).toHaveLength(1);
    sumNow += ASSIST_GAP_MS;
    answer = () => "- 새 일을 시작했다";
    const fresh = await ask(r, doc("## 진행 중\n- 새 일\n", T(20)));
    expect(fresh.summary).toEqual({ lines: ["새 일을 시작했다"], source: "haiku", at: new Date(sumNow).toISOString() });
    expect(repo.getCcStatusSummary("mbp", "/p/momo/CURRENT.md")).toMatchObject({ mtime: T(20), lines: ["새 일을 시작했다"] });
  });

  it("haiku 가 늦으면 기다리지 않고(statusWaitMs) 지난 요약 또는 null, 만든 것은 저장해 다음에 준다", async () => {
    const r = await relay();
    let release!: () => void;
    const gate = new Promise<void>((res) => (release = res));
    answer = async () => {
      await gate;
      return "- 늦게 온 요약";
    };
    const slow = await ask(r, doc("## 진행 중\n- 일\n", T(30)));
    expect(slow.summary).toBeNull();
    release();
    await until(() => !!repo.getCcStatusSummary("mbp", "/p/momo/CURRENT.md"));
    const next = await ask(r, doc("## 진행 중\n- 일\n", T(30)));
    expect(next.summary).toMatchObject({ lines: ["늦게 온 요약"], source: "haiku" });
    expect(asked).toHaveLength(1);
  });
});
