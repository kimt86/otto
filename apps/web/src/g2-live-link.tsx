// 「● 지금 듣는 중 — 실시간 보기 ›」 줄(2026-11-12 앱에서 안경 실시간 보기): 홈·들은 것 첫 화면에, 안경에서 소리가 들어오는 동안만
// (/api/today g2.state 「listening」 — core today.ts g2Brief: 마이크 켜짐 + 30초 안에 소리). 누르면 #/heard/live(g2-live-view.tsx).
import type { Today } from "./api.ts";
import { G2_LIVE_HASH } from "./nav.ts";
import { Icon } from "./ui/icon.tsx";
import "./g2-live.css";

/** 줄을 보일까: 안경에서 소리가 들어오는 중일 때만 */
export const showLiveLink = (g2: Today["g2"] | null | undefined): boolean => g2?.state === "listening";

export function LiveNowLink({ g2 }: { g2: Today["g2"] | null | undefined }) {
  if (!showLiveLink(g2)) return null;
  return (
    <a className="glv-now" href={G2_LIVE_HASH} aria-label="지금 듣는 중 — 실시간 자막·힌트 보기">
      <i className="glv-now__dot" aria-hidden="true" />
      <b>지금 듣는 중</b>
      <span className="glv-now__sub">실시간 자막·힌트 보기</span>
      <Icon name="chevronRight" size={18} className="glv-now__go" />
    </a>
  );
}
