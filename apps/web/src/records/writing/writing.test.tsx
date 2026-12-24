// 일기·메모 전체 화면 지면(D2-5) · 렌즈 B 공통 셈 · 임시 기록장 틀.
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mergeEntries, moreLenses, type LensDef, type LensModule } from "../lens-types.ts";
import type { RecordData } from "../records-api.ts";
import { installFakeApi } from "../test-fake-api.ts";
import { parseBookPath } from "../book/book.tsx";
import { groupByDay } from "../book/book-data.ts";
import { mergeLenses, withMore } from "../book/lens-registry.ts";
import { addMonths, cached, dayLabel, forget, josa, localStamp, monthDays, num } from "./lens-kit.ts";
import { DocBody, WritingSurface } from "./writing.tsx";
import { blankDoc, charCount, docOf, previewText, saveWriting, writePlan, type WritingDoc } from "./writing-model.ts";

const text = (h: string) => h.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
const diary = (o: Record<string, unknown>): RecordData => ({ id: 3, sourceLineId: null, extId: null, createdAt: "", updatedAt: "", date: "2026-12-08", title: "새벽 러닝", bodyMd: "한강을 뛰었다.", mood: "🙂", weather: "☀️", place: "한강", people: ["하람"], ...o }) as RecordData;

/** GET /api/custom-apps 만 답하는 가짜 fetch(칸 정의가 있는 앱 둘 + 보관한 앱 하나) */
function stubCustomApps() {
  const spec = { format: 1, cols: [{ key: "date", header: "날짜", kind: "date" }, { key: "amount", header: "양", kind: "number", unit: "ml" }], date: "date" };
  const apps = [
    { id: 3, name: "물 마시기", spec, archivedAt: null },
    { id: 5, name: "컨디션", spec: { format: 1, cols: [{ key: "s", header: "기운", kind: "rating", max: 5 }] }, archivedAt: null },
    { id: 4, name: "옛 앱", spec, archivedAt: "2026-11-01T00:00:00.000Z" },
  ];
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(JSON.stringify({ apps }), { status: 200, headers: { "content-type": "application/json" } })),
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
  forget();
});

describe("렌즈 공통 셈", () => {
  it("날짜 글·달 날·달 옮기기(말일 맞춤)·시각·숫자·조사", () => {
    expect(dayLabel("2026-12-08")).toBe("12월 8일 화");
    expect(monthDays("2026-02-10")).toHaveLength(28);
    expect(addMonths("2026-03-31", -1)).toBe("2026-02-28");
    expect(addMonths("2026-12-09", -12)).toBe("2025-12-09");
    expect(localStamp("nope")).toBeNull();
    expect(num(1250)).toBe("1,250");
    expect(num(2.25)).toBe("2.3");
    expect(josa("커피", "을", "를")).toBe("를");
    expect(josa("명상", "을", "를")).toBe("을");
  });
  it("cached: 같은 열쇠는 한 번만 부르고, 실패는 담지 않는다", async () => {
    const run = vi.fn(async () => 1);
    await cached("k", 1000, run);
    await cached("k", 1000, run);
    expect(run).toHaveBeenCalledTimes(1);
    const bad = vi.fn(async () => Promise.reject(new Error("x")));
    await cached("b", 1000, bad).catch(() => {});
    await cached("b", 1000, bad).catch(() => {});
    expect(bad).toHaveBeenCalledTimes(2);
  });
});

describe("글쓰기 지면 — 저장", () => {
  const before = docOf("diary", diary({}));
  it("있던 글은 바뀐 칸만, 새 글은 비지 않을 때만 만든다", () => {
    expect(writePlan(before, { ...before, body: "한강을 뛰었다. 숨이 찼다." })).toEqual({ create: false, fields: { bodyMd: "한강을 뛰었다. 숨이 찼다." } });
    expect(writePlan(before, before)).toBeNull();
    const fresh = blankDoc("memo", "2026-12-09");
    expect(writePlan(fresh, fresh)).toBeNull();
    expect(writePlan(fresh, { ...fresh, body: "우유" })).toEqual({ create: true, fields: { date: "2026-12-09", bodyMd: "우유" } });
  });
  it("saveWriting: 새 글은 POST /api/records/memo 후 번호가 붙고, 있던 글은 PATCH", async () => {
    const api = installFakeApi();
    const fresh = blankDoc("memo", "2026-12-09");
    const made = await saveWriting(fresh, { ...fresh, title: "장보기", body: "우유" });
    expect(made.id).toBe(100);
    expect(api.calls.at(-1)).toMatchObject({ method: "POST", path: "/api/records/memo", body: { fields: { date: "2026-12-09", title: "장보기", bodyMd: "우유" } } });
    await saveWriting(made, { ...made, body: "우유 달걀" });
    expect(api.calls.at(-1)).toMatchObject({ method: "PATCH", path: "/api/records/memo/100", body: { fields: { bodyMd: "우유 달걀" } } });
  });
  it("미리 보기·글자 수·머리 아래 한 줄(기분 날씨 · 곳 · 사람)", () => {
    expect(previewText({ title: "제목", body: "## 머리\n\n첫 문단\n\n![](/api/photos/1/file)\n\n- 하나" })).toBe("머리 첫 문단 • 하나");
    expect(previewText({ title: "제목만", body: "" })).toBe("제목만");
    expect(charCount("한 강 을\n뛰다")).toBe(5);
    expect(docOf("diary", diary({})).meta).toBe("🙂 ☀️ · 한강 · 하람");
  });
});

