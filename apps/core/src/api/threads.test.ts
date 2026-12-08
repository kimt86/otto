// 여러 대화(모모 api/threads.test.ts)(2026-10-27, research/2026-10-27-사이드바-대화/기준.md K4·K5): 목록(기본 대화 맨 앞)·이름 바꾸기·지우기(목록에서 빼기).
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { openDb } from "../db/db.ts";
import { Repo } from "../db/repo.ts";
import { EventBus } from "../events/bus.ts";
import { OttoLine } from "../otto/line.ts";
import { chatRoutes } from "./chat.ts";

let repo: Repo;
let bus: EventBus;
let line: OttoLine;
let busy: Set<string>;
let closed: string[];

beforeEach(() => {
  const dir = mkdtempSync(path.join(tmpdir(), "otto-threads-"));
  repo = new Repo(openDb(path.join(dir, "otto.db")));
  bus = new EventBus(repo);
  line = new OttoLine({ repo, bus, ask: null, promptHash: "h", backupDir: path.join(dir, "backups") });
  busy = new Set();
  closed = [];
});

const routes = () =>
  chatRoutes(repo, bus, { isBusy: (id: string) => busy.has(id), closeThread: (id: string) => void closed.push(id) } as never, line.threadId);
const post = (p: string, body?: unknown) =>
  routes().request(p, { method: "POST", headers: { "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) });
const list = async () => (await (await routes().request("/threads")).json()) as { id: string; title: string; main: boolean }[];

describe("여러 대화", () => {
  it("목록: 기본 대화가 맨 앞(main:true), 새 대화는 그 뒤 최근 것부터", async () => {
    const tick = () => new Promise((r) => setTimeout(r, 5));
    const a = (await (await post("/threads")).json()) as { id: string };
    await tick();
    repo.addMessage({ threadId: a.id, role: "user", content: "x", status: "complete", model: null, meta: null });
    await tick();
    const b = (await (await post("/threads")).json()) as { id: string };
    await tick();
    // 기본 대화에 더 늦은 메시지가 와도 맨 앞은 기본 대화
    repo.addMessage({ threadId: line.threadId, role: "assistant", content: "보고", status: "complete", model: null, meta: null });
    const l = await list();
    expect(l.map((t) => t.id)).toEqual([line.threadId, b.id, a.id]);
    expect(l.map((t) => t.main)).toEqual([true, false, false]);
  });

  it("이름 바꾸기: 제목이 바뀌고 감사 로그·이벤트", async () => {
    const events: string[] = [];
    bus.subscribe((e) => void events.push(e.type));
    const t = repo.createThread();
    expect((await post(`/threads/${t.id}/title`, { title: "  여행 계획  " })).status).toBe(200);
    expect(repo.getThread(t.id)!.title).toBe("여행 계획");
    expect(repo.listAudit(5).some((a) => a.action === "chat.thread.renamed" && a.target === t.id)).toBe(true);
    expect(events).toContain("chat.thread_updated");
    expect((await post(`/threads/${t.id}/title`, { title: " " })).status).toBe(400);
    expect((await post(`/threads/nope/title`, { title: "x" })).status).toBe(404);
  });

  it("지우기: 목록에서 빠지고 원문은 남는다(archived), 감사 로그, 열린 세션 닫기. 기본 대화·답하는 중은 409", async () => {
    const t = repo.createThread("지울 것");
    repo.addMessage({ threadId: t.id, role: "user", content: "남는 글", status: "complete", model: null, meta: null });
    busy.add(t.id);
    expect((await post(`/threads/${t.id}/archive`)).status).toBe(409);
    busy.delete(t.id);
    expect((await post(`/threads/${t.id}/archive`)).status).toBe(200);
    expect((await list()).map((x) => x.id)).not.toContain(t.id);
    expect(repo.listMessages(t.id).map((m) => m.content)).toEqual(["남는 글"]);
    expect(closed).toEqual([t.id]);
    expect(repo.listAudit(5).some((a) => a.action === "chat.thread.archived" && a.target === t.id)).toBe(true);
    const main = await post(`/threads/${line.threadId}/archive`);
    expect(main.status).toBe(409);
    expect((await list()).map((x) => x.id)).toContain(line.threadId);
    // 지운 대화는 열지도 쓰지도 못한다(다른 기기에 열려 있던 화면 — 리뷰 3)
    expect((await routes().request(`/threads/${t.id}`)).status).toBe(404);
    expect((await post(`/threads/${t.id}/messages`, { text: "x" })).status).toBe(404);
    expect((await post(`/threads/${t.id}/title`, { title: "x" })).status).toBe(404);
  });

  it("기본 대화 이름은 바꿀 수 없다(409)", async () => {
    expect((await post(`/threads/${line.threadId}/title`, { title: "다른 이름" })).status).toBe(409);
    expect(repo.getThread(line.threadId)!.title).toBe("OTTO");
  });

  it("지난 대화 원문 찾기·그날 원문(null)은 지우지 않은 모든 대화에서 — 지운 대화는 뺀다", () => {
    const side = repo.createThread("따로");
    const gone = repo.createThread("지움");
    repo.addMessage({ threadId: line.threadId, role: "user", content: "제주 여행 기본", status: "complete", model: null, meta: null });
    repo.addMessage({ threadId: side.id, role: "user", content: "제주 여행 따로", status: "complete", model: null, meta: null });
    repo.addMessage({ threadId: gone.id, role: "user", content: "제주 여행 지움", status: "complete", model: null, meta: null });
    repo.archiveThread(gone.id);
    expect(repo.messagesMatching(null, ["제주"]).map((m) => m.content).sort()).toEqual(["제주 여행 기본", "제주 여행 따로"]);
    expect(repo.messagesMatching(side.id, ["제주"]).map((m) => m.content)).toEqual(["제주 여행 따로"]);
    expect(repo.messagesSince(null, null).map((m) => m.content)).toEqual(["제주 여행 기본", "제주 여행 따로"]);
    expect(repo.lastMessageAt(null)).toBe(repo.listMessages(side.id)[0]!.createdAt);
  });
});

describe("「이걸로 대화」(모모 2026-10-27 K4)", () => {
  it("소식의 보고에서 새 대화: 보고가 첫 메시지(meta.fromReport), 이름은 보고 첫 줄(꾸밈·단계 줄 뺌), 감사 로그", async () => {
    const rep = repo.addMessage({ threadId: line.threadId, role: "assistant", content: "**단계: 작은 일**\n\n## soom 세션이 질문 2개를 남겼어요\n- 질문 7", status: "complete", model: "m", meta: { report: true } });
    const res = await post("/threads", { fromMessage: rep.id });
    expect(res.status).toBe(201);
    const t = (await res.json()) as { id: string; title: string };
    expect(t.title).toBe("soom 세션이 질문 2개를 남겼어요");
    const ms = repo.listMessages(t.id);
    expect(ms).toHaveLength(1);
    expect(ms[0]).toMatchObject({ role: "assistant", content: rep.content, meta: { fromReport: { threadId: line.threadId, messageId: rep.id } } });
    expect(repo.listAudit().find((a) => a.action === "chat.thread.from_report")).toMatchObject({ actor: "me", target: t.id });
    // 소식 줄은 그대로
    expect(repo.listMessages(line.threadId)).toHaveLength(1);
  });

  it("모르는 메시지·소식 줄이 아닌 메시지·사용자의 말이면 404 이고 대화를 만들지 않는다. 몸통이 없으면 빈 새 대화", async () => {
    const other = repo.createThread("다른");
    const notMain = repo.addMessage({ threadId: other.id, role: "assistant", content: "x", status: "complete", model: null, meta: null });
    const mine = repo.addMessage({ threadId: line.threadId, role: "user", content: "내 말", status: "complete", model: null, meta: null });
    const before = (await list()).length;
    for (const id of ["nope", notMain.id, mine.id]) expect((await post("/threads", { fromMessage: id })).status).toBe(404);
    expect((await list()).length).toBe(before);
    const empty = (await (await post("/threads")).json()) as { id: string; title: string };
    expect(empty.title).toBe("");
    expect(repo.listMessages(empty.id)).toHaveLength(0);
  });
});
