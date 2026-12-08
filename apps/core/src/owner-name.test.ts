// 실제 사용자 이름 규칙 시험(F2-1 — F1-8 열림 줄 「F1-8b」): 안경 주인·앱 주인의 실제 이름은 코드에 박지 않는다.
// 모델 지시문은 cfg.ownerName(OTTO_OWNER_NAME, 기본 「사용자」)을 받는 함수로, 신상 문장은 OTTO_OWNER_PROFILE 로 옮겼다.
// 살피는 곳:
//   (a) apps·connectors·packages 의 시험 아닌 소스(.ts·.tsx·.mjs·.js) — 주석까지 파일 전체(F3-3 에서 주석 이력 인용까지 넓힘)
//   (b) 모든 *.test.ts(x) — 주석까지 파일 전체
//   (c) apps·connectors·packages·scripts 의 .json·.html·.plist·.template·.sh·.css·.md — 파일 전체(주석 포함)
//   (d) 저장소 맨 위 .md(README·NOTES·CURRENT 등). docs/ 의 결정·회의 기록은 범위 밖(기본값, docs/open-items/F3-3.md)
// 이름 글자는 이 시험에 박지 않는다: 한글 글자 줄에서 이름 길이만큼 잘라 소금 친 sha256 을 비교한다.
// 해시는 가림일 뿐 비밀이 아니다(두 글자 이름은 다 대 보면 풀린다) — 저장소 글에 이름이 그대로 안 보이게 하는 것이 목적.
// 저장 열쇠(facts.ts OWNER·said_by 의 로마자 값)는 한글이 아니라 이 시험이 보지 않는다.
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = path.resolve(import.meta.dirname, "../../..");
const SKIP = new Set(["node_modules", "dist", "dist-remote", ".vite", "coverage"]);
const SALT = "otto-owner-name/v1:";

/** 이름 해시(소금 + 글자) — 글자 수별로 */
const NAME_HASHES: readonly { len: number; sha256: string }[] = [
  { len: 2, sha256: "ed3ee5240c7abd0550724081dac65954ee3b28f151186b4f74c548dccc696c66" },
];

const hash = (s: string): string => createHash("sha256").update(SALT + s).digest("hex");

/** 글에서 이름 해시와 맞는 조각이 있으면 그 위치(글자 index) 목록 — 한글 글자 줄 안에서만 자른다 */
export function nameHits(text: string, hashes: readonly { len: number; sha256: string }[] = NAME_HASHES): number[] {
  const hits: number[] = [];
  for (const m of text.matchAll(/[가-힣]+/g)) {
    const run = m[0];
    for (const h of hashes) {
      for (let i = 0; i + h.len <= run.length; i++) {
        if (hash(run.slice(i, i + h.len)) === h.sha256) hits.push((m.index ?? 0) + i);
      }
    }
  }
  return hits;
}

/**
 * TS/JS 글에서 주석을 공백으로 바꾼 글(줄 번호가 그대로 맞게 줄바꿈은 남긴다).
 * 문자열·템플릿(${…} 안 코드 포함)·정규식 리터럴을 알아보고 그 안의 // 나 /* 는 주석으로 보지 않는다.
 */
export function stripComments(src: string): string {
  let out = "";
  let i = 0;
  const n = src.length;
  // 템플릿 안 ${ } 의 중괄호 깊이 — 0 이 되는 } 를 만나면 템플릿으로 돌아간다
  const tplStack: number[] = [];
  let lastSig = ""; // 마지막 의미 있는 글자(정규식/나눗셈 가르기)
  let lastWord = "";
  const regexAfterWord = new Set(["return", "typeof", "case", "in", "of", "do", "else", "void", "yield", "await", "delete", "instanceof", "new", "throw"]);
  const blank = (s: string) => s.replace(/[^\n]/g, " ");

  const readTemplate = () => {
    // src[i] 는 ` 다음 글자부터
    while (i < n) {
      const c = src[i]!;
      if (c === "\\") {
        out += src.slice(i, i + 2);
        i += 2;
        continue;
      }
      if (c === "`") {
        out += c;
        i++;
        lastSig = "`";
        lastWord = "";
        return;
      }
      if (c === "$" && src[i + 1] === "{") {
        out += "${";
        i += 2;
        tplStack.push(0);
        lastSig = "{";
        lastWord = "";
        return;
      }
      out += c;
      i++;
    }
  };

  while (i < n) {
    const c = src[i]!;
    const d = src[i + 1];
    if (c === "/" && d === "/") {
      const end = src.indexOf("\n", i);
      const stop = end < 0 ? n : end;
      out += blank(src.slice(i, stop));
      i = stop;
      continue;
    }
    if (c === "/" && d === "*") {
      const end = src.indexOf("*/", i + 2);
      const stop = end < 0 ? n : end + 2;
      out += blank(src.slice(i, stop));
      i = stop;
      continue;
    }
    if (c === '"' || c === "'") {
      let j = i + 1;
      while (j < n && src[j] !== c && src[j] !== "\n") j += src[j] === "\\" ? 2 : 1;
      out += src.slice(i, j + 1);
      i = j + 1;
      lastSig = c;
      lastWord = "";
      continue;
    }
    if (c === "`") {
      out += c;
      i++;
      readTemplate();
      continue;
    }
    if (c === "/") {
      const isRegex = lastSig === "" || "(,=:[!&|?{};+-*%<>~^".includes(lastSig) || regexAfterWord.has(lastWord);
      if (isRegex) {
        let j = i + 1;
        let inClass = false;
        while (j < n && src[j] !== "\n") {
          const ch = src[j];
          if (ch === "\\") {
            j += 2;
            continue;
          }
          if (ch === "[") inClass = true;
          else if (ch === "]") inClass = false;
          else if (ch === "/" && !inClass) break;
          j++;
        }
        while (j + 1 < n && /[a-z]/i.test(src[j + 1]!)) j++;
        out += src.slice(i, j + 1);
        i = j + 1;
        lastSig = "/";
        lastWord = "";
        continue;
      }
    }
    if (tplStack.length > 0) {
      if (c === "{") tplStack[tplStack.length - 1]!++;
      else if (c === "}") {
        if (tplStack[tplStack.length - 1] === 0) {
          tplStack.pop();
          out += c;
          i++;
          readTemplate();
          continue;
        }
        tplStack[tplStack.length - 1]!--;
      }
    }
    if (/[A-Za-z_$0-9]/.test(c)) {
      let j = i;
      while (j < n && /[A-Za-z_$0-9]/.test(src[j]!)) j++;
      lastWord = src.slice(i, j);
      lastSig = "w";
      out += lastWord;
      i = j;
      continue;
    }
    if (!/\s/.test(c)) {
      lastSig = c === ")" || c === "]" ? "w" : c;
      lastWord = "";
    }
    out += c;
    i++;
  }
  return out;
}

