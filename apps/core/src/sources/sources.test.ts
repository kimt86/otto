// 자료(O-71): 글 나누기·낱말 색인, 넣기(멱등·닫기·사라짐), 모으기(종류별·커서·보관함 안 읽음), 찾기(낱말·벡터·RRF·거르기), 도구, 공유 본문.
// 시험 자료는 모두 지어낸 것(실제 개인 자료 없음). 벡터는 가짜 임베딩(글자 두 개씩 해시) — 모델 품질이 아니라 길을 본다.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { openDb } from "../db/db.ts";
import { collectOnce } from "./collect.ts";
import type { Embedder } from "./embed.ts";
import { splitVectors } from "./embed.ts";
import { Ingestor } from "./ingest.ts";
import { rrf, SourceSearch } from "./search.ts";
import { extractArticle, fetchArticle, privateHost, ShareBodySink } from "./share-body.ts";
import { SourceStore } from "./store.ts";
import { chunkText, indexTerms, matchQuery } from "./text.ts";
import { formatHits, sourcesMcpTool, sourceTools } from "./tools.ts";
import { FakeEmbedder } from "./fake-embed.ts";
import { ModelError } from "../agent/ask.ts";
import { parseLines, SubscriptionContextWriter } from "./context.ts";
import { zonedMs } from "@otto/shared/tz";

const T = "2030-01-01T00:00:00.000Z";
const mk = () => new SourceStore(openDb(":memory:"));

describe("글 나누기·낱말 색인", () => {
  it("한글은 두 글자씩 겹쳐, 영문은 소문자 낱말로. 질문은 조사를 떼고 구절로", () => {
    expect(indexTerms("바른치과 예약 OTTO-앱")).toBe("바른 른치 치과 예약 otto 앱");
    expect(matchQuery("치과 예약 언제였지?")).toBe('"치과" OR "예약"');
    // 조사 떼기(facts.ts stem)가 「과」도 떼므로 「바른치과에서」 → 「바른치」 — 구절 "바른 른치" 는 「바른치과」 글에도 맞는다
    expect(matchQuery("바른치과에서")).toBe('"바른 른치"');
    expect(matchQuery("가짜산")).toBe('"가짜 짜산"');
    expect(matchQuery("뭐야?")).toBeNull();
  });
  it("조각은 줄 경계에서 크기 안팎으로, 아주 긴 줄은 문장·글자로", () => {
    const lines = Array.from({ length: 40 }, (_, i) => `${i}번째 줄 ${"가".repeat(40)}`);
    const parts = chunkText(lines.join("\n"), 300);
    expect(parts.length).toBeGreaterThan(5);
    expect(parts.every((p) => p.length <= 300)).toBe(true);
    expect(parts.join("\n")).toBe(lines.join("\n"));
    expect(chunkText("나".repeat(2500), 700).every((p) => p.length <= 1000)).toBe(true);
    expect(chunkText("  ")).toEqual([]);
  });
});

describe("넣기", () => {
  it("같은 ref·글은 한 번만, 글이 바뀌면 새 줄 + 옛 줄 superseded(조각 걷음), gone 은 조각만 걷고 글은 남긴다", () => {
    const s = mk();
    const a = s.put({ kind: "diary", ref: "rec_diary:1", title: "치과", capturedAt: "2030-01-01", text: "치과에 갔다" });
    expect(a.created).toBe(true);
    expect(s.put({ kind: "diary", ref: "rec_diary:1", title: "치과", capturedAt: "2030-01-01", text: "치과에 갔다" })).toEqual({ id: a.id, created: false });
    expect(s.index(s.pending()[0]!)).toBe(1);
    const b = s.put({ kind: "diary", ref: "rec_diary:1", title: "치과", capturedAt: "2030-01-01", text: "치과에 갔다. 사랑니를 뺐다" });
    expect(s.get(a.id)).toMatchObject({ status: "superseded" });
    expect(s.chunksOf(a.id)).toEqual([]);
    s.index(s.get(b.id)!);
    s.markGone(b.id);
    expect(s.get(b.id)).toMatchObject({ status: "gone", text: "치과에 갔다. 사랑니를 뺐다" });
    expect(s.db.prepare("SELECT count(*) AS n FROM chunks_fts WHERE chunks_fts MATCH '치과'").get()).toEqual({ n: 0 });
  });
});

