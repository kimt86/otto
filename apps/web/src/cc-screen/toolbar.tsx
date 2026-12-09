// Claude Code 화면 도구: 폰 칸 막대(세션 · 승인함 · 사용량 · 아티팩트) · 새로고침(계약 8) · 새 세션. (상태 칩·찾기 칸은 2026-11-12 리디자인 A ② 로 없앰 — 찾기는 ⌘K)
import { Fragment, type ReactNode } from "react";
import { WordLink } from "../design/index.ts";
import { Button, Icon, useBusy } from "../ui/index.ts";

/** 작업실 코드 칸 낱말 줄 「세션 · 승인함 · 사용량 · 아티팩트」(방의 띠 이름 줄과 같은 꼴, 줄바꿈 없음). children 은 받지 않는다(옛 막대 도구 자리) */
export function CcNav({ pane, approvals }: { pane: "sessions" | "approvals" | "usage" | "drafts"; approvals: number; children?: ReactNode }) {
  const items = [
    { key: "sessions", label: "세션", href: "#/workshop/sessions" },
    { key: "approvals", label: approvals ? `승인함 ${approvals}` : "승인함", href: "#/workshop/approvals" },
    { key: "usage", label: "사용량", href: "#/workshop/usage" },
    { key: "drafts", label: "아티팩트", href: "#/workshop/drafts" },
  ] as const;
  return (
    <nav className="ws-index ccs-wnav" aria-label="코드 칸">
      {items.map((x, i) => (
        <Fragment key={x.key}>
          {i > 0 && (
            <span className="ws-index__sep" aria-hidden="true">
              ·
            </span>
          )}
          <WordLink label={x.label} href={x.href} current={pane === x.key} dot={pane === x.key} {...(x.key === "approvals" && approvals ? { seal: true } : {})} />
        </Fragment>
      ))}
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
