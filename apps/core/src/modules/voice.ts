// 음성 조작 모듈(O-37 V3): POST /api/voice/interpret — 웹 규칙이 못 읽은 말 한 마디를 가벼운 모델(TASK_TIERS voice)에 묻는다.
// Claude 열쇠가 없으면 409(웹은 「못 알아들었어요」). 감사 로그에는 글 길이·목록 수·답 종류만(말·목록 글은 남기지 않는다).
import { Hono } from "hono";
import { askOnce, ModelError } from "../agent/ask.ts";
import { modelFor } from "../agent/models.ts";
import { agentDirs, childEnv } from "../agent/runtime.ts";
import type { CoreCtx, OttoModule } from "../core.ts";
import { interpret, readInput, type AskFn } from "../voice/interpret.ts";

/** 한 번 묻기 최대 시간 — 넘으면 웹은 못 알아들은 것으로 */
export const INTERPRET_TIMEOUT_MS = 15_000;

export function createVoiceModule(o: { ask?: (ctx: CoreCtx) => AskFn | null } = {}): OttoModule {
  const askOf =
    o.ask ??
    ((ctx: CoreCtx): AskFn | null => {
      const cfg = ctx.cfg;
      if (!cfg.claudeOauthToken) return null;
      const dirs = agentDirs(cfg);
      return (system, prompt) => askOnce({ model: modelFor(cfg, "voice"), cwd: dirs.workDir, env: childEnv(cfg, dirs.configDir), timeoutMs: INTERPRET_TIMEOUT_MS, effort: "low" }, system, prompt);
    });
  return {
    name: "voice",
    routes: {
      web(ctx) {
        const app = new Hono();
        app.post("/voice/interpret", async (c) => {
          const x = readInput(await c.req.json().catch(() => null));
          if (!x) return c.json({ error: "bad_request", message: "말이 없습니다" }, 400);
          const ask = askOf(ctx);
          if (!ask) return c.json({ error: "no_model", message: "모델 열쇠가 없습니다" }, 409);
          const started = Date.now();
          try {
            const r = await interpret(x, ask);
            ctx.repo.audit("me", "voice.interpret", "model", { chars: x.text.length, targets: x.targets.length, do: r.do, ms: Date.now() - started });
            return c.json(r);
          } catch (e) {
            ctx.log(`음성 조작 풀기 실패: ${e instanceof ModelError ? e.message : String(e).slice(0, 120)}`);
            return c.json({ do: "none", why: "모델이 답하지 못함" });
          }
        });
        return app;
      },
    },
  };
}

export const voiceModule = createVoiceModule();