/** 지어낸 원래 표 줄들 */
function seed(s: SourceStore, videoDir: string) {
  const db = s.db;
  db.prepare("INSERT INTO rec_diary (id, date, title, body_md, people, tags, created_at, updated_at) VALUES (1, '2030-01-02', '바다 산책', '가짜 바닷가를 걸었다. 조개를 주웠다', '[\"가짜 친구\"]', '[]', ?, ?)").run(T, T);
  db.prepare("INSERT INTO rec_memo (id, title, body_md, created_at, updated_at) VALUES (1, '가짜 비밀번호 힌트', '힌트는 고양이', ?, ?)").run(T, T);
  db.prepare("INSERT INTO rec_reading (id, title, author, note, created_at, updated_at) VALUES (1, '가짜 소설', '가짜 작가', '결말이 슬펐다', ?, ?)").run(T, T);
  db.prepare("INSERT INTO phone_notifications (id, app, title, subtitle, body, received_at, source, hash, created_at) VALUES (1, '가짜톡', '친구', '', '내일 점심 같이 먹자', ?, 'iphone', 'h1', ?), (2, '가짜은행', '', '', '인증번호 [123456] 를 입력하세요', ?, 'iphone', 'h2', ?)").run(T, T, T, T);
  db.prepare("INSERT INTO listen_conversations (id, device_id, started_at, ended_at, status, decision, closed_at) VALUES (1, 'd', ?, ?, 'closed', 'keep', ?), (2, 'd', ?, ?, 'closed', 'discard', ?), (3, 'd', ?, ?, 'open', NULL, NULL)").run(T, T, T, T, T, T, T, T);
  const seg = db.prepare("INSERT INTO listen_segments (conversation_id, start_at, end_at, text, speaker) VALUES (?, ?, ?, ?, ?)");
  seg.run(1, T, T, "다음 주 화요일에 가짜 프로젝트 발표하자", "1");
  seg.run(2, T, T, "텔레비전 소리", null);
  seg.run(3, T, T, "아직 이어지는 대화", "1");
  db.prepare("INSERT INTO listen_talk_summaries (first_conversation_id, last_conversation_id, started_at, ended_at, summary, model, created_at, updated_at, insights) VALUES (1, 1, ?, ?, '발표 날짜를 정했다', 'm', ?, ?, ?)").run(T, T, T, T, JSON.stringify({ points: [{ text: "화요일 발표" }], todos: [{ text: "슬라이드 만들기" }] }));
  db.prepare("INSERT INTO custom_apps (id, name, spec_json, created_at, updated_at) VALUES (1, '회의록', ?, ?, ?)").run(JSON.stringify({ cols: [{ key: "date", header: "날짜" }, { key: "title", header: "제목" }, { key: "decision", header: "결정사항" }] }), T, T);
  db.prepare("INSERT INTO custom_rows (id, app_id, date, data_json, created_at, updated_at) VALUES (1, 1, '2030-01-03', ?, ?, ?)").run(JSON.stringify({ title: "가짜 주간 회의", decision: "예산은 다음 달에 확정" }), T, T);
  db.prepare("INSERT INTO threads (id, title, created_at, updated_at, sdk_session_id) VALUES ('main', '', ?, ?, 's'), ('gone', '', ?, ?, 's2')").run(T, T, T, T);
  db.prepare("INSERT INTO messages (id, thread_id, role, content, status, created_at) VALUES ('m1', 'main', 'user', '가짜 치과 예약 잡아줘', 'complete', ?), ('m2', 'main', 'assistant', 'SILENT', 'complete', ?), ('m3', 'gone', 'user', '지운 대화의 말', 'complete', ?)").run(T, T, T);
  db.prepare("UPDATE threads SET archived = 1 WHERE id = 'gone'").run();
  db.prepare("INSERT INTO vault_items (id, kind, title, ciphertext, iv, tag, key_version, created_at, updated_at) VALUES (1, 'password', '가짜 금고 항목', x'00', x'00', x'00', 1, ?, ?)").run(T, T);
  mkdirSync(path.join(videoDir, "가짜채널"), { recursive: true });
  writeFileSync(path.join(videoDir, "가짜채널", "2030-01-04_영상.md"), "---\ntitle: 가짜 영상 글\nurl: https://example.com/v\npublished: '2030-01-04'\n---\n\n# 가짜 영상 글\n\n고래가 노래하는 이유를 설명한다.\n");
}

