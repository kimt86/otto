// 시트(설계서 §4.5 모달·더보기 메뉴의 아래 시트): 네이티브 <dialog>.showModal().
// 폰(<900px)은 아래에서 올라오는 시트(좌우·아래 8px, 모서리 16px, 맨 아래 「닫기」 46px), PC 는 가운데 창(md 560px · sm 420px · lg 760px).
// 뒤 막(overlay)을 누르거나 Esc(dialog 기본 동작)면 닫힌다. 열면 첫 입력·버튼에 포커스(dialog 기본), 닫히면 연 버튼으로 돌아간다(브라우저 기본).
import { useEffect, useId, useRef, type ReactNode } from "react";
import { Icon, type IconName } from "./icon.tsx";
import { t as tr } from "../i18n.ts";
import "./kit.css";

export function Sheet({
  open,
  onClose,
  title,
  subtitle,
  children,
  footer,
  size = "md",
  closeLabel = tr("common.close"),
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  subtitle?: ReactNode;
  children: ReactNode;
  /** 발(오른쪽 정렬 버튼 줄). 없으면 폰에서만 「닫기」 */
  footer?: ReactNode;
  size?: "sm" | "md" | "lg";
  closeLabel?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    else if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      className={`ui-sheet ui-sheet--${size}`}
      aria-labelledby={titleId}
      onClose={() => open && onClose()}
      onClick={(e) => {
        // 뒤 막(dialog 자신)을 눌렀을 때만
        if (e.target === e.currentTarget) onClose();
      }}
    >
      {open && (
        <div className="ui-sheet__panel">
          <div className="ui-sheet__head">
            <div className="ui-sheet__titles">
              <h2 className="ui-sheet__title" id={titleId}>
                {title}
              </h2>
              {subtitle !== undefined && <p className="ui-sheet__sub">{subtitle}</p>}
            </div>
            <button type="button" className="ui-btn ui-btn--ghost ui-btn--icon ui-sheet__x" aria-label={closeLabel} title={closeLabel} onClick={onClose}>
              <span className="ui-btn__in">
                <Icon name="x" size={17} />
              </span>
            </button>
          </div>
          <div className="ui-sheet__body">{children}</div>
          {footer !== undefined ? (
            <div className="ui-sheet__foot">{footer}</div>
          ) : (
            <div className="ui-sheet__foot ui-sheet__foot--narrow">
              <button type="button" className="ui-btn ui-btn--secondary ui-btn--lg ui-sheet__close" onClick={onClose}>
                <span className="ui-btn__in">
                  <span className="ui-btn__label">{closeLabel}</span>
                </span>
              </button>
            </div>
          )}
        </div>
      )}
    </dialog>
  );
}

/** 시트 안 메뉴 항목(최소 48px). danger 는 빨강, hint 는 이름 아래 작은 글 */
export function SheetItem({ icon, label, hint, danger = false, disabled = false, onClick }: { icon?: IconName; label: string; hint?: string; danger?: boolean; disabled?: boolean; onClick: () => void }) {
  return (
    <button type="button" className={`ui-sheet-item${danger ? " ui-sheet-item--danger" : ""}`} disabled={disabled} title={disabled ? hint : undefined} onClick={onClick}>
      {icon ? <Icon name={icon} size={18} /> : <span className="ui-sheet-item__pad" aria-hidden="true" />}
      <span className="ui-sheet-item__text">
        <span className="ui-sheet-item__label">{label}</span>
        {hint && <span className="ui-sheet-item__hint">{hint}</span>}
      </span>
    </button>
  );
}
