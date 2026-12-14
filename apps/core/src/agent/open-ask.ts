// 열어 둔 세션으로 짧게 묻기(도구 없음) — 몇 초 안에 답이 와야 하는 일(음성 조작 해석 O-37 V4, otto 세션 V3 판에서 가져옴).
// i18n-ignore-file — 모델 호출 오류·SDK 거절 글(로그·모델 쪽) — 화면에 안 나감
// askOnce 는 부를 때마다 프로세스를 띄워 2~3초가 더 든다(g2/translate.ts 실측). 그래서 번역기(ClaudeTranslator)처럼 세션을 열어 두고
// 묻는 글을 하나씩 순서대로 보낸다. 다른 점:
//   - 부르는 쪽이 정한 시간(timeoutMs) 안에 답이 없으면 부르는 쪽에는 실패를 주되, 세션은 그 답을 마저 받는다(다음 물음과 답이 엇갈리지 않게).
//     그래도 HARD_MS 안에 안 오면 세션을 닫는다.
//   - 앞 물음이 문맥으로 쌓이지 않게 MAX_ASKS 마다 새 세션. 오래(idleCloseMs) 안 쓰면 닫는다(프로세스를 붙잡아 두지 않게).
//   - warm(): 첫 물음이 프로세스 시작을 기다리지 않게 미리 연다(음성 조작을 켤 때).
import { withAnswerLanguage } from "@otto/shared/i18n";
import { query, type Query, type SDKUserMessage } from "@anthropic-ai/claude-agent-sdk";
import { brainFor } from "../brain/router.ts";
import { resultError } from "./ask.ts";

export interface OpenAskOptions {
  model: string;
  cwd: string;
  env: Record<string, string | undefined>;
  system: string;
  /** 이만큼 물으면 새 세션 */
  maxAsks?: number;
  /** 이만큼 안 쓰면 닫기 */
  idleCloseMs?: number;
  /** 미리 열 때 보낼 글 */
  warmPrompt?: string;
  /** 생각 깊이(askOnce 와 같음) */
  effort?: "low" | "medium" | "high";
  log?: (m: string) => void;
}

const HARD_MS = 15_000;
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms).unref?.());

export class TimeoutError extends Error {
  constructor() {
    super("시간 초과");
  }
}

export class OpenAsk {
  private q: Query | null = null;
  private it: AsyncIterator<unknown> | null = null;
  private queue: SDKUserMessage[] = [];
  private wake: (() => void) | null = null;
  private count = 0;
  private chain: Promise<unknown> = Promise.resolve();
  private idle: ReturnType<typeof setTimeout> | null = null;
  private readonly o: OpenAskOptions;

  constructor(o: OpenAskOptions) {
    this.o = o;
  }

  private open(): void {
    this.close();
    const self = this;
    async function* input(): AsyncGenerator<SDKUserMessage> {
      for (;;) {
        while (self.queue.length) yield self.queue.shift()!;
        await new Promise<void>((r) => (self.wake = r));
      }
    }
    this.q = query({
      prompt: input(),
      options: {
        model: this.o.model,
        cwd: this.o.cwd,
        env: this.o.env,
        systemPrompt: withAnswerLanguage(this.o.system),
        ...(this.o.effort ? { effort: this.o.effort } : {}),
        settingSources: [],
        skills: [],
        tools: [],
        strictMcpConfig: true,
        mcpServers: {},
        permissionMode: "default",
        canUseTool: async () => ({ behavior: "deny", message: "도구를 쓰지 않는다" }),
      },
    });
    this.it = this.q[Symbol.asyncIterator]();
    this.count = 0;
  }

  close(): void {
    try {
      this.q?.close?.();
    } catch {
      // 이미 끝남
    }
    this.q = null;
    this.it = null;
    this.queue = [];
    if (this.idle) clearTimeout(this.idle);
    this.idle = null;
  }

  /** 세션이 없으면 열고 짧은 글 하나를 보내 프로세스를 데운다(답은 버림) */
  warm(): void {
    // 두뇌 light 역할이 claude-sdk 밖이면 데울 프로세스가 없다(O-51 ①)
    if (this.it || brainFor("light")) return;
    void this.ask(this.o.warmPrompt ?? "준비", HARD_MS).catch(() => {});
  }

  /** 묻는 글 하나 → 모델 출력(앞뒤 빈칸 뗌). timeoutMs 안에 없으면 TimeoutError, 모델 실패면 그 오류 */
  ask(prompt: string, timeoutMs: number): Promise<string> {
    // 두뇌 light 역할(O-51 ①): claude-sdk 밖이면 열어 둔 세션 없이 한 번 묻기(같은 시간 제한)
    const alt = brainFor("light");
    if (alt)
      return Promise.race([
        alt.ask({ system: withAnswerLanguage(this.o.system), prompt, timeoutMs: HARD_MS }).then((t) => t.trim()),
        sleep(timeoutMs).then(() => Promise.reject(new TimeoutError())),
      ]);
    const run = this.chain.then(() => this.once(prompt));
    this.chain = run.catch(() => "");
    return Promise.race([run, sleep(timeoutMs).then(() => Promise.reject(new TimeoutError()))]);
  }

  private async once(prompt: string): Promise<string> {
    if (!this.it || this.count >= (this.o.maxAsks ?? 20)) this.open();
    this.count++;
    this.touch();
    this.queue.push({ type: "user", message: { role: "user", content: prompt }, parent_tool_use_id: null, session_id: "" } as SDKUserMessage);
    this.wake?.();
    const it = this.it!;
    const result = (async () => {
      for (;;) {
        const { value, done } = await it.next();
        if (done) throw new Error("세션이 끝남");
        const m = value as { type?: string; subtype?: string; result?: string; is_error?: boolean };
        if (m.type === "result") {
          const err = resultError(m, this.o.env);
          if (err) throw err;
          return m.result ?? "";
        }
      }
    })();
    try {
      return (await Promise.race([result, sleep(HARD_MS).then(() => Promise.reject(new Error("세션이 답하지 않음")))])).trim();
    } catch (e) {
      this.o.log?.(`열어 둔 세션 실패 — 닫음: ${e instanceof Error ? e.message : String(e)}`);
      this.close();
      throw e;
    }
  }

  private touch(): void {
    if (this.idle) clearTimeout(this.idle);
    this.idle = setTimeout(() => this.close(), this.o.idleCloseMs ?? 5 * 60_000);
    this.idle.unref?.();
  }
}
