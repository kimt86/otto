// 기록 공간의 작은 부품(U37a — 모모 nanalog/kit.tsx 를 옮김. 나날로그 ui/kit.tsx 가 하던 일을 디자인 토큰·부품(ui/)으로 지은 것).
// 머리(PageHead) · 「…」 메뉴(SheetActions: 새로고침) · 돌아오면 다시 읽기(useReloadOnReturn) · 「확인 필요」 띠(ProblemBanner)
// · + 단추(Fab, 아래로 읽는 동안 비킴) · 찾기 칸 · 칸 입력(Field·TagInput·Segmented·Stars·NumberInput) · 칩. 모양은 records-space.css(nlk-).
// 바꾼 것: 「구글 시트에서 열기」를 뺐다(기록 원본이 OTTO DB), Segmented 는 값·화면 글 짝(Opt)을 받는다(select 값이 영어 코드라), 「확인 필요」는 행 번호 대신 기록 번호.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Button } from "../ui/button.tsx";
import { Icon, type IconName } from "../ui/icon.tsx";
import { Banner } from "../ui/notice.tsx";
import { Sheet, SheetItem } from "../ui/sheet.tsx";
import { RECORDS_HASH } from "../nav.ts";
import { optLabel, optValue, type Opt } from "./model.ts";

export const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

export { localToday } from "./model.ts";
const WEEK = ["일", "월", "화", "수", "목", "금", "토"];
const weekday = (iso: string) => WEEK[new Date(`${iso}T00:00:00`).getDay()] ?? "";
/** 2026년 11월 9일 월요일 — 날짜가 아니면 null */
export const fullDay = (d: unknown) =>
  typeof d === "string" && /^\d{4}-\d\d-\d\d$/.test(d) ? `${d.slice(0, 4)}년 ${Number(d.slice(5, 7))}월 ${Number(d.slice(8, 10))}일 ${weekday(d)}요일` : null;
/** 11.9 (월) */
export const shortDay = (iso: string) => `${Number(iso.slice(5, 7))}.${Number(iso.slice(8, 10))} (${weekday(iso)})`;

/**
 * 앱 화면 머리 — 폰은 ‹ 앱 목록(또는 back) · 제목 · 오른쪽 단추, 넓은 화면은 제목(앱 아이콘 색) · 보조 글 · 단추.
 * 머리는 공간 화면(space.tsx)의 스크롤 칸 밖에 있어 늘 보인다.
 */
export function PageHead({ title, sub, icon, back, actions }: { title: ReactNode; sub?: ReactNode; icon?: IconName; back?: { label: string; href?: string; onClick?: () => void } | null; actions?: ReactNode }) {
  // back 이 null 이면 ‹ 없음(공간 첫 화면), 없으면 ‹ 앱 목록
  const b = back === undefined ? { label: "앱 목록", href: RECORDS_HASH } : back;
  return (
    <header className="nlk-head">
      {!b ? null : b.href ? (
        <a className="ui-btn ui-btn--ghost ui-btn--icon nlk-head__back" href={b.href} aria-label={b.label} title={b.label}>
          <span className="ui-btn__in">
            <Icon name="chevronLeft" size={20} />
          </span>
        </a>
      ) : (
        <Button variant="ghost" icon="chevronLeft" title={b.label} className="nlk-head__back" onClick={b.onClick} />
      )}
      <div className="nlk-head__titles">
        <h1 className="nlk-head__title">
          {icon && (
            <span className="nlk-head__icon" aria-hidden="true">
              <Icon name={icon} size={17} />
            </span>
          )}
          {title}
        </h1>
        {sub !== undefined && <p className="nlk-head__sub">{sub}</p>}
      </div>
      {actions !== undefined && <div className="nlk-head__actions">{actions}</div>}
    </header>
  );
}

/** 입력 창(시트·문서 편집)이 열려 있나 — 그동안은 저절로 다시 읽지 않는다 */
export const editing = () => typeof document !== "undefined" && !!document.querySelector("dialog[open].nlk-form, [data-nl-editing]");

/** 창으로 돌아오면(보이게 되거나 초점) 1분에 한 번까지 저절로 다시 읽기. 돌려주는 함수는 「방금 읽었다」고 적는다 */
export function useReloadOnReturn(onReload?: () => unknown, gapMs = 60_000): () => void {
  const last = useRef(Date.now());
  const fn = useRef(onReload);
  fn.current = onReload;
  useEffect(() => {
    const back = () => {
      if (document.visibilityState !== "visible" || !fn.current) return;
      if (Date.now() - last.current < gapMs || editing()) return;
      last.current = Date.now();
      void fn.current();
    };
    document.addEventListener("visibilitychange", back);
    window.addEventListener("focus", back);
    return () => {
      document.removeEventListener("visibilitychange", back);
      window.removeEventListener("focus", back);
    };
  }, [gapMs]);
  return () => {
    last.current = Date.now();
  };
}

