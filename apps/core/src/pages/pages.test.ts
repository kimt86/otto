// 주제 쪽(O-72): 기록 자료 묶음 글, 씨앗(멱등), 붙이기(규칙·가짜 모델·고침 예시), 다시 쓰기(검사·사용자 줄·이력), 제안, 기록 칸·기록 셈,
// 밤 차례(조용한 시각·대화 중 멈춤·한도 쉼·밤 상한·넘김), 공유 바로 붙이기 한 줄, 내보내기, 도구.
// 시험 자료는 모두 지어낸 것(실제 개인 자료 없음). 모델은 가짜 ask.
import { zonedMs } from "@otto/shared/tz";
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { ModelError } from "../agent/ask.ts";
import { openDb } from "../db/db.ts";
import { collectOnce } from "../sources/collect.ts";
import { ledgerDayText, workoutText } from "../sources/collect-records.ts";
import { QuietGate } from "../sources/gate.ts";
import { SourceStore } from "../sources/store.ts";
import { aliasMatches, Attacher, parseAttach } from "./attach.ts";
import { checkBody, citesOf, footnoted } from "./body.ts";
import { exportPages } from "./export.ts";
import { recordPanel, recordStats } from "./records.ts";
import { seedPages } from "./seed.ts";
import { PagesService, type NoteMeta } from "./service.ts";
import { PageStore } from "./store.ts";
import { pageTools } from "./tools.ts";

const T = "2030-01-01T00:00:00.000Z";

function world(): { db: DatabaseSync; pages: PageStore; sources: SourceStore } {
  const db = openDb(":memory:");
  const pages = new PageStore(db, () => Date.parse("2030-03-01T12:00:00Z"));
  const sources = new SourceStore(db);
  db.prepare("INSERT INTO projects (id, name, kind, summary, created_by, created_at) VALUES ('p1', '별빛앱', 'workspace', '별 보는 앱', 'auto', ?), ('p2', 'tmp-x', 'repo', NULL, 'auto', ?)").run(T, T);
  db.prepare("INSERT INTO voices (id, name, source, vec, created_at, last_at) VALUES (1, '홍길동', 'samples', x'00', ?, ?), (2, NULL, 'heard', x'00', ?, ?)").run(T, T, T, T);
  const fact = db.prepare("INSERT INTO memory_facts (kind, subject, text, created_by, created_at, valid_from) VALUES (?, ?, ?, 'otto', ?, ?)");
  for (const [k, s, t] of [
    ["project", "물방울 실험", "물방울 실험은 3단계까지 했다"],
    ["project", "물방울 실험 결과", "2단계 결과는 좋았다"],
    ["plan", "물방울", "다음 주에 4단계"],
    ["event", "한번만", "한 번 있었던 일"],
    ["project", "별빛앱 배포", "별빛앱은 금요일에 배포한다"],
  ] as const) fact.run(k, s, t, T, "2030-01-02");
  db.prepare("INSERT INTO rec_ledger (date, amount, kind, category, memo, created_at, updated_at) VALUES ('2030-02-27', 12000, 'expense', '식비', '김밥', ?, ?), ('2030-02-27', 3000, 'expense', '교통', '버스', ?, ?), ('2030-02-28', 50000, 'income', '용돈', '홍길동 보냄', ?, ?), ('2030-02-28', 20000, 'expense', '식비', '홍길동 밥값', ?, ?), ('2030-02-26', 7000, 'expense', '식비', '홍길동 커피', ?, ?)").run(T, T, T, T, T, T, T, T, T, T);
  db.prepare("INSERT INTO rec_workout (id, date, kind, title, distance_m, duration_s, metrics_json, created_at, updated_at) VALUES (1, '2030-02-25', 'run', '', 5000, 1800, '{\"pace\":\"6:00\"}', ?, ?), (2, '2030-02-26', 'weight', '', NULL, NULL, '{}', ?, ?)").run(T, T, T, T);
  db.prepare("INSERT INTO rec_workout_sets (workout_id, seq, exercise, weight_kg, reps) VALUES (2, 1, '스쿼트', 60, 10), (2, 2, '스쿼트', 60, 8), (2, 3, '벤치', 40, 10)").run();
  db.prepare("INSERT INTO rec_travel (id, title, start_date, end_date, place, created_at, updated_at) VALUES (1, '가짜섬', '2030-02-10', '2030-02-12', '가짜섬', ?, ?)").run(T, T);
  db.prepare("INSERT INTO rec_diary (id, date, title, body_md, created_at, updated_at) VALUES (1, '2030-02-20', '별빛앱 생각', '별빛앱 화면을 다시 그렸다. 별빛앱 배포는 금요일.', ?, ?), (2, '2030-02-21', '산책', '홍길동과 산책했다', ?, ?)").run(T, T, T, T);
  collectOnce(sources);
  for (const s of sources.pending()) sources.index(s);
  return { db, pages, sources };
}

