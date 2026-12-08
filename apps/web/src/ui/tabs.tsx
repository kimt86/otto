// 탭·칩 묶음(설계서 §4.5 .chips): surface-2 알약 줄 안의 세그먼트 버튼, 고른 것은 surface 바탕 + 그림자. 폰에서는 줄바꿈 없이 가로 스크롤.
// mode "tabs": 화면 칸 바꾸기(role tablist/tab, aria-selected, ←/→/Home/End 로 옮김).
// mode "filter": 거르기 칩(aria-pressed). n 은 흐린 숫자.
import type { KeyboardEvent } from "react";
import { Icon, type IconName } from "./icon.tsx";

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
