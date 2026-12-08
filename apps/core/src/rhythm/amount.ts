// 목표 숫자에 단위를 붙이는 글 꼴 — 브리핑·돌아보기 공용.
// 단위는 plan/measure.ts 의 SOURCES[].unit 을 다시 쓴다(규칙 복사 금지). 횟수(agg=count) 목표는 예전 글 그대로 두려고 unit 을 비운다.
import { isCheck, SOURCES, type Measure } from "../plan/measure.ts";

export interface AmountKind {
  /** 합(sum) 목표면 true — 횟수 목표는 false */
  sum: boolean;
  /** 합 목표의 단위(km·시간·원). 횟수 목표는 "" */
  unit: string;
}

export function amountKind(m: Measure): AmountKind {
  if (isCheck(m) || m.agg !== "sum") return { sum: false, unit: "" };
  return { sum: true, unit: SOURCES[m.source].unit(m) };
}

/** 소수 한 자리로 반올림(0.1+0.2 꼴 꼬리 제거). 원은 정수·천 단위 쉼표 */
export function fmtAmount(n: number, unit: string): string {
  if (unit === "원") return Math.round(n).toLocaleString("ko-KR");
  return (Math.round(n * 10) / 10).toLocaleString("ko-KR", { minimumFractionDigits: 0, maximumFractionDigits: 1 });
}

/** 숫자+단위(단위가 없으면 숫자만) */
export const withUnit = (n: number, unit: string) => `${fmtAmount(n, unit)}${unit}`;

/** 「km」는 받침 없는 소리(킬로미터) — 는·로, 나머지(시간·원)는 은·으로 */
export const topicParticle = (unit: string) => (unit === "km" ? "는" : "은");
export const toParticle = (unit: string) => (unit === "km" ? "로" : "으로");