describe("기록 → 자료(묶음 글)", () => {
  it("가계부는 하루 하나, 운동은 한 번 하나 — 숫자는 코드가 쓴다. 다시 훑어도 늘지 않고 줄을 지우면 그날 글이 바뀐다", () => {
    const { db, sources } = world();
    const kinds = (db.prepare("SELECT kind, count(*) AS n FROM sources WHERE status = 'indexed' GROUP BY kind ORDER BY kind").all() as { kind: string; n: number }[]).map((r) => `${r.kind}:${r.n}`);
    expect(kinds).toEqual(expect.arrayContaining(["ledger:3", "workout:2", "travel:1", "diary:2"]));
    const day = sources.get((db.prepare("SELECT id FROM sources WHERE ref = 'rec_ledger:day:2030-02-27'").get() as { id: number }).id)!;
    expect(day.text).toContain("지출 2건 15,000원");
    expect(day.text).toContain("식비 1건 12,000원");
    expect(collectOnce(sources).added).toEqual({});
    db.prepare("DELETE FROM rec_ledger WHERE memo = '버스'").run();
    expect(collectOnce(sources).added).toEqual({ ledger: 1 });
    db.prepare("DELETE FROM rec_ledger WHERE date = '2030-02-27'").run();
    expect(collectOnce(sources).gone).toBe(1);
    expect(workoutText({ date: "2030-02-26", kind: "weight", title: "", metrics_json: "{}", note: "" }, [{ exercise: "스쿼트", weight_kg: 60, reps: 10 }, { exercise: "스쿼트", weight_kg: 60, reps: 8 }]).text).toContain("볼륨 1,080kg");
    expect(ledgerDayText("2030-01-01", [{ kind: "income", amount: 1000, category: "", memo: "", method: "", note: "", currency: "KRW" }])).toContain("수입 1건 1,000원");
  });
});

describe("씨앗", () => {
  it("받은 함·workspace 프로젝트·이름 있는 목소리·사실 3개 넘는 묶음·기록 앱·여행 곳 쪽 — 다시 돌려도 그대로", () => {
    const { pages } = world();
    const r = seedPages(pages);
    const titles = pages.list().map((p) => `${p.kind}:${p.title}`).sort();
    expect(titles).toEqual(expect.arrayContaining(["inbox:받은 함", "project:별빛앱", "person:홍길동", "project:물방울", "topic:운동", "topic:돈·가계부", "place:가짜섬", "topic:여행"]));
    expect(titles.some((t) => t.includes("tmp-x") || t.includes("한번만"))).toBe(false);
    // 「별빛앱 배포」 사실은 별빛앱 쪽에(쪽 이름과 같은 첫 낱말)
    const app = pages.byName("별빛앱")!;
    expect(pages.pending(app.id).some((a) => a.factId)).toBe(true);
    // 이름이 든 일기를 붙임
    expect(pages.pending(app.id).some((a) => a.sourceId)).toBe(true);
    // 사람 쪽: 세 글자 이름 → 뒤 두 글자 별칭, 가계부 메모에 3줄 → 가계부 묶음
    const p = pages.byName("길동")!;
    expect(p.title).toBe("홍길동");
    expect(pages.bindings(p.id).map((b) => b.app)).toEqual(["ledger"]);
    const again = seedPages(pages);
    expect(again.created).toEqual({});
    expect(again.facts + again.backfill + again.bindings).toBe(0);
    expect(r.pages).toBe(again.pages);
  });
});

