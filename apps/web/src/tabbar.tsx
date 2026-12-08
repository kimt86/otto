// 폰 아래 탭 막대와 깊이 1 화면의 ‹ 뒤로 — 모모 tabbar.tsx 를 OTTO 탭 다섯으로 다시 짰다(docs/migration.md U17).
// 넓은 화면은 왼쪽 아이콘 줄(rail.tsx). 탭·주소는 nav.ts, 배지 계산은 badges.ts spaceBadges, 아이콘은 rail.tsx TAB_ICON.
// 모모의 맨 끝 「더보기」 단추는 없앴다 — 아래 탭은 정확히 다섯. 더보기 시트(phone-more.tsx)는 폰 머리 오른쪽 단추로 연다.
import type { ReactNode } from "react";
import { Icon } from "./ui/icon.tsx";
import type { SpaceBadges } from "./badges.ts";
import { PHONE_TABS, type Tab, type TabId } from "./nav.ts";
import { TAB_ICON } from "./rail.tsx";

/** 깊이 1 화면 위 ‹ 뒤로 */
export function BackButton({ onBack }: { onBack: () => void }) {
  return (
    <button className="btn btn--quiet topbar__back" onClick={onBack} aria-label="뒤로">
      <Icon name="chevronLeft" size={22} />
    </button>
  );
}

/**
 * 폰 아래 탭: 오늘 · 계획 · 기록 · 작업실 · 들은 것.
 * 표시: 오늘 = 내 차례 수(없으면 새 소식·승인 수, 그것도 없고 OTTO 가 보고를 쓰는 중이면 점), 작업실 = 답 기다림 수(없으면 오류 점, 없으면 일하는 중 점),
 * 들은 것 = 안경 끊김 점, 기록 = 기록할 줄 수. current 가 "settings" 면 아무 탭도 켜지지 않는다.
 * onList: 넓은 화면에서 옆 목록이 있는 화면이면 지금 탭에 목록 표시가 붙고, 누르면 탭 첫 화면으로 가는 대신 그 목록이 시트로 열린다.
 */
export function TabBar({
  current,
  badges,
  busy,
  onList,
  hashOf,
  onTab,
}: {
  current: Tab;
  badges: SpaceBadges;
  busy: boolean;
  onList?: (() => void) | undefined;
  /** 탭 링크가 갈 주소(nav.ts tabLinkHash). 없으면 탭 주소 */
  hashOf?: ((t: TabId) => string) | undefined;
  onTab?: (() => void) | undefined;
}) {
  const mark: Partial<Record<TabId, ReactNode>> = {
    today: badges.home ? (
      <span className={`ui-count tabbar__badge${badges.home.warn ? " tabbar__badge--warn" : ""}`} role="img" aria-label={badges.home.label}>
        {badges.home.n}
      </span>
    ) : busy ? (
      <span className="tabbar__dot tabbar__dot--busy" role="img" aria-label="보고 쓰는 중" />
    ) : null,
    workshop:
      badges.ccWaiting > 0 ? (
        <span className="ui-count tabbar__badge tabbar__badge--warn" role="img" aria-label={`답 기다림 ${badges.ccWaiting}`}>
          {badges.ccWaiting}
        </span>
      ) : badges.ccError ? (
        <span className="tabbar__dot tabbar__dot--bad" role="img" aria-label="오류 난 세션 있음" />
      ) : badges.ccWorking > 0 ? (
        <span className="tabbar__dot tabbar__dot--busy" role="img" aria-label={`${badges.ccWorking} 일하는 중`} />
      ) : null,
    heard: badges.g2Off ? <span className="tabbar__dot tabbar__dot--off" role="img" aria-label="안경 연결 끊김" /> : null,
    records:
      badges.nanalog > 0 ? (
        <span className="ui-count tabbar__badge" role="img" aria-label={`기록할 줄 ${badges.nanalog}개`}>
          {badges.nanalog}
        </span>
      ) : null,
  };
  return (
    <nav className="tabbar" aria-label="탭">
      {PHONE_TABS.map((t) => (
        <a
          key={t.tab}
          className={`tabbar__tab tabbar__tab--${t.tab} ${current === t.tab ? "tabbar__tab--on" : ""}`}
          href={hashOf ? hashOf(t.tab) : t.hash}
          onClick={onTab}
          aria-current={current === t.tab ? "page" : undefined}
          {...(onList && current === t.tab
            ? {
                "aria-haspopup": "dialog" as const,
                title: `${t.label} 목록`,
                onClick: (e: { preventDefault: () => void }) => {
                  e.preventDefault();
                  onList();
                },
              }
            : {})}
        >
          <span className="tabbar__icon">
            <Icon name={TAB_ICON[t.tab]} size={21} />
            {mark[t.tab]}
            {onList && current === t.tab && (
              <span className="tabbar__list" role="img" aria-label="목록 열기">
                <Icon name="chevronUp" size={12} />
              </span>
            )}
          </span>
          <span className="tabbar__label">{t.label}</span>
        </a>
      ))}
    </nav>
  );
}
