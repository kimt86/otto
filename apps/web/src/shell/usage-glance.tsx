// 늘 보이는 사용량(O-40, 2026-12-11 사용자 「계정 사용량을 항상 체크할 수 있었으면 … 지금 무드를 크게 해치지 않는 선에서」).
// 넓은·중간 화면: 목차 단 아래 묶음(도구·자료실·알림함)과 「설정」 사이 caption 한 줄 + 가는 홈.
// 폰: 「메뉴」 안의 같은 줄. 80% 를 넘으면 아래 메뉴의 「메뉴」 돌에 인주 점(O-100 — 데스크 윗변 막대를 걷었다).
// 평소 ink-3, 높은 쪽(5시간·7일 중)이 80% 를 넘으면 인주. 누르면 작업실 사용량. 값은 core 가 읽어 둔 것만(usage(cached)).
import { WORKSHOP_USAGE_HASH } from "../nav.ts";
import type { GlanceModel } from "../usage.ts";
import { useT } from "../i18n.ts";

export const usageHigh = (m: Pick<GlanceModel, "stage">) => m.stage === "warn" || m.stage === "stop";
const scale = (m: Pick<GlanceModel, "percent">) => ({ transform: `scaleX(${Math.max(0, Math.min(100, m.percent ?? 0)) / 100})` });

/** 목차 단: 한 줄에 칸마다 「5시간 42%」 · 초기화 시각 + 차오르는 가는 홈(O-88 · O-93). 아직 모르면 그리지 않는다 — 빈 홈은 고장 난 것처럼 보인다(작업실 사용량 화면이 까닭을 말한다) */
export function UsageLine({ m, onPick }: { m: GlanceModel; onPick?: () => void }) {
  useT();
  if (!m.windows.length) return null;
  return (
    <a className="shell-use" href={WORKSHOP_USAGE_HASH} data-stage={m.stage} data-high={usageHigh(m) || undefined} title={m.title} aria-label={m.title} onClick={onPick}>
      {m.windows.map((w) => (
        <span key={w.label} className="shell-use__win" data-high={usageHigh(w) || undefined}>
          <span className="shell-use__text">
            <span>
              {w.label} <b>{w.text}</b>
            </span>
            {w.reset && <span className="shell-use__reset">{w.reset}</span>}
          </span>
          <span className="shell-use__track" aria-hidden="true">
            <span className="shell-use__fill" style={scale(w)} />
          </span>
        </span>
      ))}
    </a>
  );
}