describe("붙이기", () => {
  it("별칭: 한글은 부분, 영문은 낱말 경계", () => {
    const a = [{ pageId: 1, alias: "otto" }, { pageId: 2, alias: "길동" }];
    expect(aliasMatches("lotto 당첨", a)).toEqual([]);
    expect(aliasMatches("OTTO 배포, 길동이랑", a)).toEqual([1, 2]);
  });

  it("규칙: 제목에 나오거나 두 번 넘게 나온 쪽만(기록 앱 쪽은 아님), 공유는 없으면 받은 함", async () => {
    const { db, pages, sources } = world();
    seedPages(pages, { backfill: false });
    const at = new Attacher({ pages, sources });
    const diary = sources.get((db.prepare("SELECT id FROM sources WHERE ref = 'rec_diary:1'").get() as { id: number }).id)!;
    const walk = sources.get((db.prepare("SELECT id FROM sources WHERE ref = 'rec_diary:2'").get() as { id: number }).id)!;
    const r = await at.decide([diary, walk], null);
    expect(r.calls).toBe(0);
    expect(r.decisions[0]!.pages).toEqual([pages.byName("별빛앱")!.id]);
    expect(r.decisions[1]!.pages).toEqual([]); // 「홍길동」 한 번 — 규칙으로는 안 붙임(모델이 판단할 몫)
    const share = sources.put({ kind: "share", ref: "share:m1", title: "아무 글", capturedAt: T, text: "전혀 상관없는 글" });
    sources.index(sources.get(share.id)!);
    const d = (await at.decide([sources.get(share.id)!], null)).decisions[0]!;
    expect(d.inbox).toBe(true);
    expect(at.apply(d)).toEqual([pages.bySeed("inbox")!.id]);
  });

  it("모델: 자료 여럿을 한 번에, 후보 밖 id 는 버리고, 새 주제는 제안만. 고친 것이 다음 묻기의 예시로", async () => {
    const { db, pages, sources } = world();
    seedPages(pages, { backfill: false });
    const at = new Attacher({ pages, sources });
    const walk = sources.get((db.prepare("SELECT id FROM sources WHERE ref = 'rec_diary:2'").get() as { id: number }).id)!;
    const person = pages.byName("홍길동")!;
    const app = pages.byName("별빛앱")!;
    pages.attach(app.id, { sourceId: walk.id, by: "llm" });
    pages.move(walk.id, app.id, person.id, "산책은 사람 쪽");
    const seen: string[] = [];
    const ask = async (_s: string, p: string) => {
      seen.push(p);
      return JSON.stringify({ items: [{ n: 1, pages: [person.id, 9999], new: null }, { n: 2, pages: [], new: { title: "새 주제", kind: "topic" } }] });
    };
    const other = sources.put({ kind: "memo", ref: "rec_memo:9", title: "낯선 메모", capturedAt: T, text: "홍길동 이야기 아님" });
    sources.index(sources.get(other.id)!);
    const r = await at.decide([walk, sources.get(other.id)!], ask);
    expect(r.calls).toBe(1);
    expect(seen[0]).toContain("<corrections>");
    expect(seen[0]).toContain(`belongs to 홍길동`);
    expect(r.decisions[0]!.pages).toEqual([person.id]);
    at.apply(r.decisions[1]!);
    expect(pages.proposals().map((p) => p.title)).toEqual(["새 주제"]);
    expect(pages.byName("새 주제")).toBeNull();
    expect(parseAttach("모양 틀림", [])).toBeNull();
  });
});

