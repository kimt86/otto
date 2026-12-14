// 남은 한글 세기(O-51 ②-2a) 시험 — 주석·정규식·표지는 빼고, 글·JSX 글·템플릿 글은 센다.
import { describe, expect, it } from "vitest";
import { scanHangul, skipFile, stripCommentsAndRegex } from "./hangul-scan.ts";

const lines = (src: string) => scanHangul(src).map((h) => `${h.kind}:${h.line}`);

describe("scanHangul", () => {
  it("주석은 세지 않는다", () => {
    expect(lines("// 한글 주석\n/* 여러\n줄 */\nconst a = 1;")).toEqual([]);
  });
  it("글·템플릿·JSX 글은 센다", () => {
    const src = ['const a = "안녕";', "const b = `값 ${a} 끝`;", "const c = <p>보이는 글</p>;", "const d = <Foo />; const e = <p>{x}</p>;"].join("\n");
    expect(lines(src)).toEqual(["ui:1", "ui:2", "ui:3"]);
  });
  it("정규식 글자는 세지 않는다(한국어 말 읽기 규칙)", () => {
    expect(lines('const r = /내일|모레/u;\nif (/해 ?줘$/.test(s)) x();\nconst q = a / b; // 나누기')).toEqual([]);
  });
  it("템플릿 안 ${} 의 중괄호를 지나도 다음 줄을 잘못 먹지 않는다", () => {
    expect(lines("const a = `${ {x: 1}.x }`;\nconst b = \"글\";")).toEqual(["ui:2"]);
  });
  it("i18n-ignore 줄 표지(같은 줄·윗줄)와 i18n-ignore-file 파일 표지", () => {
    expect(lines('const w = ["오늘", "내일"]; // i18n-ignore: 말 읽기 낱말\n// i18n-ignore\nconst v = "모레";\nconst u = "글";')).toEqual(["ui:4"]);
    expect(lines('// i18n-ignore-file: 모델 지시문\nconst SYS = "너는 OTTO 다";')).toEqual([]);
  });
  it("로그 줄은 따로(log)", () => {
    expect(lines('this.log(`실패: ${e}`);\nconsole.warn("경고");\nd.log?.("주인");')).toEqual(["log:1", "log:2", "log:3"]);
  });
  it("지운 글은 같은 길이·같은 줄", () => {
    const src = "a // 한\n/* 둘 */ b";
    const { code } = stripCommentsAndRegex(src);
    expect(code.length).toBe(src.length);
    expect(code.split("\n").length).toBe(2);
  });
});

describe("skipFile", () => {
  it("시험·자료·글 묶음은 세지 않는다", () => {
    expect(skipFile("apps/web/src/today/today.test.tsx")).toBe(true);
    expect(skipFile("apps/core/src/db/fixtures/x.ts")).toBe(true);
    expect(skipFile("apps/web/src/records/test-fake-api.ts")).toBe(true);
    expect(skipFile("packages/shared/src/i18n/ko/setup.ts")).toBe(true);
    expect(skipFile("apps/web/src/today/today.tsx")).toBe(false);
  });
});
