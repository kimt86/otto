// 「나와 OTTO」의 줄 — docs/design.md §5.7. 줄 = 이름(body) + 오른쪽 지금 값(ink-2). 누르면 그 자리에서 펼쳐 고친다(다른 화면으로 가지 않는다).
// 연결 상태는 색 점이 아니라 낱말: 이어짐 ink · 끊김 인주 · 값 자리에 행동 낱말(밑줄).
import type { ReactNode } from "react";
import type { LinkTone } from "./me-model.ts";
import { useT } from "../i18n.ts";

export function SettingRow({
  id,
  name,
  value,
  tone = "plain",
  open = false,
  onToggle,
  onAction,
  href,
  children,
  note,
}: {
  id: string;
  name: ReactNode;
  /** 오른쪽 지금 값 */
  value?: ReactNode;
  tone?: LinkTone | "plain";
  open?: boolean;
  /** 펼치기·접기(children 이 있을 때) */
  onToggle?: () => void;
  /** 펼치지 않고 바로 하는 일(찾기·지난 대화) */
  onAction?: () => void;
  href?: string;
  /** 펼친 자리 */
  children?: ReactNode;
  /** 이름 아래 caption 한 줄(늘 보임) */
  note?: ReactNode;
}) {
  const expandable = children !== undefined;
  const line = (
    <>
      <span className="me-row__names">
        <span className="me-row__name t-body">{name}</span>
        {note !== undefined && <span className="me-row__note t-caption">{note}</span>}
      </span>
      {value !== undefined && value !== "" && (
        <span className={`me-row__value t-ui me-row__value--${tone}`}>
          <span className="me-row__value-text">{value}</span>
        </span>
      )}
    </>
  );
  return (
    <li className={`me-row${open ? " me-row--open" : ""}`} id={`me-${id}`} data-row={id}>
      {href !== undefined ? (
        <a className="me-row__line" href={href}>
          {line}
        </a>
      ) : (
        <button
          type="button"
          className="me-row__line"
          aria-expanded={expandable ? open : undefined}
          aria-controls={expandable ? `me-${id}-body` : undefined}
          onClick={expandable ? onToggle : onAction}
        >
          {line}
        </button>
      )}
      {expandable && open && (
        <div className="me-row__body" id={`me-${id}-body`} role="region" aria-label={typeof name === "string" ? name : undefined}>
          {children}
        </div>
      )}
    </li>
  );
}

/** 펼친 자리 안의 OTTO 한 마디(명조, 왼쪽 인주 점 없이 — 줄 안이라 작게) */
export function RowSay({ children }: { children: ReactNode }) {
  return <p className="me-say t-body">{children}</p>;
}

/** 펼친 자리 안의 이름·값 짝(「계정 · a@b」) — 괘선 없는 두 칸 */
export function Pairs({ items }: { items: [string, ReactNode][] }) {
  return (
    <dl className="me-pairs">
      {items.map(([k, v]) => (
        <div key={k} className="me-pairs__row">
          <dt className="t-label">{k}</dt>
          <dd className="t-ui">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

/** 한 번만 보이는 값(토큰): 고정폭 한 줄 + 복사 낱말 */
export function OnceValue({ label, value, actions }: { label: string; value: string; actions: ReactNode }) {
  const t = useT();
  return (
    <div className="me-once" role="group" aria-label={label}>
      <p className="t-label me-once__label">{t("me.onceNote", { label })}</p>
      <code className="me-once__value">{value}</code>
      <div className="me-once__acts">{actions}</div>
    </div>
  );
}