describe("본문 검사", () => {
  const chunks = new Map([[1, "5,000원을 썼다"], [2, "산책했다"]]);
  it("모르는 id·사용자 줄 빠짐·근거에 없는 숫자는 버린다", () => {
    expect(checkBody({ body: "- 산책했다 [c:2]", chunks, facts: new Map(), userLines: [] })).toBeNull();
    expect(checkBody({ body: "- 산책 [c:3]", chunks, facts: new Map(), userLines: [] })).toMatch(/모르는 조각/);
    expect(checkBody({ body: "- 7,000원 [c:1]", chunks, facts: new Map(), userLines: [] })).toMatch(/숫자/);
    expect(checkBody({ body: "- 5,000원 [c:1]", chunks, facts: new Map(), userLines: ["- 내 줄"] })).toMatch(/사용자 줄/);
    expect(citesOf("a [c:1]\nb [f:2][c:1]")).toEqual([{ type: "c", id: 1, line: 1 }, { type: "f", id: 2, line: 2 }, { type: "c", id: 1, line: 2 }]);
    expect(footnoted("a [c:1] b [c:1] [f:2]", (t, id) => `${t}${id}`)).toEqual({ text: "a [1] b [1] [2]", notes: ["c1", "f2"] });
  });
});

function svcOf(w: ReturnType<typeof world>, o: { hour?: number; busy?: () => boolean; ask?: (s: string, p: string) => Promise<string>; max?: number; dir?: string | null } = {}) {
  let now = zonedMs("2030-03-02", `${String(o.hour ?? 2).padStart(2, "0")}:00`);
  const notes: { text: string; meta: NoteMeta }[] = [];
  const gate = new QuietGate({ now: () => now, ...(o.busy ? { busy: o.busy } : {}) });
  const svc = new PagesService({
    pages: w.pages,
    sources: w.sources,
    gate,
    askAttach: o.ask ?? null,
    askRewrite: o.ask ?? null,
    exportDir: o.dir ?? null,
    post: (text, meta) => notes.push({ text, meta }),
    words: { attached: (t) => `붙임:${t}`, inbox: () => "받은 함", propose: (t) => `제안:${t}`, night: (n, t) => `밤:${n}:${t}`, nightAsk: (t) => `물음:${t}` },
    maxRewrites: o.max ?? 12,
    now: () => now,
    sleep: async () => {
      now += 5_000;
    },
  });
  return { svc, notes, gate, setHour: (h: number) => (now = zonedMs("2030-03-02", `${String(h).padStart(2, "0")}:00`)) };
}

/** 가짜 다시 쓰기 모델: 받은 근거 id 를 그대로 인용한 본문 */
const fakeRewrite = (extra = "") => async (system: string, prompt: string): Promise<string> => {
  if (system.includes("file items")) return JSON.stringify({ items: [...prompt.matchAll(/<item n="(\d+)"/g)].map((m) => ({ n: Number(m[1]), pages: [], new: null })) });
  const ids = [...prompt.matchAll(/<chunk id="(\d+)"/g)].map((m) => `[c:${m[1]}]`);
  const fs = [...prompt.matchAll(/<fact id="(\d+)"/g)].map((m) => `[f:${m[1]}]`);
  const user = /<user_lines>\n([\s\S]*?)\n<\/user_lines>/.exec(prompt)?.[1] ?? "";
  return JSON.stringify({ summary: "요약", body: ["## 알고 있는 것", ...[...ids, ...fs].map((x) => `- 근거 있는 줄 ${x}`), user, extra].filter(Boolean).join("\n"), changes: ["새로 씀"], links: [], same_as: [], new_pages: [] });
};