describe("모으기", () => {
  it("종류마다 넣고(보관함·인증번호·discard·열린 대화·SILENT·지운 대화는 빼고) 다시 훑으면 0, 고치면 닫고 새로, 지우면 gone", () => {
    const s = mk();
    const vdir = mkdtempSync(path.join(tmpdir(), "otto-src-v-"));
    seed(s, vdir);
    const r = collectOnce(s, { videoDir: vdir });
    expect(r.added).toEqual({ heard: 1, talk: 1, meeting: 1, diary: 1, memo: 1, reading: 1, notification: 1, chat: 1, video: 1 });
    const all = s.db.prepare("SELECT kind, ref, title, text FROM sources ORDER BY id").all() as { kind: string; ref: string; title: string; text: string }[];
    expect(all.some((x) => x.text.includes("금고"))).toBe(false);
    expect(all.some((x) => x.text.includes("인증번호"))).toBe(false);
    expect(all.find((x) => x.kind === "heard")!.text).toContain("화자 1: 다음 주 화요일에 가짜 프로젝트 발표하자");
    expect(all.find((x) => x.kind === "talk")!.text).toContain("- 할 일: 슬라이드 만들기");
    expect(all.find((x) => x.kind === "meeting")).toMatchObject({ ref: "custom_rows:1", title: "가짜 주간 회의" });
    expect(all.find((x) => x.kind === "meeting")!.text).toContain("결정사항: 예산은 다음 달에 확정");
    expect(all.find((x) => x.kind === "video")).toMatchObject({ ref: "video:가짜채널/2030-01-04_영상.md", title: "가짜 영상 글" });
    expect(all.find((x) => x.kind === "diary")!.text).toContain("사람: 가짜 친구");
    expect(collectOnce(s, { videoDir: vdir }).added).toEqual({});

    // 고침 → 새 줄 + 옛 줄 닫힘
    s.db.prepare("UPDATE rec_diary SET body_md = '가짜 바닷가를 걸었다. 게를 봤다', updated_at = '2030-02-01T00:00:00.000Z' WHERE id = 1").run();
    expect(collectOnce(s, { videoDir: vdir }).added).toEqual({ diary: 1 });
    expect(s.db.prepare("SELECT status FROM sources WHERE ref = 'rec_diary:1' ORDER BY id").all().map((x) => (x as { status: string }).status)).toEqual(["superseded", "pending"]);
    // 지움 → gone(원래 표에서 사라진 기록·영상 파일·대화)
    s.db.prepare("DELETE FROM rec_memo WHERE id = 1").run();
    rmSync(path.join(vdir, "가짜채널", "2030-01-04_영상.md"));
    s.db.prepare("UPDATE threads SET archived = 1 WHERE id = 'main'").run();
    expect(collectOnce(s, { videoDir: vdir }).gone).toBe(3);
    // 들은 대화가 discard 로 바뀌면 gone, 보존 기한으로 줄이 지워진 대화는 그대로
    s.db.prepare("DELETE FROM listen_segments WHERE conversation_id = 1").run();
    s.db.prepare("UPDATE listen_conversations SET labeled_at = '2030-03-01T00:00:00.000Z' WHERE id = 1").run();
    collectOnce(s, { videoDir: vdir });
    expect(s.db.prepare("SELECT status FROM sources WHERE ref = 'listen_conversations:1'").get()).toEqual({ status: "pending" });
    s.db.prepare("UPDATE listen_conversations SET decision = 'discard', decided_at = '2030-03-02T00:00:00.000Z' WHERE id = 1").run();
    collectOnce(s, { videoDir: vdir });
    expect(s.db.prepare("SELECT status FROM sources WHERE ref = 'listen_conversations:1'").get()).toEqual({ status: "gone" });
  });
});

