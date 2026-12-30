// 코딩 CLI 가 스스로 알려 주는 상태의 공통 모양(O-120 §5). CLI 마다 다른 hook·플러그인 본문은 apps/relay/src/cli-signals/<cli>.ts 가 이 모양으로 바꾼다.
// 여기에는 언어와 무관한 값과 순수 함수만 둔다. 화면 글자로 상태를 짐작하지 않는다 — 신호가 없으면 「모름」이다.
import { z } from "zod";

/** 칸 이름: 지킴이 `wk<36진 id>:p1`, herdr `w2X:p7`(relay hooks.ts 의 PANE_RE 와 같은 모양) */
export const PANE_NAME = /^w[0-9A-Za-z]{1,64}:p[0-9A-Za-z]{1,16}$/;
export const isPaneName = (v: unknown): v is string => typeof v === "string" && PANE_NAME.test(v);

/**
 * 신호가 전하는 CLI 세션 ID. 이어 열기 명령의 인자로 셸에 쳐지므로 모양을 좁힌다:
 * `-` 로 시작하지 않고(옵션으로 읽히지 않게) 셸이 뜻을 두는 글자가 없다. 맞지 않는 ID 는 버린다(= 모름).
 */
export const CLI_SESSION_ID = /^[0-9A-Za-z][0-9A-Za-z_.-]{0,127}$/;
export const isCliSessionId = (v: unknown): v is string => typeof v === "string" && CLI_SESSION_ID.test(v);

/** working 일하는 중 · waiting 사용자의 답을 기다림 · idle 쉬는 중(아직 아무것도 안 시켰거나 멈춤) · done 차례를 마침 · error 오류로 멈춤 */
export const CliState = z.enum(["working", "waiting", "idle", "done", "error"]);
export type CliState = z.infer<typeof CliState>;

/**
 * 무슨 일로 온 신호인가. 상태만으로는 겹치는 일(허락 창 둘 · 서브 에이전트 · 늦게 온 앞 차례의 끝)을 가를 수 없어 함께 싣는다.
 *  session 세션이 열리거나 바뀜 · start 차례를 시작함 · ask 답을 기다리는 창이 뜸 · answer 그 창이 끝남(허락돼 도구가 돌았음 등) ·
 *  stop 차례가 끝남 · settle 「지금은 쉬고 있다」는 뒷받침 알림(끝을 놓쳤을 때만 뜻이 있다) · end 세션이 닫힘
 */
export const CliCue = z.enum(["session", "start", "ask", "answer", "stop", "settle", "end"]);
export type CliCue = z.infer<typeof CliCue>;

export const CLI_MESSAGE_MAX = 500;

export const CliSignal = z.object({
  pane: z.string().regex(PANE_NAME),
  /** agents.ts 의 id */
  agent: z.string().regex(/^[a-z][a-z0-9-]{0,31}$/),
  sessionId: z.string().regex(CLI_SESSION_ID).optional(),
  state: CliState,
  /** 기다리는 까닭·오류 글·마지막 답의 앞부분 */
  message: z.string().max(CLI_MESSAGE_MAX + 1).optional(),
  at: z.iso.datetime(),
  cue: CliCue,
  /** 차례 ID(주는 CLI 만). 늦게 온 앞 차례의 끝을 가려낸다 */
  turn: z.string().max(200).optional(),
  /** 어느 창인가(가릴 수 있는 CLI 만). 창이 여럿 떴을 때 하나만 답한 것을 안다 */
  ask: z.string().max(200).optional(),
  /** 화면에 보이는 세션이 바뀐 것이 확실함(일하던 세션을 두고 옮겨 가도 따라간다). 자식 프로세스의 신호일 수 없는 어댑터만 켠다 */
  switched: z.literal(true).optional(),
});
export type CliSignal = z.infer<typeof CliSignal>;