describe("밤 차례", () => {
  it("조용한 시각에만 다시 쓴다 — 이력·인용·dirty·아침 한 줄. 낮·대화 중엔 안 씀", async () => {
    const w = world();
    const { svc, notes, setHour } = svcOf(w, { hour: 14, ask: fakeRewrite() });
    const r0 = await svc.tick();
    expect(r0.seeded?.pages).toBeGreaterThan(5);
    expect(r0.rewritten).toEqual([]);
    setHour(2);
    const r1 = await svc.tick();
    expect(r1.rewritten.length).toBe(2); // 차례당 2쪽
    const p = w.pages.get(r1.rewritten[0]!)!;
    expect(p.body).toMatch(/\[(c|f):\d+\]/);
    expect(w.pages.revisions(p.id)[0]!.by).toBe("otto");
    expect(w.pages.pending(p.id)).toEqual([]);
    expect(p.dirtyAt).toBeNull();
    expect([...w.pages.citeTargets(p.id).keys()].length).toBeGreaterThan(0);
    for (let i = 0; i < 10; i++) await svc.tick();
    setHour(9);
    const r2 = await svc.tick();
    expect(r2.noted).toBe(true);
    expect(notes.at(-1)!.meta.pageNote).toBe("night");
    expect((await svc.tick()).noted).toBe(false); // 하루 한 번
  });

  it("대화가 답하는 중이면 멈추고, 밤 상한에서 남은 쪽은 다음 밤으로", async () => {
    const w = world();
    let busy = true;
    const { svc } = svcOf(w, { ask: fakeRewrite(), busy: () => busy, max: 1 });
    expect((await svc.tick()).rewritten).toEqual([]);
    busy = false;
    expect((await svc.tick()).rewritten.length).toBe(1);
    expect((await svc.tick()).rewritten).toEqual([]);
    expect(w.pages.dirtyPages().length).toBeGreaterThan(0);
  });

  it("한도 글이면 쉰다(문이 닫힘)", async () => {
    const w = world();
    const { svc, gate } = svcOf(w, {
      ask: async () => {
        throw new ModelError("You've hit your limit · resets 5am", true);
      },
    });
    await svc.tick();
    expect(gate.open()).toBe(false);
  });

  it("검사에 걸리면 옛 본문 그대로, 근거는 남김(다음에 다시)", async () => {
    const w = world();
    const { svc } = svcOf(w, { ask: fakeRewrite("- 지어낸 숫자 99,999원 [c:1]") });
    const r = await svc.tick();
    expect(r.failed.length).toBeGreaterThan(0);
    const p = w.pages.get(r.failed[0]!.id)!;
    expect(p.body).toBe("");
    expect(w.pages.pending(p.id).length).toBeGreaterThan(0);
  });

  it("사용자가 고친 줄은 다음 다시 쓰기에서도 그대로", async () => {
    const w = world();
    const { svc } = svcOf(w, { ask: fakeRewrite() });
    await svc.tick();
    const app = w.pages.byName("별빛앱")!;
    svc.edit(app.id, `${w.pages.get(app.id)!.body}\n- 내가 쓴 줄: 별빛앱은 취미다`);
    expect(w.pages.get(app.id)!.userLines).toEqual(["- 내가 쓴 줄: 별빛앱은 취미다"]);
    expect(w.pages.revisions(app.id)[0]!.by).toBe("user");
    w.pages.attach(app.id, { sourceId: (w.db.prepare("SELECT id FROM sources WHERE ref = 'rec_diary:2'").get() as { id: number }).id, by: "user" });
    let rewrote = false;
    for (let i = 0; i < 12 && !rewrote; i++) rewrote = (await svc.tick()).rewritten.includes(app.id);
    expect(rewrote).toBe(true);
    expect(w.pages.get(app.id)!.body).toContain("- 내가 쓴 줄: 별빛앱은 취미다");
  });
});

