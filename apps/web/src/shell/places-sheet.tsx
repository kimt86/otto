// 자리 메뉴 시트(O-73) — 자리 줄이 없는 화면(작업실 세션 화면)에서 머리의 「메뉴」로 연다. 자리 여섯을 한 번에.
// 낱말은 자리 줄과 같은 링크(nav.ts tabLinkHash — 늘 그 자리 첫 화면), 알림은 낱말 옆 caption.
import { useEffect, useState } from "react";
import { Sheet } from "../design/sheet.tsx";
import { PlaceIcon } from "../design/icon.tsx";
import { t, useT } from "../i18n.ts";
import { TABS, type Tab, type TabId } from "../nav.ts";
import { onPlacesOpen } from "./line-events.ts";
import type { PlaceAlert } from "./place-row.tsx";

export function PlacesSheet({ current, alerts, hashOf, onPick }: { current: Tab; alerts: Record<TabId, PlaceAlert>; hashOf: (t: TabId) => string; onPick?: () => void }) {
  useT();
  const [open, setOpen] = useState(false);
  useEffect(() => onPlacesOpen(() => setOpen(true)), []);
  // 다른 곳으로 가면 닫는다(뒤로 가기 등)
  useEffect(() => {
    if (!open) return;
    const close = () => setOpen(false);
    window.addEventListener("hashchange", close);
    return () => window.removeEventListener("hashchange", close);
  }, [open]);
  return (
    <Sheet open={open} onClose={() => setOpen(false)} title={t("shell.placesMenu")} detent="half" halfAt={0.62}>
      <nav className="shell-menu" aria-label={t("shell.placesLabel")}>
        {TABS.map((x) => {
          const a = alerts[x.tab];
          const on = current === x.tab;
          return (
            <a
              key={x.tab}
              className={`shell-menu__item${on ? " shell-menu__item--on" : ""}`}
              href={hashOf(x.tab)}
              aria-current={on ? "page" : undefined}
              onClick={() => {
                onPick?.();
                setOpen(false);
              }}
            >
              <PlaceIcon name={x.tab} size={22} />
              <span className="shell-menu__word">{x.label}</span>
              {a && <span className={`t-caption shell-menu__alert${a.kind === "count" ? " shell-menu__alert--count" : ""}`}>{a.label}</span>}
            </a>
          );
        })}
      </nav>
    </Sheet>
  );
}
