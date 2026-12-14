// 음성 조작 모듈(O-37 V3·V4): 웹 규칙이 못 읽은 말 한 마디를 가벼운 모델(TASK_TIERS voice)에 묻는다.
//   POST /api/voice/interpret  {text, where, targets} → Interpreted
//   POST /api/voice/warm       → {ok} 음성 조작을 켤 때 한 번 — 열어 둔 세션을 미리 띄운다(첫 물음이 프로세스 시작을 기다리지 않게)
// V4: 부를 때마다 프로세스를 띄우던 askOnce(측정 중앙값 2.8초) 대신 열어 둔 세션(OpenAsk, 4번마다 새 세션 — 1.2초)으로 묻고,
// INTERPRET_TIMEOUT_MS 안에 답이 없으면 「모름」으로 돌려준다(scripts/eval-voice-interpret.ts --open 4).
// Claude 열쇠가 없으면 409(웹은 「못 알아들었어요」). 감사 로그에는 글 길이·목록 수·답 종류·ms 만(말·목록 글은 남기지 않는다).
import { Hono } from "hono";
import { ModelError } from "../agent/ask.ts";
import { modelFor } from "../agent/models.ts";
import { OpenAsk, TimeoutError } from "../agent/open-ask.ts";
import { agentDirs, childEnv } from "../agent/runtime.ts";
import type { CoreCtx, OttoModule } from "../core.ts";
import { interpret, readInput, SYSTEM, type AskFn } from "../voice/interpret.ts";
import { hasBrain } from "../brain/router.ts";
import { t } from "../i18n.ts";

/** 한 번 묻기 최대 시간 — 넘으면 「모름」(측정 최대 2.1초 + 새 세션 여는 여유) */
export const INTERPRET_TIMEOUT_MS = 4_000;
/** 이만큼 물으면 새 세션(앞 물음이 문맥으로 쌓여 느려지고 흐려지지 않게 — 12번이면 11/12·중앙값 1.3초, 4번이면 12/12·1.2초) */
export const OPEN_MAX_ASKS = 4;
// i18n-ignore — 모델 지시문(데우기)
const WARM = '말: "준비"\n{"do":"none"} 로만 답하세요';

export interface VoiceAsker {
  ask: AskFn;
  warm(): void;
}

export function createVoiceModule(o: { asker?: (ctx: CoreCtx) => VoiceAsker | null } = {}): OttoModule {
  let open: { key: string; o: OpenAsk } | null = null;
  const askerOf =
    o.asker ??
    ((ctx: CoreCtx): VoiceAsker | null => {
      const cfg = ctx.cfg;
      if (!hasBrain(cfg, "light")) return null;
      const token = cfg.claudeOauthToken ?? "";
      const model = modelFor(cfg, "voice");
      // 열쇠·모델이 바뀌면 새로 연다(값을 들고 있지 않게 길이·끝 몇 자만 견줌)
      const key = `${model}:${token.length}:${token.slice(-6)}`;
      if (!open || open.key !== key) {
        open?.o.close();
        const dirs = agentDirs(cfg);
        open = { key, o: new OpenAsk({ model, cwd: dirs.workDir, env: childEnv(cfg, dirs.configDir), system: SYSTEM, maxAsks: OPEN_MAX_ASKS, effort: "low", warmPrompt: WARM, log: ctx.log }) };
      }
      const s = open.o;
      return { ask: (_system, prompt) => s.ask(prompt, INTERPRET_TIMEOUT_MS), warm: () => s.warm() };
    });
  return {
    name: "voice",
    routes: {
      web(ctx) {
        const app = new Hono();
        app.post("/voice/warm", (c) => {
          const a = askerOf(ctx);
          a?.warm();
          return c.json({ ok: !!a });
        });
        app.post("/voice/interpret", async (c) => {
          const x = readInput(await c.req.json().catch(() => null));
          if (!x) return c.json({ error: "bad_request", message: t("coreApi.asideNoText") }, 400);
          const a = askerOf(ctx);
          if (!a) return c.json({ error: "no_model", message: t("coreApi.noModelKey") }, 409);
          const started = Date.now();
          try {
            const r = await interpret(x, a.ask);
            ctx.repo.audit("me", "voice.interpret", "model", { chars: x.text.length, targets: x.targets.length, do: r.do, ms: Date.now() - started });
            return c.json(r);
          } catch (e) {
            const timeout = e instanceof TimeoutError;
            ctx.repo.audit("me", "voice.interpret", "model", { chars: x.text.length, targets: x.targets.length, do: timeout ? "timeout" : "error", ms: Date.now() - started });
            if (!timeout) ctx.log(`음성 조작 풀기 실패: ${e instanceof ModelError ? e.message : String(e).slice(0, 120)}`);
            return c.json({ do: "none", why: timeout ? t("coreApi.voiceSlow") : t("coreApi.voiceNoAnswer") });
          }
        });
        return app;
      },
    },
  };
}

export const voiceModule = createVoiceModule();
