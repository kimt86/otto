// 들은 대화의 근거 문장(2026-12-04 리디자인 3단위): 말한 사람마다 얼굴 한 번 + 말풍선 — 대화방 공통 부품(chat-parts ReplyRow)을 쓴다.
// 화자 그림은 실시간 자막과 같은 것(안경과 같은 동물 — g2-live.css .glv-who). 누가 사용자인지는 모른다 → 모두 왼쪽 말풍선.
// 화자를 모르는 문장(옛 정리 — speaker null)은 빈 동그라미.
import { ReplyRow } from "./chat-parts.tsx";
import { SPEAKER_ANIMALS, speakerIndex } from "./g2-live.ts";
import { refTime } from "./talks.ts";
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

export interface TalkRef {
  id: number;
  at: string;
  speaker: string | null;
  text: string;
}

/** 이어서 같은 사람이 한 문장끼리 한 차례로 묶는다(차례는 그대로) */
export function refTurns(refs: TalkRef[]): TalkRef[][] {
  const out: TalkRef[][] = [];
  for (const r of refs) {
    const last = out.at(-1);
    if (last && last[0]!.speaker === r.speaker) last.push(r);
    else out.push([r]);
  }
  return out;
}

export function RefBubbles({ refs }: { refs: TalkRef[] }) {
  return (
    <div className="tk-why__list" role="list">
      {refTurns(refs).map((turn) => (
        <div key={turn[0]!.id} role="listitem">
          <ReplyRow avatar={<SpeakerFace speaker={turn[0]!.speaker} />} className="tk-ref">
            {turn.map((r) => (
              <div key={r.id} className="tk-ref__line">
                <p className="ccs-bubble tk-why__q">{r.text}</p>
                <time className="tk-ref__at num" dateTime={r.at}>
                  {refTime(r.at)}
                </time>
              </div>
            ))}
          </ReplyRow>
        </div>
      ))}
    </div>
  );
}