describe("글쓰기 지면 — 그림", () => {
  const doc: WritingDoc = docOf("diary", diary({ bodyMd: "## 아침\n\n해 뜨기 전에 한강을 8km 뛰었다.\n\n- 물\n- 바나나\n\n![노을](/api/photos/4/file)" }), "23:10");
  it("읽기 지면: 조작 한 줄(← 기록 · 날짜 · 지우기 · 고치기) + 명조 표제·본문 lead, 상자 없음", () => {
    const h = renderToStaticMarkup(<WritingSurface doc={doc} onClose={() => {}} onDelete={() => {}} />);
    expect(h).toContain('role="dialog"');
    expect(h).toContain('class="writing-top');
    expect(text(h)).toContain("기록 12월 8일 화요일 지우기 · 고치기");
    expect(h).toContain('class="t-display writing-title"');
    expect(text(h)).toContain("일기 · 23:10");
    expect((h.match(/class="t-lead writing-body__p"/g) ?? []).length).toBe(1);
    expect(h).toContain("writing-body__list");
    expect(h).toContain('src="/api/photos/4/file"');
    expect(h).not.toMatch(/#[0-9a-f]{6}\b/i);
  });
  it("글쓰기 지면: 제목 칸(명조 title) + 본문 칸(명조 lead) + 「다 썼어요」, 새 글은 바로 글쓰기", () => {
    const h = renderToStaticMarkup(<WritingSurface doc={blankDoc("diary", "2026-12-09")} onClose={() => {}} />);
    expect(h).toContain('class="t-title writing-write__title"');
    expect(h).toContain('class="t-lead writing-write__body"');
    expect(h).toContain('placeholder="오늘은 어땠나요"');
    expect(text(h)).toContain("다 썼어요");
    expect(text(h)).toContain("새 일기");
    // 빈 새 글은 글자 수를 띄우지 않는다(글자 수는 위 조작 줄, 저장 상태 옆) — 지면 가운데 뜬 「0자」가 없다
    expect(text(h)).not.toContain("0자");
    expect(h).not.toContain("writing-write__count");
  });
  it("글쓰기 지면 글자 수는 위 조작 줄 「저장됨 · 12자」 자리에, 본문 칸에는 고리 대신 인주 캐럿만", async () => {
    const doc = { app: "diary" as const, id: 3, date: "2026-12-09", title: "산책", body: "한강을 걸었다. 바람이 찼다." };
    const h = renderToStaticMarkup(<WritingSurface doc={doc} start="write" onClose={() => {}} />);
    const top = h.slice(h.indexOf("writing-top"), h.indexOf("writing-sheet"));
    expect(text(top)).toMatch(/저장됨 · \d+자/);
    const css = (await import("node:fs")).readFileSync(new URL("./writing.css", import.meta.url), "utf8");
    expect(css).toMatch(/\.writing \.writing-write__body:focus-visible[^{]*\{\s*outline: none;/);
    expect(css).toMatch(/caret-color: var\(--seal\)/);
  });
  it("읽기 지면: 빈 줄로 나눈 긴 글은 문단마다 <p>(14문단 → 14개), 문단 사이 여백은 0.9em", async () => {
    const md = Array.from({ length: 14 }, (_, i) => `${i + 1}번째 문단이다. 여백이 일을 한다.`).join("\n\n");
    const h = renderToStaticMarkup(<DocBody md={md} />);
    expect((h.match(/writing-body__p/g) ?? []).length).toBe(14);
    const css = (await import("node:fs")).readFileSync(new URL("./writing.css", import.meta.url), "utf8");
    expect(css).toMatch(/\.writing-body \.writing-body__p \{\s*margin: 0 0 0\.9em;/);
  });
  it("본문 블록: 제목 단계는 title, 표 같은 잠긴 블록은 원문", () => {
    const h = renderToStaticMarkup(<DocBody md={"# 큰 제목\n\n| a | b |\n|---|---|\n| 1 | 2 |"} />);
    expect(h).toContain('class="t-title writing-body__head"');
    expect(h).toContain("writing-body__raw");
  });
});

describe("본문 첨부(O-113)", () => {
  it("동영상·녹음은 재생 칸, PDF 는 새 창 링크로 — 날글자로 두지 않는다", () => {
    const h = renderToStaticMarkup(<DocBody md={"앞 글\n\n[🎬 a.mov](/api/attachments/a.mov)\n\n[🎧 b.m4a](/api/attachments/b.m4a)\n\n[📄 c.pdf](/api/attachments/c.pdf)"} />);
    expect(h).toContain('<video class="writing-body__video" src="/api/attachments/a.mov#t=0.001"');
    expect(h).toContain('<audio class="writing-body__audio" src="/api/attachments/b.m4a"');
    expect(h).toContain('<a href="/api/attachments/c.pdf" target="_blank" rel="noreferrer">');
    expect(h).not.toContain("](");
  });
});

describe("기록장에 렌즈 B 꽂기", () => {
  const MODS = import.meta.glob<LensModule>("../lenses/*/lens.tsx", { eager: true });
  const mine = ["words", "read", "photo", "place", "vault", "new"];
  it("glob 이 렌즈 B 여섯 모듈을 찾고(영상 글은 O-39 에 도구로 — 없음), 보관함·「+」만 hidden", () => {
    const ids = Object.values(MODS).map((m) => m.default.id);
    for (const id of mine) expect(ids).toContain(id);
    expect(ids).not.toContain("seen");
    const hidden = Object.values(MODS).filter((m) => m.default.hidden).map((m) => m.default.id).sort();
    expect(hidden).toEqual(["new", "vault"]);
  });
  it("기록장 렌즈 목록: 렌즈 B 가 기본 렌즈를 이기고, more() 의 내가 만든 렌즈가 「+」·보관함 앞에 놓인다", async () => {
    stubCustomApps();
    const extra = await moreLenses(MODS);
    expect(extra.length).toBeGreaterThan(0);
    const list = withMore(mergeLenses(MODS), extra);
    const shown = list.filter((l) => !l.hidden).map((l) => l.id);
    for (const id of ["words", "read", "photo", "place"]) expect(shown).toContain(id);
    expect(shown).not.toContain("seen");
    expect(shown.slice(-extra.length)).toEqual(extra.map((l) => l.id));
    expect(list.filter((l) => l.hidden).map((l) => l.id)).toEqual(["new", "vault"]);
  });
  it("옛 주소는 렌즈로: diary·memo → 글, reading → 읽은 것, vault → 보관함, 빈 주소 → 전부(videos·seen 은 nav.ts 가 도구로 옮겨 적는다)", () => {
    expect(["diary", "memo", "reading", "photos", "travel", "vault", "custom-new", "c-3"].map((k) => parseBookPath([k]).lens)).toEqual(["words", "words", "read", "photo", "place", "vault", "new", "c-3"]);
    expect(parseBookPath([]).lens).toBe("all");
  });
  it("전부: hidden 렌즈의 줄은 섞지 않고 날마다 묶는다", () => {
    const l = (id: string, hidden = false) => ({ id, label: id, grain: "", order: 1, load: async () => [], Line: () => null, ...(hidden ? { hidden } : {}) }) as LensDef;
    const e = (id: string, lens: string, date: string, time?: string) => ({ id, lens, date, title: id, raw: null, ...(time ? { time } : {}) });
    const all = mergeEntries([
      { lens: l("words"), entries: [e("a", "words", "2026-12-08", "23:10"), e("b", "words", "2026-12-09")] },
      { lens: l("vault", true), entries: [e("secret", "vault", "2026-12-09")] },
      { lens: l("photo"), entries: [e("c", "photo", "2026-12-08", "09:00")] },
    ]);
    expect(all.some((x) => x.lens === "vault")).toBe(false);
    expect(groupByDay(all).map((g) => [g.date, g.entries.map((x) => x.id)])).toEqual([
      ["2026-12-09", ["b"]],
      ["2026-12-08", ["a", "c"]],
    ]);
  });
});
