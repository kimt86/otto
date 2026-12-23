// 폰 아래 메뉴 — docs/design.md §4.2(O-100). PC 왼쪽 단의 큰 메뉴(contents-column.tsx)와 같은 돌·같은 차례 넷 「OTTO · ASIDE · WORK · LIVE」에 「메뉴」 하나.
// 「메뉴」는 PC 왼쪽 단을 그대로 연다(places-sheet.tsx) — TOOL·오늘·계획·대시보드·알림함·자료실·설정이 거기 있고, 그 화면에 있으면 「메뉴」가 켜진다.
// 알림은 돌 오른쪽 위: 답을 기다리는 수는 인주 숫자, 나머지는 인주 점(LIVE 는 듣는 중이면 숨쉼). 켜진 돌은 인주로 찬다.
import type { SpaceBadges } from "../badges.ts";
import { t, useT } from "../i18n.ts";
import { TABS, TALK_HASH, type TabId } from "../nav.ts";
import { PlaceIcon } from "../design/icon.tsx";
import { BIG_TABS, countText, type Here } from "./contents-column.tsx";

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

/** 아래 메뉴에서 켜지는 칸(순수): 큰 메뉴 넷이 아니면 「메뉴」 */
export type BarSpot = "talk" | (typeof BIG_TABS)[number] | "menu";
export const barSpot = (here: Here): BarSpot => (here === "talk" || (BIG_TABS as readonly (string | null)[]).includes(here) ? (here as BarSpot) : "menu");

function Mark({ a }: { a: PlaceAlert }) {
  if (!a) return null;
  if (a.kind === "count")
    return (
      <span className="shell-tab__count" aria-hidden="true">
        {countText(a.n)}
      </span>
    );
  return <span className={`shell-tab__dot${a.kind === "breathe" ? " shell-tab__dot--breathe" : ""}`} aria-hidden="true" />;
}

export function PhoneBar({
  here,
  alerts,
  talkWaiting = 0,
  menuAlert = null,
  menuOpen = false,
  hashOf,
  onMenu,
  onPick,
  onAgain,
}: {
  here: Here;
  alerts: Record<TabId, PlaceAlert>;
  /** 대화에서 기다리는 승인 수 */
  talkWaiting?: number;
  /** 「메뉴」 안에 볼 것이 있다(까닭 낱말) */
  menuAlert?: string | null;
  menuOpen?: boolean;
  hashOf: (t: TabId) => string;
  onMenu: () => void;
  onPick?: () => void;
  /** 켜진 칸을 다시 눌렀고 갈 곳이 지금 주소와 같다 — 맨 위로 */
  onAgain?: () => void;
}) {
  useT();
  const spot = barSpot(here);
  const items = [
    { id: "talk" as const, label: t("shell.talk"), href: TALK_HASH, a: (talkWaiting ? { kind: "count", n: talkWaiting, label: t("shell.workshopAsks", { count: talkWaiting }) } : null) as PlaceAlert },
    ...BIG_TABS.map((id) => ({ id, label: TABS.find((x) => x.tab === id)!.label, href: hashOf(id), a: alerts[id] ?? null })),
  ];
  const menuMark: PlaceAlert = menuAlert ? { kind: "dot", label: menuAlert } : null;
  return (
    <nav className="shell-bar" aria-label={t("shell.contentsLabel")}>
      {items.map((x) => {
        const on = spot === x.id;
        return (
          <a
            key={x.id}
            className={`shell-tab${on ? " shell-tab--on" : ""}`}
            href={x.href}
            aria-current={on ? "page" : undefined}
            aria-label={x.a ? `${x.label} — ${x.a.label}` : x.label}
            draggable={false}
            onClick={(e) => {
              if (on && x.href === location.hash) {
                e.preventDefault();
                onAgain?.();
                return;
              }
              onPick?.();
            }}
          >
            <span className="shell-tab__stone">
              {x.id === "talk" ? <span className="shell-big__bead" /> : <PlaceIcon name={x.id} size={20} />}
              <Mark a={x.a} />
            </span>
            <span className="shell-tab__word">{x.label}</span>
          </a>
        );
      })}
      <button
        type="button"
        className={`shell-tab${spot === "menu" ? " shell-tab--on" : ""}`}
        aria-haspopup="dialog"
        aria-expanded={menuOpen}
        aria-label={menuAlert ? `${t("shell.placesMenu")} — ${menuAlert}` : t("shell.placesMenu")}
        onClick={onMenu}
      >
        <span className="shell-tab__stone">
          <PlaceIcon name="menu" size={20} />
          <Mark a={menuMark} />
        </span>
        <span className="shell-tab__word">{t("shell.placesMenu")}</span>
      </button>
    </nav>
  );
}
