// 세션 화면 탭(2026-11-26 「우측 패널은 정보/터미널/파일/메모 탭 + 아티팩트 전용 탭」): 넓은 화면은 오른쪽 패널 탭,
// 좁은 화면(<1100px)은 위 탭 줄에 대화와 함께(session-view.tsx).
// OTTO 작업실(U41): 옆 칸 탭에 「사용량」(이 세션·프로젝트 토큰 — session-usage-tab.tsx)과 「opencode」(이어 하기 상태 — oc-tab.tsx)를 더했고,
// 파일 탭 이름은 「문서」로 바꿨다(작업실 잎 이름 — docs/migration.md U40). 주소 꼴(…/docs/<경로>)은 그대로.
import type { IconName } from "../ui/index.ts";

export type PanelTab = "info" | "term" | "docs" | "memo" | "art" | "usage" | "oc";
export type SessionTab = "chat" | PanelTab;

export const PANEL_TABS: readonly { id: PanelTab; label: string; icon: IconName }[] = [
  { id: "info", label: "정보", icon: "info" },
  { id: "term", label: "터미널", icon: "terminal" },
  { id: "docs", label: "문서", icon: "folder" },
  { id: "memo", label: "메모", icon: "note" },
  { id: "art", label: "아티팩트", icon: "image" },
  { id: "usage", label: "사용량", icon: "chart" },
  { id: "oc", label: "opencode", icon: "code" },
];

export const MAIN_TABS: readonly { id: SessionTab; label: string; icon: IconName }[] = [{ id: "chat", label: "대화", icon: "chat" }, ...PANEL_TABS];
