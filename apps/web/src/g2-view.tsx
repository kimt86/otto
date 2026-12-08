// G2 화면(들은 것 탭 #/heard, 모모 때 큰 메뉴 「G2」 #/g2 — 2026-10-28 G2 앱 다시 짜기, research/2026-10-28-g2-앱-다시/계획.md)의 칸 몸: G2 로 들어온 기록을 모아 본다.
//   대화 #/heard/talks(App 이 들은 대화 하루 화면 talks-day.tsx 를 그대로 그림) · 힌트 #/heard/hints(g2-hints.tsx) · 소리·장소 #/heard/sounds(g2-sounds.tsx) · 목소리 #/heard/voices(g2-voices.tsx — 2026-10-30) ·
//   기기 #/heard/device(g2-device.tsx). 받아쓴 원문 #/heard/talks/raw 는 대화 칸 아래 깊이 1(g2-conversations.tsx).
//   지금 듣는 중 #/heard/live(g2-live-view.tsx — 2026-11-12, 홈·들은 것 첫 화면의 「듣는 중」 줄에서).
// 설정 칸은 없다 — 플러그인 설정은 안경 플러그인 앱에서만. core API 는 예전 설정 → G2 칸이 쓰던 그대로(새 API 없음).
import { G2Conversations } from "./g2-conversations.tsx";
import { G2Device } from "./g2-device.tsx";
import { G2Hints } from "./g2-hints.tsx";
import { G2Live } from "./g2-live-view.tsx";
import { G2Sounds } from "./g2-sounds.tsx";
import { G2Voices } from "./g2-voices.tsx";
import type { HeardScreen } from "./nav.ts";

export type G2Pane = Extract<HeardScreen, { kind: "pane" }>["pane"];

export function G2View({ pane, refreshKey, onError }: { pane: G2Pane; refreshKey: number; onError: (e: unknown) => void }) {
  // 지금 듣는 중(앱에서 안경 실시간 보기, 2026-11-12)은 넓은 화면을 다 쓰고 스스로 받는다(/api/g2/live)
  if (pane === "live") return <G2Live />;
  return (
    <div className={`page g2v g2v--${pane}`}>
      <div className="column">
        {pane === "hints" && <G2Hints refreshKey={refreshKey} onError={onError} />}
        {pane === "sounds" && <G2Sounds refreshKey={refreshKey} onError={onError} />}
        {pane === "voices" && <G2Voices refreshKey={refreshKey} onError={onError} />}
        {pane === "device" && <G2Device refreshKey={refreshKey} onError={onError} />}
        {pane === "raw" && <G2Conversations refreshKey={refreshKey} onError={onError} />}
      </div>
    </div>
  );
}
