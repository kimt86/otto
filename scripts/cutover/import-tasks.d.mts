// import-tasks.mjs 의 타입(시험이 TS 에서 부를 때). 본체는 .mjs — node 로 바로 돈다.
import type { GoogleGetter } from "./google-records/source.ts";
import type { ImportSource, TasksReport } from "./tasks/run.ts";

export interface Args {
  apply: boolean;
  includeDone: boolean;
  db: string | null;
  only: ImportSource[];
}
export function parseArgs(argv: string[]): Args;
export const realDeps: { tasksApi(): Promise<GoogleGetter>; nanalogApi(): Promise<GoogleGetter> };
export function main(
  argv: string[],
  deps?: { tasksApi?: () => Promise<GoogleGetter> | GoogleGetter; nanalogApi?: () => Promise<GoogleGetter> | GoogleGetter; log?: (line: string) => void },
): Promise<TasksReport>;
