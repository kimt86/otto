// 글 렌즈(D2-5): 흐름 줄 만들기 · 달 칸 띠 · 지난해 오늘 · 줄 조판(명조 두 줄 미리 보기).
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { RecordData } from "../../records-api.ts";
import { installFakeApi } from "../../test-fake-api.ts";
import { forget } from "../../writing/lens-kit.ts";
import words, { agoPick, monthMarks, wordsEntry } from "./lens.tsx";

const rec = (id: number, o: Record<string, unknown>): RecordData => ({ id, sourceLineId: null, extId: null, createdAt: "2026-12-08T14:10:00.000Z", updatedAt: "", ...o }) as RecordData;
const text = (h: string) => h.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();

afterEach(() => {
  vi.unstubAllGlobals();
  forget();
});

describe("글 렌즈 — 약속", () => {
  it("id words · 낱말 「글」 · 결 --grain-words · 보이는 렌즈(hidden 아님)", () => {
    expect(words).toMatchObject({ id: "words", label: "글", grain: "--grain-words" });
    expect(words.hidden).toBeFalsy();
    expect(typeof words.Head).toBe("function");
    expect(typeof words.Editor).toBe("function");
  });
  it("load: 구간의 일기·메모를 GET /api/records/diary·memo?from&to 로 읽어 한 줄씩", async () => {
    const api = installFakeApi();
    api.records.set("diary", [rec(1, { date: "2026-12-08", title: "새벽 러닝", bodyMd: "해 뜨기 전에 한강을 뛰었다." })]);
    api.records.set("memo", [rec(2, { date: null, title: "장보기", bodyMd: "우유" })]);
    const es = await words.load({ from: "2026-12-01", to: "2026-12-09" });
    expect(api.calls.map((c) => c.path).sort()).toEqual(["/api/records/diary?from=2026-12-01&to=2026-12-09&limit=500", "/api/records/memo?from=2026-12-01&to=2026-12-09&limit=500"]);
    expect(es.map((e) => [e.lens, e.title])).toEqual([
      ["words", "새벽 러닝"],
      ["words", "장보기"],
    ]);
  });
});

describe("글 렌즈 — 셈", () => {
  it("흐름 줄: 날짜 없는 메모는 만든 날, 제목이 없으면 본문 앞", () => {
    const e = wordsEntry("memo", rec(3, { date: null, title: "", bodyMd: "- 우유\n- 달걀", createdAt: "2026-12-03T01:00:00.000Z" }))!;
    expect(e.date).toBe("2026-12-03");
    expect(e.title).toBe("• 우유 • 달걀");
  });
  it("달 칸 띠: 이번 달 날 수만큼, 쓴 날·오늘·올 날", () => {
    const m = monthMarks("2026-12-09", ["2026-12-01", "2026-12-08", "2026-12-09", "2026-11-30"]);
    expect(m.days).toHaveLength(31);
    expect(m.written).toBe(3);
    expect(m.passed).toBe(9);
    expect(m.days[8]).toEqual({ date: "2026-12-09", on: true, today: true, future: false });
    expect(m.days[9]!.future).toBe(true);
  });
  it("지난해 오늘: 한 해 → 반년 → 석 달 → 한 달 전 같은 날 차례로 찾는다", () => {
    const a = rec(1, { date: "2025-12-09", title: "작년" });
    const b = rec(2, { date: "2026-09-09", title: "석 달" });
    expect(agoPick("2026-12-09", [b, a])).toMatchObject({ label: "지난해 오늘", record: { title: "작년" } });
    expect(agoPick("2026-12-09", [b])).toMatchObject({ label: "석 달 전 오늘" });
    expect(agoPick("2026-12-09", [])).toBeNull();
  });
});

