// 알림 띠·빈 상태·로딩(설계서 §4.5): banner(아이콘 + 글 + 버튼, amber·red·accent) · callout(작은 안내 상자)
// · empty(가운데 아이콘 상자 + 제목 + 글 + 버튼 줄) · skeleton(반짝이는 자리 상자 — 높이는 쓰는 곳에서).
import type { ReactNode } from "react";
import { Icon, type IconName } from "./icon.tsx";

const TONE_ICON: Record<"amber" | "red" | "accent" | "green", IconName> = { amber: "alert", red: "alert", accent: "info", green: "checkCircle" };

export function Banner({ tone = "amber", icon, children, action, className }: { tone?: "amber" | "red" | "accent" | "green"; icon?: IconName; children: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <div className={`ui-banner tone-${tone}${className ? ` ${className}` : ""}`} role={tone === "red" ? "alert" : "status"}>
      <Icon name={icon ?? TONE_ICON[tone]} size={18} />
      <div className="ui-banner__text">{children}</div>
      {action !== undefined && <div className="ui-banner__action">{action}</div>}
    </div>
  );
}

export function Callout({ tone, icon = "info", children, className }: { tone?: "red" | "amber"; icon?: IconName; children: ReactNode; className?: string }) {
  return (
    <div className={`ui-callout${tone ? ` tone-${tone}` : ""}${className ? ` ${className}` : ""}`}>
      <Icon name={icon} size={15} />
      <div className="ui-callout__text">{children}</div>
    </div>
  );
}

export function Empty({ icon = "info", title, children, actions, className }: { icon?: IconName; title: ReactNode; children?: ReactNode; actions?: ReactNode; className?: string }) {
  return (
    <div className={`ui-empty${className ? ` ${className}` : ""}`}>
      <span className="ui-empty__icon" aria-hidden="true">
        <Icon name={icon} size={26} />
      </span>
      <h3 className="ui-empty__title">{title}</h3>
      {children !== undefined && <p className="ui-empty__text">{children}</p>}
      {actions !== undefined && <div className="ui-empty__actions">{actions}</div>}
    </div>
  );
}

/**
 * 불러오는 동안의 자리 상자. 높이(px)는 그릴 것과 비슷하게. lines 를 주면 글 줄 여러 개.
 * 높이는 React style(CSSOM)로 넣는다 — HTML style 속성 문자열이 아니라 CSP(style-src 'self')에 걸리지 않는다.
 */
export function Skeleton({ height = 16, width, lines, label = "불러오는 중", className }: { height?: number; width?: number | string; lines?: number; label?: string; className?: string }) {
  if (lines && lines > 1)
    return (
      <div className={`ui-skeleton-lines${className ? ` ${className}` : ""}`} role="status" aria-label={label}>
        {Array.from({ length: lines }, (_, i) => (
          <span key={i} className="ui-skeleton" style={{ height, width: i === lines - 1 ? "62%" : "100%" }} />
        ))}
      </div>
    );
  return <span className={`ui-skeleton${className ? ` ${className}` : ""}`} role="status" aria-label={label} style={{ height, ...(width !== undefined ? { width } : {}) }} />;
}
