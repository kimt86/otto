// 갈래 미리보기 — docs/design.md §4.2 writing · §6-1 갈라 넣기.
// 기록 자리에서 OTTO 줄에 「점심 김치찌개 12,000원」을 치는 동안 데스크 안 줄 위에 조각 둘이 뜬다:
//   ● 먹은 것  점심 김치찌개
//   ┊
//   ● 돈       식비 12,000
// 읽기는 화면 규칙(shell/route-line.ts previewBranches) — 서버가 실제로 가르는 것과 다를 수 있다(가설·open-items D2-3).
// 조각이 둘 이상이면 점 사이를 가는 선으로 잇는다(한 입력에서 갈림).
import type { CSSProperties } from "react";
import { GrainDot } from "../../design/index.ts";
import { previewBranches } from "../../shell/route-line.ts";
import "./book.css";
import { useT } from "../../i18n.ts";

export function SplitPreview({ text }: { text: string }) {
  const t = useT();
  const bs = previewBranches(text);
  if (!bs.length) return null;
  return (
    <div className="book-split" aria-label={t("records.splitLabel")} data-count={bs.length}>
      <ol className="book-split__pieces">
        {bs.map((b, i) => (
          <li key={b.grain} className="book-split__piece" style={{ "--i": i } as CSSProperties}>
            <span className="book-split__dot">
              <GrainDot grain={b.grain} />
            </span>
            <span className="book-split__where t-label">{b.label}</span>
            <span className={`book-split__what${b.grain === "money" ? " book-split__what--num" : ""}`}>{b.text || text.trim()}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}
