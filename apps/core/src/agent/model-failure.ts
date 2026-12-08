// 모델 실패 글 알아보기(SDK 를 불러오지 않는 작은 모듈 — talk-insights 같은 순수 코드도 쓴다).
// 11-04: 한도 글(「You've hit your session limit · resets 6:30pm」)이 대화 정리 요약·작업 기억에 그대로 저장됐다(그때 askOnce 는 is_error 를 안 봤음).

/** 사용 한도 글(「You've hit your 5-hour limit · resets 6:30pm」 등) */
export const LIMIT_RE = /hit your [\w\s-]{0,20}limit|usage limit|limit reached|rate[ _-]?limit|out of (?:extra )?usage|\b429\b/i;
export const isLimitText = (s: string): boolean => LIMIT_RE.test(s);

/** 한도 말고 흔한 모델·인증 실패 글(Claude Code·SDK 가 답 자리에 넣는 것) */
const FAILURE_RE = /^API Error\b|Failed to authenticate|invalid (?:api|x-api) key|OAuth token has expired|credit balance is too low|\boverloaded(?:_error)?\b|Please run \/login/i;

/**
 * 답 글 전체가 모델 실패 글인가 — 요약·작업 기억처럼 저장할 글에서 거른다.
 * 저장할 글은 한국어이므로 한글이 있거나 길면(300자 넘음) 실패 글로 보지 않는다(대화 속 「rate limit」 같은 말을 거르지 않게).
 */
export function isModelFailureText(s: string): boolean {
  const t = s.trim();
  if (!t || t.length > 300 || /[가-힣]/.test(t)) return false;
  return LIMIT_RE.test(t) || FAILURE_RE.test(t);
}
