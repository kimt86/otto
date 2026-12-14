// 글이 UI 다 — 낱말 링크·주 단추·OTTO 문장·빈 상태·빈 자리·영수증(docs/design.md §3).
import { useEffect, useRef, type ReactNode } from "react";
import { Icon } from "./icon.tsx";
import { OttoDot, type OttoState } from "./otto-dot.tsx";
import { useT } from "../i18n.ts";

export interface WordLinkProps {
  label: ReactNode;
  onClick?: () => void;
  href?: string;
  /** 인주(승인 기다림·권함) */
  seal?: boolean;
  /** 점선 밑줄(OTTO 가 권하는 것, 아직 확정 전) */
  suggested?: boolean;
  /** 오른쪽 위 인주 점(때가 됨) */
  dot?: boolean;
  disabled?: boolean;
  /** 화면 읽기용 이름(label 이 짧을 때) */
  ariaLabel?: string;
  current?: boolean;
  /** 새 창(탭)으로 연다 — href 가 있을 때만 */
  newTab?: boolean;
}

/** 낱말 링크: ui 글 + 1px 밑줄(간격 4px). 누름 칸 44px */
export function WordLink({ label, onClick, href, seal, suggested, dot, disabled, ariaLabel, current, newTab }: WordLinkProps) {
  const cls = `d-word${seal ? " d-word--seal" : ""}${suggested ? " d-word--suggested" : ""}${dot ? " d-word--dot" : ""}`;
  if (href !== undefined && !disabled)
    return (
      <a className={cls} href={href} aria-label={ariaLabel} aria-current={current ? "page" : undefined} onClick={onClick} {...(newTab ? { target: "_blank", rel: "noreferrer" } : {})}>
        <span className="d-word__text">{label}</span>
      </a>
    );
  return (
    <button type="button" className={cls} onClick={onClick} disabled={disabled} aria-label={ariaLabel} aria-pressed={current}>
      <span className="d-word__text">{label}</span>
    </button>
  );
}

/** 낱말 링크 여럿을 「 · 」 로 잇는다. 점은 뒤 낱말 앞에 묶는다(줄이 바뀌어도 줄 끝에 점이 매달리지 않게) */
export function WordLinks({ items, className }: { items: WordLinkProps[]; className?: string }) {
  return (
    <p className={`d-words${className ? ` ${className}` : ""}`}>
      {items.map((it, i) =>
        i === 0 ? (
          <WordLink key={i} {...it} />
        ) : (
          <span key={i} className="d-words__item">
            <span className="d-words__sep" aria-hidden="true">
              ·
            </span>
            <WordLink {...it} />
          </span>
        ),
      )}
    </p>
  );
}

/** 화면에 하나만 쓰는 주 단추: 인주 면 + on-seal 글, 높이 48, 모서리 999. 그 밖의 단추는 모두 WordLink */
export function Button({
  children,
  onClick,
  type = "button",
  busy = false,
  disabled = false,
  wide = false,
}: {
  children: ReactNode;
  onClick?: () => void;
  type?: "button" | "submit";
  busy?: boolean;
  disabled?: boolean;
  wide?: boolean;
}) {
  return (
    <button type={type} className={`d-button${wide ? " d-button--wide" : ""}`} onClick={onClick} disabled={disabled || busy} aria-busy={busy || undefined}>
      {busy && <OttoDot state="thinking" size={8} label="" />}
      <span>{children}</span>
    </button>
  );
}

/** 글을 첫 문장과 나머지로 가른다(마침표·물음표·느낌표 뒤 빈칸) */
export function splitFirstSentence(text: string): [string, string] {
  const m = /^([\s\S]+?[.?!。…])(\s+)([\s\S]+)$/.exec(text.trim());
  return m ? [m[1]!, m[3]!] : [text.trim(), ""];
}

/** OTTO 문장: 왼쪽 OTTO 점 + lead 명조. 첫 문장 ink, 나머지 ink-2 */
export function Lead({ children, state = "idle", eyebrow, after }: { children: string | [ReactNode, ReactNode?]; state?: OttoState; eyebrow?: ReactNode; after?: ReactNode }) {
  const [first, rest] = typeof children === "string" ? splitFirstSentence(children) : [children[0], children[1]];
  return (
    <div className="d-lead">
      {eyebrow !== undefined && <p className="t-label d-lead__eyebrow">{eyebrow}</p>}
      <div className="d-lead__body">
        <span className="d-lead__mark">
          <OttoDot state={state} size={10} label="" />
        </span>
        <p className="t-lead d-lead__text">
          <span className="d-lead__first">{first}</span>
          {rest ? <span className="d-lead__rest"> {rest}</span> : null}
        </p>
      </div>
      {after !== undefined && <div className="d-lead__after">{after}</div>}
    </div>
  );
}