describe("글 렌즈 — 그림", () => {
  it("일기 줄은 명조 lead 두 줄 미리 보기 + caption 「일기 · 제목 · 기분」", () => {
    const e = wordsEntry("diary", rec(1, { date: "2026-12-08", title: "새벽 러닝", mood: "🙂", bodyMd: "해 뜨기 전에 한강을 8km 뛰었다.\n\n숨이 찼다." }))!;
    const Line = words.Line;
    const h = renderToStaticMarkup(<Line entry={e} />);
    expect(h).toContain('class="t-lead words-line__preview"');
    expect(text(h)).toContain("해 뜨기 전에 한강을 8km 뛰었다. 숨이 찼다.");
    expect(text(h)).toContain("일기 · 새벽 러닝 · 🙂");
  });
  it("메모 줄은 제목 + 본문 그대로(고딕), caption 「메모 · 라벨」", () => {
    const e = wordsEntry("memo", rec(2, { date: "2026-12-01", title: "이사", bodyMd: "전입 신고", tags: ["집"] }))!;
    const Line = words.Line;
    const h = renderToStaticMarkup(<Line entry={e} />);
    expect(h).not.toContain("t-lead");
    expect(text(h)).toContain("이사 전입 신고");
    expect(text(h)).toContain("메모 · 집");
  });
  it("대표 자리: 달 칸 띠(그 달 날 수) + 「오늘 일기 쓰기 · 메모 쓰기」, 상자·hex 없음", () => {
    const Head = words.Head!;
    const h = renderToStaticMarkup(<Head range={{ from: "2026-12-01", to: "2026-12-09" }} entries={[]} />);
    const days = new Date(new Date().getFullYear(), new Date().getMonth() + 1, 0).getDate();
    expect((h.match(/class="words-strip__day/g) ?? []).length).toBe(days);
    expect(text(h)).toContain("오늘 일기 쓰기");
    expect(text(h)).toContain("메모 쓰기");
    expect(h).not.toMatch(/#[0-9a-f]{3,6}\b/i);
  });
});

describe("글 렌즈 — 새 글 → 자동 저장 → 계속 쓰기(D2-5 고칠 점 1)", () => {
  it("대표 자리에서 연 글쓰기 지면은 Head 밖에 있어, 자동 저장 뒤 다시 그려도(다시 마운트돼도) 열린 채 저장된 글로 이어진다", async () => {
    const { wordsSurface } = await import("./lens.tsx");
    const { blankDoc } = await import("../../writing/writing-model.ts");
    const { lensChanged } = await import("../../writing/lens-kit.ts");
    installFakeApi();
    const Head = words.Head!;
    const range = { from: "2026-11-01", to: "2026-12-09" };
    wordsSurface.set({ doc: blankDoc("memo", "2026-12-09"), start: "write" });
    expect(renderToStaticMarkup(<Head range={range} entries={[]} />)).toContain("writing-write__body");
    // 첫 자동 저장: 번호가 붙은 글로 바꿔 두고 흐름에 다시 읽기를 알린다
    wordsSurface.saved({ app: "memo", id: 41, date: "2026-12-09", title: "", body: "첫 문장" });
    lensChanged("words");
    const again = renderToStaticMarkup(<Head range={range} entries={[]} />);
    expect(again).toContain("writing-write__body");
    expect(again).toContain("첫 문장");
    expect(wordsSurface.get()?.doc.id).toBe(41);
    wordsSurface.set(null);
    expect(renderToStaticMarkup(<Head range={range} entries={[]} />)).not.toContain("writing-write__body");
  });
  it("기록장 구간 자료는 다시 읽는 동안(rev 만 바뀜) 앞 자료를 그대로 — 대표 자리가 내려갔다 붙지 않는다. 렌즈·구간이 바뀌면 기다림", async () => {
    const { rangeView } = await import("../../book/book.tsx");
    const st = { key: "words|2026-11-01|2026-12-09|money,words|0", entries: [] };
    expect(rangeView(st, "words|2026-11-01|2026-12-09|money,words|0")).toBe(st);
    expect(rangeView(st, "words|2026-11-01|2026-12-09|money,words|1")).toBe(st);
    expect(rangeView(st, "read|2026-11-01|2026-12-09|money,words|1")).toBeNull();
    expect(rangeView(st, "")).toBeNull();
    expect(rangeView(null, "words|a|b|c|1")).toBeNull();
  });
  it("달 칸 띠: 높이 14 작은 칸 — 빈 날 hairline, 쓴 날 먹, 오늘 인주(굵은 막대 아님)", async () => {
    const css = (await import("node:fs")).readFileSync(new URL("./lens.css", import.meta.url), "utf8");
    expect(css).toMatch(/\.words-strip \{[^}]*height: 14px;/);
    expect(css).not.toMatch(/height: 40px/);
    expect(css).toMatch(/\.words-strip__day\.is-today\.is-on \{[^}]*background: var\(--seal\)/);
  });
});