/** 한 칸에 쌓인 신호를 접은 것. signal 이 지금 상태다 */
export interface CliPaneState {
  signal: CliSignal;
  /** 떠 있는 창들(가릴 수 없으면 "") */
  asks: readonly string[];
  /** 창이 뜨기 전 상태 — 답하면 여기로 돌아간다(차례가 끝난 뒤 뒤에서 돌던 서브 에이전트가 물은 것이면 done) */
  before: CliState | null;
  turn: string | null;
  /** 지나간 차례들 */
  oldTurns: readonly string[];
}

const OLD_TURNS = 20;
const busy = (s: CliState) => s === "working" || s === "waiting";

/**
 * 앞 상태에 신호 하나를 더한다. 바뀌지 않으면 앞 것을 그대로(=== 로 견줄 수 있게) 돌려준다. 첫 신호는 null 에서 시작한다.
 *
 * CLI 가 셸 도구로 또 다른 CLI 를 띄우면 그 자식도 OTTO_PANE_ID 를 물려받아 같은 칸으로 신호를 보낸다. 그래서 일하는 중인 세션과
 * 세션 ID·CLI 가 다른 신호는 버린다(자식이 끝났다고 부모가 끝난 것이 되거나, 이어 열 ID 가 자식 것으로 바뀌면 안 된다).
 * CLI 가 강제로 죽어 끝 신호가 없으면 앞 상태가 남는다 — 칸의 프로그램이 끝난 것은 지킴이가 아니 그때 null 로 되돌린다.
 */
export function foldCliSignal(prev: CliPaneState | null, sig: CliSignal): CliPaneState | null {
  const cur = prev?.signal ?? null;
  const other = !!cur && (cur.agent !== sig.agent || (!!cur.sessionId && !!sig.sessionId && cur.sessionId !== sig.sessionId));
  if (other && !sig.switched && (busy(cur.state) || sig.cue === "end" || sig.cue === "settle" || sig.cue === "answer")) return prev;
  const base: CliPaneState | null = other ? null : prev;
  if (sig.turn && base?.oldTurns.includes(sig.turn)) return prev;

  const sessionId = sig.sessionId ?? (other ? undefined : cur?.sessionId);
  const put = (state: CliState, rest: Partial<Omit<CliPaneState, "signal">> = {}): CliPaneState => {
    const { sessionId: _s, message: _m, ...s } = sig;
    // 답하고 돌아간 상태에 창의 글이 남으면 안 된다
    const keep = sig.cue !== "answer" && sig.message !== undefined ? { message: sig.message } : {};
    return {
      signal: { ...s, state, ...(sessionId ? { sessionId } : {}), ...keep },
      asks: [],
      before: null,
      turn: base?.turn ?? null,
      oldTurns: base?.oldTurns ?? [],
      ...rest,
    };
  };

  switch (sig.cue) {
    case "session":
      return put(sig.state);
    case "start": {
      const turn = sig.turn ?? null;
      const old = base?.turn && base.turn !== turn ? [...base.oldTurns, base.turn].slice(-OLD_TURNS) : (base?.oldTurns ?? []);
      return put("working", { turn, oldTurns: old });
    }
    case "ask": {
      const asks = base?.asks ?? [];
      const key = sig.ask ?? "";
      return put("waiting", { asks: asks.includes(key) ? asks : [...asks, key], before: base && base.signal.state !== "waiting" ? base.signal.state : (base?.before ?? null) });
    }
    case "answer": {
      if (!base || base.signal.state !== "waiting") return prev;
      // 어느 창인지 아는 답은 그 창만 닫는다. 가릴 수 없는 창("")은 아무 답으로나 닫힌다
      const left = sig.ask === undefined ? [] : base.asks.filter((a) => a !== "" && a !== sig.ask);
      if (left.length === base.asks.length) return prev;
      if (left.length) return { ...base, asks: left };
      return put(base.before ?? "working");
    }
    case "stop":
      // 오류를 알린 뒤 같은 차례의 끝이 또 와도 오류로 남긴다
      if (base?.signal.state === "error" && sig.state === "done") return prev;
      return put(sig.state);
    case "settle":
      return base && !busy(base.signal.state) ? prev : put("idle");
    case "end":
      return base && !busy(base.signal.state) ? prev : put("idle");
  }
}