/** 머리 「…」 — 새로고침(돌아오면 다시 읽기도 여기서 건다). extra: 앱 화면이 더하는 메뉴 줄(U37b~) */
export function SheetActions({ onReload, busy = false, extra }: { onReload?: () => unknown; busy?: boolean; extra?: ReactNode }) {
  const [open, setOpen] = useState(false);
  const touched = useReloadOnReturn(onReload);
  return (
    <>
      <Button variant="ghost" icon={busy ? "refresh" : "more"} title="더 보기" aria-expanded={open} className={busy ? "nlk-spin" : ""} onClick={() => setOpen(true)} />
      <Sheet open={open} onClose={() => setOpen(false)} title="이 앱" size="sm">
        {extra}
        {onReload && (
          <SheetItem
            icon="refresh"
            label="새로고침"
            hint="서버에서 다시 읽기"
            disabled={busy}
            onClick={() => {
              setOpen(false);
              touched();
              void onReload();
            }}
          />
        )}
      </Sheet>
    </>
  );
}

/** 「확인 필요」 — 까닭이 붙은 기록 수 + 앞 3개의 번호·까닭 */
export function ProblemBanner({ rows }: { rows: { id: string; problems: string[] }[] }) {
  if (!rows.length) return null;
  return (
    <Banner tone="amber" className="nlk-problems">
      확인이 필요한 기록이 <b>{rows.length}개</b> 있어요
      {rows.slice(0, 3).map((r) => (
        <span key={r.id}>
          , {r.id}번: {r.problems.join(", ")}
        </span>
      ))}
    </Banner>
  );
}

/** 오른쪽 아래 + 단추 — 스크롤 칸(.nls__body)을 아래로 읽는 동안 비키고 위로 올리면 돌아온다. 넓은 화면은 머리 단추가 맡아 CSS 로 숨긴다 */
export function Fab({ label, onClick }: { label: string; onClick: () => void }) {
  const ref = useRef<HTMLButtonElement>(null);
  const [away, setAway] = useState(false);
  useEffect(() => {
    const box = ref.current?.closest(".nls__body");
    if (!box) return;
    let y = box.scrollTop;
    const on = () => {
      const now = box.scrollTop;
      if (Math.abs(now - y) < 6) return;
      setAway(now > y && now > 40);
      y = now;
    };
    box.addEventListener("scroll", on, { passive: true });
    return () => box.removeEventListener("scroll", on);
  }, []);
  return (
    <button ref={ref} type="button" className={`nlk-fab${away ? " nlk-fab--away" : ""}`} aria-label={label} title={label} onClick={onClick}>
      <Icon name="plus" size={24} />
    </button>
  );
}

