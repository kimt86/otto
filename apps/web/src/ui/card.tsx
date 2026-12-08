// 카드·제목·KPI(설계서 §4.5): card(면·선·모서리 14px·옅은 그림자, 머리/발 선택) · section-title(아이콘 + 글 + 남은 폭을 채우는 선)
// · kpi(라벨 / 큰 숫자 / 보조 글, 누를 수 있으면 링크나 버튼).
import type { ReactNode } from "react";
import { Icon, type IconName } from "./icon.tsx";

export function Card({
  as: Tag = "div",
  title,
  icon,
  actions,
  foot,
  tone,
  children,
  className,
  "aria-label": ariaLabel,
}: {
  as?: "div" | "section" | "article";
  /** 머리 제목(있으면 머리 줄을 그린다) */
  title?: ReactNode;
  icon?: IconName;
  /** 머리 오른쪽 버튼들 */
  actions?: ReactNode;
  /** 발(surface-2 바탕) */
  foot?: ReactNode;
  /** 테두리 색: 승인 대기(amber)·위험(red)·고름(accent) */
  tone?: "amber" | "red" | "accent";
  children?: ReactNode;
  className?: string;
  "aria-label"?: string;
}) {
  return (
    <Tag className={`ui-card${tone ? ` ui-card--${tone}` : ""}${className ? ` ${className}` : ""}`} aria-label={ariaLabel}>
      {(title !== undefined || actions !== undefined) && (
        <div className="ui-card__head">
          {title !== undefined && (
            <h3 className="ui-card__title">
              {icon && <Icon name={icon} size={16} />}
              {title}
            </h3>
          )}
          {actions !== undefined && <div className="ui-card__actions">{actions}</div>}
        </div>
      )}
      {children !== undefined && <div className="ui-card__body">{children}</div>}
      {foot !== undefined && <div className="ui-card__foot">{foot}</div>}
    </Tag>
  );
}

/** 묶음 제목: 아이콘 + 글 + 남은 폭을 채우는 1px 선. 오른쪽 끝에 버튼을 둘 수 있다 */
export function SectionTitle({ as: Tag = "h2", icon, children, actions, id }: { as?: "h2" | "h3" | "h4"; icon?: IconName; children: ReactNode; actions?: ReactNode; id?: string }) {
  return (
    <div className="ui-section-title">
      <Tag className="ui-section-title__text" id={id}>
        {icon && <Icon name={icon} size={15} />}
        {children}
      </Tag>
      <span className="ui-section-title__line" aria-hidden="true" />
      {actions}
    </div>
  );
}

/** KPI 타일. href 나 onClick 이 있으면 누를 수 있다(hover 테두리) */
export function Kpi({
  icon,
  label,
  value,
  sub,
  tone,
  href,
  onClick,
  pressed,
}: {
  icon?: IconName;
  label: ReactNode;
  value: ReactNode;
  sub?: ReactNode;
  /** 값 글자 색(승인 대기 amber 등) */
  tone?: "amber" | "red" | "green" | "blue" | "accent";
  href?: string;
  onClick?: () => void;
  /** 누르면 거르는 타일(리디자인 S2c 한눈에): 지금 걸러 보는 중이면 true — aria-pressed */
  pressed?: boolean;
}) {
  const inner = (
    <>
      <span className="ui-kpi__label">
        {icon && <Icon name={icon} size={15} />}
        {label}
      </span>
      <span className={`ui-kpi__value${tone ? ` tone-text-${tone}` : ""}`}>{value}</span>
      {sub !== undefined && <span className="ui-kpi__sub">{sub}</span>}
    </>
  );
  if (href !== undefined)
    return (
      <a className="ui-kpi ui-kpi--clickable" href={href}>
        {inner}
      </a>
    );
  if (onClick)
    return (
      <button type="button" className={`ui-kpi ui-kpi--clickable${pressed ? " ui-kpi--pressed" : ""}`} onClick={onClick} aria-pressed={pressed}>
        {inner}
      </button>
    );
  return <div className="ui-kpi">{inner}</div>;
}

/** KPI 줄(PC 4칸, 1100px 아래 2칸, 폰 2칸) */
export function KpiRow({ children, label }: { children: ReactNode; label?: string }) {
  return (
    <div className="ui-kpis" role={label ? "group" : undefined} aria-label={label}>
      {children}
    </div>
  );
}
