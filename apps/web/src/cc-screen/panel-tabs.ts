// 세션 화면 탭(2026-11-26 「우측 패널은 정보/터미널/파일/메모 탭 + 아티팩트 전용 탭」): 넓은 화면은 오른쪽 패널 탭,
// 좁은 화면(<1100px)은 위 탭 줄에 대화와 함께(session-view.tsx).
// OTTO 작업실(U41): 옆 칸 탭에 「사용량」(이 세션·프로젝트 토큰 — session-usage-tab.tsx)을 더했고(「opencode」 탭은 2026-12-10 뺐다),
// 파일 탭(O-24 — Teo 파일 탭 방식, 옛 「문서」 탭을 대신함). 주소 꼴 …/files/<경로>?l=<줄>(옛 …/docs/… 는 nav.ts 가 옮겨 적는다).
import type { IconName } from "../ui/index.ts";

export type PanelTab = "info" | "term" | "files" | "memo" | "art" | "usage";
export type SessionTab = "chat" | PanelTab;

export const PANEL_TABS: readonly { id: PanelTab; label: string; icon: IconName }[] = [
  { id: "info", label: "정보", icon: "info" },
  { id: "term", label: "터미널", icon: "terminal" },
  { id: "files", label: "파일", icon: "folder" },
  { id: "memo", label: "메모", icon: "note" },
  { id: "art", label: "아티팩트", icon: "image" },
  { id: "usage", label: "사용량", icon: "chart" },
];

export const MAIN_TABS: readonly { id: SessionTab; label: string; icon: IconName }[] = [{ id: "chat", label: "대화", icon: "chat" }, ...PANEL_TABS];
