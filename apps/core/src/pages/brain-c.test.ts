// 세컨드 브레인 3단계(O-74): 밤 점검(코드·모델 확인), 안 붙은 자료 묶기 → 새 쪽 제안, 기록 앱 쪽 낱말(붙이기 recall),
// 합치기 + 되돌리기 왕복, 지표, 사실 → 근거 자료, 아침 브리핑 한 줄, 밤 차례에 끼운 것.
// 시험 자료는 모두 지어낸 것(실제 개인 자료 없음). 모델은 가짜 ask, 벡터는 가짜 임베딩.
import { zonedMs } from "@otto/shared/tz";
import type { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { openDb } from "../db/db.ts";
import { pagesRules } from "../rhythm/briefing.ts";
import { collectOnce } from "../sources/collect.ts";
import { FakeEmbedder } from "../sources/fake-embed.ts";
import { QuietGate } from "../sources/gate.ts";
import { SourceStore } from "../sources/store.ts";
import { Attacher } from "./attach.ts";
import { clusterVectors, parseCluster, proposeFromClusters, ruleTitle } from "./cluster.ts";
import { linkFacts } from "./fact-links.ts";
import { duplicateSignal, Linter, parseLint, PAST_MAX } from "./lint.ts";
import { merges, MergeError, undoMerge } from "./merge.ts";
import { computeMetrics, snapshotMetrics } from "./metrics.ts";
import { seedPages } from "./seed.ts";
import { PagesService, type NoteMeta } from "./service.ts";
import { PageStore } from "./store.ts";

const T = "2030-01-01T00:00:00.000Z";
const NOW = Date.parse("2030-03-01T12:00:00Z");

function world(): { db: DatabaseSync; pages: PageStore; sources: SourceStore } {
  const db = openDb(":memory:");
  const pages = new PageStore(db, () => NOW);
  const sources = new SourceStore(db, () => NOW);
  db.prepare("INSERT INTO projects (id, name, kind, summary, created_by, created_at) VALUES ('p1', '별빛앱', 'workspace', '별 보는 앱', 'auto', ?), ('p2', 'starlight', 'workspace', '별 보는 앱 영어 이름', 'auto', ?), ('p3', 'orbit', 'workspace', NULL, 'auto', ?), ('p4', 'orbit-plugin', 'workspace', NULL, 'auto', ?)").run(T, T, T, T);
  db.prepare("INSERT INTO rec_workout (id, date, kind, title, distance_m, duration_s, metrics_json, created_at, updated_at) VALUES (1, '2030-02-25', 'run', '', 5000, 1800, '{}', ?, ?), (2, '2030-02-27', 'body', '', NULL, NULL, '{}', ?, ?)").run(T, T, T, T);
  db.prepare("INSERT INTO rec_reading (id, title, author, status, created_at, updated_at) VALUES (1, '가짜의 행진', '아무개 작가', 'reading', ?, ?)").run(T, T);
  db.prepare("INSERT INTO rec_ledger (date, amount, kind, category, memo, created_at, updated_at) VALUES ('2030-02-28', 12000, 'expense', '식비', '김밥', ?, ?), ('2030-02-28', 3000, 'expense', '교통', '버스', ?, ?), ('2030-02-28', 50000, 'income', '용돈', '', ?, ?)").run(T, T, T, T, T, T);
  db.prepare("INSERT INTO rec_diary (id, date, title, body_md, created_at, updated_at) VALUES (1, '2030-02-20', '테니스 레슨', '아침에 테니스 레슨을 받았다. 서브가 안 된다.', ?, ?), (2, '2030-02-21', '책', '《가짜의 행진》이 도착해서 읽기 시작했다.', ?, ?), (3, '2030-02-22', '공부', '머신러닝 강의를 들었다.', ?, ?)").run(T, T, T, T, T, T);
  collectOnce(sources);
  for (const s of sources.pending()) sources.index(s);
  return { db, pages, sources };
}

const idOf = (db: DatabaseSync, ref: string) => (db.prepare("SELECT id FROM sources WHERE ref = ?").get(ref) as { id: number }).id;

describe("기록 앱 쪽 낱말(붙이기 recall)", () => {
  it("독서 기록은 독서 쪽에 늘, 일기에 종목·책 제목이 나오면 강함, 영상 글은 후보만, 「머신러닝」은 운동 아님", async () => {
    const { db, pages, sources } = world();
    seedPages(pages, { backfill: false });
    const at = new Attacher({ pages, sources });
    const reading = pages.bySeed("record:reading")!;
    const workout = pages.bySeed("record:workout")!;
    const book = sources.get(idOf(db, "rec_reading:1"))!;
    const tennis = sources.get(idOf(db, "rec_diary:1"))!;
    const diaryBook = sources.get(idOf(db, "rec_diary:2"))!;
    const ml = sources.get(idOf(db, "rec_diary:3"))!;
    const r = await at.decide([book, tennis, diaryBook, ml], null);
    expect(r.decisions.map((d) => d.pages)).toEqual([[reading.id], [workout.id], [reading.id], []]);
    const vid = sources.put({ kind: "video", ref: "video:x/1.md", title: "테니스 라켓 고르기", capturedAt: T, text: "테니스 라켓 리뷰" });
    sources.index(sources.get(vid.id)!);
    const c = await at.candidates(sources.get(vid.id)!);
    expect(c.find((x) => x.id === workout.id)).toMatchObject({ strong: false });
  });

  it("지난 독서·일기·메모를 한 번 더(규칙) — 두 번째는 0", () => {
    const w = world();
    const { svc } = svcOf(w);
    svc.seedOnce();
    expect(svc.hintBackfillOnce()).toBe(3);
    expect(svc.hintBackfillOnce()).toBe(0);
    expect(w.pages.pending(w.pages.bySeed("record:workout")!.id).map((a) => a.sourceId)).toEqual([idOf(w.db, "rec_diary:1")]);
  });
});

describe("밤 점검", () => {
  it("코드: 겹침(별칭·이름 품음)·빈 쪽·끊긴 잇기(합쳐진 쪽은 고침)·사라진 근거·「이전엔」 쌓임·오래된 쪽", async () => {
    const { db, pages, sources } = world();
    seedPages(pages, { backfill: false });
    const app = pages.byName("별빛앱")!;
    const en = pages.byName("starlight")!;
    pages.addAlias(en.id, "별빛앱");
    const orbit = pages.byName("orbit")!;
    const plug = pages.byName("orbit-plugin")!;
    // 끊긴 잇기: 합쳐진 쪽을 가리킴 → 합친 쪽으로 고침
    const gone = pages.create({ kind: "topic", title: "옛 주제", by: "user" });
    pages.link(orbit.id, gone.id, "관련");
    db.prepare("UPDATE pages SET status = 'merged', merged_into = ? WHERE id = ?").run(plug.id, gone.id);
    // 사라진 근거 · 「이전엔」 쌓임
    const d1 = idOf(db, "rec_diary:1");
    const chunk = (db.prepare("SELECT id FROM chunks WHERE source_id = ?").get(d1) as { id: number }).id;
    pages.setBody(app.id, { body: [`- 테니스 [c:${chunk}]`, ...Array.from({ length: PAST_MAX + 1 }, (_, i) => `- 이전엔 ${i}번째 생각 [c:${chunk}]`)].join("\n") }, "otto");
    db.prepare("UPDATE sources SET status = 'gone' WHERE id = ?").run(d1);
    // 오래된 쪽: 붙임은 40일 전, 그 뒤 이름이 든 자료 3개
    pages.attach(orbit.id, { sourceId: idOf(db, "rec_diary:3"), by: "rule" });
    db.prepare("UPDATE page_sources SET created_at = '2030-01-10T00:00:00Z' WHERE page_id = ?").run(orbit.id);
    for (let i = 0; i < 3; i++) {
      const s = sources.put({ kind: "memo", ref: `rec_memo:o${i}`, title: `orbit 메모 ${i}`, capturedAt: "2030-02-20", text: `orbit 이야기 ${i}` });
      sources.index(sources.get(s.id)!);
    }
    const l = new Linter({ pages, now: () => NOW });
    const r = await l.run(null);
    expect(r.fixedLinks).toBe(1);
    expect(pages.links(orbit.id).map((x) => x.id)).toEqual([plug.id]);
    const kinds = l.list().map((x) => `${x.kind}:${pages.get(x.pageId)!.title}${x.otherPageId ? `=${pages.get(x.otherPageId)!.title}` : ""}`);
    expect(kinds).toEqual(expect.arrayContaining(["duplicate:별빛앱=starlight", "duplicate:orbit=orbit-plugin", "gone_cite:별빛앱", "past_pileup:별빛앱", "stale:orbit"]));
    expect(kinds.some((k) => k.startsWith("no_sources:"))).toBe(true);
    // 모델이 없으면 별칭이 겹친 쌍만 제안
    expect(pages.proposals().map((p) => [p.kind, pages.get(p.pageId!)!.title, pages.get(p.otherPageId!)!.title])).toEqual([["merge", "별빛앱", "starlight"]]);
    // 다시 돌려도 줄이 늘지 않고, 사라진 것은 resolved
    const n = l.list().length;
    pages.setBody(app.id, { body: "- 새 본문" }, "otto");
    await l.run(null);
    expect(l.list().length).toBe(n - 2);
    expect(duplicateSignal(pages.get(orbit.id)!, pages.get(plug.id)!)).toMatchObject({ why: "contains" });
  });

  it("모델 확인: 겹침 후보만 묻고(제목·별칭·요약만), same 이면 합치기 제안, different 는 다시 묻지 않음. 모양이 틀리면 버림", async () => {
    const { pages } = world();
    seedPages(pages, { backfill: false });
    pages.addAlias(pages.byName("starlight")!.id, "별빛앱");
    const prompts: string[] = [];
    const l = new Linter({ pages, now: () => NOW });
    const ask = async (_s: string, p: string) => {
      prompts.push(p);
      const pairs = [...p.matchAll(/<pair n="\d+"[^>]*>([\s\S]*?)<\/pair>/g)].map((m) => m[1]!);
      return JSON.stringify({ pairs: pairs.map((x) => (x.includes("orbit") ? { same: false } : { same: true, keep: "a", why: "같은 앱 12개" })) });
    };
    await l.run(ask);
    expect(prompts.length).toBe(1);
    expect(prompts[0]).not.toContain("[c:");
    const props = pages.proposals().filter((p) => p.kind === "merge");
    expect(props.map((p) => pages.get(p.otherPageId!)!.title)).toEqual(["starlight"]);
    expect(props[0]!.reason).toBe("같은 앱 개"); // 숫자는 걷음
    expect(l.list({ status: "resolved", kind: "duplicate" }).map((x) => x.verdict)).toEqual(["different"]);
    await l.run(ask);
    expect(prompts.length).toBe(1); // 이미 판단한 쌍은 다시 묻지 않음
    expect(parseLint('{"pairs":[{"same":true,"keep":"c"}]}', 1)).toBeNull();
    expect(parseLint('{"pairs":[]}', 1)).toBeNull();
  });
});

/** 지어낸 자료 + 가짜 벡터(같은 주제 글은 같은 낱말) */
async function vecWorld() {
  const w = world();
  seedPages(w.pages, { backfill: false });
  const e = new FakeEmbedder();
  const put = (ref: string, title: string, text: string) => {
    const s = w.sources.put({ kind: "video", ref, title, capturedAt: "2030-02-10", text });
    w.sources.index(w.sources.get(s.id)!);
    return s.id;
  };
  const cats = Array.from({ length: 6 }, (_, i) => put(`video:c/${i}.md`, `고양이 사료 리뷰 ${i}`, `고양이 사료 고양이 사료 영양 성분 고양이 건강 ${i}`));
  put("video:x/1.md", "자동차 엔진", "자동차 엔진 오일 교체");
  put("video:x/2.md", "주식 시장", "주식 시장 금리 환율");
  for (const id of [...cats, idOf(w.db, "video:x/1.md"), idOf(w.db, "video:x/2.md")]) {
    const cs = w.sources.chunksOf(id);
    const vs = await e.embed(cs.map((c) => c.text));
    w.sources.putVecs(e.model, cs.map((c, i) => ({ chunkId: c.id, vec: vs[i]! })));
  }
  return { ...w, cats };
}

describe("안 붙은 자료 → 새 쪽 제안", () => {
  it("묶음이 크면 제안(자료 모음 그대로), 모델 없이는 제목 낱말로. 같은 묶음은 다시 내지 않음", async () => {
    const { pages, cats } = await vecWorld();
    const r = await proposeFromClusters(pages, { now: NOW, ask: null });
    expect(r.big).toBe(1);
    expect(r.proposed.map((p) => p.title)).toEqual(["고양이"]);
    expect(pages.proposals()[0]!.sourceIds.sort()).toEqual([...cats].sort());
    const again = await proposeFromClusters(pages, { now: NOW, ask: null });
    expect(again.proposed).toEqual([]);
  });

  it("모델 이름: 자료 제목에 없는 숫자는 버리고, skip 이면 기억해 다시 묻지 않음", async () => {
    const { pages } = await vecWorld();
    let calls = 0;
    const skip = async () => {
      calls++;
      return '{"skip":true}';
    };
    expect((await proposeFromClusters(pages, { now: NOW, ask: skip })).proposed).toEqual([]);
    expect(await proposeFromClusters(pages, { now: NOW, ask: skip })).toMatchObject({ asked: 0 });
    expect(calls).toBe(1);
    const members = [{ id: 1, title: "고양이 사료 리뷰 1", kind: "video", text: "", at: T }];
    expect(parseCluster('{"title":"고양이 사료 2031","kind":"topic"}', members)).toBeNull();
    expect(parseCluster('{"title":"고양이 사료 1","kind":"thing","why":"3번 나옴"}', members)).toEqual({ skip: false, title: "고양이 사료 1", kind: "topic", why: "번 나옴" });
    expect(ruleTitle(["a 고양이", "b 고양이", "c 강아지"])).toBe("고양이");
    expect(ruleTitle(["a", "b"])).toBeNull();
    const cl = clusterVectors([{ item: 1, vec: Float32Array.from([1, 0]) }, { item: 2, vec: Float32Array.from([0.99, 0.14]) }, { item: 3, vec: Float32Array.from([0, 1]) }], 0.9);
    expect(cl.map((c) => c.members)).toEqual([[1, 2], [3]]);
  });

  it("모델 이름으로 제안", async () => {
    const { pages } = await vecWorld();
    const r = await proposeFromClusters(pages, { now: NOW, ask: async () => '{"title":"고양이 사료","kind":"topic","why":"사료 리뷰 영상"}' });
    expect(r.proposed.map((p) => p.title)).toEqual(["고양이 사료"]);
    expect(pages.proposals()[0]!.reason).toContain("안 붙은 자료 6개");
  });
});

describe("합치기와 되돌리기", () => {
  it("받으면 붙임·별칭·기록 묶음·잇기가 옮고 merge_log 에 남음 → 되돌리면 그대로(제안은 다시 묻지 않음, 고침·점검에 남음)", async () => {
    const { db, pages } = world();
    seedPages(pages, { backfill: false });
    const keep = pages.byName("별빛앱")!;
    const gone = pages.byName("starlight")!;
    const other = pages.byName("orbit")!;
    const d1 = idOf(db, "rec_diary:1");
    const d2 = idOf(db, "rec_diary:2");
    pages.attach(keep.id, { sourceId: d1, by: "rule" });
    pages.attach(gone.id, { sourceId: d1, by: "rule" }); // 같은 자료 — gone 에 남는다
    pages.attach(gone.id, { sourceId: d2, by: "llm" });
    const goneAttach = pages.pending(gone.id).find((a) => a.sourceId === d2)!.id;
    pages.markDone([goneAttach]);
    pages.addAlias(gone.id, "스타라이트");
    pages.bindRecords(gone.id, "ledger", { terms: ["별빛"] }, "user");
    pages.link(gone.id, other.id, "같이 씀");
    pages.link(keep.id, gone.id, "영어 이름");
    pages.setBody(gone.id, { body: "- 옛 본문 줄" }, "otto");
    const keepBody = "- 별빛앱 본문";
    pages.setBody(keep.id, { body: keepBody, summary: "앞 요약" }, "otto");
    const pid = pages.propose({ kind: "merge", pageId: keep.id, otherPageId: gone.id, reason: "같음" })!;
    expect(pages.decide(pid, true)).toBe(keep.id);
    const log = merges(pages)[0]!;
    expect(log).toMatchObject({ keep: { id: keep.id }, gone: { id: gone.id }, undoable: true, proposalId: pid });
    expect(pages.get(gone.id)!.status).toBe("merged");
    expect(pages.get(keep.id)!.aliases).toEqual(expect.arrayContaining(["스타라이트", "starlight"]));
    expect(pages.pending(keep.id).map((a) => a.sourceId)).toEqual(expect.arrayContaining([d1, d2]));
    expect(pages.bindings(keep.id).map((b) => b.app)).toEqual(["ledger"]);
    expect(pages.links(keep.id).map((l) => l.id)).toEqual([other.id]);
    expect(pages.revisions(gone.id)[0]!.prevBody).toBe("- 옛 본문 줄");
    expect(pages.byName("스타라이트")!.id).toBe(keep.id);
    // 합친 뒤 밤에 다시 씀(gone 근거가 섞임)
    pages.setBody(keep.id, { body: "- 합친 본문" }, "otto");
    pages.markDone(pages.pending(keep.id).map((a) => a.id));
    expect(computeMetrics(db, NOW).merges).toEqual({ total: 1, undone: 0, wrongRate: 0 });
    // 되돌리기
    expect(undoMerge(pages, log.id, "다른 거야")).toBe(gone.id);
    const g = pages.get(gone.id)!;
    expect(g.status).toBe("active");
    expect(g.mergedInto).toBeNull();
    expect(g.body).toBe("- 옛 본문 줄");
    expect(pages.get(keep.id)!.aliases).not.toContain("스타라이트");
    expect(pages.get(keep.id)!.body).toBe(keepBody);
    expect(pages.get(keep.id)!.summary).toBe("앞 요약");
    expect(db.prepare("SELECT state FROM page_sources WHERE id = ?").get(goneAttach)).toEqual({ state: "done" });
    expect(db.prepare("SELECT page_id FROM page_sources WHERE id = ?").get(goneAttach)).toEqual({ page_id: gone.id });
    expect(pages.bindings(gone.id).map((b) => b.app)).toEqual(["ledger"]);
    expect(pages.links(gone.id).map((l) => l.id).sort()).toEqual([keep.id, other.id].sort());
    expect(pages.links(keep.id).map((l) => l.id)).toEqual([gone.id]);
    expect(pages.proposals("rejected").map((p) => p.id)).toContain(pid);
    expect(pages.propose({ kind: "merge", pageId: keep.id, otherPageId: gone.id, reason: "또" })).toBeNull();
    expect(db.prepare("SELECT kind, note FROM corrections").all()).toEqual([{ kind: "note", note: "합치기 되돌림: 다른 거야" }]);
    expect(() => undoMerge(pages, log.id)).toThrow(MergeError);
    expect(merges(pages)[0]).toMatchObject({ undoable: false });
    const m = computeMetrics(db, NOW);
    expect(m.merges).toEqual({ total: 1, undone: 1, wrongRate: 1 });
    expect(m.corrections.byKind).toEqual({ note: 1 });
  });

  it("되돌릴 수 없을 때: 그 뒤 다시 합침", () => {
    const { pages } = world();
    seedPages(pages, { backfill: false });
    const [a, b, c] = ["별빛앱", "starlight", "orbit"].map((n) => pages.byName(n)!);
    pages.decide(pages.propose({ kind: "merge", pageId: a!.id, otherPageId: b!.id, reason: "1" })!, true);
    const first = merges(pages)[0]!.id;
    pages.decide(pages.propose({ kind: "merge", pageId: c!.id, otherPageId: a!.id, reason: "2" })!, true);
    expect(() => undoMerge(pages, first)).toThrow(/되돌릴 수 없다/);
    // 나중 것부터 되돌리면 앞 것도 된다
    undoMerge(pages, merges(pages)[0]!.id);
    expect(undoMerge(pages, first)).toBe(b!.id);
  });
});

describe("지표", () => {
  it("안 쓰인 자료·붙이기 결과(옮김 = 틀린 붙임 대리)·겹침 비율·사본 하루 하나", async () => {
    const { db, pages } = world();
    seedPages(pages, { backfill: false });
    const app = pages.byName("별빛앱")!;
    const orbit = pages.byName("orbit")!;
    pages.attach(app.id, { sourceId: idOf(db, "rec_diary:1"), by: "llm" });
    pages.attach(app.id, { sourceId: idOf(db, "rec_diary:2"), by: "rule" });
    pages.move(idOf(db, "rec_diary:2"), app.id, orbit.id, "아님");
    await new Linter({ pages, now: () => NOW }).run(null);
    const m = computeMetrics(db, NOW);
    expect(m.attach).toMatchObject({ attached: 2, movedLater: 1, accuracyProxy: 0.5, byWho: { llm: 1, rule: 1 } });
    expect(m.corrections).toMatchObject({ total: 1, byKind: { move: 1 } });
    expect(m.sources.byKind.diary).toEqual({ total: 3, unused: 1 });
    expect(m.duplicates.openPairs).toBe(1); // orbit = orbit-plugin(이름 품음)
    expect(m.duplicates.rate).toBe(Math.round((2 / m.pages.active) * 1000) / 1000);
    expect(snapshotMetrics(db, "2030-03-01", NOW)).toBe(true);
    expect(snapshotMetrics(db, "2030-03-01", NOW)).toBe(false);
  });
});

describe("사실 → 근거 자료", () => {
  it("대화 중 기억은 그 대화의 앞 사용자 말, 쉴 때 정리는 3일 창에서 낱말이 겹치는 말 — 다른 출처는 잇지 않음", () => {
    const { db, pages } = world();
    const msg = db.prepare("INSERT INTO sources (kind, ref, title, captured_at, text, hash, status, meta, created_at, updated_at) VALUES ('chat', ?, '', ?, ?, ?, 'indexed', ?, ?, ?)");
    const add = (ref: string, at: string, text: string, thread: string, role = "user") => Number(msg.run(ref, at, text, ref, JSON.stringify({ role, threadId: thread }), T, T).lastInsertRowid);
    const a = add("messages:a", "2030-02-10T10:00:00Z", "다음 주 금요일에 별빛앱 발표 자료를 팀장님께 보내기로 했어", "t1");
    add("messages:b", "2030-02-10T10:01:00Z", "알겠어요", "t1", "assistant");
    const c = add("messages:c", "2030-02-11T09:00:00Z", "고양이 사료를 바꿨더니 털이 덜 빠진다", "t2");
    add("messages:d", "2030-02-11T09:05:00Z", "오늘 날씨가 좋다", "t2");
    const fact = db.prepare("INSERT INTO memory_facts (kind, subject, text, source_type, source_id, created_by, created_at, valid_from) VALUES ('event', ?, ?, ?, ?, 'otto', ?, ?)");
    fact.run("별빛앱", "별빛앱 발표 자료를 금요일에 팀장님께 보낸다", "conversation", "t1", "2030-02-10T10:02:00Z", "2030-02-10");
    fact.run("고양이", "고양이 사료를 바꾼 뒤 털이 덜 빠진다", "consolidation", "t-main", "2030-02-12T03:30:00Z", "2030-02-12");
    fact.run("나", "아침형 인간이 되고 싶다", "daily_question", "daily:1:a", "2030-02-12T03:30:00Z", "2030-02-12");
    const r = linkFacts(pages, 0);
    expect(r).toMatchObject({ seen: 3, linked: 2 });
    expect(db.prepare("SELECT fact_id, source_id, how FROM fact_sources ORDER BY fact_id").all()).toEqual([
      { fact_id: 1, source_id: a, how: "turn" },
      { fact_id: 2, source_id: c, how: "window" },
    ]);
    expect(linkFacts(pages, r.cursor).seen).toBe(0);
  });
});

function svcOf(w: ReturnType<typeof world>, o: { hour?: number; ask?: ((s: string, p: string) => Promise<string>) | null; askInBriefing?: boolean } = {}) {
  let now = zonedMs("2030-03-02", `${String(o.hour ?? 2).padStart(2, "0")}:00`);
  const notes: { text: string; meta: NoteMeta }[] = [];
  const gate = new QuietGate({ now: () => now });
  const svc = new PagesService({
    pages: w.pages,
    sources: w.sources,
    gate,
    askAttach: o.ask ?? null,
    askRewrite: null,
    exportDir: null,
    post: (text, meta) => notes.push({ text, meta }),
    words: { attached: (t) => `붙임:${t}`, inbox: () => "받은 함", propose: (t) => `제안:${t}`, night: (n, t) => `밤:${n}:${t}`, nightAsk: (t) => `물음:${t}` },
    ...(o.askInBriefing ? { askInBriefing: true } : {}),
    now: () => now,
  });
  return { svc, notes, setHour: (h: number) => (now = zonedMs("2030-03-02", `${String(h).padStart(2, "0")}:00`)) };
}

describe("밤 차례에 끼운 것·아침 브리핑", () => {
  it("밤에 점검 한 번 → 다음 차례에 묶기 한 번, 밤이 끝나면 지표 사본. 브리핑 재료는 물어볼 제안 한 줄과 코드가 센 기록", async () => {
    const w = world();
    const { svc, setHour } = svcOf(w, { hour: 2 });
    const r1 = await svc.tick();
    expect(r1.lint).not.toBeNull();
    expect(r1.cluster).toBeNull();
    const r2 = await svc.tick();
    expect(r2.lint).toBeNull();
    expect(r2.cluster).not.toBeNull();
    expect((await svc.tick()).cluster).toBeNull();
    expect(r1.snapshot).toBe(false);
    setHour(9);
    expect((await svc.tick()).snapshot).toBe(true);
    const b = svc.brief("2030-03-01");
    expect(b.stats).toEqual({ spentCount: 2, spent: 15000, workouts7: 1, day: "2030-02-28" });
    expect(b.ask).toBeNull(); // 물어볼 제안 없음(모델 없는 점검은 별칭 겹침만 제안)
    const lines = pagesRules(b);
    expect(lines[0]).toContain("15,000");
    const app = w.pages.byName("별빛앱")!;
    const en = w.pages.byName("starlight")!;
    w.pages.propose({ kind: "merge", pageId: app.id, otherPageId: en.id, reason: "같음" });
    const b2 = svc.brief("2030-03-01");
    expect(b2.ask?.items).toContain("별빛앱 = starlight");
    expect(pagesRules(b2).at(-1)).toMatch(/별빛앱 = starlight/);
    // 합쳐진 쪽의 제안은 숨김
    w.db.prepare("UPDATE pages SET status = 'merged', merged_into = ? WHERE id = ?").run(app.id, en.id);
    expect(svc.proposals().filter((p) => p.kind === "merge")).toEqual([]);
  });

  it("브리핑이 물으면 아침 한 줄은 고친 쪽만(제안 글 없음) — 브리핑이 없으면 예전처럼 묻는다", async () => {
    for (const askInBriefing of [true, false]) {
      const w = world();
      const { svc, notes, setHour } = svcOf(w, { hour: 2, ask: async () => "{}", askInBriefing });
      await svc.tick();
      w.pages.propose({ kind: "new", title: "새 주제", reason: "시험" });
      const n = svc.night();
      w.pages.setKv("pages.night", JSON.stringify({ ...n, calls: 1 }));
      setHour(9);
      await svc.tick();
      expect(notes.map((x) => x.text)).toEqual(askInBriefing ? [] : ["물음:새 주제"]);
    }
  });
});

describe("웹 길", () => {
  it("지표·합치기 목록·되돌리기(두 번째는 409), 쪽 보기에 품은 합치기", async () => {
    const { pagesRoutes } = await import("../api/pages.ts");
    const w = world();
    const { svc } = svcOf(w);
    svc.seedOnce();
    const a = w.pages.byName("별빛앱")!;
    const b = w.pages.byName("starlight")!;
    const pid = w.pages.propose({ kind: "merge", pageId: a.id, otherPageId: b.id, reason: "같음" })!;
    const app = pagesRoutes(svc);
    expect((await app.request(`/pages/proposals/${pid}`, { method: "POST", body: JSON.stringify({ accept: true }) })).status).toBe(200);
    const view = (await (await app.request(`/pages/${a.id}`)).json()) as { merges: { id: number; gone: { title: string }; undoable: boolean }[] };
    expect(view.merges).toMatchObject([{ gone: { title: "starlight" }, undoable: true }]);
    const m = (await (await app.request("/pages/metrics")).json()) as { metrics: { merges: { total: number } } };
    expect(m.metrics.merges.total).toBe(1);
    expect(((await (await app.request("/pages/merges")).json()) as { merges: unknown[] }).merges.length).toBe(1);
    const u = await app.request(`/pages/merges/${view.merges[0]!.id}/undo`, { method: "POST", body: "{}" });
    expect(await u.json()).toEqual({ ok: true, pageId: b.id });
    expect((await app.request(`/pages/merges/${view.merges[0]!.id}/undo`, { method: "POST", body: "{}" })).status).toBe(409);
    expect((await app.request(`/pages/merges/999/undo`, { method: "POST", body: "{}" })).status).toBe(404);
  });
});
