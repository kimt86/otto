// 대표 자리 — docs/design.md §5.3 「렌즈」. 렌즈가 Head 를 주면 그것을, 아니면 이 기본 대표 자리:
// 눈썹 글 「돈 · 12월」 + 큰 숫자(돈 = 이번 달 지출, 그 밖 = 이번 달 줄 수) + caption 비교 한 줄 + 최근 14일 막대(Spark, 오늘만 인주).
// 줄이 없는 렌즈·숨긴 렌즈는 큰 숫자 「0 줄」과 빈 막대를 그리지 않는다 — 한 문장 + 예시 줄(누르면 OTTO 줄에 채움)의 빈 상태(LensEmpty).
import { RecordPageChips } from "../../pages/page-sheet.tsx";
import { EmptyLine, Numeral, Spark } from "../../design/index.ts";
import { fillLine } from "../../shell/line-events.ts";
import { josa } from "../delete-queue.ts";
import type { DateRange, Entry, LensDef } from "../lens-types.ts";
import { dayValues } from "./book-data.ts";
import { addDays, monthOf } from "./dates.ts";
import { grainName } from "./lens-registry.ts";
import { won } from "./line.tsx";
import { language, t as tr, useT } from "../../i18n.ts";
import { monthDayText, monthName, yearText } from "./dates.ts";

/** 지난달 이맘때와 견주는 한 줄(「지난달 이맘때보다 8만 적음」) */
export function compareText(now: number, before: number, unit: "won" | "count"): string {
  const d = now - before;
  if (!before && !now) return "";
  if (Math.abs(d) < (unit === "won" ? 1000 : 1)) return tr("records.cmpSame");
  const mag =
    unit === "won"
      ? Math.abs(d) >= 10_000 && language() !== "en"
        ? `${Math.round(Math.abs(d) / 10_000)}만` // i18n-ignore — 한국어 만 단위(영어는 원 단위 그대로)
        : tr("records.wonAmount", { amount: won(Math.abs(d)) })
      : tr("records.lines", { count: Math.abs(d) });
  return d > 0 ? tr("records.cmpMore", { mag }) : tr("records.cmpLess", { mag });
}

export function FallbackHead({ lens, entries, today }: { lens: LensDef; range: DateRange; entries: Entry[]; today: string }) {
  const t = useT();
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
        {lens.label} · {monthName(Number(month.slice(5)))}
        {money ? ` ${t("records.bookSpend")}` : ""}
      </p>
      <p className="book-lenshead__num">
        <Numeral value={money ? won(big) : String(big)} unit={money ? t("records.unitWon") : t("records.unitLines")} />
      </p>
      <p className="t-caption book-lenshead__cmp">{compareText(big, value(lastSame), money ? "won" : "count")}</p>
      <div className="book-lenshead__spark">
        <Spark data={days.map((d) => vals.get(d) ?? 0)} highlight={13} grain={grainName(lens.grain)} label={t("records.last14", { label: lens.label })} height={48} />
        <span className="book-lenshead__axis t-caption" aria-hidden="true">
          <span>{Number(days[0]!.slice(5, 7))}.{Number(days[0]!.slice(8))}</span>
          <span>{t("records.today")}</span>
        </span>
      </div>
      <RecordPageChips app={lens.id} />
    </div>
  );
}

/** 기본 대표 자리를 그릴 줄이 있나(숨긴 렌즈·줄 0 이면 빈 상태) */
export const hasFallbackBody = (lens: LensDef, entries: Entry[]) => !lens.hidden && entries.length > 0;

/** 렌즈마다 예시 한 줄(누르면 OTTO 줄에 채움) */
const EXAMPLE: Record<string, string> = {
  get money() {
    return tr("records.exMoney");
  },
  get body() {
    return tr("records.exBody");
  },
  get food() {
    return tr("records.exFood");
  },
  get words() {
    return tr("records.exWords");
  },
  get read() {
    return tr("records.exRead");
  },
  get place() {
    return tr("records.exPlace");
  },
};

/** 구간에 줄이 없을 때 머리 한 문장 — 지난 줄이 있으면 「요즘 5주에는 돈 줄이 없어요 · 마지막 10월 26일」, 없으면 「돈 줄이 아직 없어요.」 */
export function emptySentence(label: string, last: string | null | undefined, range: DateRange | null | undefined): string {
  if (!last || !range) return tr("records.lensNoLines", { label });
  const days = Math.round((Date.parse(`${range.to}T00:00:00Z`) - Date.parse(`${range.from}T00:00:00Z`)) / 86_400_000) + 1;
  const weeks = Math.max(1, Math.floor(days / 7));
  const year = last.slice(0, 4) !== range.to.slice(0, 4) ? `${yearText(last.slice(0, 4))}${language() === "en" ? ", " : " "}` : "";
  const when = language() === "en" && year ? `${monthDayText(last)}, ${last.slice(0, 4)}` : `${year}${monthDayText(last)}`;
  return tr("records.lensQuiet", { weeks, label, when });
}

/** 줄이 없는 렌즈의 대표 자리: 한 문장 + 예시 줄 하나. 지난 줄이 있으면(last) 「아직 없어요」 대신 마지막 날을 말하고 예시는 뺀다 */
export function LensEmpty({ lens, onFill = fillLine, last, range }: { lens: LensDef; onFill?: (text: string) => void; last?: string | null | undefined; range?: DateRange | null | undefined }) {
  // i18n-ignore — josa 는 한국어 조사(영어는 빈 글)
  if (lens.hidden) return <div className="book-lensempty"><EmptyLine sentence={tr("records.lensLocked", { name: `${lens.label}${josa(lens.label, "은", "는")}` })} sub={tr("records.lockedSub")} /></div>;
  const ex = EXAMPLE[lens.id] ?? `${lens.label} `;
  const past = !!last && !!range;
  return (
    <div className="book-lensempty">
      <EmptyLine
        sentence={emptySentence(lens.label, last, range)}
        sub={tr("records.lensEmptySub")}
        {...(past ? {} : { examples: [ex.trim()], onExample: () => onFill(ex) })}
      />
    </div>
  );
}
