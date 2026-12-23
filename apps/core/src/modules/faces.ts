// OTTO 말의 그림 재료 모듈(O-98): GET /api/otto·/api/otto/messages 의 faces. 새로 고르면 버스 「otto.faces」 {ids}.
import { askOnce } from "../agent/ask.ts";
import { modelFor } from "../agent/models.ts";
import { agentDirs, childEnv } from "../agent/runtime.ts";
import { hasBrain } from "../brain/router.ts";
import type { OttoModule } from "../core.ts";
import { FaceService } from "../otto/faces.ts";

declare module "../core.ts" {
  interface ServiceMap {
    /** OTTO 말의 그림 재료(O-98) */
    faces: FaceService;
  }
}

export const facesModule: OttoModule = {
  name: "faces",
  setup(ctx) {
    const { cfg } = ctx;
    const dirs = agentDirs(cfg);
    ctx.services.provide(
      "faces",
      new FaceService({
        repo: ctx.repo,
        ask: hasBrain(cfg, "light") ? (system, prompt) => askOnce({ model: modelFor(cfg, "chat"), cwd: dirs.workDir, env: childEnv(cfg, dirs.configDir), effort: "low", timeoutMs: 90_000 }, system, prompt) : null,
        onSaved: (ids) => ctx.bus.publish("otto.faces", { ids }),
        now: ctx.now,
        log: ctx.log,
      }),
    );
  },
};
