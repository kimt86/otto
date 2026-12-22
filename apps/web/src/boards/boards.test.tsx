// 대시보드 화면(O-81): 모아 보기 글 · 색 자리 · 갈래 끄기 · 견줌 없음 · 여는 셈.
import type { BoardSpec, PartData, SeriesRow } from "@otto/shared/board";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { setLanguage } from "@otto/shared/i18n";
import en from "@otto/shared/i18n/en/all-web";
import { addBundle } from "../i18n.ts";
import { parseHash } from "../nav.ts";
import { saysSize } from "../otto/turn.tsx";
import { BoardView } from "./board-view.tsx";
import { openedKey, shelfHref, shelfName, type ShelfItem } from "./boards-api.ts";
import { faceOf } from "./face.ts";
import { queryName, shortText, tickText, valueText } from "./format.ts";

beforeAll(() => addBundle("en", en));
afterEach(() => setLanguage("ko"));
const TODAY = "2026-12-22";
const text = (h: string) => h.replace(/<!-- -->/g, "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
const series = (rows: SeriesRow[], last: string | null = rows.at(-1)?.[0] ?? null): PartData => ({ kind: "series", s: { op: "sum", unit: "won", app: "가계부", rows, last } });
const money: ShelfItem = { key: "lens:money", title: null, unit: "month", span: 3, part: { kind: "bars", q: { app: "ledger", field: "amount" } }, data: series([["2026-10-03", "", 5000, 1], ["2026-12-02", "", 9500, 1]]), last: "2026-12-02" };

describe("모아 보기 글", () => {
  it("앞 기간에 기록이 없으면 견주지 않고 그렇게 말한다", () => {
    expect(faceOf(money, TODAY)).toEqual({ big: "이번 달 9,500원", sub: "지난달 이맘때 기록이 없어 견주지 않음", quiet: false });
  });
  it("같은 날수까지만 견준다", () => {
    const x = { ...money, data: series([["2026-11-10", "", 4000, 1], ["2026-11-25", "", 90000, 1], ["2026-12-02", "", 9500, 1]]) };
    expect(faceOf(x, TODAY).sub).toBe("지난달 이맘때보다 5,500원 많음");
  });
  it("요즘 적지 않은 기록은 0 이 아니라 마지막 날", () => {
    expect(faceOf({ ...money, data: series([], "2026-04-21"), last: "2026-04-21" }, TODAY)).toEqual({ big: "마지막 4월 21일", sub: "요즘 기록 없음", quiet: true });
  });
  it("이름과 주소", () => {
    expect([shelfName(money), shelfHref("lens:custom-7"), shelfHref("board:abcde12345")]).toEqual(["가계부", "#/records/custom-7", "#/board/abcde12345"]);
  });
});

describe("글", () => {
  it("돈·줄임·칸 이름", () => {
    expect([valueText(608000, "won"), valueText(null, "km"), shortText(608000, "won"), shortText(9500, "won"), tickText("2026-12-14", "week")]).toEqual(["608,000원", "–", "60.8만", "9,500", "12.14"]);
    expect(queryName({ app: "workout", field: "distance_km", kind: "run" }, { app: "운동", op: "max" })).toBe("달리기 최고");
    setLanguage("en");
    expect([valueText(608000, "won"), shortText(608000, "won")]).toEqual(["₩608,000", "608k"]);
  });
});

describe("대시보드 한 벌", () => {
  const q = { app: "ledger", field: "amount" };
  const spec: BoardSpec = { unit: "month", spans: [3, 6], span: 3, parts: [{ kind: "number", q, compare: true }, { kind: "bars", q, split: "category" }, { kind: "rank", q, by: "category" }, { kind: "add" }] };
  const rows: SeriesRow[] = ["식비", "쇼핑", "교통", "구독", "카페", "의료", "선물"].map((k, i) => [`2026-12-0${i + 1}`, k, 7000 - i * 1000, 1]);
  const all = series(rows);
  const draw = (off: string[]) => text(renderToStaticMarkup(<BoardView id="abcde12345" spec={spec} state={{ off }} data={[all, all, all, { kind: "none" }]} today={TODAY} />));
  it("갈래는 다섯까지 이름, 나머지는 「그 밖」", () => {
    expect(draw([])).toContain("식비 쇼핑 교통 구독 카페 그 밖 3달 6달");
    expect(draw([])).toContain("28,000원");
  });
  it("끈 갈래는 숫자와 순위에서도 빠지고, 그렇다고 적는다", () => {
    const h = draw(["식비", "__rest"]);
    expect(h).toContain("18,000원");
    expect(h).toContain("켠 갈래만 셈");
  });
  it("읽지 못한 부분만 못 읽었다고 한다", () => {
    const h = text(renderToStaticMarkup(<BoardView id="abcde12345" spec={spec} state={{}} data={[{ kind: "error" }, all, all, { kind: "none" }]} today={TODAY} />));
    expect(h).toContain("이 부분은 기록을 읽지 못해");
    expect(h).toContain("식비");
  });
});

describe("연 횟수", () => {
  it("기록 화면과 대시보드만 센다 — 모아 보기·날마다·보관함은 아니다", () => {
    const key = (h: string) => openedKey(parseHash(h).route);
    expect(["#/records/money/month", "#/board/abcde12345", "#/records", "#/records/all/day", "#/records/vault", "#/records/new", "#/today"].map(key)).toEqual(["lens:money", "board:abcde12345", null, null, null, null, null]);
  });
});

describe("PC 대화의 글 크기", () => {
  it("짧은 답 · 두 단 · 그대로", () => {
    expect(saysSize("이번 달은 60만 8,000원 썼어요.")).toBe("short");
    expect(saysSize("- 하나\n- 둘")).toBeUndefined();
    expect(saysSize("가".repeat(500))).toBe("spread");
    expect(saysSize(`${"가".repeat(500)}\n| a | b |`)).toBeUndefined();
    expect(saysSize("가".repeat(2000))).toBeUndefined();
  });
});
