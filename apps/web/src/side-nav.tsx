// 넓은 화면(≥900px) 탭 안 왼쪽 목록 — 모모 side-nav.tsx(공간 안 왼쪽 목록)를 OTTO 틀에 맞춰 빈 칸으로 다시 짰다(docs/migration.md U17).
// 아이콘 줄(rail.tsx) 오른쪽에 고른 탭의 목록만: 작업실(프로젝트·세션 목록 — U41·U42b 가 채움), 기록(앱 목록 — U37a 가 채움).
// 오늘·계획·들은 것·설정 화면에는 목록이 없다(sideNavOf 가 null). 폭은 nav-resizer.tsx(--sidenav-w), 폰은 지금 탭을 눌러 시트로(App).
// 목록 안 내용은 뒤 단위가 children 으로 넣는다 — 이 틀은 칸·이름·스크롤 자리 지키기만 맡는다.
import type { ReactNode } from "react";
import { useKeepScroll } from "./keep-scroll.ts";
import { isDeep, tabLabel, type Route, type TabId } from "./nav.ts";
import "./side-nav.css";

/** 옆 목록이 붙는 탭 */
export type ListTab = Extract<TabId, "workshop" | "records">;

/**
 * 지금 화면에 옆 목록이 붙나(붙으면 그 탭). 작업실은 세션·하위 화면 모두(목록 화면 자체는 아님 — 거기서는 화면이 목록),
 * 기록은 앱 안쪽(첫 화면은 앱 격자가 목록을 맡는다). 모모 규칙 그대로: 첫 화면에는 옆 목록이 없다.
 */
export function sideNavOf(r: Route): ListTab | null {
  if (r.view === "session") return "workshop";
  if (r.view !== "tab" || !isDeep(r)) return null;
  return r.tab === "workshop" || r.tab === "records" ? r.tab : null;
}

/** 탭 안 왼쪽 목록 칸. tab 이 없으면(설정 등) 아무것도 그리지 않는다. page: 폰 목록 화면(칸이 화면 전체) */
export function SideNav({ tab, page = false, children }: { tab: ListTab | null; page?: boolean; children?: ReactNode }) {
  // 탭을 오가도 목록의 스크롤 자리를 지킨다(모모 리디자인 7). 폰 화면 전체(page)는 감싼 칸이 스크롤한다
  const scrollRef = useKeepScroll<HTMLDivElement>(`side-list-${tab ?? "none"}`);
  if (!tab) return null;
  return (
    <nav className={`snav snav--${tab}${page ? " snav--page" : ""}`} aria-label={`${tabLabel(tab)} 목록`}>
      <div className="snav__scroll" ref={page ? undefined : scrollRef}>
        {children ?? <p className="snav__empty">{tabLabel(tab)} 목록은 곧 여기에 놓입니다.</p>}
      </div>
    </nav>
  );
}
