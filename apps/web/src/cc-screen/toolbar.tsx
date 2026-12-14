// Claude Code 화면 도구: 폰 칸 막대(세션 · 승인함 · 사용량 · 자료실) · 새로고침(계약 8) · 새 세션. (상태 칩·찾기 칸은 2026-11-12 리디자인 A ② 로 없앰 — 찾기는 ⌘K)
import type { ReactNode } from "react";
import { Button, Icon, useBusy } from "../ui/index.ts";
import { t as tr, useT } from "../i18n.ts";
import "./codenav.css";

/**
 * 작업실 코드 칸 낱말 줄 「세션 · 승인함 · 사용량 · 자료실 · 맡긴 일」(J1-4 — docs/design.md §3 LensRail 꼴).
 * 켜진 낱말은 지금 화면 하나뿐: ink 600 + 아래 인주 점 4px. 나머지는 ink-3, 밑줄 없음.
 * 승인함에 기다리는 것이 있으면 낱말 오른쪽 위에 인주 caption 숫자(데스크 자리 줄의 알림과 같은 꼴) — 낱말을 켜진 것처럼 칠하지 않는다.
 */
export const CODE_NAV = [
  { key: "sessions", get label() { return tr("session.toolbarSessions"); }, href: "#/workshop/sessions" },
  { key: "approvals", get label() { return tr("session.toolbarApprovals"); }, href: "#/workshop/approvals" },
  { key: "usage", get label() { return tr("session.toolbarUsage"); }, href: "#/workshop/usage" },
  { key: "drafts", get label() { return tr("session.toolbarLibrary"); }, href: "#/workshop/drafts" },
  { key: "aside", get label() { return tr("session.toolbarErrands"); }, href: "#/errands" },
] as const;
export type CodePane = (typeof CODE_NAV)[number]["key"];

export function CcNav({ pane, approvals }: { pane: CodePane; approvals: number; children?: ReactNode }) {
  const t = useT();
  return (
    <nav className="ccn" aria-label={t("session.toolbarNavLabel")}>
      {CODE_NAV.map((x) => {
        const on = pane === x.key;
        const count = x.key === "approvals" && approvals > 0 ? approvals : 0;
        return (
          <a key={x.key} className={`ccn__item t-ui${on ? " ccn__item--on" : ""}`} href={x.href} aria-current={on ? "page" : undefined} aria-label={count ? t("session.toolbarWaitingCount", { label: x.label, count }) : undefined}>
            {x.label}
            {count > 0 && (
              <span className="ccn__count" aria-hidden="true">
                {count}
              </span>
            )}
          </a>
        );
      })}
    </nav>
  );
}

/** 새로고침 버튼(herdr 상태를 지금 다시 받기). 도는 동안 돌이 */
export function RefreshButton({ onRefresh, label = false }: { onRefresh: () => Promise<void>; label?: boolean }) {
  const [busy, run] = useBusy();
  const t = useT();
  return (
    <Button variant="ghost" icon="refresh" busy={busy} title={t("session.toolbarRefreshTitle")} onClick={() => void run(onRefresh)}>
      {label ? t("session.toolbarRefresh") : undefined}
    </Button>
  );
}

/** loading: 목록을 아직 못 받아 막아 둔 것(「호스트가 없다」고 말하지 않게) */
export function NewSessionButton({ disabled, onClick, compact = false, loading = false }: { disabled: boolean; onClick: () => void; compact?: boolean; loading?: boolean }) {
  const t = useT();
  return (
    <Button variant="primary" icon="plus" onClick={onClick} disabled={disabled || loading} title={loading ? t("session.toolbarNewLoading") : disabled ? t("session.toolbarNewNoHost") : t("session.toolbarNewTitle")}>
      {compact ? undefined : t("session.toolbarNew")}
    </Button>
  );
}
