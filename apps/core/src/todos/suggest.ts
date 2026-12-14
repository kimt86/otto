// 할 일 → 목표·프로젝트 권하기(U21, O-09·O-19). 지금은 낱말 겹침(WordOverlapSuggester) 하나.
// 모델을 쓰는 권하기는 뒤 단위가 TodoSuggester 를 구현해 TodoStore.setSuggester 로 바꿔 끼운다(같은 입력·출력).
// 권하기만 한다 — 묶기는 사용자(API link)나 승인 거친 todo_link 가 한다.

export interface SuggestTarget {
  kind: "goal" | "project";
  id: string;
  /** 목표 문장 또는 프로젝트 이름 */
  text: string;
}

export interface Suggestion extends SuggestTarget {
  /** 겹친 낱말(모델 권하기는 까닭 한 줄을 넣어도 된다) */
  why: string[];
  /** 클수록 먼저 */
  score: number;
}

export interface TodoSuggester {
  readonly name: string;
  suggest(todo: { title: string; notes?: string }, targets: SuggestTarget[]): Promise<Suggestion[]>;
}

/** 겹쳐도 뜻이 없는 낱말(기간·동작 꼬리) — 이것만 겹치면 권하지 않는다 */
const STOP = new Set(["하기", "가기", "보기", "매일", "매주", "매월", "오늘", "내일", "이번", "다음", "주", "달", "월", "년", "번", "것", "좀", "및", "the", "a", "an", "to", "of", "and"]); // i18n-ignore — 낱말 견주기용 불용어

/**
 * 글 → 낱말들. 글자·숫자가 아닌 것으로 자르고 소문자로. 숫자로 시작하는 낱말(30분·24권)과 STOP 은 뺀다 —
 * 「운동 30분」과 「독서 30분」이 30분으로 묶이지 않게.
 */
export function words(s: string): string[] {
  const out = new Set<string>();
  for (const w of s.toLowerCase().split(/[^\p{L}\p{N}]+/u)) {
    if (!w || /^\p{N}/u.test(w) || STOP.has(w)) continue;
    out.add(w);
  }
  return [...out];
}

/**
 * 두 낱말이 같은 말인가: 같거나, 짧은 쪽이 2글자 이상이고 긴 쪽이 그것으로 시작하며 꼬리가 2글자 이하(조사 — 운동을·운동은·프로젝트에서 는 3글자라 아님).
 * 한 글자 낱말(책)은 같을 때만.
 */
export function sameWord(a: string, b: string): boolean {
  if (a === b) return true;
  const [s, l] = a.length <= b.length ? [a, b] : [b, a];
  return s.length >= 2 && l.startsWith(s) && l.length - s.length <= 2;
}

/** 낱말 겹침 권하기: 할 일 제목·메모 낱말과 목표 문장·프로젝트 이름 낱말이 하나라도 겹치면 후보. 겹친 수가 많을수록 앞 */
export class WordOverlapSuggester implements TodoSuggester {
  readonly name = "word-overlap";

  async suggest(todo: { title: string; notes?: string }, targets: SuggestTarget[]): Promise<Suggestion[]> {
    return suggestByWords(`${todo.title} ${todo.notes ?? ""}`, targets);
  }
}

export function suggestByWords(text: string, targets: SuggestTarget[]): Suggestion[] {
  const mine = words(text);
  const out: Suggestion[] = [];
  for (const t of targets) {
    const theirs = words(t.text);
    const why = theirs.filter((w) => mine.some((m) => sameWord(m, w)));
    if (why.length) out.push({ ...t, why, score: why.length / Math.max(1, theirs.length) + why.length });
  }
  return out.sort((a, b) => b.score - a.score || a.text.localeCompare(b.text));
}
