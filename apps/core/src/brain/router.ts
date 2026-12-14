// 두뇌 길잡이(O-51 ①): 지금 역할(chat·light)을 어느 제공자가 맡는지 알려 주는 한 곳.
// brain 모듈 setup 이 setBrainRouter 로 넣는다. 없거나(시험·CLI 도구) 그 역할이 claude-sdk 면 brainFor 는 null —
// 부르는 곳은 null 이면 원래 Agent SDK 길을 그대로 탄다(기본값에서 바뀌는 바이트 없음).
// agent/ask.ts 의 onModelLimit 과 같은 모듈 전역 꼴: 부르는 곳이 여러 모듈에 흩어져 있어 하나하나 주입하지 않으려고.
import type { BrainRole, ModelProvider } from "./types.ts";

export interface BrainRouter {
  /** 그 역할의 claude-sdk 밖 제공자. claude-sdk 면 null */
  provider(role: BrainRole): ModelProvider | null;
}

let current: BrainRouter | null = null;

export function setBrainRouter(r: BrainRouter | null): void {
  current = r;
}

/** 그 역할을 claude-sdk 밖 제공자가 맡으면 그 제공자, 아니면 null(원래 SDK 길) */
export function brainFor(role: BrainRole): ModelProvider | null {
  return current?.provider(role) ?? null;
}
