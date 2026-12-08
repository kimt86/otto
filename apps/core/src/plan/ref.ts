// 목표 id 확인(U26): todos.goal_id·project_goal_tags.goal_id 는 v32 부터 goals.id 만 받는다(트리거가 막음).
// 할 일·프로젝트 서비스는 트리거 오류(500) 대신 제 검사 오류(400)를 내려고 넣기 전에 이것으로 본다.
import type { DatabaseSync } from "node:sqlite";

export function goalExists(db: DatabaseSync, id: string): boolean {
  return !!db.prepare("SELECT 1 FROM goals WHERE id = ?").get(id);
}
