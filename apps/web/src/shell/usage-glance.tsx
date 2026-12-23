// 늘 보이는 사용량(O-40, 2026-12-11 사용자 「계정 사용량을 항상 체크할 수 있었으면 … 지금 무드를 크게 해치지 않는 선에서」).
// 넓은·중간 화면: 목차 단 아래 묶음(도구·자료실·알림함)과 「설정」 사이 caption 한 줄 + 1px 괘선 막대.
// 폰: 떠 있는 데스크 윗변의 괘선 막대(늘 보이는 유일한 면). 80% 부터 인주 + 오른쪽 위 한마디 「5시간 84%」.
// 평소 ink-3, 높은 쪽(5시간·7일 중)이 80% 를 넘으면 인주. 누르면 작업실 사용량. 값은 core 가 읽어 둔 것만(usage(cached)).
import { WORKSHOP_USAGE_HASH } from "../nav.ts";
import type { GlanceModel } from "../usage.ts";
import { useT } from "../i18n.ts";

const high = (m: Pick<GlanceModel, "stage">) => m.stage === "warn" || m.stage === "stop";
const scale = (m: Pick<GlanceModel, "percent">) => ({ transform: `scaleX(${Math.max(0, Math.min(100, m.percent ?? 0)) / 100})` });

/** 목차 단: 칸마다 「5시간 42%」 + 차오르는 홈(O-88). 아직 모르면 한 줄 글과 빈 홈 하나 */
export function UsageLine({ m, onPick }: { m: GlanceModel; onPick?: () => void }) {
  const t = useT();
  return (
    <a className="shell-use" href={WORKSHOP_USAGE_HASH} data-stage={m.stage} data-high={high(m) || undefined} title={m.title} aria-label={m.title} onClick={onPick}>
      {m.windows.length > 0 ? (
        <span className="shell-use__wins">
          {m.windows.map((w) => (
            <span key={w.label} className="shell-use__win" data-high={high(w) || undefined}>
              {w.label} <b>{w.text}</b>
              <span className="shell-use__track" aria-hidden="true">
                <span className="shell-use__fill" style={scale(w)} />
              </span>
            </span>
          ))}
        </span>
      ) : (
        <span className="shell-use__text">
          {t("shell.usage")} {m.text}
          <span className="shell-use__track" aria-hidden="true" />
        </span>
      )}
      {m.reset && <span className="shell-use__reset">{m.reset}</span>}
    </a>
  );
}

/**
 * 폰 데스크 윗변 괘선 막대(+ 높을 때 한마디). 막대는 데스크 장과 같은 상자에 윗변 선(border-top)으로 그려
 * 둥근 모서리를 따라 왼쪽 끝부터 시작하고, 길이는 오른쪽을 잘라(clip-path) 낸다. 누름 자리는 높을 때 한마디 둘레만(O-49).
 */
export function DeskUsage({ m }: { m: GlanceModel }) {
  const cut = 100 - Math.max(0, Math.min(100, m.stage === "unknown" ? 0 : (m.percent ?? 0)));
  return (
    <>
      <span className="shell-deskuse__edge" data-high={high(m) || undefined} style={{ clipPath: `inset(0 ${cut}% 0 0)` }} aria-hidden="true" />
      {/* 평소에는 보기만(O-49): 윗변 14px 띠는 엄지로 누르기에 낮고, 놓치면 그 위 본문 줄이 눌린다. 사용량은 데스크 OTTO 점 → 「설정」 사용량 줄.
          높을 때(80%↑)만 한마디 둘레 44×88 이 작업실 사용량으로 간다 */}
      {high(m) && (
        <a className="shell-deskuse" href={WORKSHOP_USAGE_HASH} data-stage={m.stage} data-high="" title={m.title} aria-label={m.title}>
          <span className="shell-deskuse__word">{m.short}</span>
        </a>
      )}
    </>
  );
}
