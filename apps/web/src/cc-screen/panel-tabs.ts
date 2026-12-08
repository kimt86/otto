// 세션 화면 탭(2026-11-26 「우측 패널은 정보/터미널/파일/메모 탭 + 아티팩트 전용 탭」): 넓은 화면은 오른쪽 패널 탭,
// 좁은 화면(<1100px)은 위 탭 줄에 대화와 함께(session-view.tsx).
import type { IconName } from "../ui/index.ts";

export type PanelTab = "info" | "term" | "docs" | "memo" | "art";
export type SessionTab = "chat" | PanelTab;

export const PANEL_TABS: readonly { id: PanelTab; label: string; icon: IconName }[] = [
  { id: "info", label: "정보", icon: "info" },
  { id: "term", label: "터미널", icon: "terminal" },
  { id: "docs", label: "파일", icon: "folder" },
  { id: "memo", label: "메모", icon: "note" },
  { id: "art", label: "아티팩트", icon: "image" },
];

export const MAIN_TABS: readonly { id: SessionTab; label: string; icon: IconName }[] = [{ id: "chat", label: "대화", icon: "chat" }, ...PANEL_TABS];