export function SearchBox({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  return (
    <label className="nlk-search">
      <Icon name="search" size={16} />
      <input type="search" value={value} placeholder={placeholder} aria-label={placeholder} onChange={(e) => onChange(e.target.value)} />
      {value && <Button variant="ghost" size="sm" icon="x" title="지우기" onClick={() => onChange("")} />}
    </label>
  );
}

/** 칸 하나(이름 + 입력 + 단위·도움말) */
export function Field({ label, hint, unit, children }: { label: string; hint?: string; unit?: string | undefined; children: ReactNode }) {
  return (
    <label className="nlk-field">
      <span className="nlk-field__label">{label}</span>
      <span className="nlk-field__in">
        {children}
        {unit && <span className="nlk-field__unit">{unit}</span>}
      </span>
      {hint && <span className="nlk-field__hint">{hint}</span>}
    </label>
  );
}

export function NumberInput({ value, onChange, placeholder }: { value: number | null; onChange: (v: number | null) => void; placeholder?: string }) {
  const [text, setText] = useState(value == null ? "" : String(value));
  useEffect(() => {
    if ((text.trim() === "" ? null : Number(text.replace(/,/g, ""))) !== value) setText(value == null ? "" : String(value));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 밖에서 값이 바뀔 때만 글을 맞춘다
  }, [value]);
  return (
    <input
      inputMode="decimal"
      value={text}
      placeholder={placeholder}
      onChange={(e) => {
        setText(e.target.value);
        const t = e.target.value.trim().replace(/,/g, "");
        if (t === "") onChange(null);
        else if (Number.isFinite(Number(t))) onChange(Number(t));
      }}
    />
  );
}

/** 여러 값(라벨·태그·사람) — 쉼표·Enter 로 더하고, 칩의 ×로 뺀다. suggestions 는 이미 쓴 값 */
export function TagInput({ value, onChange, suggestions = [], placeholder = "쉼표로 나눠요" }: { value: string[]; onChange: (v: string[]) => void; suggestions?: string[]; placeholder?: string }) {
  const [text, setText] = useState("");
  const add = (raw: string) => {
    const vs = raw
      .split(/[,，]/)
      .map((s) => s.trim())
      .filter(Boolean)
      .filter((v) => !value.includes(v));
    if (vs.length) onChange([...value, ...new Set(vs)]);
    setText("");
  };
  const left = suggestions.filter((s) => !value.includes(s) && (!text || s.includes(text))).slice(0, 8);
  return (
    <span className="nlk-tags">
      <span className="nlk-tags__box">
        {value.map((v) => (
          <span key={v} className="nlk-chip">
            {v}
            <button type="button" className="nlk-chip__x" aria-label={`${v} 빼기`} onClick={() => onChange(value.filter((x) => x !== v))}>
              <Icon name="x" size={12} />
            </button>
          </span>
        ))}
        <input
          value={text}
          placeholder={value.length ? "" : placeholder}
          onChange={(e) => (e.target.value.includes(",") ? add(e.target.value) : setText(e.target.value))}
          onKeyDown={(e) => {
            if (e.key === "Enter" && text.trim()) {
              e.preventDefault();
              add(text);
            } else if (e.key === "Backspace" && !text && value.length) onChange(value.slice(0, -1));
          }}
          onBlur={() => text.trim() && add(text)}
        />
      </span>
      {left.length > 0 && (
        <span className="nlk-tags__suggest">
          {left.map((s) => (
            <button key={s} type="button" className="nlk-chip nlk-chip--ghost" onMouseDown={(e) => e.preventDefault()} onClick={() => add(s)}>
              <Icon name="plus" size={12} /> {s}
            </button>
          ))}
        </span>
      )}
    </span>
  );
}

/** 몇 개 중 하나(드롭다운 칸 6개 이하) — allowEmpty 면 고른 것을 다시 누르면 빈다 */
export function Segmented({ options, value, onChange, allowEmpty = false, label }: { options: Opt[]; value: string; onChange: (v: string) => void; allowEmpty?: boolean; label: string }) {
  // 목록 밖 값(가져온 옛 값 등)이 있으면 그것도 보인다
  const all = value && !options.some((o) => optValue(o) === value) ? [...options, value] : options;
  return (
    <span className="nlk-seg" role="radiogroup" aria-label={label}>
      {all.map((o) => {
        const v = optValue(o);
        return (
          <button key={v} type="button" role="radio" aria-checked={value === v} className={`nlk-seg__opt${value === v ? " nlk-seg__opt--on" : ""}`} onClick={() => onChange(value === v && allowEmpty ? "" : v)}>
            {optLabel(o)}
          </button>
        );
      })}
    </span>
  );
}

/** 별점(0..max). 같은 별을 다시 누르면 빈다 */
export function Stars({ value, max = 5, onChange, label = "별점" }: { value: number | null; max?: number | undefined; onChange?: (v: number | null) => void; label?: string }) {
  return (
    <span className="nlk-stars" role={onChange ? "radiogroup" : "img"} aria-label={onChange ? label : `${label} ${value ?? 0}/${max}`}>
      {Array.from({ length: max }, (_, i) => {
        const on = (value ?? 0) > i;
        return onChange ? (
          <button key={i} type="button" role="radio" aria-checked={value === i + 1} aria-label={`${i + 1}점`} className={`nlk-star${on ? " nlk-star--on" : ""}`} onClick={() => onChange(value === i + 1 ? null : i + 1)}>
            ★
          </button>
        ) : (
          <span key={i} className={`nlk-star${on ? " nlk-star--on" : ""}`} aria-hidden="true">
            ★
          </span>
        );
      })}
    </span>
  );
}

export function Chips({ values }: { values: string[] }) {
  if (!values.length) return null;
  return (
    <span className="nlk-chips">
      {values.map((v) => (
        <span key={v} className="nlk-chip">
          {v}
        </span>
      ))}
    </span>
  );
}

/** 불러오는 중 한 줄(돌이 도는) — label 이 없으면 안 그린다 */
export function Busy({ label }: { label: string | null }) {
  if (!label) return null;
  return (
    <p className="nlk-busy" role="status">
      <span className="ui-spinner ui-spinner--sm" aria-hidden="true" /> {label}…
    </p>
  );
}
