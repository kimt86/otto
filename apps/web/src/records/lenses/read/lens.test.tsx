// 읽은 것 렌즈(D2-5): 쪽수 꼬리 · 구간의 일(시작·진척·다 읽음) · 대표 자리(책 이름 title + 쪽수 진척 선).
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { RecordData } from "../../records-api.ts";
import { forget } from "../../writing/lens-kit.ts";
import read, { Book, BookEditor, daysSince, noteText, pagesOf, readEntries, withPages, type ReadRaw } from "./lens.tsx";

const book = (o: Record<string, unknown>): RecordData => ({ id: 5, sourceLineId: null, extId: null, createdAt: "", updatedAt: "2026-12-08T11:00:00.000Z", title: "디자인의 빈자리", author: "정무진", ...o }) as RecordData;
const text = (h: string) => h.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
const R = { from: "2026-11-25", to: "2026-12-09" };

afterEach(() => {
  vi.unstubAllGlobals();
  forget();
});

describe("읽은 것 — 쪽수 꼬리", () => {
  it("한 줄 평 끝 「164/320쪽」을 읽고, 붙이고, 바꾸고, 뗀다", () => {
    expect(pagesOf("좋은 책 164/320쪽")).toEqual({ page: 164, total: 320 });
    expect(pagesOf("164 / 320 쪽")).toEqual({ page: 164, total: 320 });
    expect(pagesOf("400/320쪽")).toEqual({ page: 320, total: 320 });
    expect(pagesOf("쪽수 없음")).toBeNull();
    expect(noteText("좋은 책 164/320쪽")).toBe("좋은 책");
    expect(withPages("좋은 책", 12, 300)).toBe("좋은 책 12/300쪽");
    expect(withPages("좋은 책 164/320쪽", 200, 320)).toBe("좋은 책 200/320쪽");
    expect(withPages("164/320쪽", 1, null)).toBe("");
  });
});

describe("읽은 것 — 흐름 줄", () => {
  it("구간 안 시작일·완독일, 읽는 중이면 고친 날(쪽수가 있을 때)이 줄이 된다", () => {
    const es = readEntries(book({ status: "reading", started: "2026-12-01", note: "164/320쪽" }), R);
    expect(es.map((e) => [e.date, (e.raw as ReadRaw).event])).toEqual([
      ["2026-12-08", "progress"],
      ["2026-12-01", "start"],
    ]);
    expect(readEntries(book({ status: "done", started: "2026-10-01", finished: "2026-12-02" }), R).map((e) => (e.raw as ReadRaw).event)).toEqual(["done"]);
    expect(readEntries(book({ status: "want" }), R)).toEqual([]);
  });
  it("줄 조판: 책 이름은 명조, 진척은 「164쪽까지 · 51%」, 다 읽음은 별", () => {
    const Line = read.Line;
    const [p] = readEntries(book({ status: "reading", note: "164/320쪽" }), R);
    expect(text(renderToStaticMarkup(<Line entry={p!} />))).toBe("디자인의 빈자리 164쪽까지 · 51%");
    const [d] = readEntries(book({ status: "done", finished: "2026-12-02", rating: 4 }), R);
    expect(text(renderToStaticMarkup(<Line entry={d!} />))).toBe("디자인의 빈자리 다 읽음 · ★★★★");
    expect(renderToStaticMarkup(<Line entry={d!} />)).toContain("read-line__title");
  });
  it("며칠째: 시작일 포함", () => {
    expect(daysSince("2026-12-01", "2026-12-09")).toBe(9);
  });
});

describe("읽은 것 — 대표 자리", () => {
  it("읽는 책: 책 이름 title(명조) + 저자·며칠째 + 쪽수 진척 선(164/320)", () => {
    const h = renderToStaticMarkup(<Book r={book({ status: "reading", started: "2026-12-01", note: "164/320쪽" })} today="2026-12-09" />);
    expect(h).toContain('class="t-title read-book__title"');
    expect(h).toContain('role="progressbar"');
    expect(h).toContain('aria-valuenow="164"');
    expect(text(h)).toContain("정무진 · 9일째");
    expect(text(h)).toContain("164 / 320");
  });
  it("쪽수가 없으면 진척 선 대신 「읽은 쪽 적기」", () => {
    const h = renderToStaticMarkup(<Book r={book({ status: "reading", note: "" })} today="2026-12-09" />);
    expect(h).not.toContain("progressbar");
    expect(text(h)).toContain("읽은 쪽 적기");
  });
});

describe("읽은 것 — 펼친 칸", () => {
  it("읽은 쪽 / 전체 쪽 · 상태 낱말 · 한 줄 평 칸", () => {
    const h = renderToStaticMarkup(<BookEditor record={book({ status: "reading", note: "좋다 10/200쪽" })} onDone={() => {}} />);
    expect(text(h)).toContain("읽은 쪽");
    expect(text(h)).toContain("전체 쪽");
    expect(h).toContain('value="10"');
    expect(h).toContain('value="200"');
    expect(h).toContain('value="좋다"');
    expect(text(h)).toContain("읽는 중");
    expect(text(h)).toContain("다 읽음");
  });
  it("약속: id read · 낱말 「읽은 것」 · 결 --grain-read", () => {
    expect(read).toMatchObject({ id: "read", label: "읽은 것", grain: "--grain-read" });
  });
});

describe("읽은 것 — 펼친 칸 조작 한 줄(D2-5 고칠 점 12)", () => {
  it("상태 낱말 넷은 한 줄(줄바꿈 없음), 조작은 「저장 · 지우기 · 접기」 한 줄", async () => {
    const { BookEditor } = await import("./lens.tsx");
    const r = { id: 1, sourceLineId: null, extId: null, createdAt: "", updatedAt: "", title: "밤의 도시 산책", status: "reading", note: "48/236쪽" } as never;
    const h = renderToStaticMarkup(<BookEditor record={r} onDone={() => {}} onDelete={() => {}} />);
    const t = h.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
    expect(t).toMatch(/저장 · 지우기 · 접기/);
    expect(t).not.toContain("그만");
    const css = (await import("node:fs")).readFileSync(new URL("./lens.css", import.meta.url), "utf8");
    expect(css).toMatch(/\.read-edit__status \{[^}]*flex-wrap: nowrap;/);
  });
});
