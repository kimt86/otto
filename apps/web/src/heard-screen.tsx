// 들은 것 탭(#/heard/…) 화면 몸 — docs/migration.md U43·U44. 모모 App.tsx 가 g2·talks·talk 화면을 고르던 곳을 탭 안으로 옮겼다.
//   #/heard                  첫 화면(U44 heard/heard-home.tsx — 듣는 중이면 실시간·명령 결과·회의록 권함, 아니면 켜기·오늘 대화)
//   #/heard/talks            모든 대화(기간·찾기 — talks-view.tsx TalkRecord)
//   #/heard/talks/day/<날짜> 그날만(talks-day.tsx TalkDayView) · #/heard/talks/<번호> 대화 상세 + 이 대화의 후보함(U44) · #/heard/talks/raw 받아쓴 원문
//   #/heard/hints · sounds · voices · device · live
// App 이 core 이벤트를 받으면 window "otto:heard" 로 알린다(heardEvent) — 이 화면이 자기 칸만 다시 읽는다.
import { useCallback, useEffect, useState } from "react";
import { api, type Today } from "./api.ts";
import { G2View } from "./g2-view.tsx";
import { heardScreen } from "./nav.ts";
import { TalkDayView } from "./talks-day.tsx";
import { TalkCardPage, TalkRecord } from "./talks-view.tsx";
import { dayGate } from "./talks.ts";
import { HeardHome } from "./heard/heard-home.tsx";
import { TalkCandidates } from "./heard/talk-candidates.tsx";

export const HEARD_EVENT = "otto:heard";
export type HeardEventKind = "talk" | "pane" | "all";

/** App → 들은 것 화면: core 이벤트가 왔다(talk = 대화 카드, pane = 안 칸 자료, all = 다시 붙음) */
export function heardEvent(kind: HeardEventKind): void {
  window.dispatchEvent(new CustomEvent(HEARD_EVENT, { detail: kind }));
}

export function HeardScreen({ path, now, onBack, onError }: { path: string[]; now: number; onBack: () => void; onError: (e: unknown) => void }) {
  const screen = heardScreen(path);
  const [talkKey, setTalkKey] = useState(0);
  const [refreshKey, setRefreshKey] = useState(0);
  const [g2, setG2] = useState<Today["g2"] | undefined>(undefined);
  /** days 가 404(옛 core)면 예전 카드 목록으로 물러난다 */
  const [daysOld, setDaysOld] = useState(dayGate.hidden);
  const onDaysOld = useCallback(() => setDaysOld(true), []);

  useEffect(() => {
    const on = (e: Event) => {
      const kind = (e as CustomEvent<HeardEventKind>).detail;
      if (kind === "talk" || kind === "all") setTalkKey((k) => k + 1);
      if (kind === "pane" || kind === "all") setRefreshKey((k) => k + 1);
    };
    window.addEventListener(HEARD_EVENT, on);
    return () => window.removeEventListener(HEARD_EVENT, on);
  }, []);

  // 안경 상태 한 줄(/api/today g2): 열 때·대화가 바뀔 때·1분마다
  useEffect(() => {
    let live = true;
    const load = () =>
      void api
        .today()
        .then((t) => live && setG2(t.g2))
        .catch(() => {});
    load();
    const t = setInterval(load, 60_000);
    return () => {
      live = false;
      clearInterval(t);
    };
  }, [talkKey]);

  if (screen.kind === "pane") return <G2View pane={screen.pane} refreshKey={refreshKey} onError={onError} />;
  if (screen.kind === "talk")
    return (
      <>
        <TalkCardPage key={screen.id} id={screen.id} now={now} talkKey={talkKey} onBack={onBack} onError={onError} onApprovalChange={() => {}} />
        <TalkCandidates key={`c${screen.id}`} talkId={screen.id} onError={onError} />
      </>
    );
  if (screen.kind === "day" && screen.date === null) return <HeardHome now={now} g2={g2} talkKey={talkKey} onError={onError} />;
  if (screen.kind === "all" || daysOld) return <TalkRecord now={now} selected={null} bar={false} talkKey={talkKey} onBack={onBack} onError={onError} />;
  return <TalkDayView date={screen.date} now={now} talkKey={talkKey} g2={g2} onError={onError} onOld={onDaysOld} />;
}
