// 영어판 장치(O-51 ②-2a) 시험 — t() 자리표·셈 꼴·없는 열쇠 되돌림·언어 바꾸기·답 언어 지시.
import { afterEach, describe, expect, it } from "vitest";
import { interpolate, language, makeI18n, onLanguage, placeholders, render, setLanguage, withAnswerLanguage, type BundleShape } from "./index.ts";

const ko = {
  demo: {
    hello: "안녕, {name}",
    count: "{count}개",
    plain: "그대로",
    onlyKo: "한국어만",
  },
} as const;
const en = {
  demo: {
    hello: "Hello, {name}",
    count: { one: "{count} item", other: "{count} items" },
    plain: "As is",
    onlyKo: "Korean only",
  },
} satisfies BundleShape<typeof ko>;

afterEach(() => setLanguage("ko"));

describe("t()", () => {
  it("자리표를 채우고, 지금 언어를 따른다", () => {
    const i = makeI18n(ko, { en });
    expect(i.t("demo.hello", { name: "민준" })).toBe("안녕, 민준");
    setLanguage("en");
    expect(i.t("demo.hello", { name: "Minjun" })).toBe("Hello, Minjun");
    expect(language()).toBe("en");
  });
  it("셈 꼴: en 은 one/other, ko 는 글 하나", () => {
    const i = makeI18n(ko, { en });
    expect(i.tIn("en", "demo.count", { count: 1 })).toBe("1 item");
    expect(i.tIn("en", "demo.count", { count: 3 })).toBe("3 items");
    expect(i.tIn("ko", "demo.count", { count: 3 })).toBe("3개");
  });
  it("그 언어 묶음이 없으면(웹이 en 을 아직 안 받음) ko, ko 에도 없으면 열쇠 그대로", () => {
    const i = makeI18n(ko);
    setLanguage("en");
    expect(i.t("demo.plain")).toBe("그대로");
    expect(i.has("en")).toBe(false);
    i.add("en", en);
    expect(i.t("demo.plain")).toBe("As is");
    expect((i.t as (k: string) => string)("demo.missing")).toBe("demo.missing");
    expect((i.t as (k: string) => string)("nodot")).toBe("nodot");
  });
  it("값이 빠진 자리표는 {이름} 그대로(빈칸보다 찾기 쉽다)", () => {
    expect(interpolate("{a} 와 {b}", { a: 1 })).toBe("1 와 {b}");
    expect(render({ one: "# {count}", other: "{count} many" }, "en", { count: 2 })).toBe("2 many");
  });
  it("자리표 이름 읽기(짝 검사용) — 셈 꼴은 count 를 더한다", () => {
    expect(placeholders("안녕 {name}, {when}")).toEqual(["name", "when"]);
    expect(placeholders({ one: "{count} day", other: "{count} days in {where}" })).toEqual(["count", "where"]);
  });
  it("열쇠·자리표가 틀리면 typecheck 가 막는다", () => {
    const i = makeI18n(ko, { en });
    // @ts-expect-error 없는 열쇠
    i.t("demo.nope");
    // @ts-expect-error 자리표 값이 빠짐
    i.t("demo.hello");
    // @ts-expect-error 다른 자리표 이름
    i.t("demo.hello", { who: "x" });
    expect(i.t("demo.plain")).toBe("그대로");
  });
  it("모르는 언어는 바꾸지 않고, 바뀌면 알린다", () => {
    const seen: string[] = [];
    const off = onLanguage((l) => seen.push(l));
    expect(setLanguage("fr")).toBe(false);
    expect(setLanguage("en")).toBe(true);
    expect(setLanguage("en")).toBe(true);
    off();
    setLanguage("ko");
    expect(seen).toEqual(["en"]);
  });
});

describe("모델 지시문 정책", () => {
  it("ko 는 받은 지시문 그대로(같은 바이트) — 운영 지시문이 바뀌지 않는다", () => {
    const sys = "너는 OTTO 다. 짧게 답한다.";
    expect(withAnswerLanguage(sys, "ko")).toBe(sys);
    setLanguage("ko");
    expect(withAnswerLanguage(sys)).toBe(sys);
  });
  it("en 은 끝에 영어로 답하라는 한 단락만 붙인다", () => {
    const sys = "너는 OTTO 다.";
    const out = withAnswerLanguage(sys, "en");
    expect(out.startsWith(`${sys}\n\n`)).toBe(true);
    expect(out).toMatch(/English/);
    expect(out).toMatch(/JSON format is required, keep its keys/);
  });
});
