// 내가 만든 렌즈(D2-5): 한 문장 → 칸 초안 · 만든 렌즈가 렌즈 줄에 낱말로 · 같은 줄 꼴 · 하루 값.
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { CustomRowData, CustomSpecInfo } from "../../extra-api.ts";
import { forget } from "../../writing/lens-kit.ts";
import { installFakeApi } from "../../test-fake-api.ts";
import { draftLens, subjectOf } from "./draft.ts";
import plus, { customLens, customLensId, dayTotal, mainCol, more, oneUnit, rowWhen, unitsOnce } from "./lens.tsx";

const text = (h: string) => h.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
const water: CustomSpecInfo = {
  format: 1,
  cols: [
    { key: "date", header: "날짜", kind: "date", required: true },
    { key: "time", header: "시각", kind: "time" },
    { key: "amount", header: "양", kind: "number", unit: "ml" },
    { key: "kind", header: "종류", kind: "select", options: ["물", "차"] },
  ],
  date: "date",
  record: { title: "{kind} {amount}", sub: "{time}" },
};
const row = (id: number, data: CustomRowData["data"]): CustomRowData => ({ id, appId: 7, date: null, data, createdAt: "2026-12-08T00:00:00.000Z", updatedAt: "" });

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

describe("한 문장 → 칸 초안", () => {
  it("세는 것의 이름을 뽑는다", () => {
    expect(subjectOf("커피 잔 수를 기록하고 싶어")).toBe("커피");
    expect(subjectOf("오토야, 물 마신 양을 기록하고 싶어요")).toBe("물");
    expect(subjectOf("명상한 시간을 적고 싶어")).toBe("명상");
    expect(subjectOf("하루 기분")).toBe("하루 기분");
  });
  it("커피 → 잔 수(숫자, 잔) + 날짜·시각·메모, 줄 이름 「커피 {amount}」", () => {
    const d = draftLens("커피 잔 수를 기록하고 싶어")!;
    expect(d.name).toBe("커피");
    expect(d.unit).toBe("잔");
    expect(d.spec.cols.map((c) => [c.key, c.kind, c.unit ?? ""])).toEqual([
      ["date", "date", ""],
      ["time", "time", ""],
      ["amount", "number", "잔"],
      ["note", "text", ""],
    ]);
    expect(d.spec.cols[2]!.header).toBe("잔 수");
    expect(d.spec.date).toBe("date");
    expect(d.spec.record?.title).toBe("커피 {amount}");
    expect(d.say).toContain("‘커피’를 잔 단위로 셀게요");
  });
  it("물 → ml, 명상 → 분(「시간」은 이름이라 아는 단위가 이긴다), 기분 → 다섯 점, 모르는 것 → 번", () => {
    expect(draftLens("물 마신 양")!.unit).toBe("ml");
    expect(draftLens("명상한 시간")!.unit).toBe("분");
    const mood = draftLens("하루 기분")!;
    expect(mood.kind).toBe("rating");
    expect(mood.spec.cols[2]).toMatchObject({ kind: "rating", max: 5 });
    expect(draftLens("뜨개질")!.unit).toBe("번");
    expect(draftLens("   ")).toBeNull();
  });
});

describe("만든 렌즈", () => {
  it("more(): 보관하지 않은 직접 만드는 앱마다 렌즈 하나(id c-<번호>, 낱말 = 이름)", async () => {
    stubCustomApps();
    const ls = await more();
    expect(ls.map((l) => [l.id, l.label])).toEqual([
      ["c-3", "물 마시기"],
      ["c-5", "컨디션"],
    ]);
    for (const l of ls) {
      expect(l.id).toMatch(/^c-\d+$/);
      expect(l.hidden).toBeFalsy();
      expect(l.grain).toBe("--ink-3");
      expect(l.order).toBeGreaterThanOrEqual(300);
      expect(l.order).toBeLessThan(plus.order);
    }
  });
  it("템플릿이 단위를 이미 붙였으면 한 번만: 250mlml → 250ml, 7시간시간 → 7시간", () => {
    expect(oneUnit("물 250mlml", "ml")).toBe("물 250ml");
    expect(unitsOnce("잠 7시간시간 · 물 1mlml", { format: 1, cols: [{ key: "a", header: "a", kind: "number", unit: "시간" }, { key: "b", header: "b", kind: "number", unit: "ml" }] })).toBe("잠 7시간 · 물 1ml");
    expect(oneUnit("시간시간", "시간")).toBe("시간시간");
  });
  it("세는 칸·하루 값(숫자는 합, 별점은 평균, 없으면 줄 수)·날짜와 시각", () => {
    expect(mainCol(water)?.key).toBe("amount");
    expect(dayTotal(water, [row(1, { amount: 300 }), row(2, { amount: 250 })])).toBe(550);
    const rating: CustomSpecInfo = { format: 1, cols: [{ key: "s", header: "점수", kind: "rating", max: 5 }] };
    expect(dayTotal(rating, [row(1, { s: 4 }), row(2, { s: 2 })])).toBe(3);
    expect(dayTotal({ format: 1, cols: [{ key: "t", header: "글", kind: "text" }] }, [row(1, {}), row(2, {})])).toBe(2);
    expect(rowWhen(water, row(1, { date: "2026-12-07", time: "08:30" }))).toEqual({ date: "2026-12-07", time: "08:30" });
  });
  it("load 는 구간 안 줄만, 줄 꼴은 다른 렌즈와 같다(제목 + caption)", async () => {
    installFakeApi({ customRows: { 7: [row(1, { date: "2026-12-08", time: "10:30", amount: 300, kind: "물" }), row(2, { date: "2026-11-01", amount: 500, kind: "물" })] as never } });
    const l = customLens({ id: 7, name: "물 마시기", spec: water });
    expect(l.id).toBe(customLensId(7));
    expect(l.label).toBe("물 마시기");
    const es = await l.load({ from: "2026-12-01", to: "2026-12-09" });
    expect(es.map((e) => [e.date, e.time, e.title])).toEqual([["2026-12-08", "10:30", "물 300ml"]]);
    const Line = l.Line;
    const h = renderToStaticMarkup(<Line entry={es[0]!} />);
    expect(text(h)).toBe("물 300ml"); // 아래 줄이 시각뿐이면 줄 앞 시각과 겹쳐 뺀다
    expect(h).toContain("mine-line__title");
  });
  it("「+」 는 hidden 렌즈(흐름에 줄 없음), 대표 자리는 「무엇을 세고 싶으세요?」 + 예시", async () => {
    expect(plus).toMatchObject({ id: "new", label: "+", hidden: true });
    expect(await plus.load({ from: "", to: "" })).toEqual([]);
    const Head = plus.Head!;
    const h = text(renderToStaticMarkup(<Head range={{ from: "", to: "" }} entries={[]} />));
    expect(h).toContain("무엇을 세고 싶으세요?");
    expect(h).toContain("커피 잔 수를 기록하고 싶어");
  });
});
