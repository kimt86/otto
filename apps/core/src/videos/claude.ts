// 「영상 글」 모델 호출 — OTTO 가 쓰는 Agent SDK·구독 토큰(아카디브는 claude -p). 설정·CLAUDE.md·skills 안 읽음.
// 자막 글·auto 판단은 도구 없이, video 모드 글은 Read 하나만 — 그것도 프레임 폴더 안 파일만(canUseTool 이 막음).
// 두뇌(O-51 ①): ask 는 askOnce 를 거쳐 light 역할 고름을 따른다. askWithFrames(그림 읽기)는 claude-sdk 로만 돈다(open-items O-51 ①).
import { withAnswerLanguage } from "@otto/shared/i18n";
import path from "node:path";
import { query } from "@anthropic-ai/claude-agent-sdk";
import { askOnce, resultError } from "../agent/ask.ts";
import { t as tr } from "../i18n.ts";

export interface VideoModel {
  /** 도구 없이 한 번 */
  ask(model: string, system: string, prompt: string, timeoutMs: number): Promise<string>;
  /** framesDir 안 그림만 Read 할 수 있게 */
  askWithFrames(model: string, system: string, prompt: string, framesDir: string, timeoutMs: number): Promise<string>;
}

type Env = () => Record<string, string | undefined>;

/** cwd: 빈 작업 폴더(도구 없는 호출) */
export function sdkVideoModel(cwd: string, env: Env, queryFn: typeof query = query): VideoModel {
  return {
    ask: (model, system, prompt, timeoutMs) => askOnce({ model, cwd, env: env(), timeoutMs }, system, prompt),
    async askWithFrames(model, system, prompt, framesDir, timeoutMs) {
      const root = path.resolve(framesDir) + path.sep;
      const e = env();
      const q = queryFn({
        prompt,
        options: {
          model,
          cwd: framesDir,
          env: e,
          systemPrompt: withAnswerLanguage(system),
          settingSources: [],
          skills: [],
          tools: ["Read"],
          strictMcpConfig: true,
          mcpServers: {},
          maxTurns: 60,
          permissionMode: "default",
          canUseTool: async (name: string, input: Record<string, unknown>) => {
            const p = typeof input.file_path === "string" ? path.resolve(framesDir, input.file_path) : "";
            return name === "Read" && p.startsWith(root)
              ? { behavior: "allow" as const, updatedInput: input }
              : { behavior: "deny" as const, message: "프레임 폴더의 그림만 읽을 수 있다" }; // i18n-ignore — 모델에게 주는 도구 거절 글
          },
        },
      });
      const timer = setTimeout(() => q.close?.(), timeoutMs);
      try {
        for await (const m of q as AsyncIterable<{ type?: string; subtype?: string; result?: string; is_error?: boolean }>) {
          if (m.type === "result") {
            const err = resultError(m, e);
            if (err) throw err;
            return m.result ?? "";
          }
        }
        throw new Error(tr("coreWork.workVideoNoAnswer"));
      } finally {
        clearTimeout(timer);
      }
    },
  };
}
