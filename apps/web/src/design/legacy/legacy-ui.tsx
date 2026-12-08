// 임시 다리: 옛 ui/ 의 카드·배지·탭(docs/design.md §3 「낡은 ui/ 의 card·badge·tabs 는 지운다」).
// 아직 새로 짜지 않은 화면(설정·기억·세션 화면 등)이 쓰는 이름을 그대로 두되, 모양은 design/legacy/legacy-cover.css 가
// 「상자 없음」으로 덮는다(카드 → 위 괘선, 알약 배지 → 눈썹 글, 탭 → 낱말 줄). 새 화면은 쓰지 않는다 — design/ 부품을 쓴다.
// 화면 단위가 다 옮기면 이 파일을 지운다.
import type { KeyboardEvent, ReactNode } from "react";
import type { CcState } from "../../api.ts";
import { Icon, type IconName } from "../../ui/icon.tsx";

// ── 옛 ui/badge.tsx ──
export type Tone = "blue" | "green" | "amber" | "red" | "gray" | "accent" | "muted";

export function Badge({ tone = "gray", icon, children, title, className }: { tone?: Tone; icon?: IconName; children: ReactNode; title?: string; className?: string }) {
  return (
    <span className={`ui-badge tone-${tone}${className ? ` ${className}` : ""}`} title={title}>
      {icon && <Icon name={icon} size={13} />}
      {children}
    </span>
  );
}

/** 화면에 보이는 세션 상태. CcState 에 더해 idle(입력 대기가 오래됨 — 화면이 계산) */
export type DisplayState = CcState | "idle";

export const STATE: Record<DisplayState, { label: string; tone: Tone }> = {
  working: { label: "작업 중", tone: "blue" },
  needs_attention: { label: "승인 대기", tone: "amber" },
  waiting_input: { label: "입력 대기", tone: "green" },
  done: { label: "완료", tone: "green" },
  error: { label: "오류", tone: "red" },
  idle: { label: "유휴", tone: "gray" },
  ended: { label: "끝남", tone: "muted" },
  unknown: { label: "알 수 없음", tone: "gray" },
};

const stateOf = (s: string): DisplayState => (s in STATE ? (s as DisplayState) : "unknown");

export function StateBadge({ state, className }: { state: DisplayState | (string & {}); className?: string }) {
  const st = stateOf(state);
  const { label, tone } = STATE[st];
  return (
    <span className={`ui-badge ui-state tone-${tone}${className ? ` ${className}` : ""}`}>
      <span className={`ui-sdot st-${st}${st === "working" ? " pulse" : ""}`} aria-hidden="true" />
      {label}
    </span>
  );
}

/** 승인 대기 수 같은 숫자 알약. n 이 0 이하면 아무것도 안 그린다. label: 화면 읽기용 이름(예 "승인 대기 3개") */
export function Count({ n, label, className }: { n: number; label?: string; className?: string }) {
  if (!(n > 0)) return null;
  return (
    <span className={`ui-count${className ? ` ${className}` : ""}`} aria-label={label} role={label ? "img" : undefined}>
      {n > 99 ? "99+" : n}
    </span>
  );
}

/** 8px 상태 점. label 이 있으면 화면 읽기에 그 이름(없으면 꾸밈) */
export function SDot({ state, pulse = false, label }: { state: DisplayState | (string & {}); pulse?: boolean; label?: string }) {
  const st = stateOf(state);
  return label ? (
    <span className={`ui-sdot st-${st}${pulse ? " pulse" : ""}`} role="img" aria-label={label} />
  ) : (
    <span className={`ui-sdot st-${st}${pulse ? " pulse" : ""}`} aria-hidden="true" />
  );
}

/** 상태 → 이름(세션 줄 title 등) */
export const stateLabel = (s: string) => STATE[stateOf(s)].label;

export function Spinner({ small = false, label }: { small?: boolean; label?: string }) {
  return label ? (
    <span className={`ui-spinner${small ? " ui-spinner--sm" : ""}`} role="status" aria-label={label} />
  ) : (
    <span className={`ui-spinner${small ? " ui-spinner--sm" : ""}`} aria-hidden="true" />
  );
}

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="ui-kbd">{children}</kbd>;
}

// ── 옛 ui/card.tsx ──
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

// ── 옛 ui/tabs.tsx ──
export interface TabItem<T extends string> {
  id: T;
  label: string;
  n?: number;
  icon?: IconName;
  /** 탭이 가리키는 칸의 id(aria-controls) */
  controls?: string;
  /** 좁은 칸에서 보일 짧은 이름(예 "작업 중" → "작업"). 화면 읽기·title 은 label 그대로 */
  short?: string;
}

/** ←/→/Home/End: 다음에 고를 탭(끝에서 돌아감) */
export function nextTab<T extends string>(items: readonly TabItem<T>[], current: T, key: string): T | null {
  const i = items.findIndex((t) => t.id === current);
  if (i < 0 || !items.length) return null;
  const n = items.length;
  const to = key === "ArrowRight" ? (i + 1) % n : key === "ArrowLeft" ? (i - 1 + n) % n : key === "Home" ? 0 : key === "End" ? n - 1 : -1;
  return to < 0 ? null : items[to]!.id;
}

export function Tabs<T extends string>({
  items,
  value,
  onChange,
  label,
  mode = "tabs",
  className,
}: {
  items: readonly TabItem<T>[];
  value: T;
  onChange: (id: T) => void;
  /** 묶음 이름(화면 읽기) */
  label: string;
  mode?: "tabs" | "filter";
  className?: string;
}) {
  const tabs = mode === "tabs";
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (!tabs) return;
    const to = nextTab(items, value, e.key);
    if (to === null) return;
    e.preventDefault();
    onChange(to);
    const el = e.currentTarget.querySelector<HTMLButtonElement>(`[data-tab="${CSS.escape(to)}"]`);
    el?.focus();
  };
  return (
    <div className={`ui-chips${className ? ` ${className}` : ""}`} role={tabs ? "tablist" : "group"} aria-label={label} onKeyDown={onKey}>
      {items.map((t) => {
        const on = t.id === value;
        return (
          <button
            key={t.id}
            type="button"
            className="ui-chip"
            data-tab={t.id}
            role={tabs ? "tab" : undefined}
            aria-selected={tabs ? on : undefined}
            aria-pressed={tabs ? undefined : on}
            aria-controls={t.controls}
            aria-label={t.short ? (t.n !== undefined ? `${t.label} ${t.n}개` : t.label) : undefined}
            title={t.short ? t.label : undefined}
            tabIndex={tabs && !on ? -1 : undefined}
            onClick={() => onChange(t.id)}
          >
            {t.icon && <Icon name={t.icon} size={15} />}
            {t.short ?? t.label}
            {t.n !== undefined && <span className="ui-chip__n">{t.n}</span>}
          </button>
        );
      })}
    </div>
  );
}
