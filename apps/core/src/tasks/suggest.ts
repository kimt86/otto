// 맡길 때 프로젝트 권하기(U34, O-19): 맡길 말과 프로젝트 이름·저장소 폴더 이름·워크스페이스 이름의 낱말 겹침.
// 규칙은 할 일(todos/suggest.ts)·회의 끝 권함(heard/meeting.ts)과 같다 — 권하기만 하고, 묶기는 사용자가 고른다.
// 보관한 프로젝트는 권하지 않는다. 겹친 것이 없으면 빈 목록(→ 「그 밖」).
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { suggestByWords, type SuggestTarget } from "../todos/suggest.ts";

/** 권함 개수 상한 */
export const TASK_PROJECT_SUGGEST_MAX = 3;
/** 권함에 쓰는 말 길이 상한 */
const TEXT_MAX = 4000;

export interface TaskProjectPick {
  id: string;
  name: string;
  /** 겹친 낱말 */
  why: string[];
  score: number;
}

/** 권할 대상: 보관 안 한 프로젝트 — 이름 + 저장소 폴더 이름 + 워크스페이스 이름 */
export function projectTargets(db: DatabaseSync): (SuggestTarget & { name: string })[] {
  const ps = db.prepare("SELECT id, name FROM projects WHERE archived_at IS NULL").all() as { id: string; name: string }[];
  const repos = db.prepare("SELECT project_id, path, workspace FROM project_repos").all() as { project_id: string; path: string; workspace: string | null }[];
  return ps.map((p) => {
    const extra = repos.filter((r) => r.project_id === p.id).flatMap((r) => [path.basename(r.path), r.workspace ?? ""]);
    return { kind: "project" as const, id: p.id, name: p.name, text: [p.name, ...extra].filter(Boolean).join(" ") };
  });
}

/** 맡길 말 → 권할 프로젝트(겹친 낱말이 많은 순) */
export function suggestTaskProjects(db: DatabaseSync, text: string, max = TASK_PROJECT_SUGGEST_MAX): TaskProjectPick[] {
  const t = text.trim();
  if (!t) return [];
  const targets = projectTargets(db);
  const byId = new Map(targets.map((x) => [x.id, x.name]));
  return suggestByWords(t.slice(0, TEXT_MAX), targets)
    .slice(0, max)
    .map((x) => ({ id: x.id, name: byId.get(x.id) ?? x.text, why: x.why, score: Math.round(x.score * 100) / 100 }));
}
