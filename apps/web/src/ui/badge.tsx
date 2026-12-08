// 배지·상태(설계서 §4.5): badge(알약, tone 6가지 + muted) · stateBadge(세션 상태: 점 + 이름, 작업 중이면 점이 깜빡임)
// · count(호박 알약 숫자, 0 이면 안 그림) · sdot(8px 상태 점).
import type { ReactNode } from "react";
import type { CcState } from "../api.ts";
import { Icon, type IconName } from "./icon.tsx";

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