function corpus() {
  const s = mk();
  const add = (kind: "diary" | "video" | "heard" | "notification", ref: string, title: string, at: string, text: string) => s.put({ kind, ref, title, capturedAt: at, text });
  add("diary", "rec_diary:1", "치과", "2030-01-02", "바른치과에서 사랑니를 뺐다. 다음 예약은 2주 뒤");
  add("diary", "rec_diary:2", "등산", "2030-02-02", "가짜산 정상까지 올랐다. 다리가 아팠다");
  add("video", "video:a/b.md", "고래 노래", "2030-01-10", "고래는 짝을 찾으려고 노래한다");
  add("heard", "listen_conversations:9", "회의", "2030-03-01T01:00:00.000Z", "[10:00] 화자 1: 예산 회의는 금요일에 하자");
  add("notification", "phone_notifications:1", "가짜톡", "2030-03-02T01:00:00.000Z", "가짜톡\n치과 예약 안내 문자");
  return s;
}

describe("찾기", () => {
  it("낱말 찾기: 두 글자 한국어(치과), 조사 뗌, 거르기(종류·날짜)", async () => {
    const s = corpus();
    await new Ingestor({ store: s, embedder: () => null, collect: false }).run();
    const search = new SourceSearch(s, () => null);
    const r = await search.search("치과에서 뭐 했지", { mode: "keyword" });
    expect(r.hits.map((h) => h.ref)).toEqual(expect.arrayContaining(["rec_diary:1", "phone_notifications:1"]));
    expect(r.hits[0]!.snippet).toContain("치과");
    expect((await search.search("치과", { mode: "keyword", kinds: ["notification"] })).hits.map((h) => h.ref)).toEqual(["phone_notifications:1"]);
    expect((await search.search("치과", { mode: "keyword", from: "2030-03-01" })).hits.map((h) => h.ref)).toEqual(["phone_notifications:1"]);
    expect((await search.search("치과", { mode: "keyword", to: "2030-01-03" })).hits.map((h) => h.ref)).toEqual(["rec_diary:1"]);
    // 벡터 서버가 없으면 하이브리드는 낱말 찾기만 + 이유
    const h = await search.search("치과", {});
    expect(h.vectorError).toContain("임베딩");
    expect(h.hits.length).toBeGreaterThan(0);
  });

  it("하이브리드: 벡터를 만들고(모델별) 두 목록을 RRF 로 합친다. 같은 자료 조각은 하나로", async () => {
    const s = corpus();
    const e = new FakeEmbedder();
    const r = await new Ingestor({ store: s, embedder: () => e, collect: false }).run();
    expect(r.embedded).toBe(5);
    expect(s.stats().vecs).toEqual({ "fake-64": 5 });
    const search = new SourceSearch(s, () => e);
    const v = await search.search("고래 노래", { mode: "vector" });
    expect(v.hits[0]!.ref).toBe("video:a/b.md");
    const hy = await search.search("고래 노래", {});
    expect(hy.hits[0]).toMatchObject({ ref: "video:a/b.md", via: ["keyword", "vector"] });
    expect(new Set(hy.hits.map((x) => x.sourceId)).size).toBe(hy.hits.length);
    // 날짜 거르기는 벡터에도
    expect((await search.search("고래", { mode: "vector", from: "2030-02-01" })).hits.some((x) => x.ref === "video:a/b.md")).toBe(false);
  });

  it("RRF: 두 목록 모두 위에 있는 자료가 먼저, k=60", () => {
    const f = rrf([
      [{ sourceId: 1, chunkId: 10 }, { sourceId: 2, chunkId: 20 }, { sourceId: 1, chunkId: 11 }],
      [{ sourceId: 2, chunkId: 21 }, { sourceId: 3, chunkId: 30 }],
    ]);
    expect(f.get(2)!.score).toBeCloseTo(1 / 62 + 1 / 61);
    expect(f.get(1)).toEqual({ score: 1 / 61, chunkId: 10, via: [0] });
    expect([...f].sort((a, b) => b[1].score - a[1].score)[0]![0]).toBe(2);
  });

  it("임베딩 결과 나누기: 크기가 맞지 않으면 던진다", () => {
    const buf = Buffer.from(new Float32Array([1, 2, 3, 4]).buffer);
    expect(splitVectors(buf, 2, 2).map((v) => [...v])).toEqual([[1, 2], [3, 4]]);
    expect(() => splitVectors(buf, 3, 2)).toThrow();
  });
});

