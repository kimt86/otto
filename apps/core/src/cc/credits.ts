// 사용량 크레딧 — 이번 달 지출·월 한도(2026-11-01 사용자 「앱 하단 사용량에 크레딧도」). 값은 cswap list(accounts.ts)가 준다.

export interface Credits {
  /** 크레딧을 쓸 수 있게 켜져 있나 */
  enabled: boolean;
  /** 이번 청구 기간 크레딧 지출(가장 작은 단위 — USD 면 센트). 모르면 null */
  usedMinor: number | null;
  /** 월 지출 한도(같은 단위). null = 한도 없음 */
  limitMinor: number | null;
  /** 통화(예: USD). 모르면 null */
  currency: string | null;
  /** 받은 시각 */
  at: string;
}
