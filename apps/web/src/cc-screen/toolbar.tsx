// Claude Code 화면 도구: 폰 칸 막대(세션 · 승인함 · 사용량 · 아티팩트) · 새로고침(계약 8) · 새 세션. (상태 칩·찾기 칸은 2026-11-12 리디자인 A ② 로 없앰 — 찾기는 ⌘K)
import type { ReactNode } from "react";
import { Button, Count, Icon, useBusy } from "../ui/index.ts";

/** Claude Code 메뉴 안 칸: 세션(#/workshop/sessions) · 승인함(#/workshop/approvals). 링크라 주소가 바뀐다. children: 오른쪽 끝 도구(넓은 목록의 새로고침·새 세션) */
export function CcNav({ pane, approvals, children }: { pane: "sessions" | "approvals" | "usage" | "drafts"; approvals: number; children?: ReactNode }) {
  return (
    <nav className="ccs-nav" aria-label="코드 칸">
      <a className="ccs-nav__opt" href="#/workshop/sessions" aria-current={pane === "sessions" ? "page" : undefined}>
        <Icon name="sessions" size={16} />
        세션
      </a>
      <a className="ccs-nav__opt" href="#/workshop/approvals" aria-current={pane === "approvals" ? "page" : undefined}>
        <Icon name="approvals" size={16} />
        승인함
        <Count n={approvals} label={`승인 대기 ${approvals}건`} />
      </a>
      <a className="ccs-nav__opt" href="#/workshop/usage" aria-current={pane === "usage" ? "page" : undefined}>
        <Icon name="chart" size={16} />
        사용량
      </a>
      <a className="ccs-nav__opt" href="#/workshop/drafts" aria-current={pane === "drafts" ? "page" : undefined}>
        <Icon name="image" size={16} />
        아티팩트
      </a>
      {children && <span className="ccs-nav__tools">{children}</span>}
    </nav>
  );
}

/** 새로고침 버튼(herdr 상태를 지금 다시 받기). 도는 동안 돌이 */
export function RefreshButton({ onRefresh, label = false }: { onRefresh: () => Promise<void>; label?: boolean }) {
  const [busy, run] = useBusy();
  return (
    <Button variant="ghost" icon="refresh" busy={busy} title="세션 상황 새로 받기 (herdr 상태를 지금 다시 가져옵니다)" onClick={() => void run(onRefresh)}>
      {label ? "새로고침" : undefined}
    </Button>
  );
}

/** loading: 목록을 아직 못 받아 막아 둔 것(「호스트가 없다」고 말하지 않게) */
export function NewSessionButton({ disabled, onClick, compact = false, loading = false }: { disabled: boolean; onClick: () => void; compact?: boolean; loading?: boolean }) {
  return (
    <Button variant="primary" icon="plus" onClick={onClick} disabled={disabled || loading} title={loading ? "세션 목록을 불러오는 중" : disabled ? "연결된 호스트가 없습니다" : "새 Claude Code 세션"}>
      {compact ? undefined : "새 세션"}
    </Button>
  );
}
