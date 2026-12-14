// 줄 조판의 기본꼴 — docs/design.md §5.3 「줄」.
// 장부(book.tsx)가 그리는 줄 틀 = 시각(44px) · 삶의 결 점 · [렌즈 Line] . 렌즈 Line 은 「내용 · 오른쪽 숫자」만 짠다.
// LineBody 는 렌즈가 가져다 쓸 수 있는 조판 한 벌: 눈썹 낱말(끼니) + 주 내용 + caption 한 줄 + 오른쪽 숫자(명조).
// DefaultLine 은 렌즈가 Line 을 주지 않았거나 렌즈 폴더가 아직 없을 때(lens-registry.ts 의 기본 렌즈) 쓰는 줄.
import type { ReactNode } from "react";
import type { Entry } from "../lens-types.ts";
import { useT } from "../../i18n.ts";

/** 기본 렌즈가 Entry.raw 에 싣는 조판 정보(렌즈 폴더가 생기면 그 렌즈가 제 꼴로 바꾼다) */
export interface LineRaw {
  /** core 기록 앱 이름(ledger·meal …) */
  app?: string;
  /** 원본(RecordData·CustomRowData·PhotoInfo …) */
  record?: unknown;
  /** 주 내용 앞 눈썹 낱말(「점심」) */
  kicker?: string;
  /** 아래 caption 한 줄(「식비 · 신용카드」) */
  sub?: string;
  /** 오른쪽 숫자 글(「12,000」) — 없으면 amount 를 쓴다 */
  trail?: string;
  /** 수입·이룸이면 솔 */
  tone?: "in";
  /** 주 내용을 명조로(책 이름·일기) */
  serif?: boolean;
  /** 명조 두 줄 미리 보기(일기 본문) */
  preview?: string;
  /** 날 머리 요약에 쓸 낱말(「달리기」「일기」) */
  word?: string;
  /** 줄 아래 사진 띠(사진 주소들) */
  photos?: string[];
}

export const lineRaw = (e: Entry): LineRaw => (e.raw && typeof e.raw === "object" ? (e.raw as LineRaw) : {});

export const won = (n: number) => Math.round(n).toLocaleString("ko-KR");

/** 렌즈가 쓰는 조판 한 벌 */
export function LineBody({ kicker, main, sub, trail, tone, serif, preview, photos }: { kicker?: ReactNode; main: ReactNode; sub?: ReactNode; trail?: ReactNode; tone?: "in" | undefined; serif?: boolean | undefined; preview?: string | undefined; photos?: string[] | undefined }) {
  const t = useT();
  return (
    <span className="book-line">
      <span className="book-line__main">
        <span className={`book-line__text ${serif ? "book-line__text--serif" : "t-body"}`}>
          {kicker ? <span className="book-line__kicker t-label">{kicker}</span> : null}
          {main}
        </span>
        {preview && <span className="book-line__preview t-lead">{preview}</span>}
        {sub !== undefined && sub !== "" && <span className="book-line__sub t-caption">{sub}</span>}
        {photos && photos.length > 0 && (
          <span className="book-line__photos" aria-label={t("records.photosCount", { count: photos.length })}>
            {photos.slice(0, 6).map((src) => (
              <img key={src} src={src} alt="" loading="lazy" />
            ))}
          </span>
        )}
      </span>
      {trail !== undefined && trail !== "" && <span className={`book-line__trail${tone === "in" ? " book-line__trail--in" : ""}`}>{trail}</span>}
    </span>
  );
}

/** 렌즈 Line 이 없을 때의 줄 */
export function DefaultLine({ entry }: { entry: Entry }) {
  const r = lineRaw(entry);
  const trail = r.trail ?? (typeof entry.amount === "number" ? won(entry.amount) : undefined);
  return <LineBody kicker={r.kicker} main={entry.title} sub={r.sub} trail={trail} tone={r.tone} serif={r.serif} preview={r.preview} photos={r.photos} />;
}
