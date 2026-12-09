// 문 한 장 — 로그인·오류(crash) 화면 공통 꼴(docs/design.md §5.7): 워드마크 + display 한 문장 + 행동 하나.
// 둘째 행동은 낱말 링크 하나까지. 오류 글은 caption 고정폭 한 줄(붉은 상자 없음).
import type { ReactNode } from "react";
import { Wordmark } from "../design/otto-dot.tsx";
import { Button, WordLink } from "../design/words.tsx";
import "./quiet.css";

export function Gate({
  sentence,
  sub,
  action,
  onAction,
  second,
  detail,
  cover = false,
}: {
  sentence: ReactNode;
  sub?: ReactNode;
  action: string;
  onAction: () => void;
  /** 낱말 링크 하나(「홈으로」) */
  second?: { label: string; onClick: () => void };
  /** 오류 글(caption 고정폭) */
  detail?: string;
  /** 화면 전체를 덮는다(로그인) — 아니면 그 자리(오류) */
  cover?: boolean;
}) {
  return (
    <div className={`gate${cover ? " gate--cover" : ""}`} role={cover ? "dialog" : "alert"} aria-modal={cover || undefined} aria-label={typeof sentence === "string" ? sentence : undefined}>
      <div className="gate__inner">
        <p className="gate__mark">
          <Wordmark />
        </p>
        <h1 className="t-display gate__sentence">{sentence}</h1>
        {sub !== undefined && <p className="t-body gate__sub">{sub}</p>}
        <div className="gate__acts">
          <Button onClick={onAction}>{action}</Button>
          {second && <WordLink label={second.label} onClick={second.onClick} />}
        </div>
        {detail && <code className="gate__detail">{detail}</code>}
      </div>
    </div>
  );
}
