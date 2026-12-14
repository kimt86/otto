// 이름 뒤 조사 고르기 — 모델 지시에 설정된 안경 주인 이름(OTTO_OWNER_NAME, 기본 「사용자」)을 채울 때 「사용자이」 같은 틀린 말을 막는다.
// i18n-ignore-file — 한국어 말 처리(낱말 목록·정규식·조사)뿐(O-51 ②-2b).
// 끝 글자 받침으로 고른다. 한글이 아닌 끝 글자(영문 이름 등)는 받침 있음으로 본다(「Alex이」보다 「Alex가」가 낫지만 소리를 모르니 schedule.ts topicMark 와 같게 둔다).

/** 끝 글자에 받침이 있나(한글 아니면 true) */
function hasFinal(word: string): boolean {
  const code = (word.trim().at(-1) ?? "").charCodeAt(0) - 0xac00;
  if (code < 0 || code > 11171) return true;
  return code % 28 !== 0;
}

/** 이름 + 이/가 */
export const withSubject = (name: string): string => `${name}${hasFinal(name) ? "이" : "가"}`;
