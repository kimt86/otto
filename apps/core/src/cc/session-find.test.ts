// 세션 바꾸기(2026-12-10 「다른 프로젝트 세션으로 바로 이동」): GET /cc/sessions/recent(최근 목록·전체 찾기) · GET /cc/sessions/:host/:id(세션 하나).
// 진짜 relay 는 쓰지 않는다 — 세션은 DB 에 바로 넣는다.
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { CcPolicyFile, type CcSession } from "@otto/connector-claude-code";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ApprovalService } from "../approvals/service.ts";
import { ccRoutes } from "../api/cc.ts";
import { openDb } from "../db/db.ts";
import { Repo } from "../db/repo.ts";
import { EventBus } from "../events/bus.ts";
import { PolicyFile } from "../policy/policy.ts";
import { RelayHub } from "./hub.ts";
import { CcService } from "./service.ts";

const id = (n: number) => `${String(n).padStart(8, "0")}-1c2d-4e5f-8a9b-0c1d2e3f4a5b`;
const ago = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();

const session = (n: number, o: Partial<CcSession> = {}): CcSession => ({
  host: "mbp",
  sessionId: id(n),
  pane: "w1:p1",
  tabId: null,
  title: "",
  cwd: "/p/otto",
  state: "waiting_input",
  stateAt: ago(0),
  lastPrompt: null,
  lastPromptAt: null,
  lastMessage: null,
  lastMessageAt: null,
  lastError: null,
  viaHerdr: true,
  startedAt: ago(0),
  updatedAt: ago(0),
  endedAt: null,
  ...o,
});

let dir: string;
let repo: Repo;
let routes: ReturnType<typeof ccRoutes>;

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "otto-session-find-"));
  writeFileSync(path.join(dir, "policy.yaml"), "auto_approve: []\n");
  writeFileSync(path.join(dir, "cc.yaml"), "auto_allow:\n  tools: [Read]\n");
  repo = new Repo(openDb(":memory:"));
  const bus = new EventBus(repo);
  const hub = new RelayHub(repo, () => {});
  const approvals = new ApprovalService({ repo, bus, policy: new PolicyFile(path.join(dir, "policy.yaml")) });
  const cc = new CcService({ repo, bus, hub, approvals, policy: new CcPolicyFile(path.join(dir, "cc.yaml")) });
  routes = ccRoutes({ repo, bus, cc, hub });
  repo.putCcSession(session(1, { name: "기록 화면 시안", updatedAt: ago(0.1) }));
  repo.putCcSession(session(2, { state: "ended", endedAt: ago(3), updatedAt: ago(3), cwd: "/p/run-crew", lastPrompt: "신청 폼 고쳐 줘" }));
  repo.putCcSession(session(3, { state: "ended", endedAt: ago(30), updatedAt: ago(30), cwd: "/p/run-crew", name: "옛 사진첩 50%" }));
  repo.putCcSession(session(4, { state: "ended", endedAt: ago(2), updatedAt: ago(2), name: "숨긴 세션" }));
  repo.hideCcSession("mbp", id(4));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

type Body = { sessions: { sessionId: string; hostConnected: boolean }[] };
const get = async (q: string) => (await (await routes.request(`/cc/sessions/recent${q}`)).json()) as Body;
const ids = (b: Body) => b.sessions.map((s) => s.sessionId);

describe("GET /cc/sessions/recent", () => {
  it("q 가 없으면 끝나지 않은 것 + 7일 안에 바뀐 것(숨긴 것 빼고), 최근 것부터", async () => {
    expect(ids(await get(""))).toEqual([id(1), id(2)]);
    expect(ids(await get("?days=60"))).toEqual([id(1), id(2), id(3)]);
    expect(ids(await get("?limit=1"))).toEqual([id(1)]);
    expect((await get("")).sessions[0]).toHaveProperty("hostConnected", false);
  });
  it("q 는 오래된 것·숨긴 것까지 전체에서 — 이름·폴더·마지막 요청·세션 ID, 영문 대소문자 무시, % 는 글자 그대로", async () => {
    expect(ids(await get("?q=RUN-CREW"))).toEqual([id(2), id(3)]);
    expect(ids(await get(`?q=${encodeURIComponent("신청 폼")}`))).toEqual([id(2)]);
    expect(ids(await get(`?q=${encodeURIComponent("숨긴")}`))).toEqual([id(4)]);
    expect(ids(await get("?q=00000003"))).toEqual([id(3)]);
    expect(ids(await get("?q=%25"))).toEqual([id(3)]);
    expect(ids(await get("?q=nothing-here"))).toEqual([]);
  });
});

describe("GET /cc/sessions/:host/:sessionId", () => {
  it("목록에 없는 오래된 세션도 한 줄 모양으로, 없으면 404 · 모양이 틀린 ID 는 400", async () => {
    const r = await routes.request(`/cc/sessions/mbp/${id(3)}`);
    expect(r.status).toBe(200);
    expect(((await r.json()) as { session: { name: string; hostConnected: boolean } }).session).toMatchObject({ name: "옛 사진첩 50%", hostConnected: false });
    expect((await routes.request(`/cc/sessions/mbp/${id(9)}`)).status).toBe(404);
    expect((await routes.request("/cc/sessions/mbp/nope")).status).toBe(400);
  });
});
