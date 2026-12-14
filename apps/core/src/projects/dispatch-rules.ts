// 「프로젝트에 시키기」 규칙(U42a, O-19 · docs/open-items.md 「프로젝트에 시키기 고르기」).
//  - '#이름 …' 글 가르기(parseHashCommand) — 이름은 # 바로 뒤 한 낱말, 띄어쓰기가 든 프로젝트 이름은 부른 쪽이 이름 목록으로 길게 맞춘다(matchHashName).
//  - 코드 일 / 웹·앱 일 가르기(classifyByRule): 낱말 겹침 규칙. 코드 일(고치기·시험·커밋 …)은 세션, 웹·앱 일(사이트·예약·주문 …)은 Aside.
//    둘 다 없으면 null(→ light 모델), 둘 다 있으면 확신 낮음(→ 후보 둘).
//  - 없는 이름이면 비슷한 이름(similarNames): 앞붙음·들어 있음·편집 거리.
// 모델은 이 파일에 없다(부른 쪽 DispatchModel). 규칙은 사람이 읽고 고치기 쉽게 낱말 목록 그대로 둔다.
import { t as tr } from "../i18n.ts";

/** 이 점수 이상이면 확신(5초 셈 뒤 보냄 — U42b 화면) */
export const CONFIDENT_SCORE = 0.75;
/** 시킬 글 상한 */
export const DISPATCH_TEXT_MAX = 20_000;

export type DispatchTarget = "session" | "aside";

/** 코드 일 낱말(소문자로 견줌 — 줄기만 적어 「고쳐줘·고치고·고친」을 같이 잡는다) */
export const CODE_WORDS = [
  "고쳐", "고치", "고친", "수정", "테스트", "시험", "커밋", "리팩", "버그", "빌드", "타입체크", "typecheck", "tsc", "컴파일", "린트", "lint", // i18n-ignore — 한국어 지시 글에서 찾는 낱말
  "코드", "함수", "구현", "브랜치", "머지", "병합", "풀리퀘", "pr ", "배포", "마이그레이션", "디버그", "디버깅", "에러", "오류", "스택", // i18n-ignore — 한국어 지시 글에서 찾는 낱말
  "저장소", "리포", "레포", "리뷰", "스크립트", "모듈", "컴포넌트", "api", "엔드포인트", "의존성", "패키지", "pnpm", "npm", "git", // i18n-ignore — 한국어 지시 글에서 찾는 낱말
  "fix", "test", "commit", "refactor", "bug", "build", "deploy", "merge",
] as const;

/** 웹·앱 일 낱말 */
export const WEB_WORDS = [
  "사이트", "홈페이지", "웹에서", "웹사이트", "브라우저", "예약", "주문", "구매", "결제", "장바구니", "쇼핑", "영수증", "송장", "택배", "배송", // i18n-ignore — 한국어 지시 글에서 찾는 낱말
  "티켓", "예매", "로그인해", "가입", "신청", "다운로드", "내려받", "가격", "최저가", "검색해", "찾아봐", "메일함", "이메일", "지메일", // i18n-ignore — 한국어 지시 글에서 찾는 낱말
  "쿠팡", "네이버", "카카오", "배민", "배달의민족", "지마켓", "g마켓", "11번가", "아마존", "당근", "토스", "홈택스", "정부24", "코레일", "srt", // i18n-ignore — 한국어 지시 글에서 찾는 낱말
  "앱에서", "사이트에서", "웹으로", "booking", "order", "receipt", // i18n-ignore — 한국어 지시 글에서 찾는 낱말
] as const;

export interface RuleResult {
  /** 고른 곳(낱말이 하나도 없으면 null → 모델) */
  target: DispatchTarget | null;
  /** 0~1 */
  score: number;
  /** 겹친 낱말 */
  code: string[];
  web: string[];
  reason: string;
}

const hits = (text: string, words: readonly string[]) => {
  const t = ` ${text.toLowerCase()} `;
  return words.filter((w) => t.includes(w));
};

/**
 * 규칙으로 가르기. hasCodePlace: 세션을 보낼 곳(저장소가 붙었거나 세션이 있음)이 있나 — 없으면 코드 낱말만으로는 확신하지 않는다
 * (open-items 「저장소가 붙은 프로젝트 + 고치기·시험·커밋 같은 낱말」).
 */
