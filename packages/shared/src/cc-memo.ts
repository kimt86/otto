// 세션 메모(2026-11-26 사용자 「메모는 독립 탭 — 마크다운 편집기, 로컬에 파일 저장, 여러 메모를 탭으로」): 메모 하나 = 맥의 .md 파일 하나.
// 자리는 세션 저장소 뿌리(아니면 세션 폴더)의 .momo/memos/ — 같은 저장소의 세션들이 함께 본다. relay 가 이 폴더만 다룬다(memo → memo.result).
// 처음 만들 때 폴더를 만들고, git 저장소면 .git/info/exclude 에 `/.momo/` 를 더해 커밋에 섞이지 않게 한다(저장소에 올라가는 .gitignore 는 건드리지 않음).
// 지우기는 .momo/memos/.trash/ 로 옮기기(되살릴 수 있게).
import { z } from "zod";

/** 메모 폴더(저장소 뿌리 기준) */
export const MEMO_DIR = ".momo/memos";
/** 메모 글 상한(바이트) — 파일 탭 읽기·쓰기와 같은 256KB */
export const MEMO_MAX = 256 * 1024;
/** 목록 상한 */
export const MEMO_LIST_MAX = 200;
/** 이름 길이 상한(.md 포함, 글자) */
export const MEMO_NAME_MAX = 100;

/** 메모 파일 이름: 경로 조각 없이, 점으로 시작하지 않고, .md 로 끝남, 제어 문자 없음 */
export function memoNameOk(name: string): boolean {
  if (name.length < 4 || name.length > MEMO_NAME_MAX) return false;
  if (!name.endsWith(".md") || name.startsWith(".") || name.startsWith(" ")) return false;
  if (name.slice(0, -3).trim() === "") return false;
  // eslint-disable-next-line no-control-regex
  return !/[/\\\u0000-\u001f\u007f:]/.test(name);
}

export const MemoName = z.string().max(MEMO_NAME_MAX).refine(memoNameOk, "메모 이름이 맞지 않습니다");

export const MemoItemSchema = z.object({ name: z.string().max(MEMO_NAME_MAX), size: z.number().int().nonnegative(), mtime: z.string().max(40) });
export type MemoItem = z.infer<typeof MemoItemSchema>;

export type MemoOp = "list" | "read" | "write" | "rename" | "trash";

/** 답 상태: conflict = 그사이 디스크가 바뀜(base 가 다름), exists = 새로 만들거나 바꾸려는 이름이 이미 있음 */
export type MemoStatus = "ok" | "missing" | "conflict" | "exists" | "denied";
