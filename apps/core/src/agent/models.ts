// 모델 등급 라우터(U04): 일마다 light·chat·heavy 중 하나를 고르고, 등급 → 실제 모델 이름은 config(OTTO_MODEL_*)가 정한다.
// 모모는 부르는 곳마다 cfg.models.light·chat 을 골라 적었다(main.ts). OTTO 는 일 이름 → 등급 표를 한 곳에 둔다.
// 모모에서 이어 온 값: 대화·작업 기억·쉴 때 정리 = chat(모모 askChat), 짧은 판단(버릴지·한 줄 갈라 넣기) = light, 긴 글 쓰기 = heavy(모모 talk write).
import type { ModelTier } from "@otto/shared";
import type { Config } from "../config.ts";

export const TASK_TIERS = {
  /** 대화(상주 세션) */
  chat: "chat",
  /** 작업 기억 다시 쓰기(교대) */
  working: "chat",
  /** 쉴 때 정리(하루 요약·사실) */
  consolidate: "chat",
  /** 브리핑·저녁 정리·돌아보기·주 중반 점검(코치 자리) */
  coach: "chat",
  /** 짧은 판단(분류·한 줄 갈라 넣기·세는 법 제안 — 규칙으로 모를 때만) */
  classify: "light",
  /** 번역·실시간 짧은 답 */
  realtime: "light",
  /** 긴 글 쓰기(회의록·돌아보기 초안 다듬기) */
  write: "heavy",
  /** 계획 인터뷰어 한 턴(말 가르기·칸 정리·다음 질문 — O-26) */
  interview: "heavy",
  /** 매일 질문 고르기·follow-up 반영 한 문장(O-29) */
  daily: "chat",
  /** 프로젝트 방 「지금 상황」 3~5 문장(O-30 — 재료가 길고 쉬운 말로 풀어야 해서 light 가 아님) */
  brief: "chat",
  /** 밤 일기 초안 쓰기(O-29 — 재료에서 문장 + 근거) */
  diary: "heavy",
  /** 기록 주·달·해 요약(O-64 — 큰 일 고르기·한두 문장, 구간마다 받아 둠) */
  period: "chat",
  /** 하루 흐름(O-66 — 그날 「지금 상황」 줄을 밤에 한 장으로, 하루 한 번) */
  situationDay: "light",
  /** 음성 조작 말 풀기(O-37 V3 — 규칙이 못 읽은 말 한 마디 → 화면 조작 하나, 말할 때마다라 빨라야 함) */
  voice: "light",
  /** 주제 쪽 붙이기(O-72 — 새 자료 몇 개를 어느 쪽에 붙일지, 밤·공유 때) */
  pageAttach: "light",
  /** 주제 쪽 다시 쓰기(O-72 — 쪽 하나를 근거 인용과 함께 밤에 다시 씀) */
  pageRewrite: "chat",
} as const satisfies Record<string, ModelTier>;

export type ModelTask = keyof typeof TASK_TIERS;

export function tierFor(task: ModelTask): ModelTier {
  return TASK_TIERS[task];
}

/** 일 → 실제 모델 이름(config 의 등급별 이름) */
export function modelFor(cfg: Pick<Config, "models">, task: ModelTask | ModelTier): string {
  const tier: ModelTier = task === "light" || task === "chat" || task === "heavy" ? task : tierFor(task);
  return cfg.models[tier];
}
