// 화자 그림(실시간 자막 g2-live-view 가 쓴다 — 안경과 같은 동물, g2-live.css .glv-who). 화자를 모르는 문장(speaker null)은 빈 동그라미.
// 모모 talk-cards 카드 상세의 근거 말풍선(RefBubbles·refTurns)은 카드 상세와 함께 걷었다(F1-4) — 근거 문장은 대화 정리 상세(insights-view)의 근거 줄.
import { SPEAKER_ANIMALS, speakerIndex } from "./g2-live.ts";
import "./g2-live.css";

/** 화자 그림 동그라미(같은 사람 = 같은 그림·색) */
export function SpeakerFace({ speaker }: { speaker: string | null | undefined }) {
  const i = speakerIndex(speaker ?? undefined);
  if (i === null) return <span className="glv-who glv-who--none" aria-hidden="true" />;
  return (
    <span className={`glv-who glv-who--${i}`} title={`화자 ${speaker}`} aria-label={`화자 ${speaker}`}>
      {SPEAKER_ANIMALS[i]}
    </span>
  );
}
