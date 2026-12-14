// 자리 「voice」(web) 한국어 글 — 원본. 열쇠는 영어 camelCase, 값은 화면에 보이는 글 그대로. 규칙: packages/shared/src/i18n/index.ts·areas.ts, docs/decisions.md O-51 ②-2a.
// ②-2a 에서 옮긴 것: 말로 조작 단추(voice-toggle.tsx — 목차 단·폰 OTTO 줄에 늘 보임). 나머지 voice/ 는 다음 물결.
export default {
  toggleStarting: "켜는 중",
  toggleListening: "듣는 중",
  toggleWord: "말로 조작",
  toggleOff: "말로 조작 끄기",
  toggleOn: "말로 조작 켜기",
  toggleOnLong: "말로 조작 켜기 — 켜 두면 말한 대로 화면을 움직여요",
} as const;
