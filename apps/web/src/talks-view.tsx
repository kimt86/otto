// 대화 상세 #/heard/talks/<번호>(F1-4): 대화 정리 상세(insights-view TalkInsightDetail — 요약·핵심·결정·할 일·약속·질문과 답·힌트·원문) + 이 대화의 후보함(heard/talk-candidates.tsx).
// 할 일·약속은 상세에서 어디로도 보내지 않는다. 정리가 저장되면 core 가 후보함에 넣고(U27), 아래 후보함의 넣기·버리기로만 OTTO 할 일이 된다(O-07·frame 「나오자마자 후보함」).
// 모모 talk-cards 카드 상세(종류별 무리·보내기·회의록 저장·치우기)와 카드 목록은 걷었다 — 모든 대화는 talks-day.tsx(하루 대화 기록).
import { TalkCandidates } from "./heard/talk-candidates.tsx";
import { TalkInsightDetail } from "./insights-view.tsx";

export function TalkPage({ id, now, onBack, onError }: { id: number; now: number; onBack: () => void; onError: (e: unknown) => void }) {
  return (
    <>
      <TalkInsightDetail key={id} id={id} now={now} onBack={onBack} onError={onError} />
      <TalkCandidates key={`c${id}`} talkId={id} onError={onError} />
    </>
  );
}
