// 코드 속 「화면 글로 남은 한글」 찾기(O-51 ②-2a) — scripts/i18n-hangul.ts 가 자리마다 세어 다음 물결의 작업 목록을 만든다.
// 바깥 파서 없이 글자를 한 번 훑는다(TypeScript 7 은 JS API 가 없다): 주석·정규식 글자는 건너뛰고, 그 밖의 한글이 든 줄을 센다.
//
// 세지 않는 것(화면 글이 아님):
// - 주석(// · /* */), 정규식 글자(/…/) — 한국어 말 읽기 규칙은 대개 정규식이다.
// - 줄 표지 `i18n-ignore`(그 줄 또는 바로 윗줄의 주석) — 한국어 말 처리(낱말 목록·new RegExp 글·모델 지시문 조각)처럼 일부러 한국어인 줄.
// - 파일 표지 `i18n-ignore-file`(첫 30줄 안 주석) — 파일 전체가 한국어 처리이거나 모델 지시문(정책: 지시문은 한국어 그대로 + withAnswerLanguage).
// - 로그(`log(`·`console.`·`.log?.(`·`warn(`)이 든 줄은 따로 센다(log) — 서버 기록은 화면 글이 아니다.

export interface HangulHit {
  line: number;
  text: string;
  kind: "ui" | "log";
}

const HANGUL = /[ㄱ-ㆎ가-힣]/;
const LOG_RE = /(?:\blog\??\.?\(|console\.|\bwarn\(|\.log\?\.\()/;
const REGEX_PREV = new Set(["(", ",", "=", ":", "[", "!", "&", "|", "?", "{", "}", ";", "~", "+", "-", "*", "%", "<", ">", "^", ""]);
const REGEX_WORDS = new Set(["return", "typeof", "case", "in", "of", "new", "delete", "void", "throw", "yield", "await", "else", "do"]);

/** 주석·정규식을 지운 글(같은 길이·같은 줄바꿈) — 주석 글자 자리는 빈칸 */
export function stripCommentsAndRegex(src: string): { code: string; comments: string } {
  const out = src.split("");
  const com = new Array<string>(src.length).fill(" ");
  for (let i = 0; i < src.length; i++) if (src[i] === "\n") com[i] = "\n";
  let i = 0;
  let prevSig = ""; // 앞의 뜻 있는 글자
  let prevWord = "";
  const blank = (a: number, b: number, keepComment: boolean) => {
    for (let k = a; k < b; k++) {
      if (src[k] === "\n") continue;
      if (keepComment) com[k] = src[k]!;
      out[k] = " ";
    }
  };
  // 템플릿 ${ } 깊이
  const tplStack: number[] = [];
  let braceDepth = 0;
  while (i < src.length) {
    const c = src[i]!;
    const n = src[i + 1];
    if (c === "/" && n === "/") {
      const e = src.indexOf("\n", i);
      const end = e < 0 ? src.length : e;
      blank(i, end, true);
      i = end;
      continue;
    }
    if (c === "/" && n === "*") {
      const e = src.indexOf("*/", i + 2);
      const end = e < 0 ? src.length : e + 2;
      blank(i, end, true);
      i = end;
      continue;
    }
    if (c === '"' || c === "'") {
      let k = i + 1;
      while (k < src.length && src[k] !== c && src[k] !== "\n") k += src[k] === "\\" ? 2 : 1;
      i = k + 1;
      prevSig = c;
      prevWord = "";
      continue;
    }
    if (c === "`" || (c === "}" && tplStack.length && tplStack[tplStack.length - 1] === braceDepth)) {
      if (c === "}") tplStack.pop();
      let k = i + 1;
      let opened = false;
      while (k < src.length) {
        if (src[k] === "\\") {
          k += 2;
          continue;
        }
        if (src[k] === "`") {
          k++;
          break;
        }
        if (src[k] === "$" && src[k + 1] === "{") {
          tplStack.push(braceDepth);
          k += 2;
          opened = true;
          break;
        }
        k++;
      }
      i = k;
      prevSig = opened ? "{" : "`";
      prevWord = "";
      continue;
    }
    if (c === "/") {
      const regexStart = n !== ">" && prevSig !== "<" && (REGEX_PREV.has(prevSig) || REGEX_WORDS.has(prevWord));
      if (regexStart) {
        // 한 줄 안에서 끝 / 찾기(문자 묶음 [ ] 안의 / 는 건너뜀)
        let k = i + 1;
        let cls = false;
        let ok = false;
        while (k < src.length && src[k] !== "\n") {
          const d = src[k]!;
          if (d === "\\") {
            k += 2;
            continue;
          }
          if (d === "[") cls = true;
          else if (d === "]") cls = false;
          else if (d === "/" && !cls) {
            ok = true;
            break;
          }
          k++;
        }
        if (ok) {
          blank(i, k + 1, false);
          i = k + 1;
          while (i < src.length && /[a-z]/.test(src[i]!)) i++;
          prevSig = "/";
          prevWord = "";
          continue;
        }
      }
    }
    if (c === "{") braceDepth++;
    else if (c === "}") braceDepth--;
    if (/[A-Za-z_$0-9]/.test(c)) {
      let k = i;
      while (k < src.length && /[A-Za-z_$0-9]/.test(src[k]!)) k++;
      prevWord = src.slice(i, k);
      prevSig = "a";
      i = k;
      continue;
    }
    if (!/\s/.test(c)) {
      prevSig = c;
      prevWord = "";
    }
    i++;
  }
  return { code: out.join(""), comments: com.join("") };
}

/** 한 파일의 남은 한글 줄 */
export function scanHangul(src: string): HangulHit[] {
  const head = src.split("\n").slice(0, 30).join("\n");
  if (/i18n-ignore-file/.test(head)) return [];
  const { code, comments } = stripCommentsAndRegex(src);
  const lines = code.split("\n");
  const coms = comments.split("\n");
  const raw = src.split("\n");
  const hits: HangulHit[] = [];
  for (let i = 0; i < lines.length; i++) {
    if (!HANGUL.test(lines[i]!)) continue;
    if (/i18n-ignore(?!-file)/.test(coms[i] ?? "") || /i18n-ignore(?!-file)/.test(coms[i - 1] ?? "")) continue;
    hits.push({ line: i + 1, text: raw[i]!.trim().slice(0, 160), kind: LOG_RE.test(lines[i]!) ? "log" : "ui" });
  }
  return hits;
}

/** 세지 않는 파일(시험·시험 자료·미리 보기 자료) */
export function skipFile(path: string): boolean {
  return /\.test\.|\.test-helper\.|\/fixtures\/|\/test-[^/]*\.tsx?$|\/test-setup\.ts$|\.d\.ts$|\/i18n\/(ko|en)\//.test(path);
}
