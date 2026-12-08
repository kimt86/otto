// 세션을 사람에게 보일 때의 이름(워크스페이스 구분, 2026-10-22). core(알림·승인 카드·모모 도구)와 웹이 같이 쓴다.
// 워크스페이스 이름 = herdr 워크스페이스 이름(label, relay 가 HerdrPane.workspace 로 알려 줌), 없으면 세션 폴더 이름.
// zod 를 쓰지 않는다 — 웹은 "@otto/shared/workspace" 로 이 파일만 가져간다.

/** 세션 폴더의 마지막 이름(/Users/akadia/Projects/momo → momo). 없으면 "" */
export function folderName(cwd: string | null | undefined): string {
  return cwd?.split("/").filter(Boolean).pop() ?? "";
}

/** 워크스페이스 이름: herdr 워크스페이스 이름(앞뒤 공백 정리), 없으면 폴더 이름. 둘 다 없으면 "" */
export function workspaceName(s: { workspace?: string | null | undefined; cwd?: string | null | undefined }): string {
  return s.workspace?.trim() || folderName(s.cwd);
}

/** 막 띄운 세션의 터미널 기본 제목 — 세션 이름으로 치지 않는다 */
const DEFAULT_TITLE = "Claude Code";

/** 세션 자체의 이름: /rename 이름 → 터미널 제목(기본 제목 "Claude Code" 는 뺌). 없으면 "" */
export function sessionOwnName(s: { name?: string | null | undefined; title?: string | null | undefined }): string {
  const name = s.name?.trim();
  if (name) return name;
  const title = s.title?.trim();
  return title && title !== DEFAULT_TITLE ? title : "";
}

/** 워크스페이스 이름과 세션 이름 사이 */
export const WORKSPACE_SEP = " · ";

/**
 * 사람에게 보일 세션 이름: "워크스페이스 · 세션"(예: "momo · main").
 * 세션 이름이 없거나 워크스페이스 이름과 같으면(대소문자 무시) 하나만. 워크스페이스 이름도 없으면 세션 이름,
 * 둘 다 없으면 세션 ID 앞 8자(그것도 없으면 "세션").
 */
export function sessionDisplayName(s: {
  workspace?: string | null | undefined;
  cwd?: string | null | undefined;
  name?: string | null | undefined;
  title?: string | null | undefined;
  sessionId?: string | null | undefined;
}): string {
  const ws = workspaceName(s);
  const own = sessionOwnName(s);
  if (ws && own && ws.toLowerCase() !== own.toLowerCase()) return `${ws}${WORKSPACE_SEP}${own}`;
  return ws || own || s.sessionId?.slice(0, 8) || "세션";
}