export function classifyByRule(text: string, o: { hasCodePlace: boolean }): RuleResult {
  const code = hits(text, CODE_WORDS);
  const web = hits(text, WEB_WORDS);
  const c = code.length;
  const w = web.length;
  if (c === 0 && w === 0) return { target: null, score: 0, code, web, reason: tr("coreWork.workDispatchNoRuleWords") };
  const step = (n: number) => Math.min(0.95, 0.8 + 0.05 * (n - 1));
  if (w === 0) {
    if (!o.hasCodePlace) return { target: "session", score: 0.5, code, web, reason: tr("coreWork.workDispatchCodeNoPlace", { words: code.join("·") }) };
    return { target: "session", score: step(c), code, web, reason: tr("coreWork.workDispatchCode", { words: code.join("·") }) };
  }
  if (c === 0) return { target: "aside", score: step(w), code, web, reason: tr("coreWork.workDispatchWeb", { words: web.join("·") }) };
  // 둘 다: 많은 쪽으로 기울되 확신은 하지 않는다
  const target: DispatchTarget = c >= w ? "session" : "aside";
  const score = Math.min(0.7, 0.5 + 0.1 * Math.abs(c - w));
  return { target, score, code, web, reason: tr("coreWork.workDispatchBoth", { code: code.join("·"), web: web.join("·") }) };
}

/** '#이름 나머지' → { name, body }. # 로 시작하지 않거나 이름이 없으면 null */
export function parseHashCommand(text: string): { name: string; body: string } | null {
  const m = /^\s*[#＃]([^\s#＃]+)(?:\s+([\s\S]*))?$/.exec(text);
  if (!m) return null;
  return { name: m[1]!, body: (m[2] ?? "").trim() };
}

/**
 * '#' 뒤 글을 프로젝트 이름 목록과 길게 맞추기(「#my app 고쳐줘」 — 이름에 띄어쓰기). 가장 긴 이름이 이긴다.
 * 맞는 이름이 없으면 parseHashCommand 결과(첫 낱말)를 그대로.
 */
export function matchHashName(text: string, names: string[]): { name: string; body: string } | null {
  const first = parseHashCommand(text);
  if (!first) return null;
  const after = text.trimStart().slice(1);
  const low = after.toLowerCase();
  let best: string | null = null;
  for (const n of names) {
    const ln = n.toLowerCase();
    if (!ln || !low.startsWith(ln)) continue;
    const next = after.charAt(n.length);
    if (next !== "" && !/\s/.test(next)) continue;
    if (!best || n.length > best.length) best = n;
  }
  if (!best || best.length <= first.name.length) return first;
  return { name: after.slice(0, best.length), body: after.slice(best.length).trim() };
}

/** 편집 거리(짧은 이름용) */
export function editDistance(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j]! + 1, cur[j - 1]! + 1, prev[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[n]!;
}

export interface NameTarget {
  id: string;
  name: string;
  /** 저장소 폴더 이름·워크스페이스 이름(이름 대신 이것으로 불러도 비슷한 이름에 든다) */
  aliases: string[];
  archived: boolean;
}

export interface SimilarName {
  id: string;
  name: string;
  archived: boolean;
}

export const SIMILAR_MAX = 3;

/** 없는 이름 → 비슷한 이름(가까운 차례, 보관 안 한 것 먼저). 아무것도 안 닮았으면 빈 목록 */
export function similarNames(want: string, targets: NameTarget[], max = SIMILAR_MAX): SimilarName[] {
  const w = want.trim().toLowerCase();
  if (!w) return [];
  const scored: { t: NameTarget; d: number }[] = [];
  for (const t of targets) {
    let best = Infinity;
    for (const raw of [t.name, ...t.aliases]) {
      const n = raw.toLowerCase();
      if (!n) continue;
      let d: number;
      if (n === w) d = 0;
      else if (n.startsWith(w) || w.startsWith(n)) d = 1;
      else if (n.includes(w) || w.includes(n)) d = 2;
      else {
        const e = editDistance(w, n);
        const limit = Math.max(1, Math.floor(Math.max(w.length, n.length) / 3));
        d = e <= limit ? 2 + e : Infinity;
      }
      best = Math.min(best, d);
    }
    if (Number.isFinite(best)) scored.push({ t, d: best });
  }
  scored.sort((a, b) => Number(a.t.archived) - Number(b.t.archived) || a.d - b.d || a.t.name.localeCompare(b.t.name));
  return scored.slice(0, max).map(({ t }) => ({ id: t.id, name: t.name, archived: t.archived }));
}
