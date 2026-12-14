// 모델에 한 번 묻고 답 글만 받기(도구 없음) — 상시 청취 ④ 버릴지 판단처럼 가끔 부르는 짧은 일.
// i18n-ignore-file — 모델 호출 오류·SDK 거절 글(로그·모델 쪽) — 화면에 안 나감
// 매번 프로세스를 띄워 2~3초 더 걸리지만(g2/translate.ts 실측) 대화 하나 닫힐 때 한 번이라 괜찮다. 번역처럼 잦은 일은 세션을 열어 둔다.
//
// 모델 실패 가르기(모모 11-05 — 「한도면 다른 계정으로 힌트, 알리고 이유 남기기」): SDK 는 구독 토큰 401·사용 한도를
// result success + is_error 로, 글은 result 에 담아 준다(NOTES 10-23, 11-04 회의 때 한도 648번 — 「답 모양이 틀림」으로만 보였다).
// resultError 가 실패를 ModelError(글 포함)로 바꾸고, 한도 글이면 등록한 onModelLimit 에 알린다(main.ts 가 계정을 「한도」로 적음).
import { withAnswerLanguage } from "@otto/shared/i18n";
import { localDay, zonedMs } from "@otto/shared/tz";
import { query } from "@anthropic-ai/claude-agent-sdk";
import { brainFor } from "../brain/router.ts";
import { isLimitText } from "./model-failure.ts";

export { isLimitText, isModelFailureText, LIMIT_RE } from "./model-failure.ts";

export interface AskOptions {
  model: string;
  cwd: string;
  env: Record<string, string | undefined>;
  timeoutMs?: number;
  /**
   * 생각을 얼마나 할까(SDK effort). 짧은 답을 자주 받는 일(실시간 기록)에 "low".
   * 11-17 실측(haiku-5-5, 같은 물음 3번씩): 생각 블록은 effort low · thinking disabled · maxThinkingTokens 0 · MAX_THINKING_TOKENS=0 ·
   * CLAUDE_CODE_DISABLE_ADAPTIVE_THINKING 어느 것으로도 꺼지지 않았다(15번 중 15번 나옴) — 호출마다 출력 수백 토큰이 생각에 든다.
   * low 는 쉬운 물음에서 생각을 줄이는 것으로 보인다(가설 — 회의 9번 묶음 출력 합 6852 → 3584·5468, 흩어짐이 크다).
   */
  effort?: "low" | "medium" | "high";
}

export class ModelError extends Error {
  readonly text: string;
  readonly limit: boolean;
  constructor(text: string, limit: boolean) {
    const t = text.replace(/\s+/g, " ").trim().slice(0, 160);
    super(`모델 실패${limit ? "(한도)" : ""}: ${t || "(글 없음)"}`);
    this.text = t;
    this.limit = limit;
  }
}

export const isLimitError = (e: unknown): e is ModelError => e instanceof ModelError && e.limit;

type LimitHook = (text: string, token: string | undefined) => void;
let limitHook: LimitHook | null = null;
/** 한도 글을 받으면 부를 곳(main.ts 하나) — token: 그 호출이 쓴 열쇠(어느 계정인지 가르기) */
export function onModelLimit(fn: LimitHook | null): void {
  limitHook = fn;
}

/** SDK result 가 실패면 ModelError(한도면 알림까지), 성공이면 null */
export function resultError(m: { subtype?: string; is_error?: boolean; result?: string }, env?: Record<string, string | undefined>): ModelError | null {
  if (m.subtype === "success" && !m.is_error) return null;
  const text = typeof m.result === "string" && m.result ? m.result : `${m.subtype ?? "?"}${m.is_error ? ", is_error" : ""}`;
  const limit = isLimitText(text);
  if (limit) {
    try {
      limitHook?.(text, env?.CLAUDE_CODE_OAUTH_TOKEN);
    } catch {
      /* 알림 실패는 호출 실패를 바꾸지 않는다 */
    }
  }
  return new ModelError(text, limit);
}

export async function askOnce(o: AskOptions, system0: string, prompt: string): Promise<string> {
  // 답 언어(O-51 ②-2a 정책): ko 주인은 지시문 그대로(같은 글), 다른 언어면 끝에 「그 언어로 답하라」 한 단락
  const system = withAnswerLanguage(system0);
  // 두뇌 light 역할(O-51 ①): claude-sdk 밖 제공자를 골랐으면 그쪽으로(모델은 그 고름의 것). 기본값이면 아래 SDK 길 그대로
  const alt = brainFor("light");
  if (alt) return alt.ask({ system, prompt, ...(o.timeoutMs ? { timeoutMs: o.timeoutMs } : {}) });
  const q = query({
    prompt,
    options: {
      model: o.model,
      cwd: o.cwd,
      env: o.env,
      systemPrompt: system,
      ...(o.effort ? { effort: o.effort } : {}),
      settingSources: [],
      skills: [],
      tools: [],
      strictMcpConfig: true,
      mcpServers: {},
      maxTurns: 1,
      permissionMode: "default",
      canUseTool: async () => ({ behavior: "deny", message: "도구를 쓰지 않는다" }),
    },
  });
  const timer = setTimeout(() => q.close?.(), o.timeoutMs ?? 60_000);
  try {
    for await (const m of q as AsyncIterable<{ type?: string; subtype?: string; result?: string; is_error?: boolean }>) {
      if (m.type === "result") {
        const err = resultError(m, o.env);
        if (err) throw err;
        return m.result ?? "";
      }
    }
    throw new Error("답 없이 끝남");
  } finally {
    clearTimeout(timer);
  }
}

/** 한도 글의 「resets 6:30pm」(주인 시간대 시각 — Claude CLI 는 이 맥 시간대로 쓴다)을 다음 그 시각으로. 못 읽으면 now + fallbackMs */
export function limitResetAt(text: string, now: number, fallbackMs = 15 * 60_000): number {
  const m = /resets?\s+(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/i.exec(text);
  if (!m) return now + fallbackMs;
  let h = Number(m[1]);
  const min = Number(m[2] ?? 0);
  const ap = m[3]?.toLowerCase();
  if (ap === "pm" && h < 12) h += 12;
  if (ap === "am" && h === 12) h = 0;
  if (h > 23 || min > 59) return now + fallbackMs;
  // 주인 시간대의 오늘 그 시각(지났으면 내일) — 서울이면 옛 +9시간 셈과 같은 값
  const hhmm = `${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}`;
  const today = localDay(now);
  const at = zonedMs(today, hhmm);
  return at > now ? at : zonedMs(new Date(Date.parse(`${today}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10), hhmm);
}