const CODE = /\.(ts|tsx|mts|mjs|js)$/;
/** 주석을 걷지 않고 통째로 보는 글 파일(앱 허브 권한 설명·쪽·launchd·설정 틀·셸) */
const PLAIN = /\.(json|html|plist|template|sh|css|md)$/;

function walk(dir: string, out: string[], pat: RegExp = CODE): void {
  if (!existsSync(dir)) return;
  for (const name of readdirSync(dir)) {
    if (SKIP.has(name)) continue;
    const p = path.join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out, pat);
    else if (pat.test(name)) out.push(p);
  }
}

const isTest = (f: string) => /\.test\.tsx?$/.test(f);

function lineOf(text: string, idx: number): number {
  return text.slice(0, idx).split("\n").length;
}

describe("실제 사용자 이름 규칙", () => {
  it("검사 도구: 주석은 걷고 문자열·템플릿·정규식은 남긴다", () => {
    const src = [
      "// 주석 가나",
      'const a = "문자 // 가나";',
      "/* 덩어리",
      "   가나 */ const b = `여러",
      "줄 ${x ? `안 ${y}` : '가나'} 끝`;",
      "const r = /가나|나다/; const q = a / 2; // 끝 가나",
    ].join("\n");
    const s = stripComments(src);
    expect(s.split("\n")).toHaveLength(6);
    expect(s).not.toContain("주석");
    expect(s).not.toContain("덩어리");
    expect(s).not.toContain("끝 가나");
    expect(s).toContain('"문자 // 가나"');
    expect(s).toContain("`여러\n줄 ${x ? `안 ${y}` : '가나'} 끝`");
    expect(s).toContain("/가나|나다/");
    // 해시 비교: 「가나」 해시로 시험(실제 이름 아님)
    const fake = [{ len: 2, sha256: hash("가나") }];
    expect(nameHits(s, fake).length).toBe(3);
    expect(nameHits("다라마", fake)).toEqual([]);
  });

  it("(a) 시험 아닌 소스(주석 포함)에 실제 이름이 없다", () => {
    const files: string[] = [];
    for (const d of ["apps", "connectors", "packages"]) walk(path.join(root, d), files);
    const bad: string[] = [];
    for (const f of files.filter((f) => !isTest(f))) {
      const text = readFileSync(f, "utf8");
      for (const idx of nameHits(text)) bad.push(`${path.relative(root, f)}:${lineOf(text, idx)}`);
    }
    expect(bad).toEqual([]);
  });

  it("(b) 모든 시험 파일(주석 포함)에 실제 이름이 없다", () => {
    const files: string[] = [];
    for (const d of ["apps", "connectors", "packages", "scripts"]) walk(path.join(root, d), files);
    const bad: string[] = [];
    for (const f of files.filter(isTest)) {
      const text = readFileSync(f, "utf8");
      for (const idx of nameHits(text)) bad.push(`${path.relative(root, f)}:${lineOf(text, idx)}`);
    }
    expect(bad).toEqual([]);
  });

  it("(c) 글 파일(.json·.html·.plist·.template·.sh·.css·.md) 전체에 실제 이름이 없다", () => {
    const files: string[] = [];
    for (const d of ["apps", "connectors", "packages", "scripts"]) walk(path.join(root, d), files, PLAIN);
    expect(files.some((f) => f.endsWith(path.join("apps", "g2", "app.json")))).toBe(true);
    const bad: string[] = [];
    for (const f of files) {
      const text = readFileSync(f, "utf8");
      for (const idx of nameHits(text)) bad.push(`${path.relative(root, f)}:${lineOf(text, idx)}`);
    }
    expect(bad).toEqual([]);
  });

  it("(d) 저장소 맨 위 .md 문서에 실제 이름이 없다(docs/ 는 범위 밖)", () => {
    const bad: string[] = [];
    for (const name of readdirSync(root)) {
      if (!name.endsWith(".md")) continue;
      const text = readFileSync(path.join(root, name), "utf8");
      for (const idx of nameHits(text)) bad.push(`${name}:${lineOf(text, idx)}`);
    }
    expect(bad).toEqual([]);
  });
});
