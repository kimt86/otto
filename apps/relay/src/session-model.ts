// 떠 있는 Claude Code 가 지금 쓰는 모델·effort — 다시 열 명령에 싣는다(O-120).
// 이어 열면 Claude Code 는 기록의 마지막 답을 한 모델로 돌아간다. `/model` 로 바꾸고 답이 없던 세션은 옛 모델로 뜬다(2026-12-23 다섯 세션이 그랬다).
// 지금 값은 상태줄 파일(statusline-tee.ts)에만 있다.
import { readFileSync, statSync } from "node:fs";
import type { PermissionMode } from "@otto/shared";
import { modelArg, readProcArgs } from "./claude-args.ts";

export interface StatusModel {
  model: string | null;
  effort: string | null;
  mtime: number;
}
export interface ModelNow {
  model: string;
  effort: string | null;
}

/** 상태줄 파일의 모델·effort */
export function statusModel(file: string): StatusModel | null {
  try {
    const mtime = statSync(file).mtimeMs;
    const d = JSON.parse(readFileSync(file, "utf8")) as { model?: { id?: unknown }; effort?: { level?: unknown } };
    return { model: typeof d.model?.id === "string" ? d.model.id : null, effort: typeof d.effort?.level === "string" ? d.effort.level : null, mtime };
  } catch {
    return null;
  }
}

/** 그 프로세스가 뜬 뒤에 쓴 것인가. 앞 프로세스가 남긴 것은 지금 모델이 아니다 */
export const freshModel = (s: StatusModel | null, startedAt: number | null | undefined): ModelNow | null => (s?.model && s.mtime >= (startedAt ?? 0) ? { model: s.model, effort: s.effort } : null);

/** 띄울 때 준 --model(별명일 수 있다) */
export function givenModel(argv: readonly string[]): string | null {
  let out: string | null = null;
  for (let i = 1; i < argv.length && argv[i] !== "--"; i++) {
    if (argv[i] === "--model") out = argv[++i] ?? null;
    else if (argv[i]!.startsWith("--model=")) out = argv[i]!.slice(8);
  }
  return out;
}
export const readGivenModel = async (pid: number): Promise<string | null> => givenModel((await readProcArgs(pid))?.argv ?? []);

/**
 * 다시 열 때 줄 값. 계획 모드면 null: 그때 상태줄에는 정한 모델이 아니라 답하는 모델이 나온다(haiku → sonnet, opusplan → opus. 실측 2.1.358).
 * 모드를 모를 때도 null — 계획 모드일 수 있다.
 */
export const modelFor = (now: ModelNow | null, mode: PermissionMode | string | null, given: string | null): ModelNow | null => (now && mode && mode !== "plan" ? { model: modelArg(given, now.model), effort: now.effort } : null);
