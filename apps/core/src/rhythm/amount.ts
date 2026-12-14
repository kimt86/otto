// 목표 숫자에 단위를 붙이는 글 꼴 — 브리핑·돌아보기 공용.
// 단위는 plan/measure.ts 의 SOURCES[].unit 을 다시 쓴다(규칙 복사 금지). 횟수(agg=count) 목표는 예전 글 그대로 두려고 unit 을 비운다.
import { topicMark } from "../g2/schedule.ts";
import { isCheck, SOURCES, type Measure } from "../plan/measure.ts";

export interface AmountKind {
  /** 합(sum) 목표면 true — 횟수 목표는 false */
  sum: boolean;
  /** 합 목표의 단위(km·시간·원). 횟수 목표는 "" */
  unit: string;
  /** 세는 말 — 합 목표면 unit 과 같고, 횟수 목표면 번·편·권·건·개(SOURCES 한 곳). 완료 체크는 "" */
  word: string;
}

export function amountKind(m: Measure): AmountKind {
  if (isCheck(m)) return { sum: false, unit: "", word: "" };
  const word = SOURCES[m.source].unit(m);
  return m.agg === "sum" ? { sum: true, unit: word, word } : { sum: false, unit: "", word };
}

/** 소수 한 자리로 반올림(0.1+0.2 꼴 꼬리 제거). 원은 정수·천 단위 쉼표 */
export function fmtAmount(n: number, unit: string): string {
  if (unit === "원") return Math.round(n).toLocaleString("ko-KR"); // i18n-ignore — 단위 값 견주기·한국어 조사
  return (Math.round(n * 10) / 10).toLocaleString("ko-KR", { minimumFractionDigits: 0, maximumFractionDigits: 1 });
}

/** 숫자+단위(단위가 없으면 숫자만) */
export const withUnit = (n: number, unit: string) => `${fmtAmount(n, unit)}${unit}`;

/** 받침 없는 소리의 단위(km=킬로미터, 개) — 는·로, 나머지(시간·원·번·편·권·건)는 은·으로 */
const OPEN_UNITS = ["km", "개"]; // i18n-ignore — 단위 값 견주기·한국어 조사
export const topicParticle = (unit: string) => (OPEN_UNITS.includes(unit) ? "는" : "은"); // i18n-ignore — 단위 값 견주기·한국어 조사
export const toParticle = (unit: string) => (OPEN_UNITS.includes(unit) ? "로" : "으로"); // i18n-ignore — 단위 값 견주기·한국어 조사

/**
 * 목표 문장 뒤 은/는. 문장이 그 목표의 세는 말로 끝나면(「…20km」·「…4번」) 그 말의 소리로 고르고(km=킬로미터 → 는),
 * 아니면 마지막 글자 받침으로 고른다(topicMark — 「…하기」 → 는). topicMark 는 영문 끝 글자를 받침 있음으로 봐서 km 를 틀린다.
 */
export const sentenceTopic = (text: string, word: string) => (word && text.trim().endsWith(word) ? topicParticle(word) : topicMark(text));
