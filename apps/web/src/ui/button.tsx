// 버튼: 변형 primary(인주 면 — 화면에 하나)·secondary·ghost·danger·danger-ghost(바탕 없는 낱말), 크기 sm·md·lg, 아이콘, busy(누른 일이 끝날 때까지 OTTO 점 thinking).
// 글자가 없으면 아이콘 버튼(44px 칸)이 되고 title 이 aria-label 이 된다. 모양은 ui/kit.css(docs/design.md §3 Button·WordLink).
import { useCallback, useEffect, useRef, useState, type AnchorHTMLAttributes, type ButtonHTMLAttributes, type ReactNode } from "react";
import { OttoDot } from "../design/otto-dot.tsx";
import { Icon, type IconName } from "./icon.tsx";
import "./kit.css";

export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger" | "danger-ghost";
export type ButtonSize = "sm" | "md" | "lg";

interface Common {
  variant?: ButtonVariant;
  size?: ButtonSize;
  icon?: IconName;
  /** 아이콘 버튼(글자 없음)은 반드시 — aria-label 과 툴팁 */
  title?: string;
  children?: ReactNode;
  className?: string;
}

export function btnClass({ variant = "secondary", size = "md", iconOnly = false, busy = false, className }: { variant?: ButtonVariant; size?: ButtonSize; iconOnly?: boolean; busy?: boolean; className?: string | undefined }): string {
  return ["ui-btn", `ui-btn--${variant}`, size !== "md" && `ui-btn--${size}`, iconOnly && "ui-btn--icon", busy && "ui-btn--busy", className].filter(Boolean).join(" ");
}

const iconSize = (size: ButtonSize) => (size === "sm" ? 15 : 17);

function Inner({ icon, size, children }: { icon: IconName | undefined; size: ButtonSize; children: ReactNode }) {
  return (
    <span className="ui-btn__in">
      {icon && <Icon name={icon} size={iconSize(size)} />}
      {children !== undefined && children !== null && children !== false && <span className="ui-btn__label">{children}</span>}
    </span>
  );
}

export type ButtonProps = Common & Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children" | "className" | "title"> & { busy?: boolean };

export function Button({ variant = "secondary", size = "md", icon, title, children, className, busy = false, disabled, type = "button", ...rest }: ButtonProps) {
  const iconOnly = children === undefined || children === null || children === false;
  return (
    <button
      {...rest}
      type={type}
      className={btnClass({ variant, size, iconOnly, busy, className })}
      disabled={disabled || busy}
      aria-busy={busy || undefined}
      title={title}
      aria-label={rest["aria-label"] ?? (iconOnly ? title : undefined)}
    >
      <Inner icon={icon} size={size}>
        {children}
      </Inner>
      {busy && (
        <span className="ui-btn__spin" aria-hidden="true">
          <OttoDot state="thinking" size={10} label="" />
        </span>
      )}
    </button>
  );
}

export type LinkButtonProps = Common & Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "children" | "className" | "title">;

/** 링크 모양 버튼(a.ui-btn, 밑줄 없음) */
export function LinkButton({ variant = "secondary", size = "md", icon, title, children, className, ...rest }: LinkButtonProps) {
  const iconOnly = children === undefined || children === null || children === false;
  return (
    <a {...rest} className={btnClass({ variant, size, iconOnly, className })} title={title} aria-label={rest["aria-label"] ?? (iconOnly ? title : undefined)}>
      <Inner icon={icon} size={size}>
        {children}
      </Inner>
    </a>
  );
}

/**
 * 누르면 비동기 일을 하고, 끝날 때까지 busy. 같은 일을 두 번 겹쳐 돌리지 않는다.
 * const [busy, run] = useBusy(); <Button busy={busy} onClick={() => run(() => api.x())}>
 */
export function useBusy(): [boolean, (fn: () => Promise<unknown>) => Promise<void>] {
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const alive = useRef(true);
  useEffect(
    () => () => {
      alive.current = false;
    },
    [],
  );
  const run = useCallback(async (fn: () => Promise<unknown>) => {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    try {
      await fn();
    } finally {
      running.current = false;
      if (alive.current) setBusy(false);
    }
  }, []);
  return [busy, run];
}
