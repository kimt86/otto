// 줄 조판 — docs/design.md §5.3 「줄」. 흐름의 Row(왼쪽 44px 시각·삶의 결 점은 기록장 틀 records/book 이 그린다) 안 본문 자리에 놓인다.
// 본문(눈썹 낱말 · 주 낱말 · caption 한 줄) + 오른쪽 숫자(serif). Row 의 trail 을 쓰지 않고 이 줄이 오른쪽 숫자까지 맡는다
// (렌즈마다 숫자 꼴이 달라서 — 지출 ink·수입 pine·이체 ink-3). 모두 span 이라 Row 의 글 자리(span) 안에 그대로 들어간다.
import type { ReactNode } from "react";
import "./kit.css";

export function LensLine({
  kicker,
  title,
  sub,
  num,
  unit,
  tone,
  label,
}: {
  /** 앞 눈썹 낱말(끼니 「점심」) */
  kicker?: ReactNode;
  title: ReactNode;
  sub?: ReactNode;
  /** 오른쪽 숫자 */
  num?: ReactNode;
  /** 숫자 뒤 작은 단위(km·kg) */
  unit?: string;
  tone?: "pine" | "quiet" | undefined;
  /** 화면 읽기용 한 줄 */
  label?: string;
}) {
  return (
    <span className="lens-line" aria-label={label}>
      <span className="lens-line__main">
        <span className="lens-line__head">
          {kicker !== undefined && <span className="t-label lens-line__kicker">{kicker}</span>}
          <span className="lens-line__title">{title}</span>
        </span>
        {sub !== undefined && sub !== "" && <span className="t-caption lens-line__sub">{sub}</span>}
      </span>
      {num !== undefined && num !== "" && (
        <span className={`lens-line__num${tone ? ` lens-line__num--${tone}` : ""}`}>
          {num}
          {unit && <span className="lens-line__unit">{unit}</span>}
        </span>
      )}
    </span>
  );
}
