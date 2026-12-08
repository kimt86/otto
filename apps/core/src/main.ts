// otto-core 진입점(launchd → scripts/run-core.sh → 여기). 바탕과 모듈 등록은 core.ts·modules/index.ts 에 있다.
// 모모 main.ts(1,040줄)를 통째로 옮기지 않고, 뒤 단위가 modules/index.ts 에 제 모듈을 한 줄씩 더한다(U03).
import { startCore } from "./core.ts";
import { MODULES } from "./modules/index.ts";

const core = await startCore({ modules: MODULES });

function shutdown(sig: string) {
  core.ctx.log(`${sig} — 종료`);
  void core.stop().finally(() => process.exit(0));
  setTimeout(() => process.exit(0), 3000).unref();
}
process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
