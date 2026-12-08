// OTTO U47 어댑터 — 모모 nanalog/lib/shell/today.ts 자리에 둔다. 복사한 파일이 아니다.
// 원본은 나날로그 「오늘 요약」(할 일 todo/todo.ts 를 import)이라 가져오기에는 필요 없고, 복사한 custom/feeds.ts 가 타입 TodayLine 만 import 한다.
// 그래서 타입 하나만 원본과 같은 모양으로 둔다(custom.test 의 feeds 시험이 그대로 돌게).

export interface TodayLine {
  /** 앱 key(아이콘·색). */
  app: string;
  title: string;
  sub?: string;
  href: string;
  /** 지난 마감처럼 눈에 띄어야 할 것. */
  warn?: boolean;
}
