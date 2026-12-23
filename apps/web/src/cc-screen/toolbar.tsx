// Claude Code 화면 도구: 새로고침(계약 8) · 새 세션. (상태 칩·찾기 칸은 2026-11-12 리디자인 A ② 로 없앰 — 찾기는 ⌘K)
import { Button, Icon, useBusy } from "../ui/index.ts";
import { useT } from "../i18n.ts";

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
