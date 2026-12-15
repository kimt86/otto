// 폰 공유(O-60): 몸 읽기·대화 열기·보고 턴·토큰, 보고 푸시가 그 대화를 연다, reach_read 출력 읽기. 시험 링크는 가짜.
import { describe, expect, it } from "vitest";
import { openDb } from "../db/db.ts";
import { Repo, type Thread } from "../db/repo.ts";
import { EventBus } from "../events/bus.ts";
import { NotifyToken } from "../phone-notify/store.ts";
import type { AsideChat } from "../tasks/service.ts";
import { asideReadTools } from "./aside-read.ts";
import { reachText, reachTools } from "./reach.ts";
import { shareIngestRoutes, type VideoRequester } from "./routes.ts";
import { parseShare, ShareService, sharePrompt, shareTitle } from "./service.ts";

function setup(withRuntime = true) {
  const repo = new Repo(openDb(":memory:"));
  const bus = new EventBus(repo);
  const sent: { thread: Thread; prompt: string; o: unknown }[] = [];
  const svc = new ShareService(repo, bus, () => (withRuntime ? { send: (thread, prompt, o) => sent.push({ thread, prompt, o }) } : null));
  const token = new NotifyToken(repo);
  const logs: string[] = [];
  return { repo, bus, svc, token, sent, logs, app: shareIngestRoutes(svc, token, (m) => logs.push(m)) };
}

const post = (s: ReturnType<typeof setup>, body: unknown, tok?: string) =>
  s.app.request("/ingest/share", { method: "POST", headers: { "content-type": "application/json", ...(tok ? { authorization: `Bearer ${tok}` } : {}) }, body: JSON.stringify(body) });

describe("공유 몸 읽기", () => {
  it("url 이 없으면 글에서 첫 주소를 찾고, 둘 다 비면 오류", () => {
    expect(parseShare({ text: "이거 봐 https://example.com/a?b=1 재밌네" })).toEqual({ url: "https://example.com/a?b=1", text: "이거 봐 https://example.com/a?b=1 재밌네" });
    expect(parseShare({ url: "https://example.com/x" })).toEqual({ url: "https://example.com/x", text: "" });
    expect(parseShare({ text: "메모만" })).toEqual({ url: null, text: "메모만" });
    expect(() => parseShare({})).toThrow();
    expect(() => parseShare({ url: "javascript:alert(1)" })).toThrow();
    expect(() => parseShare([])).toThrow();
  });

  it("대화 이름은 「공유 · 도메인」, 지시에 링크와 읽기 순서가 든다", () => {
    expect(shareTitle({ url: "https://www.example.com/a", text: "" })).toBe("공유 · example.com");
    expect(shareTitle({ url: null, text: "긴 글  여러 줄\n둘째" })).toBe("공유 · 긴 글 여러 줄 둘째");
    const p = sharePrompt({ url: "https://example.com/a", text: "" });
    expect(p).toContain("링크: https://example.com/a");
    expect(p).toContain("WebFetch");
    expect(p).toContain("reach_read");
  });
});

describe("공유 입구", () => {
  it("토큰이 없거나 틀리면 401, 맞으면 새 대화 + 사용자 말 + 보고 턴(openThread)", async () => {
    const s = setup();
    expect((await post(s, { url: "https://example.com/a" })).status).toBe(401);
    const tok = s.token.issue();
    expect((await post(s, { url: "https://example.com/a" }, "nope")).status).toBe(401);
    const r = await post(s, { url: "https://example.com/a" }, tok);
    expect(r.status).toBe(201);
    const { threadId, started } = (await r.json()) as { threadId: string; started: boolean };
    expect(started).toBe(true);
    expect(s.repo.getThread(threadId)?.title).toBe("공유 · example.com");
    const msgs = s.repo.listMessages(threadId);
    expect(msgs).toHaveLength(1);
    expect(msgs[0]).toMatchObject({ role: "user", content: "https://example.com/a" });
    expect(s.sent).toHaveLength(1);
    expect(s.sent[0]!.o).toEqual({ kind: "report", openThread: true });
    expect(s.logs.at(-1)).toContain("공유 받음");
  });

  it("빈 몸은 400, OTTO 가 꺼져 있으면 대화만 열고 started false", async () => {
    const s = setup(false);
    const tok = s.token.issue();
    expect((await post(s, {}, tok)).status).toBe(400);
    const r = (await (await post(s, { text: "메모만" }, tok)).json()) as { started: boolean };
    expect(r.started).toBe(false);
    expect(s.sent).toHaveLength(0);
  });
});

