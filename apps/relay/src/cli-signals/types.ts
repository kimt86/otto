// CLI 신호 어댑터의 모양(O-120 §5). 어댑터 하나 = 본문을 읽는 순수 함수 + 설정에 넣을 것.
import type { AgentId, CliSignal } from "@otto/shared";

export type SignalCli = Exclude<AgentId, "claude">;

export interface SignalCtx {
  pane: string;
  /** 받은 때 */
  now: Date;
  /** 명령 hook 이 머리말로 함께 보낸 이벤트 이름(본문에 이름이 없는 CLI 용) */
  event: string | null;
}

export type Body = Record<string, unknown>;

/** 받은 본문 → 공통 신호. 상태와 상관없거나 모르는 모양이면 null */
export type ToSignal = (body: Body, ctx: SignalCtx) => CliSignal | null;

/** 설정을 넣을 곳을 정하는 데 쓰는 것. env 는 사용자의 셸 환경(CODEX_HOME 등을 본다) */
export interface SignalEnv {
  home: string;
  env: Readonly<Record<string, string | undefined>>;
  /** hookPort */
  port: number;
}

/** hook 을 하나 더하는 설정 파일(사용자의 것) */
export interface SharedFile {
  kind: "json" | "toml";
  file: string;
  /** 주석을 못 읽는 CLI(엄격한 JSON) */
  strict?: boolean;
  /** 더할 것: 배열이면 그 자리 배열의 끝에 하나, 값이면 그 이름의 칸 */
  entries: readonly { path: readonly string[]; value: unknown; as: "item" | "key" }[];
  /** 파일이 없을 때 맨 위에 함께 넣을 칸(예: version) */
  seed?: Readonly<Record<string, unknown>>;
  /** 우리가 넣은 것인가(포트가 달라도 알아본다) */
  ours: (value: unknown) => boolean;
}

/** 통째로 우리 것인 파일 */
export interface OwnFile {
  kind: "own";
  file: string;
  text: string;
}

export interface SignalAdapter {
  cli: SignalCli;
  toSignal: ToSignal;
  /** 지금 이 맥에서 넣을 파일. 파일을 읽어 자리를 고르는 CLI(codex)는 read 를 쓴다 */
  files(e: SignalEnv, read: (file: string) => string | null): readonly (SharedFile | OwnFile)[];
}
