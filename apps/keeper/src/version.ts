// 지킴이의 판. 세대(gen)는 지킴이가 실제로 돌리는 파일들의 내용에서 뽑는다 — 손으로 올리는 번호는 잊기 쉽고, 잊으면 고친 것이 뜨지 않는다.
// 그래서 주석만 고쳐도 새 세대가 된다. 옛 세대는 맡은 세션이 끝날 때까지 그대로 돈다.
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

/** 할 수 있는 일이 늘 때 올린다. 클라이언트는 hello.version 을 보고 옛 세대에 낮춰 쓴다 */
export const KEEPER_VERSION = "1.1.0";

/** 지킴이 프로세스가 부르지 않는 파일. 여기와 시험 파일을 빼고 다 센다(parts.test.ts 가 실제로 부르는 것과 견준다) */
const NOT_KEEPER = /^client\.ts$|(^|[.-])test([.-]|$)/;
export const countsForGeneration = (f: string): boolean => f.endsWith(".ts") && !NOT_KEEPER.test(f);

export function generation(env: NodeJS.ProcessEnv = process.env): string {
  if (env.OTTO_KEEPER_GEN) {
    if (!/^[0-9a-z]{1,16}$/.test(env.OTTO_KEEPER_GEN)) throw new Error("OTTO_KEEPER_GEN must be lowercase letters and digits");
    return env.OTTO_KEEPER_GEN;
  }
  const here = import.meta.dirname;
  const h = createHash("sha256");
  const files = readdirSync(here)
    .filter(countsForGeneration)
    .sort()
    .map((f) => path.join(here, f));
  files.push(path.join(here, "../package.json"), fileURLToPath(import.meta.resolve("@otto/shared/keeper")));
  for (const f of files) h.update(path.basename(f)).update("\0").update(readFileSync(f)).update("\0");
  return h.digest("hex").slice(0, 10);
}