describe("reach_read", () => {
  it("성공 JSON → 제목·본문 글, 실패 JSON → 오류 코드와 안내", () => {
    const ok = reachText(JSON.stringify({ ok: true, channel: "web", backend: "jina", items: [{ title: "가짜 제목", url: "https://example.com", author: null, published_at: null, text: "가짜 본문" }] }));
    expect(ok.isError).toBeUndefined();
    expect(ok.content[0]!.text).toContain("제목: 가짜 제목");
    expect(ok.content[0]!.text).toContain("가짜 본문");
    const bad = reachText(JSON.stringify({ ok: false, error: { code: "NEED_LOGIN", message: "로그인 필요", hint: "사용자가 로그인" } }));
    expect(bad.isError).toBe(true);
    expect(bad.content[0]!.text).toContain("NEED_LOGIN");
    expect(reachText("not json").isError).toBe(true);
  });

  it("도구는 read 한 동작만 부르고 긴 본문은 자른다", async () => {
    const calls: string[][] = [];
    const [t] = reachTools("/bin/agent-reach", async (_b, args) => {
      calls.push(args);
      return JSON.stringify({ ok: true, channel: "x", backend: "b", items: [{ title: "t", text: "가".repeat(20_000) }] });
    });
    const r = await (t as unknown as { run: (a: { url: string }) => Promise<{ content: { text: string }[] }> }).run({ url: "https://example.com/p" });
    expect(calls).toEqual([["read", "https://example.com/p"]]);
    expect(r.content[0]!.text.length).toBeLessThan(12_100);
    expect(r.content[0]!.text).toContain("(잘림)");
  });
});

describe("aside_read", () => {
  const chat = (status: AsideChat["status"]): AsideChat => ({ id: "c1", asideId: null, account: null, source: "otto", title: "t", status, error: status === "failed" ? "막힘" : null, progress: null, projectId: null, turnAt: null, pinnedAt: null, createdAt: "", updatedAt: "" });
  const run = (t: unknown, url: string) => (t as { run: (a: { url: string }) => Promise<{ content: { text: string }[]; isError?: boolean }> }).run({ url });

  it("맡기고 조용히 두고, 끝나면 Aside 마지막 답을 돌려준다(읽기만 지시)", async () => {
    const said: string[] = [];
    const quiet: string[] = [];
    let polls = 0;
    const reader = {
      available: true,
      start: (text: string) => (said.push(text), chat("running")),
      chat: () => (++polls >= 2 ? chat("done") : chat("running")),
      messages: () => [
        { id: 1, chatId: "c1", role: "me" as const, kind: "say" as never, text: "x", createdAt: "" },
        { id: 2, chatId: "c1", role: "aside" as const, kind: "say" as never, text: "가짜 게시물 요약", createdAt: "" },
      ],
      quiet: (id: string) => quiet.push(id),
    };
    const [t] = asideReadTools(() => reader, { pollMs: 1 });
    const r = await run(t, "https://example.com/p/1");
    expect(r.isError).toBeUndefined();
    expect(r.content[0]!.text).toContain("가짜 게시물 요약");
    expect(quiet).toEqual(["c1"]);
    expect(said[0]).toContain("https://example.com/p/1");
    expect(said[0]).toContain("읽기만");
  });

  it("Aside 가 없거나 실패·시간 넘김이면 오류", async () => {
    const [none] = asideReadTools(() => null);
    expect((await run(none, "https://example.com")).isError).toBe(true);
    const failing = { available: true, start: () => chat("running"), chat: () => chat("failed"), messages: () => [], quiet: () => {} };
    const [f] = asideReadTools(() => failing, { pollMs: 1 });
    expect((await run(f, "https://example.com")).content[0]!.text).toContain("막힘");
    const slow = { ...failing, chat: () => chat("running") };
    const [s] = asideReadTools(() => slow, { pollMs: 1, waitMs: 5 });
    expect((await run(s, "https://example.com")).isError).toBe(true);
  });
});

describe("영상 공유 입구", () => {
  it("토큰 확인 → 글에서 링크를 찾아 requestUrl(auto, phone), 결과별 상태 코드", async () => {
    const repo = new Repo(openDb(":memory:"));
    const token = new NotifyToken(repo);
    const tok = token.issue();
    const calls: unknown[][] = [];
    let answer: ReturnType<VideoRequester["requestUrl"]> = { ok: true, job: { title: "가짜 영상" } };
    const svc = new ShareService(repo, new EventBus(repo), () => null);
    const app = shareIngestRoutes(svc, token, () => {}, () => ({ requestUrl: (...a: unknown[]) => (calls.push(a), answer) }) as VideoRequester);
    const send = (body: unknown, t?: string) => app.request("/ingest/video", { method: "POST", headers: { "content-type": "application/json", ...(t ? { authorization: `Bearer ${t}` } : {}) }, body: JSON.stringify(body) });
    expect((await send({ text: "https://example.com/v/1" })).status).toBe(401);
    const r = await send({ text: "봐 https://example.com/v/1" }, tok);
    expect(r.status).toBe(202);
    expect(calls[0]).toEqual(["https://example.com/v/1", "auto", "phone"]);
    expect((await send({ text: "링크 없음" }, tok)).status).toBe(400);
    answer = { ok: false, error: "has_post" };
    expect((await send({ text: "https://example.com/v/1" }, tok)).status).toBe(409);
  });
});
