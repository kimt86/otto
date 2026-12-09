// 대표 자리 — docs/design.md §5.3 「렌즈」. 렌즈가 Head 를 주면 그것을, 아니면 이 기본 대표 자리:
// 눈썹 글 「돈 · 12월」 + 큰 숫자(돈 = 이번 달 지출, 그 밖 = 이번 달 줄 수) + caption 비교 한 줄 + 최근 14일 막대(Spark, 오늘만 인주).
// 줄이 없는 렌즈·숨긴 렌즈는 큰 숫자 「0 줄」과 빈 막대를 그리지 않는다 — 한 문장 + 예시 줄(누르면 OTTO 줄에 채움)의 빈 상태(LensEmpty).
import { EmptyLine, Numeral, Spark } from "../../design/index.ts";
import { fillLine } from "../../shell/line-events.ts";
import { josa } from "../delete-queue.ts";
import type { DateRange, Entry, LensDef } from "../lens-types.ts";
import { dayValues } from "./book-data.ts";
import { addDays, monthOf } from "./dates.ts";
import { grainName } from "./lens-registry.ts";
import { won } from "./line.tsx";

/** 지난달 이맘때와 견주는 한 줄(「지난달 이맘때보다 8만 적음」) */
export function compareText(now: number, before: number, unit: "won" | "count"): string {
  const d = now - before;
  if (!before && !now) return "";
  if (Math.abs(d) < (unit === "won" ? 1000 : 1)) return "지난달 이맘때와 비슷해요";
  const mag = unit === "won" ? (Math.abs(d) >= 10_000 ? `${Math.round(Math.abs(d) / 10_000)}만` : `${won(Math.abs(d))}원`) : `${Math.abs(d)}줄`;
  return `지난달 이맘때보다 ${mag} ${d > 0 ? "많음" : "적음"}`;
}

export function FallbackHead({ lens, entries, today }: { lens: LensDef; range: DateRange; entries: Entry[]; today: string }) {
  const month = monthOf(today);
  const day = Number(today.slice(8));
  const prevMonth = monthOf(addDays(`${month}-01`, -1));
  const value = (es: Entry[]) => (lens.dayValue && lens.id === "money" ? lens.dayValue(es) : es.length);
  const thisMonth = entries.filter((e) => e.date.startsWith(month));
  const lastSame = entries.filter((e) => e.date.startsWith(prevMonth) && Number(e.date.slice(8)) <= day);
  const big = value(thisMonth);
  const money = lens.id === "money";
  const vals = dayValues(entries, lens.dayValue ? lens : null);
  const days = Array.from({ length: 14 }, (_, i) => addDays(today, i - 13));
  return (
    <div className="book-lenshead">
      <p className="t-label book-lenshead__eyebrow">
        {lens.label} · {Number(month.slice(5))}월{money ? " 지출" : ""}
      </p>
      <p className="book-lenshead__num">
        <Numeral value={money ? won(big) : String(big)} unit={money ? "원" : "줄"} />
      </p>
      <p className="t-caption book-lenshead__cmp">{compareText(big, value(lastSame), money ? "won" : "count")}</p>
      <div className="book-lenshead__spark">
        <Spark data={days.map((d) => vals.get(d) ?? 0)} highlight={13} grain={grainName(lens.grain)} label={`최근 14일 ${lens.label}`} height={48} />
        <span className="book-lenshead__axis t-caption" aria-hidden="true">
          <span>{Number(days[0]!.slice(5, 7))}.{Number(days[0]!.slice(8))}</span>
          <span>오늘</span>
        </span>
      </div>
    </div>
  );
}

/** 기본 대표 자리를 그릴 줄이 있나(숨긴 렌즈·줄 0 이면 빈 상태) */
export const hasFallbackBody = (lens: LensDef, entries: Entry[]) => !lens.hidden && entries.length > 0;

/** 렌즈마다 예시 한 줄(누르면 OTTO 줄에 채움) */
const EXAMPLE: Record<string, string> = {
  money: "점심 김치찌개 12,000원",
  body: "5km 32분 달렸어",
  food: "아침 토스트와 커피",
  words: "일기: 오래 미뤄 둔 책상 정리를 했다",
  read: "『바다의 책』 120쪽까지 읽었어",
  place: "제주 3박 4일 다녀왔어",
};

/** 구간에 줄이 없을 때 머리 한 문장 — 지난 줄이 있으면 「요즘 5주에는 돈 줄이 없어요 · 마지막 10월 26일」, 없으면 「돈 줄이 아직 없어요.」 */
export function emptySentence(label: string, last: string | null | undefined, range: DateRange | null | undefined): string {
  if (!last || !range) return `${label} 줄이 아직 없어요.`;
  const days = Math.round((Date.parse(`${range.to}T00:00:00Z`) - Date.parse(`${range.from}T00:00:00Z`)) / 86_400_000) + 1;
  const weeks = Math.max(1, Math.floor(days / 7));
  const year = last.slice(0, 4) !== range.to.slice(0, 4) ? `${last.slice(0, 4)}년 ` : "";
  return `요즘 ${weeks}주에는 ${label} 줄이 없어요 · 마지막 ${year}${Number(last.slice(5, 7))}월 ${Number(last.slice(8, 10))}일`;
}

/** 줄이 없는 렌즈의 대표 자리: 한 문장 + 예시 줄 하나. 지난 줄이 있으면(last) 「아직 없어요」 대신 마지막 날을 말하고 예시는 뺀다 */
export function LensEmpty({ lens, onFill = fillLine, last, range }: { lens: LensDef; onFill?: (text: string) => void; last?: string | null | undefined; range?: DateRange | null | undefined }) {
  if (lens.hidden) return <div className="book-lensempty"><EmptyLine sentence={`${lens.label}${josa(lens.label, "은", "는")} 잠겨 있어요.`} sub="흐름과 찾기에는 섞이지 않아요." /></div>;
  const ex = EXAMPLE[lens.id] ?? `${lens.label} `;
  const past = !!last && !!range;
  return (
    <div className="book-lensempty">
      <EmptyLine
        sentence={emptySentence(lens.label, last, range)}
        sub="OTTO 줄에 한 줄 적으면 여기에 쌓여요."
        {...(past ? {} : { examples: [ex.trim()], onExample: () => onFill(ex) })}
      />
    </div>
  );
}