/** 빈 상태: 명조 한 문장 + 행동 하나(또는 예시 줄 2~3개, 누르면 OTTO 줄에 채워짐) */
export function EmptyLine({
  sentence,
  sub,
  action,
  examples,
  onExample,
  big = false,
}: {
  sentence: ReactNode;
  sub?: ReactNode;
  action?: ReactNode;
  examples?: string[];
  onExample?: (text: string) => void;
  /** display 크기(화면 전체가 빌 때) */
  big?: boolean;
}) {
  const t = useT();
  return (
    <div className={`d-empty${big ? " d-empty--big" : ""}`}>
      <p className={big ? "t-display d-empty__sentence" : "t-lead d-empty__sentence"}>{sentence}</p>
      {sub !== undefined && <p className="t-body d-empty__sub">{sub}</p>}
      {action !== undefined && <div className="d-empty__action">{action}</div>}
      {examples && examples.length > 0 && (
        <ul className="d-empty__examples" aria-label={t("common.examples")}>
          {examples.map((x) => (
            <li key={x}>
              <button type="button" className="d-empty__example t-body" onClick={() => onExample?.(x)}>
                {x}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** 빈 자리: ink-3 점선 줄 「일기 — 아직」. 누르면 OTTO 줄에 「일기: 」 */
export function SlotLine({ label, hint, onFill }: { label: string; hint?: string; onFill?: (prefix: string) => void }) {
  const t = useT();
  return (
    <button type="button" className="d-slot" onClick={() => onFill?.(`${label}: `)}>
      <span className="d-slot__label t-body">{label}</span>
      <span className="d-slot__fill" aria-hidden="true" />
      <span className="d-slot__hint t-caption">{hint ?? t("common.notYet")}</span>
    </button>
  );
}

/**
 * 영수증 줄: 괘선 사이 한 줄 「넣은 것 · 어디에 — 되돌리기」.
 * floating(데스크 위)이면 6초 뒤 onExpire. 대화 안에서는 계속 남는다. fail 이면 인주 「확인 필요 · 다시」.
 */
export function Receipt({
  what,
  where,
  onUndo,
  onOpen,
  onRetry,
  confirm,
  fail = false,
  floating = false,
  ttlMs = 6000,
  onExpire,
}: {
  what: ReactNode;
  where?: ReactNode;
  onUndo?: () => void;
  /** 넣은 자리로 가기 */
  onOpen?: () => void;
  onRetry?: () => void;
  /** 확인이 필요한 쓰기: 「넣기 · 그만」 */
  confirm?: { onYes: () => void; onNo: () => void; yes?: string; no?: string };
  fail?: boolean;
  floating?: boolean;
  ttlMs?: number;
  onExpire?: () => void;
}) {
  const t = useT();
  const expire = useRef(onExpire);
  expire.current = onExpire;
  useEffect(() => {
    if (!floating) return;
    const timer = setTimeout(() => expire.current?.(), ttlMs);
    return () => clearTimeout(timer);
  }, [floating, ttlMs]);
  const body = (
    <span className="d-receipt__what">
      {fail && <span className="t-label t-seal d-receipt__fail">{t("common.needsCheck")}</span>}
      <span className="t-ui">{what}</span>
      {where !== undefined && <span className="t-caption d-receipt__where"> · {where}</span>}
    </span>
  );
  return (
    <div className={`d-receipt${floating ? " d-receipt--floating" : ""}${fail ? " d-receipt--fail" : ""}`} role="status">
      {onOpen ? (
        <button type="button" className="d-receipt__open" onClick={onOpen}>
          {body}
        </button>
      ) : (
        body
      )}
      <span className="d-receipt__acts">
        {onUndo && !fail && (
          <button type="button" className="d-receipt__act" onClick={onUndo}>
            <Icon name="undo" size={16} />
            {t("common.undo")}
          </button>
        )}
        {fail && onRetry && (
          <button type="button" className="d-receipt__act d-receipt__act--seal" onClick={onRetry}>
            {t("common.retry")}
          </button>
        )}
        {confirm && (
          <>
            <button type="button" className="d-receipt__act d-receipt__act--seal" onClick={confirm.onYes}>
              {confirm.yes ?? t("common.confirmYes")}
            </button>
            <span className="d-words__sep" aria-hidden="true">
              ·
            </span>
            <button type="button" className="d-receipt__act" onClick={confirm.onNo}>
              {confirm.no ?? t("common.confirmNo")}
            </button>
          </>
        )}
      </span>
    </div>
  );
}