describe("도구", () => {
  it("sources_search: 인용 머리 [n] 종류 · 날짜 · 제목, 못 찾으면 그렇게. MCP 도 같은 찾기(읽기만)", async () => {
    const s = corpus();
    await new Ingestor({ store: s, embedder: () => null, collect: false }).run();
    const search = new SourceSearch(s, () => null);
    const [tool] = sourceTools(search);
    const out = await (tool as unknown as { run: (a: unknown) => Promise<{ content: { text: string }[] }> }).run({ query: "사랑니", to: "2030-01-02" });
    expect(out.content[0]!.text).toContain("[1] 일기 · 2030-01-02 · 치과");
    expect(out.content[0]!.text).toContain("낱말로만 찾음");
    expect(formatHits([], null)).toBe("(찾은 자료 없음)");
    const mcp = sourcesMcpTool(search);
    const r = await mcp.run({ query: "예산 회의", kinds: ["heard"] });
    expect(r.count).toBe(1);
    expect((r.data as { hits: { ref: string }[] }).hits[0]!.ref).toBe("listen_conversations:9");
    await expect(Promise.resolve().then(() => mcp.run({ query: "" }))).rejects.toThrow();
    await expect(Promise.resolve().then(() => mcp.run({ query: "x", from: "어제" }))).rejects.toThrow();
  });
});

describe("공유 본문", () => {
  it("HTML 에서 제목·본문만(스크립트·메뉴 빼고), 집 안 주소는 가져오지 않는다", async () => {
    const html = `<html><head><title>가짜 제목</title><meta property="og:title" content="가짜 기사 &amp; 제목"><script>var x=1</script></head><body><nav>메뉴</nav><article><h1>머리</h1><p>첫 문단입니다.</p><p>둘째&nbsp;문단</p></article><footer>꼬리</footer></body></html>`;
    expect(extractArticle(html)).toEqual({ title: "가짜 기사 & 제목", text: "머리\n첫 문단입니다.\n둘째 문단" });
    for (const u of ["http://localhost:8787/x", "http://127.0.0.1/", "http://192.168.0.2/", "http://mac.local/", "file:///etc/passwd", "http://[::1]/"]) expect(privateHost(u)).toBe(true);
    expect(privateHost("https://example.com/a")).toBe(false);
    let called = 0;
    const f = (async () => {
      called++;
      return new Response("x");
    }) as unknown as typeof fetch;
    expect(await fetchArticle("http://127.0.0.1:8787/", f)).toBeNull();
    expect(called).toBe(0);
  });

  it("공유 → 본문을 가져와 자료(kind share)로, 못 가져오면 공유한 글만. 넣은 뒤 한 차례 부른다", async () => {
    const s = mk();
    let runs = 0;
    const f = (async (u: string) =>
      String(u).includes("ok")
        ? new Response("<html><head><title>가짜 글</title></head><body><article><p>가짜 본문은 고래 이야기다.</p></article></body></html>", { headers: { "content-type": "text/html; charset=utf-8" } })
        : new Response("no", { status: 403 })) as unknown as typeof fetch;
    const sink = new ShareBodySink(s, () => runs++, () => {}, f);
    sink.received({ messageId: "m1", threadId: "main", url: "https://example.com/ok", text: "이거 봐", at: T });
    await sink.last;
    sink.received({ messageId: "m2", threadId: "main", url: "https://example.com/blocked", text: "", at: T });
    await sink.last;
    const rows = s.db.prepare("SELECT ref, title, url, text, meta FROM sources ORDER BY id").all() as { ref: string; title: string; url: string; text: string; meta: string }[];
    expect(rows.map((r) => [r.ref, r.title, r.text])).toEqual([
      ["share:m1", "가짜 글", "이거 봐\n\n가짜 본문은 고래 이야기다."],
      ["share:m2", "example.com", "https://example.com/blocked"],
    ]);
    expect(JSON.parse(rows[0]!.meta)).toEqual({ messageId: "m1", threadId: "main", fetched: true });
    expect(runs).toBe(2);
  });
});

