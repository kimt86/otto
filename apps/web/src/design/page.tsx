// 지면의 뼈: Page(화면 한 장) · Masthead(제호) · Chapter(장) — docs/design.md §3.
// 상자가 없다. 글자 크기·여백·괘선으로만 나눈다.
import type { ReactNode } from "react";
import { WordLink, type WordLinkProps } from "./words.tsx";

/** 화면 한 장. 폰 좌우 24, 본문 폭 최대 640, 아래에 데스크 높이만큼 여백. eyebrow + title 머리는 지면 안(스크롤과 함께 올라간다) */
export function Page({
  eyebrow,
  title,
  aside,
  wide = false,
  children,
  className,
  label,
}: {
  eyebrow?: ReactNode;
  title?: ReactNode;
  /** 머리 오른쪽 위(상태 점·낱말 링크) */
  aside?: ReactNode;
  /** 읽는 폭 제한을 푼다(달 격자·작업실 넓은 화면) */
  wide?: boolean;
  children?: ReactNode;
  className?: string;
  /** 화면 읽기용 이름(title 이 글이 아닐 때) */
  label?: string;
}) {
  return (
    <main className={`d-page${wide ? " d-page--wide" : ""}${className ? ` ${className}` : ""}`} aria-label={label}>
      {(eyebrow !== undefined || title !== undefined || aside !== undefined) && (
        <header className="d-page__head">
          <div className="d-page__titles">
            {eyebrow !== undefined && <p className="t-label d-page__eyebrow">{eyebrow}</p>}
            {title !== undefined && <h1 className="t-display d-page__title">{title}</h1>}
          </div>
          {aside !== undefined && <div className="d-page__aside">{aside}</div>}
        </header>
      )}
      {children}
    </main>
  );
}

/** 제호: label 눈썹 글 + numeral-xl(또는 display) 표제 + 오른쪽 위 상태 점. 아래(below)에 눈금·한 줄을 둘 수 있다 */
export function Masthead({
  eyebrow,
  title,
  size = "numeral",
  status,
  below,
  titleLabel,
}: {
  eyebrow: ReactNode;
  title: ReactNode;
  size?: "numeral" | "display";
  /** 오른쪽 위(상태 점) */
  status?: ReactNode;
  below?: ReactNode;
  /** 표제가 숫자뿐일 때 화면 읽기용 이름(예 「12월 9일」) */
  titleLabel?: string;
}) {
  return (
    <header className="d-masthead">
      <div className="d-masthead__top">
        <p className="t-label d-masthead__eyebrow">{eyebrow}</p>
        {status !== undefined && <div className="d-masthead__status">{status}</div>}
      </div>
      <h1 className={`${size === "numeral" ? "t-numeral-xl" : "t-display"} d-masthead__title`} aria-label={titleLabel}>
        {title}
      </h1>
      {below !== undefined && <div className="d-masthead__below">{below}</div>}
    </header>
  );
}

/** 장: 위 2px 먹 괘선 + title(또는 label) 머리 + 오른쪽 낱말 링크. 장 사이 72 */
export function Chapter({
  title,
  small = false,
  meta,
  link,
  children,
  id,
  className,
}: {
  title: ReactNode;
  /** 머리를 label 눈썹 글로(작은 장) */
  small?: boolean;
  /** 머리 아래 caption 한 줄(「12.7 – 12.13 · 나흘 남음」) */
  meta?: ReactNode;
  link?: WordLinkProps;
  children?: ReactNode;
  id?: string;
  className?: string;
}) {
  const headId = id ? `${id}-head` : undefined;
  return (
    <section className={`d-chapter${small ? " d-chapter--small" : ""}${className ? ` ${className}` : ""}`} id={id} aria-labelledby={headId}>
      <div className="d-chapter__head">
        <div className="d-chapter__titles">
          <h2 className={small ? "t-label d-chapter__title" : "t-title d-chapter__title"} id={headId}>
            {title}
          </h2>
          {meta !== undefined && <p className="t-caption d-chapter__meta">{meta}</p>}
        </div>
        {link && <WordLink {...link} />}
      </div>
      {children}
    </section>
  );
}