describe("공유 바로 붙이기", () => {
  it("대화가 쉬기를 기다렸다 붙이고 한 줄 — 붙일 곳이 없으면 받은 함", async () => {
    const w = world();
    let busy = 2;
    const { svc, notes } = svcOf(w, { hour: 14, busy: () => busy-- > 0 });
    svc.seedOnce();
    const s = w.sources.put({ kind: "share", ref: "share:m2", title: "별빛앱 리뷰", capturedAt: T, text: "별빛앱 써 본 후기" });
    w.sources.index(w.sources.get(s.id)!);
    await svc.attachNow([s.id]);
    expect(notes.at(-1)!.text).toBe("붙임:별빛앱");
    expect(notes.at(-1)!.meta.pages.map((p) => p.title)).toEqual(["별빛앱"]);
    const t = w.sources.put({ kind: "share", ref: "share:m3", title: "무관", capturedAt: T, text: "아무 관련 없음" });
    w.sources.index(w.sources.get(t.id)!);
    await svc.attachNow([t.id]);
    expect(notes.at(-1)!.text).toBe("받은 함");
  });
});

describe("제안·합치기", () => {
  it("새 쪽 제안을 받으면 쪽이 생기고 모아 둔 자료·같은 이름 사실이 붙는다. 합치기는 둘째 쪽을 merged 로", () => {
    const w = world();
    const { svc } = svcOf(w);
    svc.seedOnce();
    const id = w.pages.propose({ kind: "new", title: "한번만", pageKind: "topic", reason: "시험", sourceIds: [] })!;
    const pid = svc.decide(id, true)!;
    expect(w.pages.get(pid)!.title).toBe("한번만");
    expect(w.pages.pending(pid).some((a) => a.factId)).toBe(true);
    expect(w.pages.propose({ kind: "new", title: "한번만", reason: "또" })).toBeNull();
    const a = w.pages.byName("별빛앱")!;
    const b = w.pages.byName("물방울")!;
    const m = w.pages.propose({ kind: "merge", pageId: a.id, otherPageId: b.id, reason: "같음" })!;
    svc.decide(m, true);
    expect(w.pages.get(b.id)!.status).toBe("merged");
    expect(w.pages.resolve(b.id)!.id).toBe(a.id);
    expect(w.pages.byName("물방울")!.id).toBe(a.id);
  });
});

describe("기록 칸·기록 셈", () => {
  it("묶음 숫자는 코드가 센다 — 지난 30일·최근 줄, 별칭 거르기", () => {
    const w = world();
    const now = Date.parse("2030-03-01T03:00:00Z");
    const all = recordPanel(w.db, "ledger", {}, [], now)!;
    expect(all.last30).toEqual({ count: 5, sum: 42000 });
    const person = recordPanel(w.db, "ledger", { terms: "@aliases" }, ["홍길동"], now)!;
    expect(person.total).toBe(3);
    expect(person.last30.sum).toBe(27000);
    const trip = recordPanel(w.db, "travel", { id: 1 }, [], now)!;
    expect(trip.recent[0]!.line).toContain("가짜섬");
  });
  it("records_stats: 갈래별 합·운동 종목별 볼륨·틀린 입력은 던짐", () => {
    const w = world();
    const food = recordStats(w.db, { app: "ledger", field: "amount", group: "category" });
    expect(food.rows).toEqual([{ key: "식비", value: 39000, n: 3 }, { key: "교통", value: 3000, n: 1 }]);
    expect(food.note).toMatch(/지출/);
    const vol = recordStats(w.db, { app: "workout", field: "volume_kg", group: "exercise" });
    expect(vol.rows).toEqual([{ key: "스쿼트", value: 1080, n: 2 }, { key: "벤치", value: 400, n: 1 }]);
    expect(recordStats(w.db, { app: "workout", field: "distance_km", group: "month" }).rows).toEqual([{ key: "2030-02", value: 5, n: 2 }]);
    expect(() => recordStats(w.db, { app: "vault", group: "month" })).toThrow();
    expect(() => recordStats(w.db, { app: "ledger", op: "sum); DROP TABLE x; --" as "sum" })).toThrow();
  });
  it("기록 앱·줄에 붙은 쪽", () => {
    const w = world();
    const { svc } = svcOf(w);
    svc.seedOnce();
    expect(svc.forRecord("workout").map((p) => p.title)).toEqual(["운동"]);
    const lid = (w.db.prepare("SELECT id FROM rec_ledger WHERE memo = '홍길동 밥값'").get() as { id: number }).id;
    expect(svc.forRecord("ledger", lid).map((p) => p.title)).toEqual(expect.arrayContaining(["돈·가계부", "홍길동"]));
    expect(svc.forRecord("travel", 1).map((p) => p.title)).toEqual(expect.arrayContaining(["가짜섬"]));
  });
});

