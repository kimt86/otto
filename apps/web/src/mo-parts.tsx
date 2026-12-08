// OTTO 메뉴 화면(홈·한눈에·기억·설정)이 같이 쓰는 작은 조각(리디자인 S2c). 공용 부품은 ui/, 여기는 OTTO 화면 모양만.
import type { ReactNode } from "react";
import { Icon, type IconName } from "./ui/icon.tsx";

/** 카드 안 한 줄 상태(빈·오류): 아이콘 + 글. 큰 빈 상태(ui Empty)를 쓰기엔 작은 칸에 */
export function None({ icon = "check", tone, children }: { icon?: IconName; tone?: "red"; children: ReactNode }) {
  return (
    <p className={`mo-none${tone ? ` mo-none--${tone}` : ""}`} role={tone === "red" ? "alert" : undefined}>
      <Icon name={icon} size={16} />
      <span>{children}</span>
    </p>
  );
}

/** 정확한 시각(툴팁·title): "10월 21일 (화) 14:05" */
export const fullTime = (iso: string) =>
  new Date(iso).toLocaleString("ko-KR", { month: "long", day: "numeric", weekday: "short", hour: "2-digit", minute: "2-digit", hour12: false });