describe("뜻 찾기 기다림", () => {
  it("waitMs 를 넘기면 낱말 찾기만 돌려주고 이유를 적는다", async () => {
    const s = corpus();
    await new Ingestor({ store: s, embedder: () => null, collect: false }).run();
    const slow: Embedder = { model: "slow", embed: () => new Promise((r) => setTimeout(() => r([new Float32Array(4)]), 200)) };
    const r = await new SourceSearch(s, () => slow).search("치과", { waitMs: 10 });
    expect(r.vectorError).toBe("임베딩 서버를 켜는 중");
    expect(r.hits.length).toBeGreaterThan(0);
  });
});

describe("맥락 줄(구독 길)", () => {
  const at = (hm: string) => zonedMs("2030-01-02", hm);
  async function ready() {
    const s = corpus();
    await new Ingestor({ store: s, embedder: () => null, collect: false }).run();
    return s;
  }
  it("조용한 시각에만, 대화가 바쁘면 멈추고, 답 줄을 규칙 줄 뒤에 붙인다(벡터는 다시 만들게 지움)", async () => {
    const s = await ready();
    const asked: string[] = [];
    let now = at("14:00");
    let busy = false;
    const w = new SubscriptionContextWriter({ ask: async (_sys, p) => (asked.push(p), JSON.stringify({ lines: ["가짜 맥락"] })), now: () => now, busy: () => busy });
    expect(await w.run(s, 100)).toBe(0);
    now = at("02:00");
    busy = true;
    expect(await w.run(s, 100)).toBe(0);
    busy = false;
    expect(await w.run(s, 100)).toBe(5);
    expect(asked).toHaveLength(5);
    expect(asked[0]).toContain("<document>");
    const c = s.db.prepare("SELECT context, context_by FROM chunks WHERE id = 1").get() as { context: string; context_by: string };
    expect(c.context_by).toBe("llm");
    expect(c.context.endsWith("\n가짜 맥락")).toBe(true);
    expect(await w.run(s, 100)).toBe(0);
  });
  it("한도면 풀리는 시각까지 쉬고, 모양이 틀린 답의 자료는 건너뛴다", async () => {
    const s = await ready();
    let calls = 0;
    let now = at("02:00");
    const w = new SubscriptionContextWriter({
      ask: async () => {
        calls++;
        if (calls === 1) throw new ModelError("You've hit your limit · resets 4am", true);
        return calls === 2 ? "모양 틀림" : JSON.stringify({ lines: ["맥락"] });
      },
      now: () => now,
    });
    expect(await w.run(s, 100)).toBe(0);
    now = at("03:00");
    expect(await w.run(s, 100)).toBe(0);
    expect(calls).toBe(1);
    now = at("04:01");
    expect(await w.run(s, 100)).toBe(4);
    expect(parseLines('{"lines":["a","b"]}', 2)).toEqual(["a", "b"]);
    expect(parseLines('{"lines":["a"]}', 2)).toBeNull();
  });
});
