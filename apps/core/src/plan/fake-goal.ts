// i18n-ignore-file — 시험 도우미(가짜 자료), 화면 글 아님
// 시험용: goals 표에 가짜 목표 한 줄을 바로 넣는다(v32 부터 할 일·프로젝트 태그의 goal_id 는 goals.id 만 받는다).
import type { DatabaseSync } from "node:sqlite";

export function insertFakeGoal(db: DatabaseSync, id: string, text = "가짜 목표", status = "active"): void {
  db.prepare(
    "INSERT INTO goals (id, level, period_start, period_end, text, status, created_at, updated_at) VALUES (?, 'week', '2026-12-07', '2026-12-13', ?, ?, '2026-12-07T00:00:00Z', '2026-12-07T00:00:00Z')",
  ).run(id, text, status);
}
