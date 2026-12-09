// 기록 화면 코드에 구글·나날로그 lib 이 없다(U37a 받아들임 — grep 시험). 기록 원본이 OTTO DB 라(O-15) 화면은 /api/records/* 만 부른다.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const DIR = import.meta.dirname;
const files = (dir: string): string[] =>
  readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? files(p) : /\.(tsx?|css)$/.test(n) && !/\.test\.tsx?$/.test(n) ? [p] : [];
  });
const src = files(DIR);
const importsOf = (text: string) => [...text.matchAll(/(?:^|\n)\s*(?:import|export)\s[^;]*?from\s+["']([^"']+)["']|import\(\s*["']([^"']+)["']\s*\)|@import\s+["']([^"']+)["']/g)].map((m) => m[1] ?? m[2] ?? m[3]!);

describe("기록 화면 코드에 구글·나날로그 lib 이 없다", () => {
  it("records/ 의 화면 파일(시험 제외)이 여럿 있다", () => {
    expect(src.length).toBeGreaterThan(10);
  });
  it("import 에 nanalog·lib/·google·gapi 가 없다", () => {
    const bad = src.flatMap((f) => importsOf(readFileSync(f, "utf8")).filter((s) => /nanalog|(^|\/)lib\/|google|gapi/i.test(s)).map((s) => `${f.slice(DIR.length + 1)} → ${s}`));
    expect(bad).toEqual([]);
  });
  it("구글 API·드라이브·문서 주소를 부르지 않는다", () => {
    const bad = src.filter((f) => /googleapis\.com|docs\.google\.com|drive\.google\.com|accounts\.google\.com|\/api\/nanalog/.test(readFileSync(f, "utf8"))).map((f) => f.slice(DIR.length + 1));
    expect(bad).toEqual([]);
  });
  it("앱 틀은 기록 화면을 records/book/book.tsx 에서만 가져오고, 웹 어디에도 nanalog 폴더 import 가 없다", () => {
    const app = readFileSync(join(DIR, "..", "App.tsx"), "utf8");
    expect(importsOf(app)).toContain("./records/book/book.tsx");
    const all = files(join(DIR, ".."));
    expect(all.flatMap((f) => importsOf(readFileSync(f, "utf8")).filter((s) => /(^|\/)nanalog(\/|$|\.)/.test(s)))).toEqual([]);
  });
});
