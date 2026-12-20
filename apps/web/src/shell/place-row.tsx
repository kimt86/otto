// 자리 줄 — docs/design.md §4.2. 데스크 아래 48px, 아이콘 + 작은 낱말 여섯을 고르게(O-73 — 예전엔 낱말만)(O-31 심부름을 더함 — 360px 폭에서 칸 60px).
// 켜진 자리 ink 600(아이콘은 인주). 꺼진 자리 ink-3 500. 알림은 아이콘 오른쪽 위 인주 점
// (작업실 = 승인·질문 카드를 기다리는 세션 수를 caption 숫자로(O-30), 심부름 = 확인 필요 수(O-31), 들은 것 = 듣는 중이면 숨쉼). 아이콘 없음.
// 켜진 자리에는 알림 점을 그리지 않는다 — 낱말 아래 켜짐 점과 겹쳐 뜻이 안 읽혀서(J1-5). 숫자 알림과 낭독(aria-label)은 남긴다.
// 자리 낱말은 늘 그 자리 첫 화면으로(O-73 — nav.ts tabLinkHash), 켜진 자리를 다시 누르면 맨 위로. 좌우로 밀면 옆 자리(낱말을 누르는 것과 같은 일).
import { useRef, type PointerEvent } from "react";
import type { SpaceBadges } from "../badges.ts";
import { t, useT } from "../i18n.ts";
import { TABS, type Tab, type TabId } from "../nav.ts";
import { PlaceIcon } from "../design/icon.tsx";

/** 자리마다 알림 한 가지 */
export type PlaceAlert = { kind: "dot"; label: string } | { kind: "count"; n: number; label: string } | { kind: "breathe"; label: string } | null;

/** 배지 → 자리 알림(순수) */
export function placeAlerts(
  b: Pick<SpaceBadges, "home" | "momo" | "ccWaiting" | "ccError" | "nanalog">,
  o: { listening?: boolean; planDue?: boolean; errandsCheck?: number } = {},
): Record<TabId, PlaceAlert> {
  const asks = b.ccWaiting;
  return {
    today: b.momo ? { kind: "dot", label: b.momo.label } : null,
    plan: o.planDue ? { kind: "dot", label: t("shell.planDue") } : null,
    records: b.nanalog > 0 ? { kind: "dot", label: t("shell.recordsToWrite", { count: b.nanalog }) } : null,
    errands: o.errandsCheck ? { kind: "count", n: o.errandsCheck, label: t("shell.errandsCheck", { count: o.errandsCheck }) } : null,
    workshop: asks > 0 ? { kind: "count", n: asks, label: t("shell.workshopAsks", { count: asks }) } : b.ccError ? { kind: "dot", label: t("shell.workshopError") } : null,
    heard: o.listening ? { kind: "breathe", label: t("shell.listening") } : null,
  };
}

/** 옆 자리(밀기): dir +1 은 오른쪽 자리, -1 은 왼쪽 자리. 끝이면 null */
export function neighborPlace(current: Tab, dir: 1 | -1): TabId | null {
  const i = TABS.findIndex((t) => t.tab === current);
  if (i < 0) return null;
  const j = i + dir;
  return j >= 0 && j < TABS.length ? TABS[j]!.tab : null;
}

export function PlaceRow({
  current,
  alerts,
  hashOf,
  onPick,
  onAgain,
}: {
  current: Tab;
  alerts: Record<TabId, PlaceAlert>;
  /** 자리 링크가 갈 주소(nav.ts tabLinkHash) */
  hashOf: (t: TabId) => string;
  /** 자리 낱말을 눌렀다(탭 기억용) */
  onPick?: () => void;
  /** 켜진 자리를 다시 눌렀고 갈 곳이 지금 주소와 같다 — 맨 위로 */
  onAgain?: () => void;
}) {
  const drag = useRef<{ x: number; y: number; id: number } | null>(null);
  const onDown = (e: PointerEvent) => {
    drag.current = { x: e.clientX, y: e.clientY, id: e.pointerId };
  };
  const onUp = (e: PointerEvent) => {
    const d = drag.current;
    drag.current = null;
    if (!d || d.id !== e.pointerId) return;
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    if (Math.abs(dx) < 56 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
    const to = neighborPlace(current, dx < 0 ? 1 : -1);
    if (!to) return;
    onPick?.();
    location.hash = hashOf(to);
  };
  return (
    <nav className="shell-places" aria-label={t("shell.placesLabel")} onPointerDown={onDown} onPointerUp={onUp} onPointerCancel={() => (drag.current = null)}>
      {TABS.map((x) => {
        const on = current === x.tab;
        const a = alerts[x.tab];
        const href = hashOf(x.tab);
        return (
          <a
            key={x.tab}
            className={`shell-place${on ? " shell-place--on" : ""}`}
            href={href}
            aria-current={on ? "page" : undefined}
            aria-label={a ? `${x.label} — ${a.label}` : x.label}
            draggable={false}
            onClick={(e) => {
              if (on && href === location.hash) {
                e.preventDefault();
                onAgain?.();
                return;
              }
              onPick?.();
            }}
          >
            <span className="shell-place__mark">
              <PlaceIcon name={x.tab} size={20} />
              {a?.kind === "count" ? (
                <span className="shell-place__count" aria-hidden="true">
                  {a.n}
                </span>
              ) : a && !on ? (
                <span className={`shell-place__alert${a.kind === "breathe" ? " shell-place__alert--breathe" : ""}`} aria-hidden="true" />
              ) : null}
            </span>
            <span className="shell-place__word">{x.label}</span>
          </a>
        );
      })}
    </nav>
  );
}