describe("내보내기·도구", () => {
  it("쪽마다 파일 + index.md, 각주로. 사라진 쪽의 파일만 지우고 사용자 파일은 둔다", async () => {
    const w = world();
    const dir = mkdtempSync(path.join(tmpdir(), "otto-wiki-"));
    try {
      const { svc } = svcOf(w, { ask: fakeRewrite(), dir });
      const r = await svc.tick();
      expect(r.exported).toBeGreaterThan(0);
      const files = readdirSync(dir);
      expect(files).toContain("index.md");
      const app = readFileSync(path.join(dir, "별빛앱.md"), "utf8");
      expect(app).toMatch(/^---\ntitle: "별빛앱"/);
      expect(app).toMatch(/\[\^1\]: /);
      writeFileSync(path.join(dir, "내 메모.md"), "x");
      w.db.prepare("UPDATE pages SET status = 'archived' WHERE title = '별빛앱'").run();
      const e = exportPages(w.pages, dir);
      expect(e.removed).toBe(1);
      expect(readdirSync(dir)).toContain("내 메모.md");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("도구: 찾기·읽기(근거 각주·기록 칸)·옮기기·사용자 줄·기록 셈", async () => {
    const w = world();
    const { svc } = svcOf(w, { ask: fakeRewrite() });
    for (let i = 0; i < 8; i++) await svc.tick();
    const tools = Object.fromEntries(pageTools(svc).map((t) => [t.name, t]));
    const run = async (n: string, a: Record<string, unknown>) => ((await (tools[n] as { run: (a: unknown, c: unknown) => Promise<{ content: { text: string }[]; isError?: boolean }> }).run(a, { threadId: "t" })) as { content: { text: string }[]; isError?: boolean });
    expect((await run("pages_search", { query: "별빛앱" })).content[0]!.text).toMatch(/별빛앱/);
    const read = (await run("page_read", { page: "홍길동" })).content[0]!.text;
    expect(read).toMatch(/## 기록\(코드가 셈\)/);
    expect(read).toMatch(/근거:\n\[1\]/);
    const walk = (w.db.prepare("SELECT id FROM sources WHERE ref = 'rec_diary:2'").get() as { id: number }).id;
    w.pages.attach(w.pages.byName("별빛앱")!.id, { sourceId: walk, by: "llm" });
    expect((await run("page_move_source", { source_id: walk, from_page: "별빛앱", to_page: "홍길동", note: "그건 사람 쪽" })).content[0]!.text).toMatch(/홍길동 에 붙임/);
    expect(w.pages.corrections()[0]!.to).toBe("홍길동");
    expect((await run("page_move_source", { source_id: walk, to_page: "없는 쪽" })).isError).toBe(true);
    await run("page_note", { page: "홍길동", line: "홍길동은 대학 친구" });
    expect(w.pages.byName("홍길동")!.userLines).toEqual(["- 홍길동은 대학 친구"]);
    expect((await run("records_stats", { app: "ledger", field: "amount", group: "category" })).content[0]!.text).toMatch(/식비\t39,000/);
  });
});
