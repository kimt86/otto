// 밑줄형 입력 — docs/design.md §3 Field. 테두리 없이 아래 1px 먹 괘선, 초점이면 인주. 입력칸 안에 설명문을 넣지 않는다.
import { useId, type ReactNode } from "react";

export function Field({
  label,
  value,
  onChange,
  onSubmit,
  placeholder,
  multiline = false,
  type = "text",
  inputMode,
  serif = false,
  note,
  autoFocus,
  hideLabel = false,
  disabled = false,
  autoComplete,
}: {
  /** 자리 이름(label 눈썹 글) */
  label: string;
  value: string;
  onChange: (v: string) => void;
  onSubmit?: (v: string) => void;
  placeholder?: string;
  multiline?: boolean;
  type?: "text" | "number" | "date" | "time" | "search" | "password";
  inputMode?: "text" | "numeric" | "decimal" | "search";
  /** 명조로 적는 칸(목표 문장·일기) */
  serif?: boolean;
  /** 아래 caption(세는 법·오류) */
  note?: ReactNode;
  autoFocus?: boolean;
  /** 자리 이름을 화면 읽기에만 */
  hideLabel?: boolean;
  /** 다른 데서 정해진 값이라 여기서는 못 고친다 */
  disabled?: boolean;
  /** 한 번 쓰고 버리는 값이면 off — 브라우저가 기억해 두지 않게 */
  autoComplete?: "off";
}) {
  const id = useId();
  const cls = `d-field__input ${serif ? "t-lead" : "t-body"}`;
  return (
    <div className="d-field">
      <label className={hideLabel ? "d-sr" : "t-label d-field__label"} htmlFor={id}>
        {label}
      </label>
      {multiline ? (
        <textarea id={id} className={cls} value={value} placeholder={placeholder} rows={3} disabled={disabled} autoFocus={autoFocus} onChange={(e) => onChange(e.target.value)} />
      ) : (
        <input
          id={id}
          className={cls}
          type={type}
          autoComplete={autoComplete}
          inputMode={inputMode}
          value={value}
          placeholder={placeholder}
          disabled={disabled}
          autoFocus={autoFocus}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.nativeEvent.isComposing && onSubmit) {
              e.preventDefault();
              onSubmit(value);
            }
          }}
        />
      )}
      {note !== undefined && <p className="t-caption d-field__note">{note}</p>}
    </div>
  );
}
