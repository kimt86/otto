// 묻는 말 꼴 판정 한 곳(J5-1 다듬기) — core command/parse.ts·records/line API 와 web shell/route-line.ts 가 같이 쓴다.
// 묻는 말은 읽기(일정·할 일 알려 줘) 말고는 아무것도 만들지 않는다 — 기록·할 일·일정·목표·프로젝트·메일 모두.
// 예전에는 core 와 web 이 따로 적어 말끝이 어긋났다(web 에 「했나·었나·나요」가 없어 「오늘 운동 했나」가 기록으로 들어감).

/** 물음표로 끝남 */
export const ASK_MARK = /[?？]\s*$/;
/** 물음 말끝 — 물음표 없이도 묻는 말(「오늘 일정 뭐야」「점심 얼마였어」「운동 했나」「점심값 12,000원 맞나요」) */
export const ASK_TAIL = /(뭐야|뭐지|뭐였어|뭐였지|얼마야|얼마지|얼마였어|얼마였지|언제야|언제지|어디야|어디지|어때|할까|될까|했나|했니|했냐|었나|았나|였나|었니|았니|인가|인가요|일까|나요)\s*$/;
/** 물음 낱말(몇·얼마·언제·어디·누구·무슨·뭐·무엇·왜·어떻게) — 말끝이 반말·존댓말 끝이면 묻는 말(「오늘 몇 km 뛰었지」「몇 번 했어」) */
export const ASK_WORD = /(?<![가-힣])(몇|얼마|언제|어디|누구|누가|무슨|뭐|무엇|왜|어떻게)/;
export const ASK_WORD_END = /(어|지|니|냐|나|까|야|요|래)\s*$/;

/** 끝 문장부호(. ! ~ 。)를 떼고 다듬은 글 */
export const askTrim = (text: string): string => text.trim().replace(/[.!~。]+$/, "").trim();

/** 묻는 말인가 — 물음표·물음 말끝·물음 낱말 + 반말·존댓말 끝 */
export function isQuestion(text: string): boolean {
  const t = askTrim(text);
  if (!t) return false;
  if (ASK_MARK.test(t) || ASK_TAIL.test(t)) return true;
  return ASK_WORD.test(t) && ASK_WORD_END.test(t);
}
