// 자리 「coreNotify」(core) 한국어 글 — 원본. 열쇠는 영어 camelCase, 값은 화면에 보이는 글 그대로. 규칙: packages/shared/src/i18n/index.ts·areas.ts, docs/decisions.md O-51 ②-2a.
// 푸시 알림·브리핑·할 일 알림 글. ②-2a 에서 옮긴 것: notify/scheduler.ts(리듬 이름·할 일 알림·미룬 권유 한 줄).
export default {
  rhythmBriefing: "아침 브리핑",
  rhythmWrap: "저녁 정리",
  rhythmMidweek: "주 중반 점검",
  deferredMore: " 미뤄 둔 권유 {count}개도 있어요.",
  todoTitle: "할 일 · {title}",
  todoBody: "알림 시각이에요{when}.",
  todoDue: " · 마감 {due}",
} as const;
