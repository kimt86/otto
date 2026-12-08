// 아이콘 줄 계정 칸의 고리(2026-11-14 「고리」 시안) — rail.tsx 와 account-menu.tsx 가 같이 쓴다(서로를 불러오지 않게 따로 둔다)
import type { CSSProperties, ReactNode } from "react";

/**
 * 계정 표지 둘레의 고리(순수): 7일 사용률만큼 채워진다 — 색은 단계(넘침 노랑·빨강). 모르면 빈 고리.
 * 안에 계정 표지(계정이 둘 이상일 때)를 넣고, 계정이 하나면 빈 가운데.
 */
export function RingMark({ percent, stage, children }: { percent: number | null; stage: string; children?: ReactNode }) {
  const p = Math.max(0, Math.min(100, percent ?? 0));
  return (
    <span className={`rail__ring rail__ring--${stage}`} style={{ "--p": p } as CSSProperties}>
      {children ?? <span className="rail__ring-hole" aria-hidden="true" />}
    </span>
  );
}
