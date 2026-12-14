// 알림 줄·빈 상태·불러오는 자리 — 「오늘호」 꼴(docs/design.md §3 빈 상태·오류 공통 규칙). 이름·인자는 옛것 그대로(아직 옮기지 않은 화면이 부른다).
// - Banner·Callout: 상자 없이 caption 한 줄. 붉은·황색 tone 은 앞에 인주 눈썹 글 「확인 필요」. 아이콘 없음.
// - Empty: 명조 한 문장 + (글) + 행동. 아이콘 상자 없음.
// - Skeleton: 글자(「불러오는 중」) 대신 가는 괘선 자리(화면 읽기에만 이름). 반짝이지 않는다.
import type { ReactNode } from "react";
import "./quiet.css";
import { useT } from "../i18n.ts";

type Tone = "amber" | "red" | "accent" | "green";

/** 「확인 필요」 눈썹 글이 붙는 tone */
const needs = (tone: Tone | undefined) => tone === "amber" || tone === "red";

export function Banner({ tone = "amber", children, action, className }: { tone?: Tone; icon?: string; children: ReactNode; action?: ReactNode; className?: string }) {
  const t = useT();
  return (
    <div className={`note${className ? ` ${className}` : ""}`} role={tone === "red" ? "alert" : "status"}>
      <p className="note__text t-caption">
        {needs(tone) && <span className="note__flag">{t("common.needsCheck")}</span>}
        {children}
      </p>
      {action !== undefined && <div className="note__action">{action}</div>}
    </div>
  );
}

export function Callout({ tone, children, className }: { tone?: "red" | "amber"; icon?: string; children: ReactNode; className?: string }) {
  const t = useT();
  return (
    <div className={`note${className ? ` ${className}` : ""}`}>
      <p className="note__text t-caption">
        {needs(tone) && <span className="note__flag">{t("common.needsCheck")}</span>}
        {children}
      </p>
    </div>
  );
}

export function Empty({ title, children, actions, className }: { icon?: string; title: ReactNode; children?: ReactNode; actions?: ReactNode; className?: string }) {
  return (
    <div className={`quiet-empty${className ? ` ${className}` : ""}`}>
      <p className="t-lead quiet-empty__title">{title}</p>
      {children !== undefined && <p className="t-body quiet-empty__text">{children}</p>}
      {actions !== undefined && <div className="quiet-empty__actions">{actions}</div>}
    </div>
  );
}

/**
 * 불러오는 동안의 자리: 가는 괘선 줄(높이는 그릴 것과 비슷하게). lines 를 주면 줄 여러 개, 마지막 줄이 짧다.
 * 높이는 React style(CSSOM)로 넣는다 — CSP(style-src 'self')에 걸리지 않는다.
 */
export function Skeleton({ height = 16, width, lines, label: given, className }: { height?: number; width?: number | string; lines?: number; label?: string; className?: string }) {
  const t = useT();
  const label = given ?? t("common.loading");
  if (lines && lines > 1)
    return (
      <div className={`quiet-wait${className ? ` ${className}` : ""}`} role="status" aria-label={label}>
        {Array.from({ length: lines }, (_, i) => (
          <span key={i} className="quiet-wait__line" style={{ height, width: i === lines - 1 ? "62%" : "100%" }} />
        ))}
      </div>
    );
  return <span className={`quiet-wait__line${className ? ` ${className}` : ""}`} role="status" aria-label={label} style={{ height, ...(width !== undefined ? { width } : {}) }} />;
}
