// 옛 공용 부품. 새 화면은 design/ 부품을 쓴다(docs/design.md §3).
// 카드·배지·탭은 design/legacy/legacy-ui.tsx(임시 다리, 모양은 「상자 없음」으로 덮음)에서 다시 내보낸다 — 낡은 화면이 다 옮겨지면 지운다.
export { Icon, ICONS, ICON_NAMES, type IconName } from "./icon.tsx";
export { Button, LinkButton, btnClass, useBusy, type ButtonProps, type ButtonVariant, type ButtonSize } from "./button.tsx";
export { Badge, StateBadge, Count, SDot, Spinner, Kbd, STATE, stateLabel, type Tone, type DisplayState } from "../design/legacy/legacy-ui.tsx";
export { Card, SectionTitle, Kpi, KpiRow } from "../design/legacy/legacy-ui.tsx";
export { Banner, Callout, Empty, Skeleton } from "./notice.tsx";
export { toast, dismissToast, toasts, ToastHost, ToastList, ToastStore, type ToastOptions, type ToastTone, type ToastItem } from "./toast.tsx";
export { Tabs, nextTab, type TabItem } from "../design/legacy/legacy-ui.tsx";
export { Sheet, SheetItem } from "./sheet.tsx";
export { readTheme, setTheme, applyTheme, themeColors, THEME_CHOICES, THEME_KEY, THEME_COLOR, type ThemeChoice } from "./theme.ts";
export { Crash, crashText, isChunkError, reloadForNewVersion } from "./crash.tsx";
